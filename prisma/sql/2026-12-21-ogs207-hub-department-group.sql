-- Ogs OS — OGS-207 (W13): Company Hub có Bộ phận (department) + Nhóm (group_key) cho cả 4 loại tài liệu, để lọc và đếm chip.
-- Cột do `prisma db push` tạo từ prisma/schema.prisma; file này tạo phòng khi chạy trước db push (IF NOT EXISTS, đúng tên / kiểu Prisma
-- đặt), thêm CHECK và điền dữ liệu cũ. Phát hành tự chạy file này 1 lần (sau db push). Chạy lại nhiều lần vẫn an toàn: chỉ điền nhóm cho
-- dòng CHƯA có nhóm; CHECK thêm khi chưa có.
-- Bộ phận chỉ để LỌC, không dùng phân quyền. Danh sách nhóm của từng tab = HUB_GROUPS trong src/lib/company-hub/hub-model.ts.

-- ── 1. Cột ──────────────────────────────────────────────────────────────────
ALTER TABLE "hub_company_info"  ADD COLUMN IF NOT EXISTS "department" VARCHAR(20) NOT NULL DEFAULT 'all';
ALTER TABLE "hub_company_info"  ADD COLUMN IF NOT EXISTS "group_key" VARCHAR(30);
ALTER TABLE "hub_template"      ADD COLUMN IF NOT EXISTS "department" VARCHAR(20) NOT NULL DEFAULT 'all';
ALTER TABLE "hub_template"      ADD COLUMN IF NOT EXISTS "group_key" VARCHAR(30);
ALTER TABLE "hub_training"      ADD COLUMN IF NOT EXISTS "department" VARCHAR(20) NOT NULL DEFAULT 'all';
ALTER TABLE "hub_training"      ADD COLUMN IF NOT EXISTS "group_key" VARCHAR(30);
ALTER TABLE "hub_market_update" ADD COLUMN IF NOT EXISTS "department" VARCHAR(20) NOT NULL DEFAULT 'all';
ALTER TABLE "hub_market_update" ADD COLUMN IF NOT EXISTS "group_key" VARCHAR(30);

-- ── 2. Tài liệu cũ: Bộ phận = Tất cả bộ phận (giá trị lạ nếu có ai ghi tay cũng về 'all' để CHECK thêm được) ──
UPDATE "hub_company_info"  SET "department" = 'all' WHERE "department" IS NULL OR "department" NOT IN ('all', 'ceo', 'commercial', 'fin', 'people');
UPDATE "hub_template"      SET "department" = 'all' WHERE "department" IS NULL OR "department" NOT IN ('all', 'ceo', 'commercial', 'fin', 'people');
UPDATE "hub_training"      SET "department" = 'all' WHERE "department" IS NULL OR "department" NOT IN ('all', 'ceo', 'commercial', 'fin', 'people');
UPDATE "hub_market_update" SET "department" = 'all' WHERE "department" IS NULL OR "department" NOT IN ('all', 'ceo', 'commercial', 'fin', 'people');

-- ── 3. Nhóm của tài liệu cũ — chỉ khi khớp rõ (spec mục 6); không khớp để trống (chỉ nằm trong chip "Tất cả") ──
-- Company Info: Loại Hồ sơ công ty → company_profile; Logo → brand; tên có "thương hiệu" → brand; tên có "nội quy" / "chính sách" → policy.
UPDATE "hub_company_info" SET "group_key" = 'company_profile' WHERE "group_key" IS NULL AND "kind" = 'PROFILE';
UPDATE "hub_company_info" SET "group_key" = 'brand' WHERE "group_key" IS NULL AND ("kind" = 'LOGO' OR "name" ILIKE '%thương hiệu%');
UPDATE "hub_company_info" SET "group_key" = 'policy' WHERE "group_key" IS NULL AND ("name" ILIKE '%nội quy%' OR "name" ILIKE '%chính sách%');

-- Templates & SOP: Báo giá / HĐ → quote_contract; SOP → sop_ops.
UPDATE "hub_template" SET "group_key" = 'quote_contract' WHERE "group_key" IS NULL AND "kind" IN ('QUOTE', 'CONTRACT');
UPDATE "hub_template" SET "group_key" = 'sop_ops' WHERE "group_key" IS NULL AND "kind" = 'SOP';

-- Market Update: Chuyên mục Shopee / TikTok / Chỉ số / AI → nhóm cùng tên; chuyên mục khác → others.
UPDATE "hub_market_update" SET "group_key" = CASE "category"
    WHEN 'SHOPEE' THEN 'shopee'
    WHEN 'TIKTOK' THEN 'tiktok'
    WHEN 'METRIC' THEN 'metric'
    WHEN 'AI' THEN 'ai'
    ELSE 'others'
  END
WHERE "group_key" IS NULL;

-- Training & Reference: để trống (người quản lý gắn tay).

-- ── 4. Ràng buộc db push không tạo được ─────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hub_company_info_department_check') THEN
    ALTER TABLE "hub_company_info" ADD CONSTRAINT "hub_company_info_department_check" CHECK ("department" IN ('all', 'ceo', 'commercial', 'fin', 'people'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hub_template_department_check') THEN
    ALTER TABLE "hub_template" ADD CONSTRAINT "hub_template_department_check" CHECK ("department" IN ('all', 'ceo', 'commercial', 'fin', 'people'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hub_training_department_check') THEN
    ALTER TABLE "hub_training" ADD CONSTRAINT "hub_training_department_check" CHECK ("department" IN ('all', 'ceo', 'commercial', 'fin', 'people'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hub_market_update_department_check') THEN
    ALTER TABLE "hub_market_update" ADD CONSTRAINT "hub_market_update_department_check" CHECK ("department" IN ('all', 'ceo', 'commercial', 'fin', 'people'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hub_company_info_group_key_check') THEN
    ALTER TABLE "hub_company_info" ADD CONSTRAINT "hub_company_info_group_key_check"
      CHECK ("group_key" IS NULL OR "group_key" IN ('company_profile', 'brand', 'policy'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hub_template_group_key_check') THEN
    ALTER TABLE "hub_template" ADD CONSTRAINT "hub_template_group_key_check"
      CHECK ("group_key" IS NULL OR "group_key" IN ('quote_contract', 'sop_ops', 'sop_fin'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hub_training_group_key_check') THEN
    ALTER TABLE "hub_training" ADD CONSTRAINT "hub_training_group_key_check"
      CHECK ("group_key" IS NULL OR "group_key" IN ('os_guide', 'ecom_training', 'reference'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'hub_market_update_group_key_check') THEN
    ALTER TABLE "hub_market_update" ADD CONSTRAINT "hub_market_update_group_key_check"
      CHECK ("group_key" IS NULL OR "group_key" IN ('shopee', 'tiktok', 'metric', 'ai', 'others'));
  END IF;
END $$;

-- ── 5. Chỉ mục (db push cũng tạo, đúng tên Prisma đặt) ───────────────────────
CREATE INDEX IF NOT EXISTS "hub_company_info_department_idx" ON "hub_company_info" ("department");
CREATE INDEX IF NOT EXISTS "hub_company_info_group_key_idx" ON "hub_company_info" ("group_key");
CREATE INDEX IF NOT EXISTS "hub_template_department_idx" ON "hub_template" ("department");
CREATE INDEX IF NOT EXISTS "hub_template_group_key_idx" ON "hub_template" ("group_key");
CREATE INDEX IF NOT EXISTS "hub_training_department_idx" ON "hub_training" ("department");
CREATE INDEX IF NOT EXISTS "hub_training_group_key_idx" ON "hub_training" ("group_key");
CREATE INDEX IF NOT EXISTS "hub_market_update_department_idx" ON "hub_market_update" ("department");
CREATE INDEX IF NOT EXISTS "hub_market_update_group_key_idx" ON "hub_market_update" ("group_key");
