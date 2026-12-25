-- Ogs OS — OGS-270: "Lưu trữ" việc khỏi danh sách "Việc của tôi" (riêng từng người).
-- Bảng work_item_archive: 1 dòng = 1 người đã lưu trữ 1 việc (work_item_id) HOẶC 1 việc con (subtask_id). Bỏ lưu trữ = xoá dòng.
-- Xoá việc / việc con / người dùng → dòng lưu trữ xoá theo (ON DELETE CASCADE).
-- `prisma db push` cũng tạo bảng từ prisma/schema.prisma (model WorkItemArchive); ở đây IF NOT EXISTS, đúng tên Prisma đặt — chạy trước
-- hay sau db push đều không lệch. Thêm CHECK "đúng 1 trong 2 cột việc có giá trị" (db push không quản CHECK).
-- Chỉ thêm, không sửa / xoá dữ liệu cũ. Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.

CREATE TABLE IF NOT EXISTS "work_item_archive" (
    "id" VARCHAR(30) NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "work_item_id" VARCHAR(30),
    "subtask_id" VARCHAR(30),
    "archived_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "work_item_archive_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "work_item_archive_user_id_work_item_id_key" ON "work_item_archive"("user_id", "work_item_id");
CREATE UNIQUE INDEX IF NOT EXISTS "work_item_archive_user_id_subtask_id_key" ON "work_item_archive"("user_id", "subtask_id");
CREATE INDEX IF NOT EXISTS "work_item_archive_work_item_id_idx" ON "work_item_archive"("work_item_id");
CREATE INDEX IF NOT EXISTS "work_item_archive_subtask_id_idx" ON "work_item_archive"("subtask_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_item_archive_user_id_fkey') THEN
    ALTER TABLE "work_item_archive" ADD CONSTRAINT "work_item_archive_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_item_archive_work_item_id_fkey') THEN
    ALTER TABLE "work_item_archive" ADD CONSTRAINT "work_item_archive_work_item_id_fkey"
      FOREIGN KEY ("work_item_id") REFERENCES "work_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'work_item_archive_subtask_id_fkey') THEN
    ALTER TABLE "work_item_archive" ADD CONSTRAINT "work_item_archive_subtask_id_fkey"
      FOREIGN KEY ("subtask_id") REFERENCES "subtask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Đúng 1 trong 2: việc (work_item_id) hoặc việc con (subtask_id). Bảng mới, chưa có dòng nào vi phạm.
ALTER TABLE "work_item_archive" DROP CONSTRAINT IF EXISTS "work_item_archive_target_check";
ALTER TABLE "work_item_archive" ADD CONSTRAINT "work_item_archive_target_check"
  CHECK (("work_item_id" IS NULL) <> ("subtask_id" IS NULL));
