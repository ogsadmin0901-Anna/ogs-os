-- Ogs OS — OGS-374: xoá mềm Task (work_item) và Project (space_project).
-- Thêm 2 cột "deleted_at" (lúc xoá, trống = đang dùng) + "deleted_by_id" (người xoá) cho mỗi bảng, khoá ngoại tới "user" (người bị xoá
-- khỏi OS → trống) và index theo lúc xoá (trang Đã xoá của CEO). Đúng model ở prisma/schema.prisma (`prisma db push` cũng tạo; ở đây
-- IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay sau db push đều không lệch).
-- Chỉ thêm: không đụng dòng cũ (mọi việc / dự án đang có giữ deleted_at trống = đang dùng). Việc / dự án đã xoá hẳn trước bản này không
-- khôi phục được. Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.

ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMPTZ(3);
ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "deleted_by_id" VARCHAR(30);
CREATE INDEX IF NOT EXISTS "work_item_deleted_at_idx" ON "work_item"("deleted_at");

ALTER TABLE "space_project" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMPTZ(3);
ALTER TABLE "space_project" ADD COLUMN IF NOT EXISTS "deleted_by_id" VARCHAR(30);
CREATE INDEX IF NOT EXISTS "space_project_deleted_at_idx" ON "space_project"("deleted_at");

ALTER TABLE "work_item" DROP CONSTRAINT IF EXISTS "work_item_deleted_by_id_fkey";
ALTER TABLE "work_item" ADD CONSTRAINT "work_item_deleted_by_id_fkey"
  FOREIGN KEY ("deleted_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "space_project" DROP CONSTRAINT IF EXISTS "space_project_deleted_by_id_fkey";
ALTER TABLE "space_project" ADD CONSTRAINT "space_project_deleted_by_id_fkey"
  FOREIGN KEY ("deleted_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
