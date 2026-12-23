-- Ogs OS — OGS-213 (V6.3 Bổ sung · 17): Mục tiêu GMV / NMV của Nhãn — mục tiêu năm upload Excel, số thực tế nhập tay từng tháng (Anna duyệt 23/12).
-- 3 bảng mới brand_sales_target, brand_sales_target_upload, brand_sales_actual — đúng model BrandSalesTarget, BrandSalesTargetUpload,
-- BrandSalesActual ở prisma/schema.prisma (`prisma db push` cũng tạo; ở đây tạo bằng IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay
-- sau db push đều không lệch). Không sửa bảng cũ, không đụng dữ liệu cũ. NMV / GMV là doanh thu của khách trên sàn, KHÔNG phải doanh thu OGS.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn (IF NOT EXISTS, ràng buộc đã có thì bỏ qua). Không BEGIN / COMMIT.
-- Quay lui: prisma/sql/manual/2026-12-23-ogs213-brand-nmv-rollback.sql (chạy tay).
--   1. Bảng + index + khoá ngoại (customer_brand, user).
--   2. CHECK: chỉ tiêu GMV | NMV, tháng 1–12, năm hợp lệ, số tiền ≥ 0 (cùng luật src/lib/crm/brand-sales-target-model.ts).

-- ── 1. Bảng ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "brand_sales_target_upload" (
    "id" VARCHAR(30) NOT NULL,
    "brand_id" VARCHAR(30) NOT NULL,
    "year" INTEGER NOT NULL,
    "uploaded_by" VARCHAR(30),
    "uploaded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "file_name" VARCHAR(255) NOT NULL,
    "snapshot" JSONB NOT NULL,
    CONSTRAINT "brand_sales_target_upload_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "brand_sales_target" (
    "id" VARCHAR(30) NOT NULL,
    "brand_id" VARCHAR(30) NOT NULL,
    "year" INTEGER NOT NULL,
    "metric" VARCHAR(3) NOT NULL,
    "month" INTEGER NOT NULL,
    "amount" BIGINT NOT NULL,
    "upload_id" VARCHAR(30),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "brand_sales_target_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "brand_sales_actual" (
    "id" VARCHAR(30) NOT NULL,
    "brand_id" VARCHAR(30) NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "gmv_actual" BIGINT,
    "nmv_actual" BIGINT,
    "updated_by" VARCHAR(30),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "brand_sales_actual_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "brand_sales_target_brand_id_year_metric_month_key" ON "brand_sales_target"("brand_id", "year", "metric", "month");
CREATE INDEX IF NOT EXISTS "brand_sales_target_upload_id_idx" ON "brand_sales_target"("upload_id");
CREATE INDEX IF NOT EXISTS "brand_sales_target_upload_brand_id_year_uploaded_at_idx" ON "brand_sales_target_upload"("brand_id", "year", "uploaded_at");
CREATE INDEX IF NOT EXISTS "brand_sales_target_upload_uploaded_by_idx" ON "brand_sales_target_upload"("uploaded_by");
CREATE UNIQUE INDEX IF NOT EXISTS "brand_sales_actual_brand_id_year_month_key" ON "brand_sales_actual"("brand_id", "year", "month");
CREATE INDEX IF NOT EXISTS "brand_sales_actual_updated_by_idx" ON "brand_sales_actual"("updated_by");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_sales_target_brand_id_fkey') THEN
    ALTER TABLE "brand_sales_target" ADD CONSTRAINT "brand_sales_target_brand_id_fkey"
      FOREIGN KEY ("brand_id") REFERENCES "customer_brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_sales_target_upload_id_fkey') THEN
    ALTER TABLE "brand_sales_target" ADD CONSTRAINT "brand_sales_target_upload_id_fkey"
      FOREIGN KEY ("upload_id") REFERENCES "brand_sales_target_upload"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_sales_target_upload_brand_id_fkey') THEN
    ALTER TABLE "brand_sales_target_upload" ADD CONSTRAINT "brand_sales_target_upload_brand_id_fkey"
      FOREIGN KEY ("brand_id") REFERENCES "customer_brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_sales_target_upload_uploaded_by_fkey') THEN
    ALTER TABLE "brand_sales_target_upload" ADD CONSTRAINT "brand_sales_target_upload_uploaded_by_fkey"
      FOREIGN KEY ("uploaded_by") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_sales_actual_brand_id_fkey') THEN
    ALTER TABLE "brand_sales_actual" ADD CONSTRAINT "brand_sales_actual_brand_id_fkey"
      FOREIGN KEY ("brand_id") REFERENCES "customer_brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_sales_actual_updated_by_fkey') THEN
    ALTER TABLE "brand_sales_actual" ADD CONSTRAINT "brand_sales_actual_updated_by_fkey"
      FOREIGN KEY ("updated_by") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 2. Ràng buộc dữ liệu ───────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_sales_target_metric_chk') THEN
    ALTER TABLE "brand_sales_target" ADD CONSTRAINT "brand_sales_target_metric_chk" CHECK ("metric" IN ('GMV', 'NMV'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_sales_target_month_chk') THEN
    ALTER TABLE "brand_sales_target" ADD CONSTRAINT "brand_sales_target_month_chk" CHECK ("month" BETWEEN 1 AND 12);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_sales_target_year_chk') THEN
    ALTER TABLE "brand_sales_target" ADD CONSTRAINT "brand_sales_target_year_chk" CHECK ("year" BETWEEN 2000 AND 2100);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_sales_target_amount_chk') THEN
    ALTER TABLE "brand_sales_target" ADD CONSTRAINT "brand_sales_target_amount_chk" CHECK ("amount" >= 0);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_sales_target_upload_year_chk') THEN
    ALTER TABLE "brand_sales_target_upload" ADD CONSTRAINT "brand_sales_target_upload_year_chk" CHECK ("year" BETWEEN 2000 AND 2100);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_sales_actual_month_chk') THEN
    ALTER TABLE "brand_sales_actual" ADD CONSTRAINT "brand_sales_actual_month_chk" CHECK ("month" BETWEEN 1 AND 12);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_sales_actual_year_chk') THEN
    ALTER TABLE "brand_sales_actual" ADD CONSTRAINT "brand_sales_actual_year_chk" CHECK ("year" BETWEEN 2000 AND 2100);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brand_sales_actual_amount_chk') THEN
    ALTER TABLE "brand_sales_actual" ADD CONSTRAINT "brand_sales_actual_amount_chk"
      CHECK (("gmv_actual" IS NULL OR "gmv_actual" >= 0) AND ("nmv_actual" IS NULL OR "nmv_actual" >= 0));
  END IF;
END $$;
