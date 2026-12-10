-- Ogs OS — OGS-85 (FIN-03): Báo cáo Doanh thu / Chi phí / Lợi nhuận — bảng Kế hoạch, nhật ký chốt / mở kỳ, Cost Center của khoản chi
-- được trống.
-- CHẠY TAY, staging trước rồi mới production:
--   npx prisma db execute --file prisma/sql/2026-12-10-ogs85-fin-pnl.sql --schema prisma/schema.prisma
-- Chạy trước hoặc sau `prisma db push` đều được (IF NOT EXISTS, đúng tên Prisma đặt). Chạy lại an toàn.
-- Không đổi dữ liệu cũ: chỉ bỏ NOT NULL của fin_expense.costCenterId (khoản chi cũ vẫn giữ Cost Center); form vẫn bắt buộc chọn.
-- Phần 4 (trigger chỉ-thêm của nhật ký) cũng nằm trong prisma/sql/bootstrap.sql (tự chạy khi phát hành).

-- ── 1. Kế hoạch theo tháng ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "fin_plan_line" (
    "id" VARCHAR(30) NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "lineKey" VARCHAR(30) NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "source" VARCHAR(20) NOT NULL,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_plan_line_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "fin_plan_line_month_lineKey_key" ON "fin_plan_line"("month", "lineKey");

-- ── 2. Nhật ký chốt / mở kỳ ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "fin_period_lock_log" (
    "id" VARCHAR(30) NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "action" VARCHAR(10) NOT NULL,
    "reason" VARCHAR(1000),
    "actorId" VARCHAR(30),
    "actorName" VARCHAR(200) NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fin_period_lock_log_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "fin_period_lock_log_month_createdAt_idx" ON "fin_period_lock_log"("month", "createdAt");
CREATE INDEX IF NOT EXISTS "fin_period_lock_log_actorId_idx" ON "fin_period_lock_log"("actorId");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_period_lock_log_actorId_fkey') THEN
    ALTER TABLE "fin_period_lock_log" ADD CONSTRAINT "fin_period_lock_log_actorId_fkey"
      FOREIGN KEY ("actorId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- ── 3. Cost Center của khoản chi được trống ──────────────────────────────────
ALTER TABLE "fin_expense" ALTER COLUMN "costCenterId" DROP NOT NULL;

-- ── 4. Nhật ký chỉ thêm (giống bootstrap.sql) ────────────────────────────────
CREATE OR REPLACE FUNCTION ogs_fin_period_lock_log_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Nhật ký chốt / mở kỳ Finance chỉ được thêm dòng, không sửa / xoá (OGS-85)';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS fin_period_lock_log_no_update ON "fin_period_lock_log";
CREATE TRIGGER fin_period_lock_log_no_update BEFORE UPDATE OF "month", "action", "reason", "actorName", "createdAt" ON "fin_period_lock_log"
  FOR EACH ROW EXECUTE FUNCTION ogs_fin_period_lock_log_append_only();

DROP TRIGGER IF EXISTS fin_period_lock_log_no_delete ON "fin_period_lock_log";
CREATE TRIGGER fin_period_lock_log_no_delete BEFORE DELETE ON "fin_period_lock_log"
  FOR EACH ROW EXECUTE FUNCTION ogs_fin_period_lock_log_append_only();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_period_lock_log_reason_check') THEN
    ALTER TABLE "fin_period_lock_log" ADD CONSTRAINT "fin_period_lock_log_reason_check"
      CHECK ("action" IN ('LOCK', 'UNLOCK') AND ("action" <> 'UNLOCK' OR length(btrim(coalesce("reason", ''))) > 0));
  END IF;
END $$;
