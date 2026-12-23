-- Ogs OS — OGS-184: theme giao diện theo từng tài khoản (User.uiTheme) — Anna duyệt 20/12/2026.
-- Cột "uiTheme" VARCHAR(20) NOT NULL DEFAULT 'light' do `prisma db push` tạo từ prisma/schema.prisma; file này tạo phòng khi chạy
-- trước db push (IF NOT EXISTS, đúng tên / kiểu Prisma đặt) và thêm CHECK chỉ nhận 3 giá trị: light (Sáng) | dark (Tối) |
-- green-top (Thanh trên xanh). Phát hành tự chạy file này 1 lần (sau db push). Chạy tay:
--   npx prisma db execute --file prisma/sql/2026-12-20-ogs184-user-theme.sql --schema prisma/schema.prisma
-- Chạy lại nhiều lần vẫn an toàn. Quay lui: prisma/sql/manual/2026-12-20-ogs184-rollback.sql.
-- Không dùng chỗ có sẵn: Cài đặt giao diện (themeColor — src/lib/branding-model.ts) là màu chung cả công ty; localStorage không giữ
-- được theme khi đổi máy.

ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "uiTheme" VARCHAR(20) NOT NULL DEFAULT 'light';

-- Dòng có giá trị lạ (nếu có ai ghi tay) → Sáng, để CHECK thêm được.
UPDATE "user" SET "uiTheme" = 'light' WHERE "uiTheme" NOT IN ('light', 'dark', 'green-top');

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_ui_theme_check') THEN
    ALTER TABLE "user" ADD CONSTRAINT "user_ui_theme_check" CHECK ("uiTheme" IN ('light', 'dark', 'green-top'));
  END IF;
END $$;
