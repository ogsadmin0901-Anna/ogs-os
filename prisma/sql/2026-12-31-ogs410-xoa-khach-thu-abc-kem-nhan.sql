-- Ogs OS — OGS-410 (tiếp OGS-409): xoá các nhãn hàng của khách nhập thử "Abc" (CUS001, space FIN cũ) rồi xoá khách, để Nhập Excel hoá đơn
-- không còn báo "Customer_ID CUS001 trùng nhiều khách trong Ogs OS". File OGS-409 bỏ qua khách vì đang có nhãn (đúng thiết kế, không sửa).
-- Khách thật cùng mã CUS001 (Couple TX, space Clients) và nhãn của khách khác KHÔNG bị đụng: chỉ xoá theo id, không bao giờ theo mã.
-- XOÁ DÒNG CŨ (Anna duyệt bản xem trước trước khi gộp: npm run data:v63 -- preview --only OGS-410 — mục src/lib/import/data-fix-ogs410.ts).
--
-- Chốt chặn:
--   1. Chỉ đụng khách thoả CẢ BA: id = s105k7giumnohmn3c8530wf4, tên "Abc", mã CUS001. Không thấy (đã xoá / không khớp) → bỏ qua.
--   2. Khách: như OGS-409 — dò MỌI khoá ngoại trỏ tới crm_customer (pg_constraint). Được xoá cùng: lịch sử đổi thông tin
--      (crm_customer_change_log), brief trống (crm_customer_brief), và nhãn của khách (customer_brand — kiểm riêng ở bước 3). Bảng khác có dòng
--      → CHẶN; bảng con của lịch sử / brief (trừ phiên bản brief) có dòng → CHẶN.
--   3. Nhãn: lấy MỌI nhãn của khách (kể cả nhãn đã ẩn) và dò MỌI khoá ngoại trỏ tới customer_brand (việc, cuộc họp, dự án, báo giá, phụ lục,
--      kế hoạch ngân sách, brief nhãn, vận hành sàn, mục tiêu / số thực tế GMV…). Tạo nhãn không tự sinh dòng con, nên chỉ cần 1 nhãn có 1
--      dòng trỏ tới là CHẶN cả việc (PO chốt Q2: không xoá nhãn nào, không xoá khách).
--   4. Bị chặn → KHÔNG xoá dòng nào, phát hành vẫn chạy tiếp; ghi NOTICE vào log phát hành + 1 dòng audit_log
--      "ogs410.customer.delete.skipped" (không ghi trùng) kèm nhãn / bảng đang chặn.
--   5. Không bị chặn → xoá các nhãn (audit "crm.brand.delete" mỗi nhãn, như xoá nhãn trên giao diện OGS-322), xoá lịch sử + brief trống rồi xoá
--      khách, ghi audit_log "crm.customer.delete" kèm tên nhãn đã xoá.
-- Phát hành tự chạy file này 1 lần (sau db push, trong 1 transaction). Chạy lại an toàn: lần 2 không thấy khách → không làm gì.
-- Không BEGIN / COMMIT.

DO $ogs410$
DECLARE
  v_id    constant text := 's105k7giumnohmn3c8530wf4';
  v_cust  record;
  v_fk    record;
  v_b     record;
  v_n     bigint;
  v_block text[] := '{}';
  v_auto  text[] := '{}';
  v_brand_ids   text[];
  v_brand_names text[];
  v_brands      jsonb;
  v_brief_empty boolean;
BEGIN
  SELECT c."id", c."name", c."code", c."spaceId" INTO v_cust
    FROM "crm_customer" c
   WHERE c."id" = 's105k7giumnohmn3c8530wf4' AND btrim(c."name") = 'Abc' AND c."code" = 'CUS001'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE NOTICE 'OGS-410: không có khách Abc (CUS001, id %) — đã xoá hoặc không khớp tên / mã, bỏ qua', v_id;
    RETURN;
  END IF;

  -- Mọi nhãn của khách, kể cả nhãn đã ẩn (archived_at). Khoá dòng để không ai gắn thêm dữ liệu trong lúc kiểm.
  PERFORM 1 FROM "customer_brand" b WHERE b."customer_id" = v_id FOR UPDATE;
  SELECT coalesce(array_agg(b."id" ORDER BY b."created_at", b."id"), '{}'),
         coalesce(array_agg(b."name" ORDER BY b."created_at", b."id"), '{}'),
         coalesce(jsonb_agg(jsonb_build_object('id', b."id", 'name', b."name", 'archived', b."archived_at" IS NOT NULL) ORDER BY b."created_at", b."id"), '[]'::jsonb)
    INTO v_brand_ids, v_brand_names, v_brands
    FROM "customer_brand" b
   WHERE b."customer_id" = v_id;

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
    ELSIF v_fk.ncols = 1 AND v_fk.relname = 'customer_brand' AND v_fk.col = 'customer_id' THEN
      CONTINUE; -- nhãn: kiểm riêng từng nhãn ở dưới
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

  -- Nhãn: mọi khoá ngoại trỏ tới customer_brand, đếm theo TỪNG nhãn của khách. Có 1 dòng là chặn.
  FOR v_fk IN
    SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col, patt.attname::text AS parent_col
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
      JOIN pg_attribute patt ON patt.attrelid = con.confrelid AND patt.attnum = con.confkey[1]
     WHERE con.contype = 'f' AND con.confrelid = '"customer_brand"'::regclass
     ORDER BY rel.relname, att.attname
  LOOP
    FOR v_b IN SELECT b."id", b."name" FROM "customer_brand" b WHERE b."customer_id" = v_id ORDER BY b."created_at", b."id" LOOP
      EXECUTE format('SELECT count(*) FROM %s t WHERE t.%I = (SELECT p.%I FROM "customer_brand" p WHERE p."id" = $1)', v_fk.tbl, v_fk.col, v_fk.parent_col)
         INTO v_n USING v_b."id";
      IF v_n > 0 THEN
        v_block := v_block || format('nhãn «%s» (%s) ← %s.%s: %s', v_b."name", v_b."id", v_fk.relname, v_fk.col, v_n);
      END IF;
    END LOOP;
  END LOOP;

  IF array_length(v_block, 1) > 0 THEN
    RAISE NOTICE 'OGS-410: KHÔNG xoá khách Abc (CUS001, id %) và nhãn [%] — đang gắn dữ liệu thật: %',
                 v_id, array_to_string(v_brand_names, ', '), array_to_string(v_block, '; ');
    INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before")
    SELECT 'ogs410' || substr(md5(random()::text || clock_timestamp()::text), 1, 20), NULL, 'ogs410.customer.delete.skipped', 'crm_customer', v_id,
           jsonb_build_object('ticket', 'OGS-410', 'name', v_cust."name", 'code', v_cust."code", 'spaceId', v_cust."spaceId",
                              'brands', v_brands, 'blocking', to_jsonb(v_block), 'auto', to_jsonb(v_auto))
     WHERE NOT EXISTS (SELECT 1 FROM "audit_log" a WHERE a."action" = 'ogs410.customer.delete.skipped' AND a."entity_id" = v_id);
    RETURN;
  END IF;

  -- Không bảng nào trỏ tới nhãn → xoá nhãn (không có dòng con nào bị xoá dây chuyền), ghi audit mỗi nhãn như xoá nhãn trên giao diện.
  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before")
  SELECT 'ogs410' || substr(md5(random()::text || clock_timestamp()::text || b."id"), 1, 20), NULL, 'crm.brand.delete', 'customer_brand', b."id",
         jsonb_build_object('ticket', 'OGS-410', 'name', b."name", 'archived', b."archived_at" IS NOT NULL,
                            'customer', jsonb_build_object('id', v_cust."id", 'name', v_cust."name", 'code', v_cust."code"))
    FROM "customer_brand" b
   WHERE b."customer_id" = v_id AND b."id" = ANY (v_brand_ids);
  DELETE FROM "customer_brand" WHERE "customer_id" = v_id AND "id" = ANY (v_brand_ids);
  DELETE FROM "crm_customer_change_log" WHERE "customerId" = v_id;
  DELETE FROM "crm_customer_brief" WHERE "customerId" = v_id;
  DELETE FROM "crm_customer" c
   WHERE c."id" = 's105k7giumnohmn3c8530wf4' AND btrim(c."name") = 'Abc' AND c."code" = 'CUS001';
  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before")
  VALUES ('ogs410' || substr(md5(random()::text || clock_timestamp()::text), 1, 20), NULL, 'crm.customer.delete', 'crm_customer', v_id,
          jsonb_build_object('ticket', 'OGS-410', 'name', v_cust."name", 'code', v_cust."code", 'spaceId', v_cust."spaceId",
                             'brands', v_brands, 'brandNames', to_jsonb(v_brand_names), 'auto', to_jsonb(v_auto)));
  RAISE NOTICE 'OGS-410: đã xoá khách Abc (CUS001, id %) cùng nhãn [%] và dữ liệu tự sinh: %', v_id,
               coalesce(nullif(array_to_string(v_brand_names, ', '), ''), 'không có'), coalesce(nullif(array_to_string(v_auto, '; '), ''), 'không có');
END
$ogs410$;
