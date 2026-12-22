-- Ogs OS — QUAY LUI OGS-188 (Ước tính năm trước của mục tiêu). CHẠY TAY khi cần bỏ cột goal."priorYearEstimate" — phát hành KHÔNG tự
-- chạy file trong prisma/sql/manual/. Mất mọi số "Ước tính năm trước" đã nhập ở trang Goals.
--   npx prisma db execute --file prisma/sql/manual/2026-12-22-ogs188-rollback.sql --schema prisma/schema.prisma
-- Triển khai bản code trước OGS-188 TRƯỚC (schema.prisma không còn cột) — nếu không, lần db push sau sẽ tạo lại cột.
-- 2 giá trị enum "GoalBusinessSource" (STAFF_COST_RATIO, PROFIT_RATIO) để lại: PostgreSQL không gỡ được giá trị enum, để đó không dùng,
-- vô hại. 3 mục tiêu tỷ lệ 2027 (id ogs188-*) giữ nguyên; mục tiêu dùng 2 nguồn mới chuyển về "Chưa có nguồn" (NONE) để bản code cũ
-- (không biết 2 giá trị này) vẫn đọc được.
-- Chạy lại nhiều lần vẫn an toàn.

BEGIN;

UPDATE "goal" SET "source" = 'NONE' WHERE "source"::text IN ('STAFF_COST_RATIO', 'PROFIT_RATIO');
ALTER TABLE "goal" DROP COLUMN IF EXISTS "priorYearEstimate";

COMMIT;
