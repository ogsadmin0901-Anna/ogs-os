-- Ogs OS — OGS-192 (V6.3 CEO · 04): tab AI-Powered Management — ngưỡng cảnh báo + lần "Đã xem" (Anna duyệt 21/12/2026).
-- 2 bảng mới ceo_alert_thresholds, ceo_alert_views — đúng model CeoAlertThreshold, CeoAlertView ở prisma/schema.prisma (`prisma db push`
-- cũng tạo; ở đây tạo bằng IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều không lệch). Không đụng dữ liệu cũ.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy tay (DB dựng từ đầu / DB thử — chạy `prisma db push` trước):
--   npx prisma db execute --file prisma/sql/2026-12-23-ogs192-ceo-alerts.sql --schema prisma/schema.prisma
-- Chạy lại an toàn (IF NOT EXISTS, ràng buộc đã có thì bỏ qua). Không BEGIN / COMMIT.
-- Quay lui: prisma/sql/manual/2026-12-23-ogs192-ceo-alerts-rollback.sql.
--   1. Bảng + index.
--   2. CHECK: ngưỡng là số nguyên dương (trễ hạn ≤ 100%) — cùng luật src/lib/ceo/ceo-alerts-model.ts (parseCeoAlertThresholds);
--      1 dòng duy nhất (id = 'company'); loại cảnh báo / mức hợp lệ.
--   Không chèn dòng ngưỡng: chưa có dòng thì code dùng số mặc định 24 giờ · 15 ngày · CIR 30% · trễ hạn 30% (số mẫu, Anna chốt sau).

-- ── 1. Bảng ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "ceo_alert_thresholds" (
    "id" VARCHAR(30) NOT NULL DEFAULT 'company',
    "approval_wait_hours" INTEGER NOT NULL DEFAULT 24,
    "invoice_overdue_days" INTEGER NOT NULL DEFAULT 15,
    "cir_percent" INTEGER NOT NULL DEFAULT 30,
    "late_rate_percent" INTEGER NOT NULL DEFAULT 30,
    "updated_by_id" VARCHAR(30),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "ceo_alert_thresholds_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ceo_alert_views" (
    "id" VARCHAR(30) NOT NULL,
    "alert_type" VARCHAR(20) NOT NULL,
    "source_type" VARCHAR(20) NOT NULL,
    "source_id" VARCHAR(80) NOT NULL,
    "severity_at_view" VARCHAR(10) NOT NULL,
    "viewed_by_id" VARCHAR(30) NOT NULL,
    "viewed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ceo_alert_views_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ceo_alert_views_alert_type_source_id_idx" ON "ceo_alert_views"("alert_type", "source_id");

-- ── 2. Ràng buộc dữ liệu ───────────────────────────────────────────────────────
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ceo_alert_thresholds_single_row_chk') THEN
    ALTER TABLE "ceo_alert_thresholds" ADD CONSTRAINT "ceo_alert_thresholds_single_row_chk" CHECK ("id" = 'company');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ceo_alert_thresholds_positive_chk') THEN
    ALTER TABLE "ceo_alert_thresholds" ADD CONSTRAINT "ceo_alert_thresholds_positive_chk"
      CHECK ("approval_wait_hours" > 0 AND "invoice_overdue_days" > 0 AND "cir_percent" > 0
             AND "late_rate_percent" > 0 AND "late_rate_percent" <= 100);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ceo_alert_views_alert_type_chk') THEN
    ALTER TABLE "ceo_alert_views" ADD CONSTRAINT "ceo_alert_views_alert_type_chk"
      CHECK ("alert_type" IN ('APPROVAL_WAIT', 'LATE_RATE', 'INVOICE_OVERDUE', 'BUDGET_BURN', 'CIR', 'NMV_DROP'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ceo_alert_views_severity_chk') THEN
    ALTER TABLE "ceo_alert_views" ADD CONSTRAINT "ceo_alert_views_severity_chk" CHECK ("severity_at_view" IN ('LOW', 'MEDIUM', 'HIGH'));
  END IF;
END $$;
