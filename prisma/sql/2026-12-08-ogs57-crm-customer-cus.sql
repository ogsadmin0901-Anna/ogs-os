-- Ogs OS — OGS-57 (CRM-01): Danh sách khách hàng & Thêm khách (mã CUS###, Ngành, Trạng thái hồ sơ, Mã cũ, tên chuẩn hoá).
-- CHẠY TAY, staging trước rồi mới production:
--   npx prisma db execute --file prisma/sql/2026-12-08-ogs57-crm-customer-cus.sql --schema prisma/schema.prisma
-- Chạy trước hoặc sau `prisma db push` đều được (bảng / cột / index / khoá ngoại tạo bằng IF NOT EXISTS, đúng tên Prisma
-- đặt — db push sau đó không thấy lệch). Chạy lại nhiều lần vẫn an toàn: danh mục chỉ nạp giá trị chưa có, không nhân đôi.
-- KHÔNG cấp lại mã cho khách cũ (KH000001… giữ nguyên), không xoá khách nào.

-- ── 1. Cột mới của khách ─────────────────────────────────────────────────────
ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "industryId" VARCHAR(30);
ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "legacyCode" VARCHAR(50);
ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "normalizedName" VARCHAR(200) NOT NULL DEFAULT '';
ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "profileStatusId" VARCHAR(30);

-- ── 2. Danh mục Ngành, Trạng thái hồ sơ, bộ đếm mã ───────────────────────────
CREATE TABLE IF NOT EXISTS "crm_industry" (
    "id" VARCHAR(30) NOT NULL,
    "spaceId" VARCHAR(30) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "crm_industry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "crm_profile_status" (
    "id" VARCHAR(30) NOT NULL,
    "spaceId" VARCHAR(30) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "crm_profile_status_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "crm_code_counter" (
    "spaceId" VARCHAR(30) NOT NULL,
    "key" VARCHAR(20) NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "crm_code_counter_pkey" PRIMARY KEY ("spaceId", "key")
);

CREATE INDEX IF NOT EXISTS "crm_industry_spaceId_order_idx" ON "crm_industry"("spaceId", "order");
CREATE UNIQUE INDEX IF NOT EXISTS "crm_industry_spaceId_name_key" ON "crm_industry"("spaceId", "name");
CREATE INDEX IF NOT EXISTS "crm_profile_status_spaceId_order_idx" ON "crm_profile_status"("spaceId", "order");
CREATE UNIQUE INDEX IF NOT EXISTS "crm_profile_status_spaceId_name_key" ON "crm_profile_status"("spaceId", "name");
-- Tên chuẩn hoá: index THƯỜNG, không unique (khách cũ có thể đã trùng tên — giữ nguyên, không gộp).
CREATE INDEX IF NOT EXISTS "crm_customer_spaceId_normalizedName_idx" ON "crm_customer"("spaceId", "normalizedName");
CREATE INDEX IF NOT EXISTS "crm_customer_spaceId_legacyCode_idx" ON "crm_customer"("spaceId", "legacyCode");
CREATE INDEX IF NOT EXISTS "crm_customer_industryId_idx" ON "crm_customer"("industryId");
CREATE INDEX IF NOT EXISTS "crm_customer_profileStatusId_idx" ON "crm_customer"("profileStatusId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_customer_industryId_fkey') THEN
    ALTER TABLE "crm_customer" ADD CONSTRAINT "crm_customer_industryId_fkey" FOREIGN KEY ("industryId") REFERENCES "crm_industry"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_customer_profileStatusId_fkey') THEN
    ALTER TABLE "crm_customer" ADD CONSTRAINT "crm_customer_profileStatusId_fkey" FOREIGN KEY ("profileStatusId") REFERENCES "crm_profile_status"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_industry_spaceId_fkey') THEN
    ALTER TABLE "crm_industry" ADD CONSTRAINT "crm_industry_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "space"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_profile_status_spaceId_fkey') THEN
    ALTER TABLE "crm_profile_status" ADD CONSTRAINT "crm_profile_status_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "space"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_code_counter_spaceId_fkey') THEN
    ALTER TABLE "crm_code_counter" ADD CONSTRAINT "crm_code_counter_spaceId_fkey" FOREIGN KEY ("spaceId") REFERENCES "space"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 3. Nạp sẵn danh mục cho mọi space CRM (chỉ giá trị CHƯA có — so tên không phân biệt hoa thường) ──
-- Cùng danh sách với src/lib/crm/customer-catalog-model.ts và src/lib/crm/lead-sources.ts.

-- 3a. Trạng thái hồ sơ (7 giá trị, spec mục 5)
INSERT INTO "crm_profile_status" ("id", "spaceId", "name", "order", "active", "createdAt")
SELECT substr(md5(random()::text || s."id" || v.name), 1, 25), s."id", v.name, v.ord, true, now()
FROM "space" s
CROSS JOIN (VALUES
  ('Pitching', 0), ('Dealing contract', 1), ('Sign off', 2), ('Active', 3),
  ('Inactive/ Closed', 4), ('Pending', 5), ('Cancel', 6)
) AS v(name, ord)
WHERE s."type" = 'CRM'
  AND NOT EXISTS (SELECT 1 FROM "crm_profile_status" x WHERE x."spaceId" = s."id" AND lower(x."name") = lower(v.name));

-- 3b. Ngành (16 giá trị, spec mục 6)
INSERT INTO "crm_industry" ("id", "spaceId", "name", "order", "active", "createdAt")
SELECT substr(md5(random()::text || s."id" || v.name), 1, 25), s."id", v.name, v.ord, true, now()
FROM "space" s
CROSS JOIN (VALUES
  ('Beauty & Personal Care', 0), ('Fashion', 1), ('Food & Beverages', 2), ('Home & Living', 3),
  ('Mom & Baby', 4), ('Health & Wellness', 5), ('Electronics', 6), ('Home Appliances', 7),
  ('Sports & Outdoor', 8), ('Pet Care', 9), ('Automotive', 10), ('Toys & Hobbies', 11),
  ('Books & Stationery', 12), ('Jewelry & Accessories', 13), ('Shoes & Bags', 14), ('Home Improvement', 15)
) AS v(name, ord)
WHERE s."type" = 'CRM'
  AND NOT EXISTS (SELECT 1 FROM "crm_industry" x WHERE x."spaceId" = s."id" AND lower(x."name") = lower(v.name));

-- 3c. Nguồn lead (spec 10.3) — thêm giá trị còn thiếu vào cuối danh mục Nguồn lead đang có.
INSERT INTO "crm_lead_source" ("id", "spaceId", "name", "color", "order", "active", "createdAt")
SELECT substr(md5(random()::text || s."id" || v.name), 1, 25), s."id", v.name, v.color,
       COALESCE((SELECT MAX(x."order") FROM "crm_lead_source" x WHERE x."spaceId" = s."id"), -1) + 1 + v.ord, true, now()
FROM "space" s
CROSS JOIN (VALUES
  ('Giới thiệu', '#008300', 0), ('Đối tác PMAX', '#6250d6', 1), ('Chủ động tiếp cận', '#e34948', 2),
  ('Inbound', '#2a78d6', 3), ('Khách cũ tái ký', '#eb6834', 4), ('Khác', '#e87ba4', 5)
) AS v(name, color, ord)
WHERE s."type" = 'CRM'
  AND NOT EXISTS (SELECT 1 FROM "crm_lead_source" x WHERE x."spaceId" = s."id" AND lower(x."name") = lower(v.name));

-- ── 4. Tên chuẩn hoá cho khách cũ (cắt khoảng trắng đầu / cuối, gộp khoảng trắng, chữ thường — như normalizeCustomerName) ──
UPDATE "crm_customer"
SET "normalizedName" = lower(btrim(regexp_replace(normalize("name", NFC), '\s+', ' ', 'g')))
WHERE "normalizedName" IS DISTINCT FROM lower(btrim(regexp_replace(normalize("name", NFC), '\s+', ' ', 'g')));

-- ── 5. Bộ đếm mã CUS: space đã có khách mã CUS (vd nhập tay) → đếm tiếp từ số lớn nhất, không lùi bộ đếm đang có ──
INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt")
SELECT c."spaceId", 'CUS', MAX(CAST(substr(c."code", 4) AS BIGINT))::int, now()
FROM "crm_customer" c
WHERE c."code" ~ '^CUS[0-9]+$'
GROUP BY c."spaceId"
ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = GREATEST("crm_code_counter"."value", EXCLUDED."value"), "updatedAt" = now();
