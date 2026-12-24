-- Ogs OS — OGS-249: bảng Hóa đơn theo đúng 27 cột sheet "03 Revenue & Invoice" (file 03. OGS_FIN_Operations_Master).
--   Thêm 2 cột cho hóa đơn, đúng prisma/schema.prisma (FinInvoice):
--     revenue_recognition_date (DATE, trống được) — Revenue Recognition Date;
--     data_source (VARCHAR(40), trống được) — Nguồn dữ liệu: "OS" (Nhập Thu) / "Nhập Excel" (nhập file sheet 03).
--   `prisma db push` cũng tạo; ở đây IF NOT EXISTS nên chạy trước hay sau db push đều không lệch.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.
-- Chỉ thêm cột — không sửa, không xoá dữ liệu cũ (hóa đơn cũ để trống 2 cột này).

ALTER TABLE "fin_invoice" ADD COLUMN IF NOT EXISTS "revenue_recognition_date" DATE;
ALTER TABLE "fin_invoice" ADD COLUMN IF NOT EXISTS "data_source" VARCHAR(40);
