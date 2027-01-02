-- Ogs OS — OGS-444 BẢN XOÁ: xoá hẳn khách nhập thử "Abc" (space FIN cũ, id s105k7giumnohmn3c8530wf4) cùng nhãn (hiện tên "asdasa") và dữ
-- liệu phụ. Đường DỰ PHÒNG: đường chính là CEO bấm ⋯ Xoá ở Tổng quan CEO > Danh mục khách hàng.
-- CHẠY TAY (người có quyền vào DB trên máy chủ) SAU KHI Anna duyệt kết quả bản chạy thử 2027-01-02-ogs444-0-abc-chay-thu.sql. Phát hành KHÔNG
-- tự chạy file trong prisma/sql/manual/. Agent không chạy trên DB thật.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -f prisma/sql/manual/2027-01-02-ogs444-1-abc-xoa.sql > /tmp/ogs444-xoa.txt 2>&1
--
-- Kết quả: NOTICE in lại đúng danh sách như bản chạy thử (đếm lại ngay lúc xoá), rồi "ĐÃ XOÁ" hoặc "BỊ CHẶN — KHÔNG xoá gì". Lỗi giữa chừng
-- → psql dừng (ON_ERROR_STOP), transaction không COMMIT, không xoá gì. Chạy lại an toàn: lần 2 không thấy khách → không làm gì.
-- Sau khi xoá: Tổng quan CEO > Danh mục khách hàng còn đúng số khách của Khách hàng Studio. Không quay lui được (xoá hẳn — luật D6).
--
-- Chốt chặn (GIỐNG HỆT luật nút ⋯ Xoá của CEO trên giao diện — src/lib/crm/client-delete-server.ts purgeCustomerAsCeo):
--   1. Chỉ nhận khách thoả CẢ BA: id = s105k7giumnohmn3c8530wf4, tên "Abc", mã CUS001 hoặc TEST-ABC (OGS-439 có thể đã đổi mã). Không bao giờ
--      tìm theo mã: khách thật cùng mã CUS001 (Couple TX, space Clients) KHÔNG bị đụng. Không thấy → không làm gì.
--   2. Nhãn: lấy theo khách sở hữu (kể cả nhãn đã ẩn), không theo tên "asdasa" (OGS-411 từng dừng vì tên nhãn không khớp đúng chữ).
--   3. Dò MỌI khoá ngoại trỏ tới crm_customer và customer_brand (pg_constraint, không liệt kê tay).
--      Xoá kèm: nhãn (+ brief đề xuất, nháp DRAFT của nhãn), brief khách, lịch sử đổi thông tin, working link, bình luận, hoạt động chăm sóc.
--      Đi theo hồ sơ khách như xoá trên giao diện: trường tuỳ chỉnh, Product line; cuộc họp chỉ gỡ khách / gỡ nhãn.
--      Việc mang nhãn của khách: chỉ gỡ nhãn + gỡ khỏi khách, việc vẫn giữ. Việc gắn khách mà KHÔNG mang nhãn của khách → CHẶN.
--      Bảng khác có dòng (hợp đồng, hoá đơn, lần thu, khoản chi, báo giá, phụ lục, dự án, booking, đầu mối, ngân sách, NMV…) → CHẶN.
--      Bảng con của dòng xoá kèm: khoá ngoại CASCADE / SET NULL thì đi theo, loại khác có dòng → CHẶN.
--   4. Bị chặn → KHÔNG xoá dòng nào, in lý do. Qua hết → xoá trong 1 transaction + 1 dòng audit_log "crm.customer.delete"
--      (before.mode = "sql_manual", runBy = tài khoản DB chạy file, tên + mã khách, nhãn, dữ liệu xoá kèm). audit_log cũ không đụng.

BEGIN;

DO $ogs444$
DECLARE
  c_apply constant boolean := true; -- bản chạy thử: false · bản xoá: true (khác nhau DUY NHẤT dòng này)
  v_id    constant text := 's105k7giumnohmn3c8530wf4';
  v_cust  record;
  v_fk    record;
  v_n     bigint;
  v_pcol  text;
  v_label text;
  v_brand_ids   text[] := '{}';
  v_brand_names text[] := '{}';
  v_brands      jsonb := '[]'::jsonb;
  v_purge   text[] := '{}';
  v_unlink  text[] := '{}';
  v_block   text[] := '{}';
  v_del_tbl regclass[] := '{}';
  v_del_col text[] := '{}';
BEGIN
  -- Chỉ nhận đúng khách: id + tên "Abc" + mã CUS001 hoặc TEST-ABC (OGS-439 có thể đã đổi mã). Không bao giờ tìm theo mã.
  SELECT c."id", c."name", c."code", c."spaceId" INTO v_cust
    FROM "crm_customer" c
   WHERE c."id" = 's105k7giumnohmn3c8530wf4' AND btrim(c."name") = 'Abc' AND c."code" IN ('CUS001', 'TEST-ABC');
  IF NOT FOUND THEN
    RAISE NOTICE 'OGS-444: không có khách Abc (id %, mã CUS001 / TEST-ABC) — đã xoá hoặc không khớp tên / mã, không làm gì', v_id;
    RETURN;
  END IF;
  IF c_apply THEN
    -- Khoá dòng khách + nhãn: không ai gắn thêm dữ liệu trong lúc kiểm và xoá.
    PERFORM 1 FROM "crm_customer" c WHERE c."id" = v_id FOR UPDATE;
    PERFORM 1 FROM "customer_brand" b WHERE b."customer_id" = v_id FOR UPDATE;
  END IF;
  v_label := format('Abc (%s, id %s)', v_cust."code", v_id);

  -- Nhãn: theo KHÁCH SỞ HỮU (kể cả nhãn đã ẩn), không theo tên "asdasa".
  SELECT coalesce(array_agg(b."id" ORDER BY b."created_at", b."id"), '{}'),
         coalesce(array_agg(b."name" ORDER BY b."created_at", b."id"), '{}'),
         coalesce(jsonb_agg(jsonb_build_object('id', b."id", 'name', b."name", 'archived', b."archived_at" IS NOT NULL) ORDER BY b."created_at", b."id"), '[]'::jsonb)
    INTO v_brand_ids, v_brand_names, v_brands
    FROM "customer_brand" b
   WHERE b."customer_id" = v_id;

  -- 1. Mọi khoá ngoại trỏ tới crm_customer (dò pg_constraint, không liệt kê tay).
  FOR v_fk IN
    SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col,
           array_length(con.conkey, 1) AS ncols, con.confdeltype AS deltype
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
     WHERE con.contype = 'f' AND con.confrelid = '"crm_customer"'::regclass
     ORDER BY rel.relname, att.attname
  LOOP
    IF v_fk.ncols <> 1 THEN
      v_block := v_block || format('%s.%s: khoá ngoại nhiều cột — không tự xử lý', v_fk.relname, v_fk.col);
      CONTINUE;
    END IF;
    EXECUTE format('SELECT count(*) FROM %s WHERE %I = $1', v_fk.tbl, v_fk.col) INTO v_n USING v_id;
    CONTINUE WHEN v_n = 0;
    IF v_fk.relname = 'customer_brand' THEN
      v_purge := v_purge || format('nhãn (customer_brand): %s', v_n);
    ELSIF v_fk.relname IN ('crm_customer_brief', 'crm_customer_change_log', 'customer_working_link', 'comment', 'crm_customer_activity') THEN
      v_purge := v_purge || format('%s.%s: %s', v_fk.relname, v_fk.col, v_n);
      v_del_tbl := v_del_tbl || v_fk.tbl;
      v_del_col := v_del_col || v_fk.col;
    ELSIF v_fk.relname IN ('work_item', 'crm_customer_work_item') AND v_fk.deltype IN ('c', 'n') THEN
      CONTINUE; -- việc: xét ở mục 3
    ELSIF v_fk.relname IN ('custom_field_value', 'crm_customer_product_line', 'time_block') AND v_fk.deltype IN ('c', 'n') THEN
      v_unlink := v_unlink || format('%s.%s: %s (%s)', v_fk.relname, v_fk.col, v_n, CASE v_fk.deltype WHEN 'c' THEN 'xoá theo hồ sơ khách' ELSE 'gỡ khỏi khách' END);
    ELSE
      v_block := v_block || format('%s.%s: %s', v_fk.relname, v_fk.col, v_n);
    END IF;
  END LOOP;

  -- 2. Mọi khoá ngoại trỏ tới customer_brand, đếm trên mọi nhãn của khách.
  IF array_length(v_brand_ids, 1) > 0 THEN
    FOR v_fk IN
      SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col,
             array_length(con.conkey, 1) AS ncols, con.confdeltype AS deltype, patt.attname::text AS parent_col
        FROM pg_constraint con
        JOIN pg_class rel ON rel.oid = con.conrelid
        JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
        JOIN pg_attribute patt ON patt.attrelid = con.confrelid AND patt.attnum = con.confkey[1]
       WHERE con.contype = 'f' AND con.confrelid = '"customer_brand"'::regclass
       ORDER BY rel.relname, att.attname
    LOOP
      IF v_fk.ncols <> 1 OR v_fk.parent_col <> 'id' THEN
        v_block := v_block || format('nhãn ← %s.%s: khoá ngoại lạ — không tự xử lý', v_fk.relname, v_fk.col);
        CONTINUE;
      END IF;
      EXECUTE format('SELECT count(*) FROM %s WHERE %I = ANY ($1)', v_fk.tbl, v_fk.col) INTO v_n USING v_brand_ids;
      CONTINUE WHEN v_n = 0;
      IF v_fk.relname = 'brand_brief' AND v_fk.deltype = 'c' THEN
        v_purge := v_purge || format('brief đề xuất của nhãn (brand_brief): %s', v_n);
      ELSIF v_fk.relname IN ('work_item', 'time_block') AND v_fk.deltype = 'n' THEN
        v_unlink := v_unlink || format('%s.%s: %s (gỡ nhãn, dòng vẫn giữ)', v_fk.relname, v_fk.col, v_n);
      ELSE
        v_block := v_block || format('nhãn ← %s.%s: %s', v_fk.relname, v_fk.col, v_n);
      END IF;
    END LOOP;
    SELECT count(*) INTO v_n
      FROM "proposal_draft_files" f
      JOIN "proposal_draft_requests" r ON r."id" = f."request_id"
      JOIN "brand_brief" bb ON bb."id" = r."brief_id"
     WHERE bb."brand_id" = ANY (v_brand_ids);
    IF v_n > 0 THEN
      v_purge := v_purge || format('nháp đề xuất DRAFT (proposal_draft_files, xoá theo brief nhãn): %s', v_n);
    END IF;
  END IF;

  -- 3. Việc: gắn khách mà KHÔNG mang nhãn của khách (chưa xoá mềm) → CHẶN. Việc mang nhãn của khách → chỉ gỡ nhãn + gỡ khỏi khách.
  SELECT count(*) INTO v_n
    FROM "work_item" w
   WHERE w."deleted_at" IS NULL
     AND (w."customerId" = v_id OR EXISTS (SELECT 1 FROM "crm_customer_work_item" l WHERE l."workItemId" = w."id" AND l."customerId" = v_id))
     AND (w."brand_id" IS NULL OR NOT (w."brand_id" = ANY (v_brand_ids)));
  IF v_n > 0 THEN
    v_block := v_block || format('việc gắn khách (không mang nhãn của khách): %s', v_n);
  END IF;
  SELECT count(*) INTO v_n
    FROM "work_item" w
   WHERE w."customerId" = v_id OR EXISTS (SELECT 1 FROM "crm_customer_work_item" l WHERE l."workItemId" = w."id" AND l."customerId" = v_id);
  IF v_n > 0 THEN
    v_unlink := v_unlink || format('việc gỡ khỏi khách (kể cả đã xoá mềm, việc vẫn giữ): %s', v_n);
  END IF;

  -- 4. Bảng con của các dòng sẽ xoá kèm: khoá ngoại CASCADE / SET NULL → đi theo; loại khác có dòng → CHẶN.
  FOR v_fk IN
    SELECT con.conrelid::regclass AS tbl, rel.relname::text AS relname, att.attname::text AS col, con.confdeltype AS deltype,
           con.confrelid::regclass AS parent, prel.relname::text AS parent_name, patt.attname::text AS parent_col
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
      JOIN pg_class prel ON prel.oid = con.confrelid
      JOIN pg_attribute patt ON patt.attrelid = con.confrelid AND patt.attnum = con.confkey[1]
     WHERE con.contype = 'f'
       AND con.confrelid IN ('"crm_customer_brief"'::regclass, '"crm_customer_change_log"'::regclass, '"customer_working_link"'::regclass,
                             '"comment"'::regclass, '"crm_customer_activity"'::regclass, '"brand_brief"'::regclass)
     ORDER BY prel.relname, rel.relname, att.attname
  LOOP
    IF v_fk.parent_name = 'brand_brief' THEN
      EXECUTE format('SELECT count(*) FROM %s t WHERE t.%I IN (SELECT p.%I FROM "brand_brief" p WHERE p."brand_id" = ANY ($1))',
                     v_fk.tbl, v_fk.col, v_fk.parent_col) INTO v_n USING v_brand_ids;
    ELSE
      SELECT a.attname::text INTO v_pcol
        FROM pg_constraint pc
        JOIN pg_attribute a ON a.attrelid = pc.conrelid AND a.attnum = pc.conkey[1]
       WHERE pc.contype = 'f' AND pc.conrelid = v_fk.parent AND pc.confrelid = '"crm_customer"'::regclass
       LIMIT 1;
      EXECUTE format('SELECT count(*) FROM %s t WHERE t.%I IN (SELECT p.%I FROM %s p WHERE p.%I = $1)',
                     v_fk.tbl, v_fk.col, v_fk.parent_col, v_fk.parent, v_pcol) INTO v_n USING v_id;
    END IF;
    CONTINUE WHEN v_n = 0;
    IF v_fk.deltype IN ('c', 'n') THEN
      v_purge := v_purge || format('↳ %s.%s → %s: %s (%s)', v_fk.relname, v_fk.col, v_fk.parent_name, v_n, CASE v_fk.deltype WHEN 'c' THEN 'xoá dây chuyền' ELSE 'gỡ liên kết' END);
    ELSE
      v_block := v_block || format('%s.%s → %s: %s (khoá ngoại chặn xoá)', v_fk.relname, v_fk.col, v_fk.parent_name, v_n);
    END IF;
  END LOOP;

  RAISE NOTICE 'OGS-444 %: khách % — nhãn [%]', CASE WHEN c_apply THEN 'BẢN XOÁ' ELSE 'CHẠY THỬ (không đổi dữ liệu)' END, v_label,
               coalesce(nullif(array_to_string(v_brand_names, ', '), ''), 'không có');
  RAISE NOTICE 'OGS-444   sẽ xoá kèm: %', coalesce(nullif(array_to_string(v_purge, '; '), ''), 'không có');
  RAISE NOTICE 'OGS-444   gỡ liên kết / theo hồ sơ khách: %', coalesce(nullif(array_to_string(v_unlink, '; '), ''), 'không có');
  IF array_length(v_block, 1) > 0 THEN
    RAISE NOTICE 'OGS-444   BỊ CHẶN — KHÔNG xoá gì: %', array_to_string(v_block, '; ');
    RETURN;
  END IF;
  IF NOT c_apply THEN
    RAISE NOTICE 'OGS-444   KẾT LUẬN: xoá được. Gửi kết quả này cho Anna duyệt rồi mới chạy bản xoá.';
    RETURN;
  END IF;

  -- Xoá: nhãn (dây chuyền: brief đề xuất → yêu cầu soạn → file DRAFT → điểm chấm; việc / cuộc họp tự gỡ nhãn), các dòng xoá kèm, rồi khách
  -- (dây chuyền: trường tuỳ chỉnh, Product line, dòng gắn việc; việc / cuộc họp tự gỡ khách).
  DELETE FROM "customer_brand" WHERE "customer_id" = v_id;
  FOR i IN 1 .. coalesce(array_length(v_del_tbl, 1), 0) LOOP
    EXECUTE format('DELETE FROM %s WHERE %I = $1', v_del_tbl[i], v_del_col[i]) USING v_id;
  END LOOP;
  DELETE FROM "crm_customer" c
   WHERE c."id" = 's105k7giumnohmn3c8530wf4' AND btrim(c."name") = 'Abc' AND c."code" IN ('CUS001', 'TEST-ABC');
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'OGS-444: lệnh xoá khách trả % dòng (cần đúng 1) — huỷ cả lần chạy, không xoá gì', v_n;
  END IF;
  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before")
  VALUES ('ogs444' || substr(md5(random()::text || clock_timestamp()::text || v_id), 1, 20), NULL, 'crm.customer.delete', 'crm_customer', v_id,
          jsonb_build_object('ticket', 'OGS-444', 'mode', 'sql_manual', 'runBy', session_user, 'name', v_cust."name", 'code', v_cust."code",
                             'spaceId', v_cust."spaceId", 'brands', v_brands, 'purged', to_jsonb(v_purge), 'unlinked', to_jsonb(v_unlink)));
  RAISE NOTICE 'OGS-444   ĐÃ XOÁ khách % cùng dữ liệu kèm — đã ghi audit_log "crm.customer.delete"', v_label;
END
$ogs444$;

COMMIT;
