-- Ogs OS — OGS-406 (FIN Studio V4 · Tab 7 P&L): mở lại kỳ đã khóa phải có lý do + CEO duyệt (D3 = B), nhật ký ghi số mục checklist còn tồn.
-- CHỈ THÊM: không xoá / sửa dòng cũ, không xoá cột / bảng. Đúng model FinPeriodReopenRequest + FinPeriodLockLog.openItems ở
-- prisma/schema.prisma (`prisma db push` cũng tạo; ở đây IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều không lệch).
-- Phát hành tự chạy file này 1 lần (sau db push + bootstrap.sql). Chạy lại an toàn. Không BEGIN / COMMIT.
-- Phần 4–5 (unique riêng phần, trigger chỉ-thêm có cột mới) cũng nằm trong prisma/sql/bootstrap.sql (chạy lại mỗi lần phát hành, vì db push
-- xoá index Prisma không biết).

-- ── 1. Bảng yêu cầu mở lại kỳ ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "fin_period_reopen_request" (
    "id" VARCHAR(30) NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "requesterId" VARCHAR(30),
    "requesterName" VARCHAR(200) NOT NULL DEFAULT '',
    "requestedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" VARCHAR(12) NOT NULL DEFAULT 'CHO_DUYET',
    "approverId" VARCHAR(30),
    "approverName" VARCHAR(200),
    "decidedAt" TIMESTAMPTZ,
    "decisionNote" VARCHAR(1000),

    CONSTRAINT "fin_period_reopen_request_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "fin_period_reopen_request_month_requestedAt_idx" ON "fin_period_reopen_request"("month", "requestedAt");
CREATE INDEX IF NOT EXISTS "fin_period_reopen_request_status_idx" ON "fin_period_reopen_request"("status");
CREATE INDEX IF NOT EXISTS "fin_period_reopen_request_requesterId_idx" ON "fin_period_reopen_request"("requesterId");
CREATE INDEX IF NOT EXISTS "fin_period_reopen_request_approverId_idx" ON "fin_period_reopen_request"("approverId");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_period_reopen_request_requesterId_fkey') THEN
    ALTER TABLE "fin_period_reopen_request" ADD CONSTRAINT "fin_period_reopen_request_requesterId_fkey"
      FOREIGN KEY ("requesterId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_period_reopen_request_approverId_fkey') THEN
    ALTER TABLE "fin_period_reopen_request" ADD CONSTRAINT "fin_period_reopen_request_approverId_fkey"
      FOREIGN KEY ("approverId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  -- Trạng thái chỉ 3 giá trị; lý do không rỗng; đã xử lý thì phải có lúc duyệt.
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_period_reopen_request_check') THEN
    ALTER TABLE "fin_period_reopen_request" ADD CONSTRAINT "fin_period_reopen_request_check"
      CHECK ("status" IN ('CHO_DUYET', 'DA_DUYET', 'TU_CHOI')
        AND length(btrim("reason")) > 0
        AND ("status" = 'CHO_DUYET' OR "decidedAt" IS NOT NULL));
  END IF;
END $$;

-- ── 2. Nhật ký: số mục checklist còn tồn lúc khóa ────────────────────────────
ALTER TABLE "fin_period_lock_log" ADD COLUMN IF NOT EXISTS "openItems" INTEGER;

-- ── 3. Nhật ký nhận thêm hành động REQUEST / APPROVE / REJECT (nới luật CHECK; REQUEST cũng bắt buộc lý do) ─────
ALTER TABLE "fin_period_lock_log" DROP CONSTRAINT IF EXISTS "fin_period_lock_log_reason_check";
ALTER TABLE "fin_period_lock_log" ADD CONSTRAINT "fin_period_lock_log_reason_check"
  CHECK ("action" IN ('LOCK', 'UNLOCK', 'REQUEST', 'APPROVE', 'REJECT')
    AND ("action" NOT IN ('UNLOCK', 'REQUEST') OR length(btrim(coalesce("reason", ''))) > 0));

-- ── 4. Mỗi kỳ tối đa 1 yêu cầu Chờ duyệt (giống bootstrap.sql) ──────────────
CREATE UNIQUE INDEX IF NOT EXISTS "fin_period_reopen_request_pending_uq" ON "fin_period_reopen_request"("month") WHERE "status" = 'CHO_DUYET';

-- ── 5. Nhật ký chỉ thêm — chặn sửa cả cột openItems (giống bootstrap.sql) ───
DROP TRIGGER IF EXISTS fin_period_lock_log_no_update ON "fin_period_lock_log";
CREATE TRIGGER fin_period_lock_log_no_update BEFORE UPDATE OF "month", "action", "reason", "openItems", "actorName", "createdAt" ON "fin_period_lock_log"
  FOR EACH ROW EXECUTE FUNCTION ogs_fin_period_lock_log_append_only();
