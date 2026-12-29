-- Ogs OS — OGS-355 (file 1/2): thêm giá trị enum cho mẫu không gian "Đơn giản" + Không gian General.
--   SpaceType     + SIMPLE   (mẫu Đơn giản — space General mã GEN)
--   WorkArea      + GENERAL  (Không gian thứ 5 của việc)
--   WorkWorkspace + general  (workspace của việc General)
-- `prisma db push` (chạy trước file này khi phát hành) thường đã thêm 3 giá trị từ prisma/schema.prisma; ở đây IF NOT EXISTS để DB nào
-- thiếu (vd db push dừng) vẫn có. Postgres không cho DÙNG giá trị enum mới trong cùng transaction vừa thêm nó → phần chuyển dữ liệu nằm ở
-- file 2 (2026-12-29-ogs355-2-space-general.sql), chạy ở transaction riêng sau file này.
-- Giá trị enum đã thêm không xoá được — quay lui (prisma/sql/manual/2026-12-29-ogs355-rollback.sql) chỉ thôi dùng.
-- Phát hành tự chạy 1 lần. Chạy lại an toàn. Không BEGIN / COMMIT.

ALTER TYPE "SpaceType" ADD VALUE IF NOT EXISTS 'SIMPLE';
ALTER TYPE "WorkArea" ADD VALUE IF NOT EXISTS 'GENERAL';
ALTER TYPE "WorkWorkspace" ADD VALUE IF NOT EXISTS 'general';
