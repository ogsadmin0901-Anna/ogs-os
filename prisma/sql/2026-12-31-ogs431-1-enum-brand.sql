-- Ogs OS — OGS-431 (file 1/2): thêm kiểu ô "BRAND" cho cột bảng link (enum CustomerWorkingLinkColumnType) — dùng cho cột Brand của
-- Working File Tài chính (file 2: 2026-12-31-ogs431-2-working-link-brand-date.sql).
-- `prisma db push` (chạy trước file này khi phát hành) thường đã thêm giá trị từ prisma/schema.prisma; ở đây IF NOT EXISTS để DB nào thiếu
-- vẫn có. Postgres không cho DÙNG giá trị enum mới trong cùng transaction vừa thêm nó → phần thêm cột Brand nằm ở file 2 (transaction riêng).
-- Không đụng dòng dữ liệu nào. Giá trị enum đã thêm không xoá được (quay lui = thôi dùng).
-- Phát hành tự chạy 1 lần. Chạy lại an toàn. Không BEGIN / COMMIT.

ALTER TYPE "CustomerWorkingLinkColumnType" ADD VALUE IF NOT EXISTS 'BRAND';
