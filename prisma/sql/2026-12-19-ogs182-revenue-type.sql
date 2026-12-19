-- Ogs OS — OGS-182 (V6.3 P1 · 17): Loại doanh thu của hóa đơn + mục tiêu KPI doanh thu 2027.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy tay (DB dựng từ đầu / DB thử):
--   npx prisma db execute --file prisma/sql/2026-12-19-ogs182-revenue-type.sql --schema prisma/schema.prisma
-- Chạy lại an toàn (IF NOT EXISTS, chỉ chèn khi chưa có). Không BEGIN / COMMIT.
--   1. Enum "FinRevenueType" + cột fin_invoice.revenue_type (NOT NULL, mặc định REVENUE) — giống hệt db push tạo; db push chạy trước thì
--      bước này không làm gì. Hóa đơn cũ nhận REVENUE; gắn Đặt cọc / Thu hộ cho hóa đơn cũ = lệnh chuyển dữ liệu có Anna duyệt
--      (npm run data:v63 — src/lib/import/DATA-FIX.md), KHÔNG sửa ở đây.
--   2. Bảng audit_log (cùng định nghĩa OGS-166) — lệnh áp ghi người duyệt / giờ duyệt / mã lô / số dòng vào đây.
--   3. Mục tiêu kinh doanh "Doanh thu ghi nhận năm 2027": 17.000.000.000 ₫, trước VAT, kỳ 01/01–31/12/2027, nguồn Finance (chỉ cộng hóa
--      đơn loại Doanh thu). Hiện ở /ceo?tab=goals. Đã có mục tiêu doanh thu Finance cùng kỳ (đặt tay trước) thì không chèn thêm.

-- ── 1. Loại doanh thu ───────────────────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE "FinRevenueType" AS ENUM ('REVENUE', 'DEPOSIT', 'COLLECTION_3388');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "fin_invoice" ADD COLUMN IF NOT EXISTS "revenue_type" "FinRevenueType" NOT NULL DEFAULT 'REVENUE';

-- ── 2. audit_log (OGS-166) ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "audit_log" (
    "id" VARCHAR(30) NOT NULL,
    "actor_id" VARCHAR(30),
    "action" VARCHAR(60) NOT NULL,
    "entity_type" VARCHAR(40) NOT NULL,
    "entity_id" VARCHAR(30) NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "audit_log_entity_type_entity_id_created_at_idx" ON "audit_log"("entity_type", "entity_id", "created_at");
CREATE INDEX IF NOT EXISTS "audit_log_actor_id_created_at_idx" ON "audit_log"("actor_id", "created_at");

-- ── 3. Mục tiêu KPI doanh thu 2027 ─────────────────────────────────────────────
INSERT INTO "goal" ("id", "title", "description", "status", "startDate", "endDate", "createdAt", "updatedAt",
                    "isBusiness", "unit", "direction", "targetValue", "periodStart", "periodEnd", "source")
SELECT 'ogs182-revenue-2027',
       'Doanh thu ghi nhận năm 2027',
       '<p>Mục tiêu 17.000.000.000 ₫ doanh thu ghi nhận năm 2027, tính trên số trước VAT. Chỉ cộng hóa đơn loại "Doanh thu" — không gồm Đặt cọc, Thu hộ (TK 3388).</p>',
       'PENDING', DATE '2027-01-01', DATE '2027-12-31', now(), now(),
       true, 'VND', 'HIGHER_BETTER', 17000000000, DATE '2027-01-01', DATE '2027-12-31', 'FINANCE_REVENUE'
WHERE NOT EXISTS (
  SELECT 1 FROM "goal"
  WHERE "id" = 'ogs182-revenue-2027'
     OR ("isBusiness" AND "source" = 'FINANCE_REVENUE' AND "periodStart" = DATE '2027-01-01' AND "periodEnd" = DATE '2027-12-31')
);
