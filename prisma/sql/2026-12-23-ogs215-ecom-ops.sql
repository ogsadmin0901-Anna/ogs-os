-- Ogs OS — OGS-215 (phần 2): mẫu checklist "E-commerce · Vận hành", bảng bật tắt theo nhãn, lịch nghỉ lễ (Anna duyệt DB 23/12: (c) trường
-- mới cho bước mẫu, (d) brand_ops_toggle, (e) holiday lịch lễ VN 2027).
-- Bảng / cột / chỉ mục / khoá ngoại do `prisma db push` tạo từ prisma/schema.prisma; ở đây tạo lại bằng IF NOT EXISTS, đúng tên Prisma đặt
-- — chạy trước hay sau db push đều không lệch. File này thêm phần db push không làm:
--   (c) process_template_step: cycle / due_code / due_offset / due_time / platform / group / parent_step_key + CHECK giá trị;
--       process_template_version: loaded_by / note (lịch sử nạp phiên bản — màn xem mẫu của CEO). Phiên bản mẫu E-com nạp bằng code
--       (src/lib/process-templates/seed-data.ts — ECOM_OPS_TEMPLATE), không nạp ở đây.
--   (d) brand_ops_toggle + CHECK sàn / nhóm.
--   (e) holiday + lịch lễ VN 2027 (theo Bộ luật Lao động; Tết Nguyên đán theo lịch dự kiến — HR kiểm lại khi có thông báo chính thức,
--       sửa bằng file SQL mới vì chưa có màn nhập ngày lễ).
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.
-- Quay lui: prisma/sql/manual/2026-12-23-ogs215-ecom-ops-rollback.sql (chạy tay).

-- ── (c) Trường mới của bước mẫu + lịch sử phiên bản ───────────────────────────
ALTER TABLE "process_template_step" ADD COLUMN IF NOT EXISTS "cycle" VARCHAR(10);
ALTER TABLE "process_template_step" ADD COLUMN IF NOT EXISTS "due_code" VARCHAR(4);
ALTER TABLE "process_template_step" ADD COLUMN IF NOT EXISTS "due_offset" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "process_template_step" ADD COLUMN IF NOT EXISTS "due_time" VARCHAR(5) NOT NULL DEFAULT '17:00';
ALTER TABLE "process_template_step" ADD COLUMN IF NOT EXISTS "platform" VARCHAR(10);
ALTER TABLE "process_template_step" ADD COLUMN IF NOT EXISTS "group" VARCHAR(10);
ALTER TABLE "process_template_step" ADD COLUMN IF NOT EXISTS "parent_step_key" VARCHAR(60);
ALTER TABLE "process_template_version" ADD COLUMN IF NOT EXISTS "loaded_by" VARCHAR(120);
ALTER TABLE "process_template_version" ADD COLUMN IF NOT EXISTS "note" TEXT;

DO $$ BEGIN
  ALTER TABLE "process_template_step" ADD CONSTRAINT "process_template_step_ops_chk" CHECK (
    ("cycle" IS NULL OR "cycle" IN ('once', 'daily', 'weekly', 'monthly', 'campaign', 'event'))
    AND ("due_code" IS NULL OR "due_code" IN ('D', 'FRI', 'M5', 'D-n', 'D+n'))
    AND "due_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    AND ("platform" IS NULL OR "platform" IN ('shopee', 'tiktok', 'all', 'none'))
    AND ("group" IS NULL OR "group" IN ('OPS', 'CAM', 'ADS', 'LIVE', 'AFF_VID', 'REP'))
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Vai trò PIC mới "BRAND_OWNER" (người phụ trách nhãn → người phụ trách khách) cho bước mẫu E-com. bootstrap.sql cũng đã cho giá trị này
-- (DB mới); DB đang chạy thì thay ràng buộc ở đây.
ALTER TABLE "process_template_step" DROP CONSTRAINT IF EXISTS "process_template_step_pic_role_check";
ALTER TABLE "process_template_step" ADD CONSTRAINT "process_template_step_pic_role_check"
  CHECK ("picRole" IS NULL OR "picRole" IN ('PROJECT_LEAD', 'BRAND_OWNER'));

-- ── (d) Bảng bật tắt theo nhãn ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "brand_ops_toggle" (
    "id" VARCHAR(30) NOT NULL,
    "brand_id" VARCHAR(30) NOT NULL,
    "template_code" VARCHAR(40) NOT NULL,
    "platform" VARCHAR(10) NOT NULL,
    "group" VARCHAR(10) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "project_id" VARCHAR(30),
    "updated_by" VARCHAR(30),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "brand_ops_toggle_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "brand_ops_toggle_brand_id_template_code_platform_group_key"
  ON "brand_ops_toggle"("brand_id", "template_code", "platform", "group");
CREATE INDEX IF NOT EXISTS "brand_ops_toggle_project_id_idx" ON "brand_ops_toggle"("project_id");
CREATE INDEX IF NOT EXISTS "brand_ops_toggle_updated_by_idx" ON "brand_ops_toggle"("updated_by");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_ops_toggle_brand_id_fkey') THEN
    ALTER TABLE "brand_ops_toggle" ADD CONSTRAINT "brand_ops_toggle_brand_id_fkey"
      FOREIGN KEY ("brand_id") REFERENCES "customer_brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_ops_toggle_project_id_fkey') THEN
    ALTER TABLE "brand_ops_toggle" ADD CONSTRAINT "brand_ops_toggle_project_id_fkey"
      FOREIGN KEY ("project_id") REFERENCES "space_project"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_ops_toggle_updated_by_fkey') THEN
    ALTER TABLE "brand_ops_toggle" ADD CONSTRAINT "brand_ops_toggle_updated_by_fkey"
      FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
DO $$ BEGIN
  ALTER TABLE "brand_ops_toggle" ADD CONSTRAINT "brand_ops_toggle_values_chk" CHECK (
    "platform" IN ('shopee', 'tiktok') AND "group" IN ('OPS', 'CAM', 'ADS', 'LIVE', 'AFF_VID', 'REP')
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── (e) Ngày nghỉ lễ + lịch lễ VN 2027 ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "holiday" (
    "id" VARCHAR(30) NOT NULL,
    "date" DATE NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "year" INTEGER NOT NULL,
    CONSTRAINT "holiday_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "holiday_date_key" ON "holiday"("date");
CREATE INDEX IF NOT EXISTS "holiday_year_idx" ON "holiday"("year");
DO $$ BEGIN
  ALTER TABLE "holiday" ADD CONSTRAINT "holiday_year_chk" CHECK ("year" = EXTRACT(YEAR FROM "date")::INTEGER);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

INSERT INTO "holiday" ("id", "date", "name", "year") VALUES
  ('hol-2027-01-01', DATE '2027-01-01', 'Tết Dương lịch', 2027),
  ('hol-2027-02-04', DATE '2027-02-04', 'Tết Nguyên đán', 2027),
  ('hol-2027-02-05', DATE '2027-02-05', 'Tết Nguyên đán', 2027),
  ('hol-2027-02-06', DATE '2027-02-06', 'Tết Nguyên đán (Mùng 1)', 2027),
  ('hol-2027-02-07', DATE '2027-02-07', 'Tết Nguyên đán', 2027),
  ('hol-2027-02-08', DATE '2027-02-08', 'Tết Nguyên đán', 2027),
  ('hol-2027-02-09', DATE '2027-02-09', 'Tết Nguyên đán', 2027),
  ('hol-2027-02-10', DATE '2027-02-10', 'Tết Nguyên đán', 2027),
  ('hol-2027-04-16', DATE '2027-04-16', 'Giỗ Tổ Hùng Vương', 2027),
  ('hol-2027-04-30', DATE '2027-04-30', 'Ngày Giải phóng miền Nam', 2027),
  ('hol-2027-05-01', DATE '2027-05-01', 'Quốc tế Lao động', 2027),
  ('hol-2027-05-03', DATE '2027-05-03', 'Nghỉ bù Quốc tế Lao động', 2027),
  ('hol-2027-09-02', DATE '2027-09-02', 'Quốc khánh', 2027),
  ('hol-2027-09-03', DATE '2027-09-03', 'Quốc khánh', 2027)
ON CONFLICT ("date") DO NOTHING;
