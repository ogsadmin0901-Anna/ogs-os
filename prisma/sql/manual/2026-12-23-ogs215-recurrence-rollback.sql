-- Ogs OS — QUAY LUI OGS-215 phần 1 (lặp lại việc + khoá chống trùng: bảng task_recurrence, cột work_item.dedupe_key). CHẠY TAY khi cần bỏ
-- phần này — phát hành KHÔNG tự chạy file trong prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs215-recurrence-rollback.sql --schema prisma/schema.prisma
-- Chạy SAU file quay lui phần 2 (2026-12-23-ogs215-ecom-ops-rollback.sql) nếu bỏ cả hai.
-- Mất: mọi quy tắc lặp đã đặt + khoá chống trùng của việc (việc đã sinh vẫn còn, chỉ mất khoá). Cần giữ thì sao lưu trước:
--   psql … -c "\copy task_recurrence TO 'ogs215-task-recurrence.csv' CSV HEADER"
--   psql … -c "\copy (SELECT id, dedupe_key FROM work_item WHERE dedupe_key IS NOT NULL) TO 'ogs215-dedupe-key.csv' CSV HEADER"
-- Triển khai bản code trước OGS-215 TRƯỚC (schema.prisma không còn TaskRecurrence / WorkItem.dedupeKey) — nếu không, lần db push sau tạo
-- lại bảng / cột rỗng. KHÔNG đụng period_key / period_type / CHECK của HR & FIN (OGS-148). Chạy lại nhiều lần vẫn an toàn.

BEGIN;

DROP TABLE IF EXISTS "task_recurrence";

ALTER TABLE "work_item" DROP CONSTRAINT IF EXISTS "work_item_dedupe_key_chk";
DROP INDEX IF EXISTS "work_item_dedupe_key_key";
ALTER TABLE "work_item" DROP COLUMN IF EXISTS "dedupe_key";

COMMIT;
