-- Ogs OS — OGS-409: xoá khách nhập thử "Abc" (CUS001, space FIN cũ) để Nhập Excel hoá đơn không còn báo "Customer_ID CUS001 trùng nhiều
-- khách trong Ogs OS". Khách thật cùng mã CUS001 (Couple TX, space Clients) KHÔNG bị đụng: chỉ xoá theo id, không bao giờ theo mã.
-- XOÁ DÒNG CŨ (Anna duyệt bản xem trước trước khi gộp: npm run data:v63 -- preview --only OGS-409 — mục src/lib/import/data-fix-ogs409.ts).
--
-- Chốt chặn:
--   1. Chỉ đụng khách thoả CẢ BA: id = s105k7giumnohmn3c8530wf4, tên "Abc", mã CUS001. Không thấy (đã xoá / không khớp) → bỏ qua.
--   2. Dò MỌI khoá ngoại trỏ tới crm_customer (pg_constraint, không liệt kê tay) và đếm dòng gắn với khách này. Chỉ 2 loại được xoá cùng
--      (dữ liệu hệ thống tự sinh khi tạo khách — PO chốt Q2): lịch sử đổi thông tin / hoạt động "tạo khách" (crm_customer_change_log) và
--      brief trống (crm_customer_brief: bản hiện tại + mọi phiên bản đều không có chữ sau khi bỏ thẻ HTML). Mọi bảng khác có dòng (hoá đơn,
--      hợp đồng, phụ lục, báo giá, dự án, deal, việc, đầu mối, booking, bình luận, nhãn, trường tuỳ chỉnh…) → CHẶN. Bảng con của 2 loại tự
--      sinh (trừ phiên bản brief) có dòng → cũng CHẶN.
--   3. Bị chặn → KHÔNG xoá dòng nào, phát hành vẫn chạy tiếp (PO chốt Q1); ghi NOTICE vào log phát hành + 1 dòng audit_log
--      "ogs409.customer.delete.skipped" kèm danh sách bảng đang gắn.
--   4. Không bị chặn → xoá lịch sử + brief trống rồi xoá khách, ghi audit_log "crm.customer.delete" (như xoá khách trên giao diện OGS-322).
-- Phát hành tự chạy file này 1 lần (sau db push, trong 1 transaction). Chạy lại an toàn: lần 2 không thấy khách → không làm gì.
-- Không BEGIN / COMMIT.

DO $ogs409$
DECLARE
  v_id    constant text := 's105k7giumnohmn3c8530wf4';
  v_cust  record;
  v_fk    record;
  v_n     bigint;
  v_block text[] := '{}';
  v_auto  text[] := '{}';
  v_brief_empty boolean;
BEGIN
  SELECT c."id", c."name", c."code", c."spaceId" INTO v_cust
    FROM "crm_customer" c
   WHERE c."id" = 's105k7giumnohmn3c8530wf4' AND btrim(c."name") = 'Abc' AND c."code" = 'CUS001'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE NOTICE 'OGS-409: không có khách Abc (CUS001, id %) — đã xoá hoặc không khớp tên / mã, bỏ qua', v_id;
    RETURN;
  END IF;

  -- Brief trống = bản hiện tại và mọi phiên bản đều không có chữ (bỏ thẻ HTML, &nbsp;, khoảng trắng).
  SELECT NOT EXISTS (
           SELECT 1 FROM "crm_customer_brief" b
            WHERE b."customerId" = v_id
              AND regexp_replace(regexp_replace(coalesce(b."content", ''), '<[^>]*>', '', 'g'), '(&nbsp;|&#160;|\s|' || chr(160) || ')+', '', 'g') <> '')
     AND NOT EXISTS (
           SELECT 1 FROM "crm_customer_brief_version" bv
             JOIN "crm_customer_brief" b ON b."id" = bv."briefId"
            WHERE b."customerId" = v_id
              AND regexp_replace(regexp_replace(coalesce(bv."content", ''), '<[^>]*>', '', 'g'), '(&nbsp;|&#160;|\s|' || chr(160) || ')+', '', 'g') <> '')
    INTO v_brief_empty;

  -- Mọi khoá ngoại trỏ tới crm_customer.
  FOR v_fk IN
    SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col, array_length(con.conkey, 1) AS ncols
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
     WHERE con.contype = 'f' AND con.confrelid = '"crm_customer"'::regclass
     ORDER BY rel.relname, att.attname
  LOOP
    EXECUTE format('SELECT count(*) FROM %s WHERE %I = $1', v_fk.tbl, v_fk.col) INTO v_n USING v_id;
    CONTINUE WHEN v_n = 0;
    IF v_fk.ncols = 1 AND v_fk.relname = 'crm_customer_change_log' THEN
      v_auto := v_auto || format('%s.%s: %s', v_fk.relname, v_fk.col, v_n);
    ELSIF v_fk.ncols = 1 AND v_fk.relname = 'crm_customer_brief' AND v_brief_empty THEN
      v_auto := v_auto || format('%s.%s: %s', v_fk.relname, v_fk.col, v_n);
    ELSE
      v_block := v_block || format('%s.%s: %s', v_fk.relname, v_fk.col, v_n);
    END IF;
  END LOOP;

  -- Bảng con của dữ liệu tự sinh (sẽ bị xoá dây chuyền) — trừ phiên bản brief (đã kiểm trống ở trên).
  FOR v_fk IN
    SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col,
           con.confrelid::regclass AS parent, prel.relname::text AS parent_name, patt.attname::text AS parent_col,
           array_length(con.conkey, 1) AS ncols
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
      JOIN pg_class prel ON prel.oid = con.confrelid
      JOIN pg_attribute patt ON patt.attrelid = con.confrelid AND patt.attnum = con.confkey[1]
     WHERE con.contype = 'f'
       AND con.confrelid IN ('"crm_customer_change_log"'::regclass, '"crm_customer_brief"'::regclass, '"crm_customer_brief_version"'::regclass)
       AND NOT (rel.relname = 'crm_customer_brief_version' AND prel.relname = 'crm_customer_brief')
     ORDER BY rel.relname, att.attname
  LOOP
    IF v_fk.parent_name = 'crm_customer_brief_version' THEN
      EXECUTE format('SELECT count(*) FROM %s t WHERE t.%I IN (SELECT bv.%I FROM "crm_customer_brief_version" bv JOIN "crm_customer_brief" b ON b."id" = bv."briefId" WHERE b."customerId" = $1)',
                     v_fk.tbl, v_fk.col, v_fk.parent_col) INTO v_n USING v_id;
    ELSE
      EXECUTE format('SELECT count(*) FROM %s t WHERE t.%I IN (SELECT p.%I FROM %s p WHERE p."customerId" = $1)',
                     v_fk.tbl, v_fk.col, v_fk.parent_col, v_fk.parent) INTO v_n USING v_id;
    END IF;
    IF v_n > 0 THEN
      v_block := v_block || format('%s.%s → %s: %s', v_fk.relname, v_fk.col, v_fk.parent_name, v_n);
    END IF;
  END LOOP;

  IF array_length(v_block, 1) > 0 THEN
    RAISE NOTICE 'OGS-409: KHÔNG xoá khách Abc (CUS001, id %) — đang gắn dữ liệu thật: %', v_id, array_to_string(v_block, '; ');
    INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before")
    SELECT 'ogs409' || substr(md5(random()::text || clock_timestamp()::text), 1, 20), NULL, 'ogs409.customer.delete.skipped', 'crm_customer', v_id,
           jsonb_build_object('ticket', 'OGS-409', 'name', v_cust."name", 'code', v_cust."code", 'spaceId', v_cust."spaceId",
                              'blocking', to_jsonb(v_block), 'auto', to_jsonb(v_auto))
     WHERE NOT EXISTS (SELECT 1 FROM "audit_log" a WHERE a."action" = 'ogs409.customer.delete.skipped' AND a."entity_id" = v_id);
    RETURN;
  END IF;

  DELETE FROM "crm_customer_change_log" WHERE "customerId" = v_id;
  DELETE FROM "crm_customer_brief" WHERE "customerId" = v_id;
  DELETE FROM "crm_customer" c
   WHERE c."id" = 's105k7giumnohmn3c8530wf4' AND btrim(c."name") = 'Abc' AND c."code" = 'CUS001';
  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before")
  VALUES ('ogs409' || substr(md5(random()::text || clock_timestamp()::text), 1, 20), NULL, 'crm.customer.delete', 'crm_customer', v_id,
          jsonb_build_object('ticket', 'OGS-409', 'name', v_cust."name", 'code', v_cust."code", 'spaceId', v_cust."spaceId",
                             'auto', to_jsonb(v_auto)));
  RAISE NOTICE 'OGS-409: đã xoá khách Abc (CUS001, id %) cùng dữ liệu tự sinh: %', v_id, coalesce(nullif(array_to_string(v_auto, '; '), ''), 'không có');
END
$ogs409$;
