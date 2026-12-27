-- Ogs OS — OGS-266: thông báo đẩy (Web Push) lên điện thoại.
-- Bảng "web_push_subscription" (đăng ký theo từng máy) và cột giờ yên lặng "quiet_start" / "quiet_end" của "notification_settings"
-- do `prisma db push` tạo từ prisma/schema.prisma (chạy TRƯỚC file này). File này chỉ bổ sung phần db push không làm:
--   1. Tạo lại bảng / cột nếu vì lý do nào đó chưa có (IF NOT EXISTS — bình thường là không làm gì).
--   2. Ràng buộc giờ yên lặng đúng dạng "HH:mm" (00:00–23:59), hoặc để trống.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT. Không sửa, không xoá dữ liệu cũ.
-- Quay lui (nếu cần, chạy tay): DROP TABLE IF EXISTS "web_push_subscription";
--   ALTER TABLE "notification_settings" DROP COLUMN IF EXISTS "quiet_start", DROP COLUMN IF EXISTS "quiet_end";

-- ── 1. Bảng / cột (db push đã tạo thì bỏ qua) ──────────────
CREATE TABLE IF NOT EXISTS "web_push_subscription" (
  "id" VARCHAR(30) NOT NULL,
  "user_id" VARCHAR(30) NOT NULL,
  "endpoint" VARCHAR(2048) NOT NULL,
  "p256dh" VARCHAR(255) NOT NULL,
  "auth" VARCHAR(255) NOT NULL,
  "user_agent" VARCHAR(500),
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_used_at" TIMESTAMPTZ,
  CONSTRAINT "web_push_subscription_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "web_push_subscription_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "web_push_subscription_endpoint_key" ON "web_push_subscription"("endpoint");
CREATE INDEX IF NOT EXISTS "web_push_subscription_user_id_idx" ON "web_push_subscription"("user_id");

ALTER TABLE "notification_settings" ADD COLUMN IF NOT EXISTS "quiet_start" VARCHAR(5);
ALTER TABLE "notification_settings" ADD COLUMN IF NOT EXISTS "quiet_end" VARCHAR(5);

-- ── 2. Giờ yên lặng: "HH:mm" hoặc trống ──────────────
ALTER TABLE "notification_settings" DROP CONSTRAINT IF EXISTS "notification_settings_quiet_start_check";
ALTER TABLE "notification_settings" ADD CONSTRAINT "notification_settings_quiet_start_check"
  CHECK ("quiet_start" IS NULL OR "quiet_start" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE "notification_settings" DROP CONSTRAINT IF EXISTS "notification_settings_quiet_end_check";
ALTER TABLE "notification_settings" ADD CONSTRAINT "notification_settings_quiet_end_check"
  CHECK ("quiet_end" IS NULL OR "quiet_end" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
