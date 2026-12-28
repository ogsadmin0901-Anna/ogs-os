-- Ogs OS — OGS-335: SỬA việc lặp CRM-35 (TASK-0413 "SHP - Set Flash Sale daily D+1", Adiva) để hiện trên Lịch tuần / Việc của tôi.
-- CHẠY TAY (người có quyền vào DB) — phát hành KHÔNG tự chạy file trong prisma/sql/manual/. Chạy SAU file xem trước
-- (2026-12-28-ogs335-crm35-xem-truoc.sql) khi mục 1 đúng 1 dòng và mục 2 có luật lặp (kind khác 'none').
--
-- Vì sao: CRM-35 lặp mà không có hạn → mỗi kỳ sinh bản sao cũng không có hạn, rơi vào "Chưa có hạn". Bản OGS-335 đã sửa bộ sinh kỳ
-- (bản sao từ kỳ sau luôn có hạn = ngày của lần lặp, 17:00). File này chỉ thêm hạn cho các bản ĐANG MỞ của CRM-35:
--   - Việc gốc còn mở, chưa có hạn: Ngày làm + hạn = hôm nay, hạn giờ 17:00 (giờ VN). Ngày làm cũng đổi để bản sao sau có hạn đúng ngày lần
--     lặp (hạn bản sao = ngày lần lặp + khoảng hạn − Ngày làm của việc gốc).
--   - Bản sao đã sinh còn mở, chưa có hạn: hạn = hôm nay 17:00.
-- Chỉ khi luật lặp đã lưu và là Hằng ngày / Hằng tuần / Hằng tháng (đổi Ngày làm không làm lệch kỳ). Chưa lưu luật lặp → file không đổi gì;
-- Trang tự bật lại ở khung chi tiết việc. Không đụng việc đã Hoàn thành / Đã hủy, không đụng việc đã có hạn. Chạy lại an toàn (lần 2: 0 dòng).
-- Nhắc hạn 09:00 của các dòng này tạo lại khi có người sửa hạn trên giao diện (SQL không tạo nhắc).
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-28-ogs335-crm35-sua.sql
--
-- Quay lui: các dòng ở mục 4 file xem trước đều có hạn cũ trống → đặt lại "deadline" = NULL, "deadline_at" = NULL (và "startDate" cũ của
-- việc gốc) theo đúng task_code đã lưu từ file xem trước.

BEGIN;

WITH origin AS (
  SELECT w."id"
  FROM "work_item" w
  JOIN "space" s ON s."id" = w."spaceId"
  JOIN "task_recurrence" r ON r."work_item_id" = w."id" AND r."kind" IN ('daily', 'weekly', 'monthly')
  WHERE s."key" = 'CRM' AND w."taskNumber" = 35
), today AS (
  SELECT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS d
)
UPDATE "work_item" x
SET "startDate" = CASE WHEN x."id" = o."id" THEN t.d ELSE x."startDate" END,
    "deadline" = t.d,
    "deadline_at" = ((t.d + time '17:00') AT TIME ZONE 'Asia/Ho_Chi_Minh'),
    "updatedAt" = now()
FROM origin o, today t
WHERE (x."id" = o."id" OR split_part(x."dedupe_key", '|', 3) = 'R:' || o."id")
  AND x."status"::text NOT IN ('DONE', 'CANCELLED')
  AND x."deadline" IS NULL AND x."deadline_at" IS NULL;

COMMIT;

-- Kiểm sau khi chạy: CRM-35 và bản sao đang mở đều có hạn hôm nay 17:00.
SELECT x."task_code", x."status", x."startDate", x."deadline", x."deadline_at"
FROM "work_item" x
JOIN "work_item" w ON (x."id" = w."id" OR split_part(x."dedupe_key", '|', 3) = 'R:' || w."id")
JOIN "space" s ON s."id" = w."spaceId"
WHERE s."key" = 'CRM' AND w."taskNumber" = 35 AND x."status"::text NOT IN ('DONE', 'CANCELLED')
ORDER BY x."startDate" DESC NULLS LAST;
