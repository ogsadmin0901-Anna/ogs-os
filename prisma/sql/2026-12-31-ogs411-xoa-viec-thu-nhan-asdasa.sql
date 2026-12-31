-- Ogs OS — OGS-411 (tiếp OGS-410): xoá việc thử gắn nhãn «asdasa», rồi xoá nhãn «asdasa» và khách nhập thử "Abc" (CUS001, space FIN cũ), để
-- Nhập Excel hoá đơn không còn báo "Customer_ID CUS001 trùng nhiều khách trong Ogs OS". File OGS-410 bỏ qua vì nhãn còn 1 việc gắn (đúng
-- thiết kế, không sửa file đó). Anna 31/12/2026 10:00 chốt: "Xoá luôn việc đó".
-- Khách thật cùng mã CUS001 (Couple TX, space Clients), việc / nhãn khác KHÔNG bị đụng: chỉ chọn theo id cố định, không bao giờ theo mã.
-- XOÁ DÒNG CŨ (Anna duyệt bản xem trước trước khi gộp: npm run data:v63 -- preview --only OGS-411 — mục src/lib/import/data-fix-ogs411.ts).
--
-- Chốt chặn (kiểm HẾT rồi mới xoá; 1 chốt không qua → không xoá dòng nào):
--   1. Khách thoả CẢ BA: id = s105k7giumnohmn3c8530wf4, tên "Abc", mã CUS001; nhãn thoả CẢ BA: id = huqdtg5b39zqcdvg9tkeq923, tên "asdasa",
--      thuộc khách đó. Không thấy (đã xoá / không khớp) → bỏ qua. Khách còn nhãn khác → CHẶN (không đụng nhãn khác).
--   2. Việc gắn nhãn (tính cả việc đã xoá mềm): có từ 2 việc → CHẶN; 1 việc mà không gắn khách Abc qua crm_customer_work_item, hoặc còn gắn
--      khách khác → CHẶN. Không còn việc nào → chỉ còn chốt 4 (như OGS-410).
--   3. Việc: dò MỌI khoá ngoại trỏ tới work_item (pg_constraint). Được xoá cùng (tự sinh): lịch sử hoạt động / đổi trường (task_activity),
--      lịch sử sprint (work_item_sprint), thứ tự cá nhân (user_work_item_order), thông báo (notification), dòng gắn khách–việc
--      (crm_customer_work_item). Người theo dõi: hệ thống không có bảng riêng, tạo việc không tự thêm dòng nào. Bảng khác có dòng (bình luận,
--      file, việc con, giờ công, nhãn việc, ý tưởng, mốc thu tiền, báo giá, phụ lục, nhắc việc, SLA…) → CHẶN; bảng con của dòng tự sinh có
--      dòng → CHẶN.
--   4. Nhãn + khách: đúng chốt của OGS-410 — dò MỌI khoá ngoại trỏ tới crm_customer và customer_brand; được xoá cùng: lịch sử đổi thông tin
--      khách, brief trống. Không tính các dòng của chính việc ở bước 3 (work_item.id, crm_customer_work_item."workItemId") vì xoá cùng việc.
--   5. Bị chặn → KHÔNG xoá dòng nào, phát hành vẫn chạy tiếp; NOTICE vào log phát hành + 1 dòng audit_log "ogs411.work_item.delete.skipped"
--      (không ghi trùng) kèm mã + tiêu đề từng việc và chỗ đang chặn.
--   6. Qua hết → xoá việc + dòng tự sinh (audit "work_item.purge"), xoá nhãn (audit "crm.brand.delete"), xoá lịch sử + brief trống rồi xoá
--      khách (audit "crm.customer.delete").
-- Phát hành tự chạy file này 1 lần (sau db push, trong 1 transaction). Chạy lại an toàn: lần 2 không thấy khách / nhãn → không làm gì.
-- Không BEGIN / COMMIT.

DO $ogs411$
DECLARE
  v_cid   constant text := 's105k7giumnohmn3c8530wf4';
  v_bid   constant text := 'huqdtg5b39zqcdvg9tkeq923';
  v_cust  record;
  v_brand record;
  v_item  record;
  v_fk    record;
  v_n     bigint;
  v_wid   text;
  v_wlabel text;
  v_block text[] := '{}';
  v_auto  text[] := '{}';
  v_items jsonb;
  v_item_text text;
  v_item_count int;
  v_brief_empty boolean;
BEGIN
  SELECT c."id", c."name", c."code", c."spaceId" INTO v_cust
    FROM "crm_customer" c
   WHERE c."id" = 's105k7giumnohmn3c8530wf4' AND btrim(c."name") = 'Abc' AND c."code" = 'CUS001'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE NOTICE 'OGS-411: không có khách Abc (CUS001, id %) — đã xoá hoặc không khớp tên / mã, bỏ qua', v_cid;
    RETURN;
  END IF;

  SELECT b."id", b."name", b."archived_at" INTO v_brand
    FROM "customer_brand" b
   WHERE b."id" = 'huqdtg5b39zqcdvg9tkeq923' AND btrim(b."name") = 'asdasa' AND b."customer_id" = 's105k7giumnohmn3c8530wf4'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE NOTICE 'OGS-411: không có nhãn asdasa (id %) của khách Abc — đã xoá hoặc không khớp, bỏ qua', v_bid;
    RETURN;
  END IF;

  -- Khách còn nhãn khác (kể cả nhãn đã ẩn) → chặn: việc này chỉ xoá nhãn asdasa.
  FOR v_fk IN
    SELECT b."id", b."name" FROM "customer_brand" b WHERE b."customer_id" = v_cid AND b."id" <> v_bid ORDER BY b."created_at", b."id"
  LOOP
    v_block := v_block || format('khách Abc còn nhãn khác «%s» (%s)', v_fk."name", v_fk."id");
  END LOOP;

  -- Mọi việc gắn nhãn, kể cả việc đã xoá mềm. Khoá dòng để không ai gắn thêm dữ liệu trong lúc kiểm.
  PERFORM 1 FROM "work_item" w WHERE w."brand_id" = v_bid FOR UPDATE;
  SELECT count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object('id', x."id", 'code', x."code", 'title', x."title", 'deleted', x."deleted_at" IS NOT NULL,
                                               'linkedAbc', x."linked", 'otherCustomers', x."others") ORDER BY x."code", x."id"), '[]'::jsonb),
         coalesce(string_agg(x."code" || ' «' || x."title" || '»' || CASE WHEN x."deleted_at" IS NOT NULL THEN ' (đã xoá mềm)' ELSE '' END, ', ' ORDER BY x."code", x."id"), '')
    INTO v_item_count, v_items, v_item_text
    FROM (
      SELECT w."id", coalesce(w."task_code", s."key" || '-' || w."taskNumber", w."id") AS "code", w."title", w."deleted_at",
             EXISTS (SELECT 1 FROM "crm_customer_work_item" l WHERE l."workItemId" = w."id" AND l."customerId" = v_cid) AS "linked",
             (SELECT string_agg(DISTINCT o."cid", ', ') FROM (
                SELECT l."customerId" AS "cid" FROM "crm_customer_work_item" l WHERE l."workItemId" = w."id" AND l."customerId" <> v_cid
                UNION SELECT w."customerId" WHERE w."customerId" IS NOT NULL AND w."customerId" <> v_cid) o) AS "others"
        FROM "work_item" w
        LEFT JOIN "space" s ON s."id" = w."spaceId"
       WHERE w."brand_id" = v_bid
    ) x;

  IF v_item_count > 1 THEN
    v_block := v_block || format('có %s việc gắn nhãn asdasa (chỉ được 1): %s', v_item_count, v_item_text);
  ELSIF v_item_count = 1 THEN
    SELECT (e->>'id') AS "id", (e->>'code') AS "code", (e->>'title') AS "title", (e->>'linkedAbc')::boolean AS "linked", (e->>'otherCustomers') AS "others"
      INTO v_item FROM jsonb_array_elements(v_items) e;
    v_wlabel := format('việc %s «%s»', v_item."code", v_item."title");
    IF NOT v_item."linked" THEN
      v_block := v_block || format('%s không gắn khách Abc', v_wlabel);
    END IF;
    IF v_item."others" IS NOT NULL THEN
      v_block := v_block || format('%s còn gắn khách khác (%s)', v_wlabel, v_item."others");
    END IF;
    v_wid := v_item."id";
  END IF;

  IF v_wid IS NOT NULL THEN
    -- Mọi khoá ngoại trỏ tới work_item: dòng tự sinh xoá cùng, bảng khác có dòng → chặn.
    FOR v_fk IN
      SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col, array_length(con.conkey, 1) AS ncols
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
       WHERE con.contype = 'f' AND con.confrelid = '"work_item"'::regclass
       ORDER BY rel.relname, att.attname
    LOOP
      EXECUTE format('SELECT count(*) FROM %s WHERE %I = $1', v_fk.tbl, v_fk.col) INTO v_n USING v_wid;
      CONTINUE WHEN v_n = 0;
      IF v_fk.ncols = 1 AND (v_fk.relname, v_fk.col) IN (('task_activity', 'workItemId'), ('work_item_sprint', 'workItemId'), ('user_work_item_order', 'work_item_id'), ('notification', 'work_item_id'), ('crm_customer_work_item', 'workItemId')) THEN
        v_auto := v_auto || format('%s.%s: %s', v_fk.relname, v_fk.col, v_n);
      ELSE
        v_block := v_block || format('%s ← %s.%s: %s', v_wlabel, v_fk.relname, v_fk.col, v_n);
      END IF;
    END LOOP;

    -- Bảng con của dòng tự sinh (vd nhắc việc trỏ tới thông báo của việc) có dòng → chặn.
    FOR v_fk IN
      SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col,
             con.confrelid::regclass AS parent, prel.relname::text AS parent_name, patt.attname::text AS parent_col, pw.attname::text AS parent_wcol
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
        JOIN pg_class prel ON prel.oid = con.confrelid
        JOIN pg_attribute patt ON patt.attrelid = con.confrelid AND patt.attnum = con.confkey[1]
        JOIN pg_constraint pcon ON pcon.contype = 'f' AND pcon.conrelid = con.confrelid AND pcon.confrelid = '"work_item"'::regclass
        JOIN pg_attribute pw ON pw.attrelid = pcon.conrelid AND pw.attnum = pcon.conkey[1]
       WHERE con.contype = 'f'
         AND (prel.relname::text, pw.attname::text) IN (('task_activity', 'workItemId'), ('work_item_sprint', 'workItemId'), ('user_work_item_order', 'work_item_id'), ('notification', 'work_item_id'), ('crm_customer_work_item', 'workItemId'))
       ORDER BY rel.relname, att.attname
    LOOP
      EXECUTE format('SELECT count(*) FROM %s t WHERE t.%I IN (SELECT p.%I FROM %s p WHERE p.%I = $1)',
                     v_fk.tbl, v_fk.col, v_fk.parent_col, v_fk.parent, v_fk.parent_wcol) INTO v_n USING v_wid;
      IF v_n > 0 THEN
        v_block := v_block || format('%s ← %s.%s → %s: %s', v_wlabel, v_fk.relname, v_fk.col, v_fk.parent_name, v_n);
      END IF;
    END LOOP;
  END IF;

  -- Khách (như OGS-410). Dòng của chính việc ở trên (xoá cùng việc) không tính.
  SELECT NOT EXISTS (
           SELECT 1 FROM "crm_customer_brief" b
            WHERE b."customerId" = v_cid
              AND regexp_replace(regexp_replace(coalesce(b."content", ''), '<[^>]*>', '', 'g'), '(&nbsp;|&#160;|\s|' || chr(160) || ')+', '', 'g') <> '')
     AND NOT EXISTS (
           SELECT 1 FROM "crm_customer_brief_version" bv
             JOIN "crm_customer_brief" b ON b."id" = bv."briefId"
            WHERE b."customerId" = v_cid
              AND regexp_replace(regexp_replace(coalesce(bv."content", ''), '<[^>]*>', '', 'g'), '(&nbsp;|&#160;|\s|' || chr(160) || ')+', '', 'g') <> '')
    INTO v_brief_empty;

  FOR v_fk IN
    SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col, array_length(con.conkey, 1) AS ncols,
           CASE rel.relname WHEN 'work_item' THEN 'id' WHEN 'crm_customer_work_item' THEN 'workItemId' END AS gone_col
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
     WHERE con.contype = 'f' AND con.confrelid = '"crm_customer"'::regclass
     ORDER BY rel.relname, att.attname
  LOOP
    EXECUTE format('SELECT count(*) FROM %s t WHERE t.%I = $1', v_fk.tbl, v_fk.col)
            || CASE WHEN v_fk.gone_col IS NOT NULL THEN format(' AND t.%I IS DISTINCT FROM $2', v_fk.gone_col) ELSE '' END
       INTO v_n USING v_cid, v_wid;
    CONTINUE WHEN v_n = 0;
    IF v_fk.ncols = 1 AND v_fk.relname = 'crm_customer_change_log' THEN
      v_auto := v_auto || format('%s.%s: %s', v_fk.relname, v_fk.col, v_n);
    ELSIF v_fk.ncols = 1 AND v_fk.relname = 'crm_customer_brief' AND v_brief_empty THEN
      v_auto := v_auto || format('%s.%s: %s', v_fk.relname, v_fk.col, v_n);
    ELSIF v_fk.ncols = 1 AND v_fk.relname = 'customer_brand' AND v_fk.col = 'customer_id' THEN
      CONTINUE; -- nhãn: asdasa kiểm riêng ở dưới, nhãn khác đã chặn ở trên
    ELSE
      v_block := v_block || format('khách Abc ← %s.%s: %s', v_fk.relname, v_fk.col, v_n);
    END IF;
  END LOOP;

  -- Bảng con của lịch sử / brief khách (sẽ bị xoá dây chuyền) — trừ phiên bản brief (đã kiểm trống ở trên).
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
                     v_fk.tbl, v_fk.col, v_fk.parent_col) INTO v_n USING v_cid;
    ELSE
      EXECUTE format('SELECT count(*) FROM %s t WHERE t.%I IN (SELECT p.%I FROM %s p WHERE p."customerId" = $1)',
                     v_fk.tbl, v_fk.col, v_fk.parent_col, v_fk.parent) INTO v_n USING v_cid;
    END IF;
    IF v_n > 0 THEN
      v_block := v_block || format('khách Abc ← %s.%s → %s: %s', v_fk.relname, v_fk.col, v_fk.parent_name, v_n);
    END IF;
  END LOOP;

  -- Nhãn asdasa: mọi khoá ngoại trỏ tới customer_brand (như OGS-410). Chính việc ở trên (xoá cùng) không tính.
  FOR v_fk IN
    SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col, patt.attname::text AS parent_col,
           CASE rel.relname WHEN 'work_item' THEN 'id' WHEN 'crm_customer_work_item' THEN 'workItemId' END AS gone_col
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
      JOIN pg_attribute patt ON patt.attrelid = con.confrelid AND patt.attnum = con.confkey[1]
     WHERE con.contype = 'f' AND con.confrelid = '"customer_brand"'::regclass
     ORDER BY rel.relname, att.attname
  LOOP
    EXECUTE format('SELECT count(*) FROM %s t WHERE t.%I = (SELECT p.%I FROM "customer_brand" p WHERE p."id" = $1)', v_fk.tbl, v_fk.col, v_fk.parent_col)
            || CASE WHEN v_fk.gone_col IS NOT NULL THEN format(' AND t.%I IS DISTINCT FROM $2', v_fk.gone_col) ELSE '' END
       INTO v_n USING v_bid, v_wid;
    IF v_n > 0 THEN
      v_block := v_block || format('nhãn «%s» (%s) ← %s.%s: %s', v_brand."name", v_bid, v_fk.relname, v_fk.col, v_n);
    END IF;
  END LOOP;

  IF array_length(v_block, 1) > 0 THEN
    RAISE NOTICE 'OGS-411: KHÔNG xoá việc [%], nhãn asdasa (id %), khách Abc (CUS001, id %) — %',
                 coalesce(nullif(v_item_text, ''), 'không có việc nào'), v_bid, v_cid, array_to_string(v_block, '; ');
    INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before")
    SELECT 'ogs411' || substr(md5(random()::text || clock_timestamp()::text), 1, 20), NULL, 'ogs411.work_item.delete.skipped', 'customer_brand', v_bid,
           jsonb_build_object('ticket', 'OGS-411', 'brand', jsonb_build_object('id', v_bid, 'name', v_brand."name"),
                              'customer', jsonb_build_object('id', v_cust."id", 'name', v_cust."name", 'code', v_cust."code"),
                              'workItems', v_items, 'blocking', to_jsonb(v_block), 'auto', to_jsonb(v_auto))
     WHERE NOT EXISTS (SELECT 1 FROM "audit_log" a WHERE a."action" = 'ogs411.work_item.delete.skipped' AND a."entity_id" = v_bid);
    RETURN;
  END IF;

  -- Qua hết chốt → xoá việc + dòng tự sinh.
  IF v_wid IS NOT NULL THEN
    INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before")
    SELECT 'ogs411' || substr(md5(random()::text || clock_timestamp()::text || w."id"), 1, 20), NULL, 'work_item.purge', 'work_item', w."id",
           jsonb_build_object('ticket', 'OGS-411', 'code', v_item."code", 'title', w."title", 'spaceId', w."spaceId", 'deletedAt', w."deleted_at",
                              'brand', jsonb_build_object('id', v_bid, 'name', v_brand."name"), 'auto', to_jsonb(v_auto))
      FROM "work_item" w
     WHERE w."id" = v_wid AND w."brand_id" = v_bid;
    DELETE FROM "task_activity" WHERE "workItemId" = v_wid;
    DELETE FROM "work_item_sprint" WHERE "workItemId" = v_wid;
    DELETE FROM "user_work_item_order" WHERE "work_item_id" = v_wid;
    DELETE FROM "notification" WHERE "work_item_id" = v_wid;
    DELETE FROM "crm_customer_work_item" WHERE "workItemId" = v_wid;
    DELETE FROM "work_item" w WHERE w."id" = v_wid AND w."brand_id" = v_bid;
  END IF;

  -- Xoá nhãn asdasa (không còn dòng nào trỏ tới), ghi audit như xoá nhãn trên giao diện.
  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before")
  VALUES ('ogs411' || substr(md5(random()::text || clock_timestamp()::text || v_bid), 1, 20), NULL, 'crm.brand.delete', 'customer_brand', v_bid,
          jsonb_build_object('ticket', 'OGS-411', 'name', v_brand."name", 'archived', v_brand."archived_at" IS NOT NULL,
                             'customer', jsonb_build_object('id', v_cust."id", 'name', v_cust."name", 'code', v_cust."code")));
  DELETE FROM "customer_brand" WHERE "id" = v_bid AND "customer_id" = v_cid;

  -- Xoá lịch sử + brief trống rồi xoá khách.
  DELETE FROM "crm_customer_change_log" WHERE "customerId" = v_cid;
  DELETE FROM "crm_customer_brief" WHERE "customerId" = v_cid;
  DELETE FROM "crm_customer" c
   WHERE c."id" = 's105k7giumnohmn3c8530wf4' AND btrim(c."name") = 'Abc' AND c."code" = 'CUS001';
  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before")
  VALUES ('ogs411' || substr(md5(random()::text || clock_timestamp()::text), 1, 20), NULL, 'crm.customer.delete', 'crm_customer', v_cid,
          jsonb_build_object('ticket', 'OGS-411', 'name', v_cust."name", 'code', v_cust."code", 'spaceId', v_cust."spaceId",
                             'brandNames', jsonb_build_array(v_brand."name"), 'workItems', v_items, 'auto', to_jsonb(v_auto)));
  RAISE NOTICE 'OGS-411: đã xoá việc [%], nhãn asdasa (id %), khách Abc (CUS001, id %) và dữ liệu tự sinh: %',
               coalesce(nullif(v_item_text, ''), 'không có việc nào'), v_bid, v_cid, coalesce(nullif(array_to_string(v_auto, '; '), ''), 'không có');
END
$ogs411$;
