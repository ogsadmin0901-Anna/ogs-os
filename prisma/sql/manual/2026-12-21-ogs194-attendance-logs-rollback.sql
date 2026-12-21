-- Ogs OS — QUAY LUI OGS-194 (Chấm công V6.3). CHẠY TAY khi cần bỏ bảng chấm công — phát hành KHÔNG tự chạy file trong prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-21-ogs194-attendance-logs-rollback.sql --schema prisma/schema.prisma
-- Xoá bảng attendance_logs và MỌI dòng chấm công trong đó. Cần giữ dữ liệu thì sao lưu trước:
--   pg_dump --data-only --table=attendance_logs …
-- Sau đó triển khai bản code trước OGS-194 (còn model AttendanceLog trong schema.prisma thì db push lần sau sẽ tạo lại bảng rỗng).

BEGIN;

DROP TABLE IF EXISTS "attendance_logs";

COMMIT;
