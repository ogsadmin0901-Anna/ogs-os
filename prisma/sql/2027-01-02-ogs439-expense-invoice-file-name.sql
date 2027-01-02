-- Ogs OS — OGS-439: Nhập khoản chi từ sheet 04 FO — "Link hóa đơn" không phải link (vd tên file "Copy of C26TDH2.pdf") chỉ Cảnh báo, vẫn tạo
-- khoản chi; chữ gốc lưu vào trường mới "Tên file hóa đơn" (hiện ở chi tiết khoản chi, không vào Xuất Excel).
-- Đúng model FinExpense.invoiceFileName ở prisma/schema.prisma (`prisma db push` cũng tạo; ở đây IF NOT EXISTS, đúng tên Prisma đặt — chạy
-- trước hay sau db push đều không lệch). CHỈ THÊM 1 cột rỗng được → khoản chi đang có để trống. Không sửa / xoá dòng nào. Chạy lại an toàn.
-- Không BEGIN / COMMIT.
-- Quay lui (tay, nếu cần): ALTER TABLE "fin_expense" DROP COLUMN IF EXISTS "invoice_file_name"; — và bỏ trường trong prisma/schema.prisma.

ALTER TABLE "fin_expense" ADD COLUMN IF NOT EXISTS "invoice_file_name" VARCHAR(1000);
