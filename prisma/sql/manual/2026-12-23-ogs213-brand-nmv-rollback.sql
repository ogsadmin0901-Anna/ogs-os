-- Ogs OS — QUAY LUI OGS-213 (Mục tiêu GMV / NMV của Nhãn). CHẠY TAY khi cần bỏ phần này — phát hành KHÔNG tự chạy file trong
-- prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs213-brand-nmv-rollback.sql --schema prisma/schema.prisma
-- Xoá 3 bảng brand_sales_target, brand_sales_actual, brand_sales_target_upload và MỌI mục tiêu / số thực tế / lịch sử upload trong đó.
-- Cần giữ dữ liệu thì sao lưu trước:
--   pg_dump --data-only --table=brand_sales_target --table=brand_sales_target_upload --table=brand_sales_actual …
-- Sau đó triển khai bản code trước OGS-213 (còn 3 model trong schema.prisma thì db push lần sau sẽ tạo lại bảng rỗng). Không đụng bảng nào khác.

BEGIN;

DROP TABLE IF EXISTS "brand_sales_target";
DROP TABLE IF EXISTS "brand_sales_actual";
DROP TABLE IF EXISTS "brand_sales_target_upload";

COMMIT;
