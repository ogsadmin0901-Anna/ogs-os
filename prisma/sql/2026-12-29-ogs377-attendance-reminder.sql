-- Ogs OS — OGS-377: nhắc Check in (từ 09:00 VN) / Check out (từ 18:00 VN) vào ngày làm việc — bảng đánh dấu "đã nhắc".
-- 1 dòng = đã nhắc người user_id, ngày công work_date (ngày lịch giờ VN, như attendance_logs), loại kind ('check_in' | 'check_out').
-- Khoá chính (user_id, work_date, kind): lần quét nào ghi được dòng (INSERT … ON CONFLICT DO NOTHING) mới tạo Chuông → nhiều tab / tiến
-- trình cùng quét không gửi trùng, mỗi loại tối đa 1 lần / người / ngày. Xoá người → dòng xoá theo (ON DELETE CASCADE).
-- `prisma db push` cũng tạo bảng từ prisma/schema.prisma (model AttendanceReminder); ở đây IF NOT EXISTS, đúng tên Prisma đặt — chạy trước
-- hay sau db push đều không lệch. Thêm CHECK cho cột kind (db push không quản CHECK).
-- Chỉ thêm, không sửa / xoá dữ liệu cũ. Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.
-- Quay lui (tay, nếu cần): DROP TABLE IF EXISTS "attendance_reminder"; — và bỏ model AttendanceReminder trong prisma/schema.prisma.

CREATE TABLE IF NOT EXISTS "attendance_reminder" (
    "user_id" VARCHAR(30) NOT NULL,
    "work_date" DATE NOT NULL,
    "kind" VARCHAR(12) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attendance_reminder_pkey" PRIMARY KEY ("user_id", "work_date", "kind")
);

CREATE INDEX IF NOT EXISTS "attendance_reminder_work_date_kind_idx" ON "attendance_reminder"("work_date", "kind");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_reminder_user_id_fkey') THEN
    ALTER TABLE "attendance_reminder" ADD CONSTRAINT "attendance_reminder_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Chỉ 2 loại nhắc. Bảng mới, chưa có dòng nào vi phạm.
ALTER TABLE "attendance_reminder" DROP CONSTRAINT IF EXISTS "attendance_reminder_kind_check";
ALTER TABLE "attendance_reminder" ADD CONSTRAINT "attendance_reminder_kind_check" CHECK ("kind" IN ('check_in', 'check_out'));
