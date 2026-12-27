-- Ogs OS — OGS-335: XEM TRƯỚC (CHỈ ĐỌC) việc lặp CRM-35 (TASK-0413 "SHP - Set Flash Sale daily D+1", Adiva) trước khi chạy file sửa
-- 2026-12-28-ogs335-crm35-sua.sql. CHẠY TAY — phát hành KHÔNG tự chạy file trong prisma/sql/manual/. Mở transaction READ ONLY và
-- ROLLBACK ở cuối: không ghi gì vào DB.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-28-ogs335-crm35-xem-truoc.sql
--
-- Đọc kết quả:
--   1. Việc CRM-35: phải đúng 1 dòng, task_code = TASK-0413. Khác → DỪNG, gửi kết quả cho Dev.
--   2. Luật lặp: 0 dòng hoặc kind = 'none' → CHƯA lưu luật lặp → KHÔNG chạy file sửa; Trang tự bật lại ở khung chi tiết việc (ô "Lặp lại"
--      → Sửa lặp lại). Có dòng, kind khác 'none' → đã lưu, chạy file sửa được.
--   3. Các bản sao đã sinh từ CRM-35 (để đối chiếu).
--   4. Dòng file sửa SẼ đổi: hạn cũ (trống) → hạn mới hôm nay 17:00 (giờ VN). Việc gốc còn mở thì Ngày làm cũng thành hôm nay (để bản sao
--      sau giữ hạn đúng ngày của lần lặp). 0 dòng = không có gì để sửa.

BEGIN TRANSACTION READ ONLY;

-- ── 1. Việc CRM-35 ───────────────────────────────────────────────────────────────
SELECT w."id", s."key" || '-' || w."taskNumber" AS ma, w."task_code", w."title", w."status", w."startDate", w."deadline", w."deadline_at",
       w."createdAt", w."assigneeId"
FROM "work_item" w
JOIN "space" s ON s."id" = w."spaceId"
WHERE s."key" = 'CRM' AND w."taskNumber" = 35;

-- ── 2. Luật lặp đã lưu của CRM-35 ────────────────────────────────────────────────
SELECT r."kind", r."weekdays", r."month_day", r."custom_every", r."custom_unit", r."end_kind", r."end_date", r."end_count",
       r."last_period_key", r."generated_count", r."updated_at"
FROM "task_recurrence" r
JOIN "work_item" w ON w."id" = r."work_item_id"
JOIN "space" s ON s."id" = w."spaceId"
WHERE s."key" = 'CRM' AND w."taskNumber" = 35;

-- ── 3. Bản sao đã sinh từ CRM-35 (khoá "Nhãn|-|R:<id gốc>|Kỳ") ───────────────────
SELECT c."task_code", c."status", c."startDate", c."deadline", c."deadline_at", c."dedupe_key"
FROM "work_item" c
JOIN "work_item" w ON split_part(c."dedupe_key", '|', 3) = 'R:' || w."id"
JOIN "space" s ON s."id" = w."spaceId"
WHERE s."key" = 'CRM' AND w."taskNumber" = 35
ORDER BY c."startDate" DESC NULLS LAST
LIMIT 60;

-- ── 4. Dòng file sửa sẽ đổi (cũ → mới) ───────────────────────────────────────────
WITH origin AS (
  SELECT w."id"
  FROM "work_item" w
  JOIN "space" s ON s."id" = w."spaceId"
  JOIN "task_recurrence" r ON r."work_item_id" = w."id" AND r."kind" IN ('daily', 'weekly', 'monthly')
  WHERE s."key" = 'CRM' AND w."taskNumber" = 35
), today AS (
  SELECT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS d
)
SELECT x."task_code", x."status", CASE WHEN x."id" = o."id" THEN 'việc gốc' ELSE 'bản sao' END AS loai,
       x."startDate" AS ngay_lam_cu, CASE WHEN x."id" = o."id" THEN t.d ELSE x."startDate" END AS ngay_lam_moi,
       x."deadline" AS han_cu, t.d AS han_moi,
       x."deadline_at" AS han_gio_cu, ((t.d + time '17:00') AT TIME ZONE 'Asia/Ho_Chi_Minh') AS han_gio_moi
FROM "work_item" x
CROSS JOIN origin o
CROSS JOIN today t
WHERE (x."id" = o."id" OR split_part(x."dedupe_key", '|', 3) = 'R:' || o."id")
  AND x."status"::text NOT IN ('DONE', 'CANCELLED')
  AND x."deadline" IS NULL AND x."deadline_at" IS NULL;

ROLLBACK;
