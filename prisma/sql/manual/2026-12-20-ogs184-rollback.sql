-- Ogs OS — QUAY LUI OGS-184 (theme theo tài khoản). CHẠY TAY khi cần bỏ cột User.uiTheme — phát hành KHÔNG tự chạy file trong
-- prisma/sql/manual/. Mất lựa chọn theme của mọi người (ai cũng về Sáng).
--   npx prisma db execute --file prisma/sql/manual/2026-12-20-ogs184-rollback.sql --schema prisma/schema.prisma
-- Triển khai bản code trước OGS-184 TRƯỚC (schema.prisma không còn uiTheme) — nếu không, lần db push sau sẽ tạo lại cột.
-- Chạy lại nhiều lần vẫn an toàn.

BEGIN;

ALTER TABLE "user" DROP CONSTRAINT IF EXISTS "user_ui_theme_check";
ALTER TABLE "user" DROP COLUMN IF EXISTS "uiTheme";

COMMIT;
