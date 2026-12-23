-- Ogs OS — QUAY LUI OGS-192 (tab AI-Powered Management: ngưỡng cảnh báo + lần "Đã xem"). CHẠY TAY khi cần bỏ phần này — phát hành
-- KHÔNG tự chạy file trong prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs192-ceo-alerts-rollback.sql --schema prisma/schema.prisma
-- Xoá 2 bảng ceo_alert_thresholds, ceo_alert_views và MỌI ngưỡng CEO đã sửa / lịch sử "Đã xem" trong đó. Cần giữ thì sao lưu trước:
--   pg_dump --data-only --table=ceo_alert_thresholds --table=ceo_alert_views …
-- Sau đó triển khai bản code trước OGS-192 (còn 2 model trong schema.prisma thì db push lần sau sẽ tạo lại bảng rỗng). Không đụng bảng
-- nào khác.

BEGIN;

DROP TABLE IF EXISTS "ceo_alert_views";
DROP TABLE IF EXISTS "ceo_alert_thresholds";

COMMIT;
