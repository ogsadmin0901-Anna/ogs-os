-- Ogs OS — QUAY LUI OGS-370 (đợt giao đồng loạt: bảng task_batch, cột work_item.batch_id, idempotency_key.batch_id). CHẠY TAY khi cần bỏ
-- phần này — phát hành KHÔNG tự chạy file trong prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-29-ogs370-task-batch-rollback.sql --schema prisma/schema.prisma
-- Mất liên kết "việc ↔ đợt giao" (dòng "Đợt giao: x/y xong" trong chi tiết việc biến mất). Các việc đã tạo theo đợt GIỮ NGUYÊN — mỗi việc
-- vẫn là 1 việc thường của người nhận. Khoá chống trùng của đợt đã tạo mất hiệu lực (khoá chỉ sống 24 giờ).
-- Triển khai bản code trước OGS-370 TRƯỚC (schema.prisma không còn TaskBatch / batchId) — nếu không, lần db push sau sẽ tạo lại bảng / cột
-- rỗng. Chạy lại nhiều lần vẫn an toàn. Không đụng bảng nào khác.

BEGIN;

ALTER TABLE "idempotency_key" DROP CONSTRAINT IF EXISTS "idempotency_key_batch_id_fkey";
ALTER TABLE "idempotency_key" DROP COLUMN IF EXISTS "batch_id";

ALTER TABLE "work_item" DROP CONSTRAINT IF EXISTS "work_item_batch_id_fkey";
DROP INDEX IF EXISTS "work_item_batch_id_idx";
ALTER TABLE "work_item" DROP COLUMN IF EXISTS "batch_id";

DROP TABLE IF EXISTS "task_batch";

COMMIT;
