-- Ogs OS — OGS-312: "Ngày làm" (cột startDate có sẵn) tách khỏi Deadline, việc chưa xong tự dời Ngày làm sang ngày mới.
-- Thêm cột đếm số lần hệ thống tự dời cho việc (work_item) và việc con (subtask): số nguyên, không null, mặc định 0.
-- `prisma db push` (chạy TRƯỚC file này) đã tạo cột từ prisma/schema.prisma — file này chỉ để chắc chắn cột có, chạy lại an toàn
-- (ADD COLUMN IF NOT EXISTS). Chỉ thêm cột, không sửa / xoá dữ liệu cũ. Không BEGIN / COMMIT.
-- Việc tự dời (UPDATE Ngày làm + số lần dời) KHÔNG nằm ở đây: lần quét nền của app làm mỗi ngày (src/lib/work-rollover.ts).
-- Quay lui (nếu cần, chạy tay): ALTER TABLE "work_item" DROP COLUMN IF EXISTS "rollover_count";
--   ALTER TABLE "subtask" DROP COLUMN IF EXISTS "rollover_count";

ALTER TABLE "work_item" ADD COLUMN IF NOT EXISTS "rollover_count" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "subtask" ADD COLUMN IF NOT EXISTS "rollover_count" INTEGER NOT NULL DEFAULT 0;
