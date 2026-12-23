-- Ogs OS — OGS-194: Chấm công V6.3 (bảng attendance_logs) — phần db push không làm.
-- Bảng attendance_logs + khoá duy nhất (user_id, work_date) do `prisma db push` tạo từ prisma/schema.prisma (model AttendanceLog).
-- Bảng KHÔNG có cột vị trí, IP hay thiết bị (Anna duyệt 21/12). File này thêm:
--   1. Khoá duy nhất (user_id, work_date) — tạo thêm nếu db push chưa tạo (1 người 1 dòng mỗi ngày; chặn bấm 2 lần cùng lúc).
--   2. CHECK: giờ OUT không trước giờ IN. Code (src/lib/attendance/attendance-store.ts) lấy giờ máy chủ nên luôn đúng — CHECK chặn cả
--      đường ghi khác.
-- Quay lui: prisma/sql/manual/2026-12-21-ogs194-attendance-logs-rollback.sql (DROP TABLE attendance_logs).
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại vẫn an toàn: ràng buộc đã có thì bỏ qua.

-- ── 1. Khoá duy nhất ──────────────────────────────────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS "attendance_logs_user_id_work_date_key" ON "attendance_logs" ("user_id", "work_date");

-- ── 2. OUT không trước IN ─────────────────────────────────────────────────────
DO $$ BEGIN
  ALTER TABLE "attendance_logs" ADD CONSTRAINT "attendance_logs_out_after_in_chk"
    CHECK ("check_out_at" IS NULL OR "check_out_at" >= "check_in_at");
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
