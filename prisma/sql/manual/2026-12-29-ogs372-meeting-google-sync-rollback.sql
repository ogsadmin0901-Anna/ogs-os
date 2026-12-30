-- Ogs OS — QUAY LUI OGS-372 (đồng bộ Google Calendar hai chiều cho Meeting). CHẠY TAY khi cần bỏ phần này — phát hành KHÔNG tự chạy file
-- trong prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-29-ogs372-meeting-google-sync-rollback.sql --schema prisma/schema.prisma
-- Thứ tự: (1) triển khai bản code trước OGS-372 (schema.prisma không còn GoogleMeetingLink / GoogleCalendarSync) — nếu không, lần db push sau
-- sẽ tạo lại bảng rỗng; (2) chạy file này. Chạy lại nhiều lần vẫn an toàn. Không đụng bảng nào khác.
-- Mất: bảng ghép Meeting ↔ event Google, syncToken, trạng thái badge. GIỮ NGUYÊN: mọi Meeting (time_block) kể cả Meeting tạo từ Google,
-- RSVP, khách ngoài; event cũ trên lịch chính vẫn sửa / hủy được vì time_block.googleEventId / googleOwnerId vẫn còn (OGS-371).
-- Lịch "OGS Meeting" trên Google của từng người KHÔNG bị xoá — người dùng tự xoá trong Google Calendar nếu muốn (Cài đặt → lịch "OGS Meeting"
-- → Xoá). Sau khi quay lui, quyền calendar.app.created vẫn nằm trong token đã cấp nhưng không còn được dùng.

BEGIN;

DROP TABLE IF EXISTS "google_meeting_link";
DROP TABLE IF EXISTS "google_calendar_sync";
DROP TYPE IF EXISTS "GoogleSyncState";

COMMIT;
