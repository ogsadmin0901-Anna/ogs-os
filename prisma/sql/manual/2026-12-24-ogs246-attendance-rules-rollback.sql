-- Ogs OS — QUAY LUI OGS-246 (Quy tắc tính công). CHẠY TAY khi cần bỏ phần này — phát hành KHÔNG tự chạy file trong prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-24-ogs246-attendance-rules-rollback.sql --schema prisma/schema.prisma
-- Xoá bảng attendance_settings (máy chủ quay về đọc giờ vào ca / phút trễ từ biến môi trường), gỡ trạng thái + ghi chú của ngày lễ, trả
-- lại lịch lễ 2027 như OGS-215 đã nạp. Ngày lễ Chưa xác nhận Nhân sự thêm mà chưa có ngày sẽ BỊ XOÁ (cột date phải có lại NOT NULL).
-- Số công đã ghi vào bản chốt kỳ (attendance_periods) giữ nguyên. Sau đó triển khai bản code trước OGS-246.

BEGIN;

DROP TABLE IF EXISTS "attendance_settings";

UPDATE "holiday" SET "date" = DATE '2027-04-16' WHERE "id" = 'hol-2027-04-16' AND "date" IS NULL;
UPDATE "holiday" SET "date" = DATE '2027-05-03' WHERE "id" = 'hol-2027-05-03' AND "date" IS NULL;
DELETE FROM "holiday" WHERE "id" IN ('hol-2027-09-04', 'hol-2027-09-05', 'hol-2027-11-24');
DELETE FROM "holiday" WHERE "date" IS NULL;

ALTER TABLE "holiday" DROP CONSTRAINT IF EXISTS "holiday_status_chk";
ALTER TABLE "holiday" DROP CONSTRAINT IF EXISTS "holiday_confirmed_date_chk";
ALTER TABLE "holiday" DROP CONSTRAINT IF EXISTS "holiday_name_chk";
ALTER TABLE "holiday" DROP COLUMN IF EXISTS "status";
ALTER TABLE "holiday" DROP COLUMN IF EXISTS "note";
ALTER TABLE "holiday" ALTER COLUMN "date" SET NOT NULL;

COMMIT;
