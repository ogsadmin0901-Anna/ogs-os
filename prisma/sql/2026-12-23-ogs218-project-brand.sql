-- Ogs OS — OGS-218: Dự án (PRJ khách) lưu Nhãn thật — cột space_project.brand_id (khoá ngoại tới customer_brand, Nhãn bị xoá → NULL).
-- Cột + chỉ mục + khoá ngoại do `prisma db push` tạo từ prisma/schema.prisma; ở đây tạo lại bằng IF NOT EXISTS, đúng tên Prisma đặt — chạy
-- trước hay sau db push đều không lệch. File này thêm phần db push không làm:
--   Dữ liệu cũ: PRJ cấp từ phụ lục (space_project.annex_id, hoặc annexes.project_id trỏ về dự án) lấy Nhãn của phụ lục đó. Còn lại
--   (PRJ cấp từ hợp đồng không có phụ lục, dự án tạo theo cách cũ) để trống — trang Nhãn vẫn nhận dự án trống Nhãn theo cách cũ.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn: cột / chỉ mục / khoá ngoại đã có thì bỏ qua, chỉ điền dòng còn trống
-- Nhãn. Không BEGIN / COMMIT. Quay lui: prisma/sql/manual/2026-12-23-ogs218-project-brand-rollback.sql (chạy tay).

ALTER TABLE "space_project" ADD COLUMN IF NOT EXISTS "brand_id" VARCHAR(30);
CREATE INDEX IF NOT EXISTS "space_project_brand_id_idx" ON "space_project"("brand_id");
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'space_project_brand_id_fkey') THEN
    ALTER TABLE "space_project" ADD CONSTRAINT "space_project_brand_id_fkey"
      FOREIGN KEY ("brand_id") REFERENCES "customer_brand"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 1. PRJ trỏ tới phụ lục (annex_id).
UPDATE "space_project" p
SET "brand_id" = a."brand_id"
FROM "annexes" a
WHERE p."annex_id" = a."id"
  AND p."brand_id" IS NULL;

-- 2. Phụ lục trỏ tới PRJ (annexes.project_id) — dự án chưa có annex_id.
UPDATE "space_project" p
SET "brand_id" = a."brand_id"
FROM "annexes" a
WHERE a."project_id" = p."id"
  AND p."brand_id" IS NULL;
