-- Ogs OS — OGS-79 (PRJ-04): năng lực tuần (giờ) của từng người cho tab Workload.
-- CHẠY TAY, staging trước rồi mới production:
--   npx prisma db execute --file prisma/sql/2026-12-10-ogs79-weekly-capacity.sql --schema prisma/schema.prisma
-- Chạy trước hoặc sau `prisma db push` đều được (cột tạo bằng IF NOT EXISTS, đúng tên / kiểu Prisma đặt). Chạy lại nhiều lần vẫn an toàn.
-- Cột có thể trống (= chưa nhập). Giá trị 0–168, bước 0,5 — server kiểm trước khi lưu (src/lib/projects/workload-model.ts), CHECK dưới
-- đây chặn thêm ở DB.

ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "weeklyCapacityHours" DECIMAL(4,1);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_weekly_capacity_hours_check') THEN
    ALTER TABLE "user" ADD CONSTRAINT "user_weekly_capacity_hours_check"
      CHECK ("weeklyCapacityHours" IS NULL OR ("weeklyCapacityHours" >= 0 AND "weeklyCapacityHours" <= 168 AND MOD("weeklyCapacityHours" * 2, 1) = 0));
  END IF;
END $$;
