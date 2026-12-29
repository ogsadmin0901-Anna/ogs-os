-- Ogs OS — OGS-369 (Create Studio V3 · US3, migration M1): cột nguồn tạo của việc.
-- work_item.created_via varchar(20) NULL — staff / agent / chatgpt / anna (luật: src/lib/tasks/created-via-model.ts). Hệ thống tự ghi khi
-- tạo việc; việc cũ để trống (không sửa dữ liệu cũ). Không thêm CHECK: đổi bảng giá trị chỉ sửa chỗ map trong code.
-- `prisma db push` cũng tạo cột từ prisma/schema.prisma (WorkItem.createdVia); ở đây IF NOT EXISTS, đúng tên Prisma đặt — chạy trước hay
-- sau db push đều không lệch. Phát hành tự chạy file này 1 lần. Chạy lại an toàn. Không BEGIN / COMMIT.
-- Quay lui (tay, nếu cần): ALTER TABLE "work_item" DROP COLUMN IF EXISTS "created_via"; — và bỏ cột trong prisma/schema.prisma.

ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "created_via" VARCHAR(20);
