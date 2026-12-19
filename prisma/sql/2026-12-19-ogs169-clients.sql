-- Ogs OS — OGS-169 (V6.3 P1 · 04): Clients — 5 trạng thái khách, lý do hủy, Brand mở rộng. Phần db push không làm.
-- Cột / enum mới do `prisma db push` tạo từ prisma/schema.prisma: crm_customer.status (enum "ClientStatus", NOT NULL, mặc định PITCHING),
-- cancel_reason, billing_email, payment_term; crm_customer_contact.type (enum "CrmContactType"); customer_brand.industry_id / channels
-- (enum "BrandChannel"[]) / pic_id / logo_url. crm_customer.team_id (→ bảng teams) có từ OGS-174; vai Manager = v63_mgr của OGS-166 (không thêm vai mới).
-- File này (chạy 1 lần, sau db push):
--   1. Đổi trạng thái khách cũ từ 7 "Trạng thái hồ sơ" sang 5 trạng thái (Anna chốt 19/12) — cùng luật src/lib/crm/client-status-model.ts:
--        Pitching, Dealing contract → PITCHING · Sign off, Active → ACTIVE · Pending → PAUSED · Inactive/Closed → INACTIVE · Cancel → CANCELLED.
--        Khách chưa có trạng thái hoặc tên trạng thái lạ (Admin tự thêm) → PITCHING, và được liệt kê ở NOTICE của lần chạy.
--      So tên như profileStatusLabelKey: không phân biệt hoa thường / khoảng trắng thừa, "Inactive / Closed" = "Inactive/ Closed".
--      KHÔNG đổi "Trạng thái hồ sơ" cũ (profileStatusId) — màn cũ vẫn hiện đúng tên cũ; danh mục cũ để nguyên.
--   2. Khách Cancel cũ chưa có lý do → "Chưa ghi lý do (dữ liệu cũ)" (LEGACY_CANCEL_REASON).
--   3. CHECK: Đã hủy phải có lý do (không rỗng sau khi cắt khoảng trắng); hạn thanh toán ≥ 0.
-- Chạy lại an toàn: bước 1–2 chỉ chạy khi CHECK crm_customer_cancel_reason_chk chưa có (lần đầu) — không ghi đè trạng thái đã đổi sau đó.
-- Không BEGIN / COMMIT.

DO $$
DECLARE
  r record;
  n_unknown integer := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_customer_cancel_reason_chk') THEN
    RETURN;
  END IF;

  CREATE TEMP TABLE ogs169_status_map ON COMMIT DROP AS
  SELECT c."id",
         c."code",
         c."name",
         p."name" AS old_name,
         CASE lower(regexp_replace(regexp_replace(regexp_replace(normalize(coalesce(p."name", ''), NFC), '\s+', ' ', 'g'), '^ | $', '', 'g'), '\s*/\s*', '/ ', 'g'))
           WHEN 'pitching' THEN 'PITCHING'
           WHEN 'dealing contract' THEN 'PITCHING'
           WHEN 'sign off' THEN 'ACTIVE'
           WHEN 'active' THEN 'ACTIVE'
           WHEN 'pending' THEN 'PAUSED'
           WHEN 'inactive/ closed' THEN 'INACTIVE'
           WHEN 'cancel' THEN 'CANCELLED'
           ELSE NULL
         END AS new_status
  FROM "crm_customer" c
  LEFT JOIN "crm_profile_status" p ON p."id" = c."profileStatusId";

  UPDATE "crm_customer" c
  SET "status" = coalesce(m.new_status, 'PITCHING')::"ClientStatus"
  FROM ogs169_status_map m
  WHERE m."id" = c."id" AND c."status"::text IS DISTINCT FROM coalesce(m.new_status, 'PITCHING');

  -- Khách không có trạng thái / tên lạ → PITCHING: liệt kê để báo người phụ trách (xem log phát hành).
  FOR r IN SELECT "code", "name", old_name FROM ogs169_status_map WHERE new_status IS NULL ORDER BY "code" NULLS LAST, "name" LOOP
    n_unknown := n_unknown + 1;
    RAISE NOTICE 'OGS-169 → PITCHING: % – % (trạng thái cũ: %)', coalesce(r."code", '—'), r."name", coalesce(r.old_name, 'chưa có');
  END LOOP;
  RAISE NOTICE 'OGS-169: % khách không có trạng thái hoặc trạng thái lạ → PITCHING', n_unknown;

  UPDATE "crm_customer"
  SET "cancel_reason" = 'Chưa ghi lý do (dữ liệu cũ)'
  WHERE "status" = 'CANCELLED' AND length(btrim(coalesce("cancel_reason", ''))) = 0;

  ALTER TABLE "crm_customer"
    ADD CONSTRAINT "crm_customer_cancel_reason_chk"
    CHECK ("status" <> 'CANCELLED' OR length(btrim(coalesce("cancel_reason", ''))) > 0);
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_customer_payment_term_chk') THEN
    ALTER TABLE "crm_customer" ADD CONSTRAINT "crm_customer_payment_term_chk" CHECK ("payment_term" IS NULL OR "payment_term" >= 0);
  END IF;
END $$;
