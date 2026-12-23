-- Ogs OS — QUAY LUI OGS-217 (bảng google_event_link — việc / ca Live đã đẩy sang Google Calendar). CHẠY TAY khi cần bỏ phần này — phát
-- hành KHÔNG tự chạy file trong prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs217-google-event-link-rollback.sql --schema prisma/schema.prisma
-- Mất liên kết "việc ↔ sự kiện Google": các sự kiện OS đã đẩy vẫn nằm trên lịch Google của từng người (OS không còn biết để sửa / xoá —
-- người dùng tự xoá bên Google nếu cần). Dữ liệu việc / ca Live trên OS không bị đụng.
-- Triển khai bản code trước OGS-217 TRƯỚC (schema.prisma không còn model GoogleEventLink) — nếu không, lần db push sau sẽ tạo lại bảng rỗng
-- và bản code mới sẽ đẩy trùng sự kiện. Chạy lại nhiều lần vẫn an toàn. Không đụng bảng nào khác.

BEGIN;

DROP TABLE IF EXISTS "google_event_link";

COMMIT;
