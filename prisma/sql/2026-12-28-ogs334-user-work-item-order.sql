-- Ogs OS — OGS-334: người dùng tự kéo việc lên / xuống trên bảng Công việc V3 (thứ tự RIÊNG TỪNG NGƯỜI).
-- 1) Bảng user_work_item_order: 1 dòng = 1 người đã kéo 1 việc (work_item_id) HOẶC 1 việc con (subtask_id) tới vị trí sort_order (số thực —
--    chèn giữa 2 dòng = lấy số ở giữa, không đánh số lại cả danh sách). Xoá người / việc / việc con → dòng xoá theo (ON DELETE CASCADE).
--    Khoá duy nhất (user_id, work_item_id) và (user_id, subtask_id); chỉ mục (user_id, sort_order).
-- 2) Cột user.my_work_sort: lựa chọn "Sắp xếp" của từng người — 'due' (Theo hạn, mặc định) | 'manual' (Tự xếp).
-- `prisma db push` cũng tạo bảng / cột từ prisma/schema.prisma (model UserWorkItemOrder, User.myWorkSort); ở đây IF NOT EXISTS, đúng tên
-- Prisma đặt — chạy trước hay sau db push đều không lệch. Thêm 2 CHECK (db push không quản CHECK).
-- Chỉ thêm, không sửa / xoá dữ liệu cũ. Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.
-- Quay lui (tay, nếu cần): DROP TABLE IF EXISTS "user_work_item_order"; ALTER TABLE "user" DROP CONSTRAINT IF EXISTS
-- "user_my_work_sort_check"; ALTER TABLE "user" DROP COLUMN IF EXISTS "my_work_sort"; — và bỏ model / cột trong prisma/schema.prisma.

CREATE TABLE IF NOT EXISTS "user_work_item_order" (
    "id" VARCHAR(30) NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "work_item_id" VARCHAR(30),
    "subtask_id" VARCHAR(30),
    "sort_order" DOUBLE PRECISION NOT NULL,
    "updated_at" TIMESTAMPTZ NOT NULL,
    CONSTRAINT "user_work_item_order_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "user_work_item_order_user_id_work_item_id_key" ON "user_work_item_order"("user_id", "work_item_id");
CREATE UNIQUE INDEX IF NOT EXISTS "user_work_item_order_user_id_subtask_id_key" ON "user_work_item_order"("user_id", "subtask_id");
CREATE INDEX IF NOT EXISTS "user_work_item_order_user_id_sort_order_idx" ON "user_work_item_order"("user_id", "sort_order");
CREATE INDEX IF NOT EXISTS "user_work_item_order_work_item_id_idx" ON "user_work_item_order"("work_item_id");
CREATE INDEX IF NOT EXISTS "user_work_item_order_subtask_id_idx" ON "user_work_item_order"("subtask_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_work_item_order_user_id_fkey') THEN
    ALTER TABLE "user_work_item_order" ADD CONSTRAINT "user_work_item_order_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_work_item_order_work_item_id_fkey') THEN
    ALTER TABLE "user_work_item_order" ADD CONSTRAINT "user_work_item_order_work_item_id_fkey"
      FOREIGN KEY ("work_item_id") REFERENCES "work_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_work_item_order_subtask_id_fkey') THEN
    ALTER TABLE "user_work_item_order" ADD CONSTRAINT "user_work_item_order_subtask_id_fkey"
      FOREIGN KEY ("subtask_id") REFERENCES "subtask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Đúng 1 trong 2: việc (work_item_id) hoặc việc con (subtask_id). Bảng mới, chưa có dòng nào vi phạm.
ALTER TABLE "user_work_item_order" DROP CONSTRAINT IF EXISTS "user_work_item_order_target_check";
ALTER TABLE "user_work_item_order" ADD CONSTRAINT "user_work_item_order_target_check"
  CHECK (("work_item_id" IS NULL) <> ("subtask_id" IS NULL));

-- Lựa chọn Sắp xếp của từng người (mặc định Theo hạn — mọi tài khoản cũ nhận 'due').
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "my_work_sort" VARCHAR(10) NOT NULL DEFAULT 'due';
ALTER TABLE "user" DROP CONSTRAINT IF EXISTS "user_my_work_sort_check";
ALTER TABLE "user" ADD CONSTRAINT "user_my_work_sort_check" CHECK ("my_work_sort" IN ('due', 'manual'));
