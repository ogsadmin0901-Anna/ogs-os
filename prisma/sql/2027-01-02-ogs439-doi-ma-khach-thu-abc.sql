-- Ogs OS — OGS-439: đổi mã khách nhập thử "Abc" (id s105k7giumnohmn3c8530wf4, space FIN cũ) từ CUS001 thành TEST-ABC, để Nhập Excel hoá đơn
-- (sheet 03) không còn báo "Customer_ID CUS001 trùng nhiều khách". Các file xoá OGS-409 / 410 / 411 bỏ qua vì khách / nhãn / việc thử còn dữ
-- liệu trỏ tới (ghi audit_log "...delete.skipped"). Anna chốt 02/01/2027 15:05: KHÔNG xoá khách Abc, chỉ đổi mã — ngoại lệ 1 lần của luật
-- "mã khách không ai sửa được". Khách thật cùng mã CUS001 (Couple TX) KHÔNG bị đụng: chỉ chọn theo id cố định + tên "Abc" + mã cũ CUS001.
-- Xem trước (Anna duyệt trước khi gộp): npm run data:v63 -- preview --only OGS-439 — mục src/lib/import/data-fix-ogs439.ts.
--
-- Chốt chặn:
--   1. Khách thoả CẢ BA: id, tên "Abc", mã CUS001. Không thấy (đã xoá / đã đổi mã) → bỏ qua (chạy lại an toàn).
--   2. Đã có khách KHÁC mang mã TEST-ABC → không đổi; NOTICE + 1 dòng audit_log "ogs439.customer.code.skipped" (không ghi trùng).
--   3. Qua chốt → đổi mã + 1 dòng audit_log "crm.customer.code.change" (trước CUS001, sau TEST-ABC).
-- Phát hành tự chạy file này 1 lần (sau db push, trong 1 transaction). Không BEGIN / COMMIT.

DO $ogs439$
DECLARE
  v_cid  constant text := 's105k7giumnohmn3c8530wf4';
  v_cust record;
  v_taken text;
BEGIN
  SELECT c."id", c."name", c."code", c."spaceId" INTO v_cust
    FROM "crm_customer" c
   WHERE c."id" = 's105k7giumnohmn3c8530wf4' AND btrim(c."name") = 'Abc' AND c."code" = 'CUS001'
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE NOTICE 'OGS-439: không có khách Abc (CUS001, id %) — đã xoá, đã đổi mã hoặc không khớp tên / mã, bỏ qua', v_cid;
    RETURN;
  END IF;

  SELECT string_agg(o."id" || ' «' || o."name" || '»', ', ' ORDER BY o."id") INTO v_taken
    FROM "crm_customer" o
   WHERE o."id" <> v_cid AND upper(btrim(o."code")) = 'TEST-ABC';
  IF v_taken IS NOT NULL THEN
    RAISE NOTICE 'OGS-439: KHÔNG đổi mã khách Abc (id %) — đã có khách khác mang mã TEST-ABC: %', v_cid, v_taken;
    INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before")
    SELECT 'ogs439' || substr(md5(random()::text || clock_timestamp()::text), 1, 20), NULL, 'ogs439.customer.code.skipped', 'crm_customer', v_cid,
           jsonb_build_object('ticket', 'OGS-439', 'name', v_cust."name", 'code', v_cust."code", 'spaceId', v_cust."spaceId", 'blocking', v_taken)
     WHERE NOT EXISTS (SELECT 1 FROM "audit_log" a WHERE a."action" = 'ogs439.customer.code.skipped' AND a."entity_id" = v_cid);
    RETURN;
  END IF;

  UPDATE "crm_customer" c
     SET "code" = 'TEST-ABC', "updatedAt" = CURRENT_TIMESTAMP
   WHERE c."id" = 's105k7giumnohmn3c8530wf4' AND btrim(c."name") = 'Abc' AND c."code" = 'CUS001';
  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after")
  VALUES ('ogs439' || substr(md5(random()::text || clock_timestamp()::text || v_cid), 1, 20), NULL, 'crm.customer.code.change', 'crm_customer', v_cid,
          jsonb_build_object('ticket', 'OGS-439', 'name', v_cust."name", 'code', v_cust."code", 'spaceId', v_cust."spaceId"),
          jsonb_build_object('ticket', 'OGS-439', 'code', 'TEST-ABC', 'reason', 'Anna chốt 02/01/2027: đổi mã khách thử, không xoá'));
  RAISE NOTICE 'OGS-439: đã đổi mã khách Abc (id %) CUS001 → TEST-ABC', v_cid;
END
$ogs439$;
