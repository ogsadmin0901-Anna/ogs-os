-- Ogs OS — OGS-59 (CRM-03): Hồ sơ khách — tab "Thông tin & Đầu mối".
-- CHẠY TAY, staging trước rồi mới production:
--   npx prisma db execute --file prisma/sql/2026-12-09-ogs59-customer-contacts.sql --schema prisma/schema.prisma
-- Chạy trước hoặc sau `prisma db push` đều được (kiểu enum / bảng / cột / index / khoá ngoại tạo bằng IF NOT EXISTS, đúng tên
-- Prisma đặt — db push sau đó không thấy lệch). Chạy lại nhiều lần vẫn an toàn:
--   - khách đã có đầu mối thì không tạo thêm;
--   - vai trò Kế toán đã có quyền thì bỏ qua.
-- KHÔNG xoá / sửa email, SĐT, công ty cũ của khách.
-- Lưu ý quyền: chạy lại SAU KHI quản trị space đã bỏ tick "Xem thông tin hoá đơn khách" ở vai trò Kế toán thì quyền được gán
-- lại — phần 5 chỉ nên chạy 1 lần (như 2026-12-08-ogs58-customer-finance-perm.sql).

-- ── 1. Kiểu enum của đầu mối ─────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CrmContactRole') THEN
    CREATE TYPE "CrmContactRole" AS ENUM ('DECISION', 'OPERATION', 'ACCOUNTING');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'CrmContactChannel') THEN
    CREATE TYPE "CrmContactChannel" AS ENUM ('PHONE', 'ZALO', 'EMAIL', 'OTHER');
  END IF;
END $$;

-- ── 2. Cột mới của khách + bảng Đối tác, Đầu mối ─────────────────────────────
CREATE TABLE IF NOT EXISTS "crm_partner" (
    "id" VARCHAR(30) NOT NULL,
    "spaceId" VARCHAR(30) NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "relation" VARCHAR(200),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "crm_partner_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "legalEntity" VARCHAR(300);
ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "brand" VARCHAR(200);
ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "website" VARCHAR(500);
ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "partnerId" VARCHAR(30);
ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "contactUnknownReason" VARCHAR(1000);
ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "taxCode" VARCHAR(50);
ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "invoiceName" VARCHAR(300);
ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "billingAddress" TEXT;
ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "createdById" VARCHAR(30);

CREATE TABLE IF NOT EXISTS "crm_customer_contact" (
    "id" VARCHAR(30) NOT NULL,
    "customerId" VARCHAR(30) NOT NULL,
    "fullName" VARCHAR(200) NOT NULL,
    "title" VARCHAR(200),
    "company" VARCHAR(200),
    "role" "CrmContactRole",
    "email" VARCHAR(200),
    "phone" VARCHAR(50),
    "channel" "CrmContactChannel",
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "crm_customer_contact_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "crm_partner_spaceId_idx" ON "crm_partner"("spaceId");
CREATE INDEX IF NOT EXISTS "crm_customer_partnerId_idx" ON "crm_customer"("partnerId");
CREATE INDEX IF NOT EXISTS "crm_customer_createdById_idx" ON "crm_customer"("createdById");
CREATE INDEX IF NOT EXISTS "crm_customer_contact_customerId_idx" ON "crm_customer_contact"("customerId");
-- Mỗi khách tối đa 1 đầu mối chính (cũng có trong bootstrap.sql — db push không tạo được index một phần).
CREATE UNIQUE INDEX IF NOT EXISTS "crm_customer_contact_primary_uq" ON "crm_customer_contact" ("customerId") WHERE "isPrimary";

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_partner_spaceId_fkey') THEN
    ALTER TABLE "crm_partner" ADD CONSTRAINT "crm_partner_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "space"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_customer_partnerId_fkey') THEN
    ALTER TABLE "crm_customer" ADD CONSTRAINT "crm_customer_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "crm_partner"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_customer_createdById_fkey') THEN
    ALTER TABLE "crm_customer" ADD CONSTRAINT "crm_customer_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_customer_contact_customerId_fkey') THEN
    ALTER TABLE "crm_customer_contact" ADD CONSTRAINT "crm_customer_contact_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "crm_customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 3. Chuyển đầu mối cũ: khách có email / SĐT / công ty mà CHƯA có đầu mối nào → 1 đầu mối chính, còn hiệu lực ──
-- Họ tên = tên hiển thị của khách (bảng khách cũ không có ô tên người liên hệ riêng). Giữ nguyên email / SĐT / công ty
-- (cắt khoảng trắng đầu / cuối, ô trống → null). Trường cũ của khách giữ nguyên.
INSERT INTO "crm_customer_contact" ("id", "customerId", "fullName", "company", "email", "phone", "isPrimary", "isActive", "createdAt", "updatedAt")
SELECT substr(md5(random()::text || c."id" || clock_timestamp()::text), 1, 25),
       c."id",
       left(btrim(c."name"), 200),
       NULLIF(btrim(c."company"), ''),
       NULLIF(btrim(c."email"), ''),
       NULLIF(btrim(c."phone"), ''),
       true, true, now(), now()
FROM "crm_customer" c
WHERE (NULLIF(btrim(c."email"), '') IS NOT NULL OR NULLIF(btrim(c."phone"), '') IS NOT NULL OR NULLIF(btrim(c."company"), '') IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM "crm_customer_contact" x WHERE x."customerId" = c."id");

-- ── 4. (không có) Người tạo của khách cũ: để trống — chỉ khách tạo từ nay mới được ghi ──

-- ── 5. Quyền mới "Xem thông tin hoá đơn khách" (customer.billing.view) cho vai trò Kế toán của space CRM ĐÃ CÓ ──
-- Owner (Admin space) tự có mọi quyền, không cần dòng nào. Vai trò khác không được gán.
UPDATE "space_role" r
SET "permissions" = array_append(r."permissions", 'customer.billing.view'),
    "updatedAt" = now()
FROM "space" s
WHERE s."id" = r."spaceId"
  AND s."type" = 'CRM'
  AND r."builtIn" = false
  AND (r."key" = 'ke-toan' OR lower(r."name") = lower('Kế toán'))
  AND NOT ('customer.billing.view' = ANY (r."permissions"));
