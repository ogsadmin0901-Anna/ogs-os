-- Ogs OS — QUAY LUI OGS-218 (Nhãn của dự án — cột space_project.brand_id). CHẠY TAY khi cần bỏ phần này — phát hành KHÔNG tự chạy
-- file trong prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs218-project-brand-rollback.sql --schema prisma/schema.prisma
-- Mất Nhãn đã lưu của mọi dự án (PRJ cấp từ hợp đồng sẽ chỉ còn nhận ra Nhãn qua việc đã gắn, như trước OGS-218). Cần giữ thì sao lưu trước:
--   psql … -c "\copy (SELECT id, brand_id FROM space_project WHERE brand_id IS NOT NULL) TO 'ogs218-project-brand.csv' CSV HEADER"
-- Triển khai bản code trước OGS-218 TRƯỚC (schema.prisma không còn SpaceProject.brandId) — nếu không, lần db push sau sẽ tạo lại cột rỗng.
-- Chạy lại nhiều lần vẫn an toàn. Không đụng bảng nào khác.

BEGIN;

ALTER TABLE "space_project" DROP CONSTRAINT IF EXISTS "space_project_brand_id_fkey";
DROP INDEX IF EXISTS "space_project_brand_id_idx";
ALTER TABLE "space_project" DROP COLUMN IF EXISTS "brand_id";

COMMIT;
