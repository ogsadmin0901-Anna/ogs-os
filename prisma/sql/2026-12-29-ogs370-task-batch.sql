-- Ogs OS — OGS-370 (Create Studio V3 · US4: Giao đồng loạt): bảng đợt giao + cột batch_id.
--   task_batch: 1 đợt giao đồng loạt (space, người tạo, lúc tạo, số việc). Không có trạng thái riêng — tiến độ đọc từ việc.
--   work_item.batch_id (NULL được, có chỉ mục): việc thuộc đợt nào. Việc cũ để trống (không sửa dữ liệu cũ).
--   idempotency_key.batch_id: khoá chống trùng trỏ tới cả đợt (lưu lại cùng khoá → trả về đúng đợt + các việc cũ).
-- `prisma db push` cũng tạo các thứ này từ prisma/schema.prisma (TaskBatch, WorkItem.batchId, IdempotencyKey.batchId); ở đây IF NOT EXISTS,
-- đúng tên Prisma đặt — chạy trước hay sau db push đều không lệch. Chỉ thêm. Phát hành tự chạy file này 1 lần. Chạy lại an toàn.
-- Không BEGIN / COMMIT. Quay lui (tay): prisma/sql/manual/2026-12-29-ogs370-task-batch-rollback.sql.

CREATE TABLE IF NOT EXISTS "task_batch" (
  "id" VARCHAR(30) NOT NULL,
  "space_id" VARCHAR(30) NOT NULL,
  "created_by_id" VARCHAR(30),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "task_count" INTEGER NOT NULL,
  CONSTRAINT "task_batch_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "task_batch_space_id_idx" ON "task_batch" ("space_id");
CREATE INDEX IF NOT EXISTS "task_batch_created_by_id_idx" ON "task_batch" ("created_by_id");

ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "batch_id" VARCHAR(30);
CREATE INDEX IF NOT EXISTS "work_item_batch_id_idx" ON "work_item" ("batch_id");

ALTER TABLE "idempotency_key" ADD COLUMN IF NOT EXISTS "batch_id" VARCHAR(30);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_batch_space_id_fkey') THEN
    ALTER TABLE "task_batch" ADD CONSTRAINT "task_batch_space_id_fkey"
      FOREIGN KEY ("space_id") REFERENCES "space" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'task_batch_created_by_id_fkey') THEN
    ALTER TABLE "task_batch" ADD CONSTRAINT "task_batch_created_by_id_fkey"
      FOREIGN KEY ("created_by_id") REFERENCES "user" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_item_batch_id_fkey') THEN
    ALTER TABLE "work_item" ADD CONSTRAINT "work_item_batch_id_fkey"
      FOREIGN KEY ("batch_id") REFERENCES "task_batch" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'idempotency_key_batch_id_fkey') THEN
    ALTER TABLE "idempotency_key" ADD CONSTRAINT "idempotency_key_batch_id_fkey"
      FOREIGN KEY ("batch_id") REFERENCES "task_batch" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
