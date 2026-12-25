-- Ogs OS — OGS-265: Hộp góp ý cho CEO/Admin — cột "đã xem lúc" của góp ý (bảng idea).
-- idea."seenAt" = lúc 1 CEO/Admin mở góp ý lần đầu trong Hộp góp ý (tính chung cho mọi CEO/Admin); NULL = chưa xem → vào số chưa xem.
-- `prisma db push` tạo cột từ prisma/schema.prisma (model Idea.seenAt); ở đây thêm lại bằng IF NOT EXISTS, đúng tên Prisma đặt — chạy trước
-- hay sau db push đều không lệch. Chỉ thêm cột, không sửa / xoá / chuyển dữ liệu cũ (góp ý cũ để NULL = chưa xem).
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.

ALTER TABLE "idea" ADD COLUMN IF NOT EXISTS "seenAt" TIMESTAMPTZ;
