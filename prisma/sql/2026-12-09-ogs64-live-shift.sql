-- Ogs OS — OGS-64 (UX-04): Ca live + check-in trên điện thoại.
-- CHẠY TAY, staging trước rồi mới production:
--   npx prisma db execute --file prisma/sql/2026-12-09-ogs64-live-shift.sql --schema prisma/schema.prisma
-- Chạy trước hoặc sau `prisma db push` đều được (cột / bảng / index / khoá ngoại tạo bằng IF NOT EXISTS, đúng tên Prisma đặt —
-- db push sau đó không thấy lệch). Chạy lại nhiều lần vẫn an toàn. Không đổi dữ liệu cũ: mọi sự kiện cũ là "không phải ca live".

-- ── 1. Cờ "Ca live" trên sự kiện Lịch ────────────────────────────────────────
ALTER TABLE "time_block" ADD COLUMN IF NOT EXISTS "isLiveShift" BOOLEAN NOT NULL DEFAULT false;

-- ── 2. Bảng check-in: mỗi người 1 lần / ca ───────────────────────────────────
CREATE TABLE IF NOT EXISTS "live_shift_check_in" (
    "id" VARCHAR(30) NOT NULL,
    "timeBlockId" VARCHAR(30) NOT NULL,
    "userId" VARCHAR(30) NOT NULL,
    "checkedInAt" TIMESTAMPTZ NOT NULL,
    "note" VARCHAR(500),
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "live_shift_check_in_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "live_shift_check_in_timeBlockId_userId_key" ON "live_shift_check_in"("timeBlockId", "userId");
CREATE INDEX IF NOT EXISTS "live_shift_check_in_userId_idx" ON "live_shift_check_in"("userId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'live_shift_check_in_timeBlockId_fkey') THEN
    ALTER TABLE "live_shift_check_in" ADD CONSTRAINT "live_shift_check_in_timeBlockId_fkey" FOREIGN KEY ("timeBlockId") REFERENCES "time_block"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'live_shift_check_in_userId_fkey') THEN
    ALTER TABLE "live_shift_check_in" ADD CONSTRAINT "live_shift_check_in_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
