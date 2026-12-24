-- Ogs OS — QUAY LUI phần chuyển liên kết cũ của OGS-250 (dòng khớp "OS (cũ)" trong fin_bank_match). CHẠY TAY khi cần — phát hành KHÔNG
-- tự chạy file trong prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-24-ogs250-bank-match-rollback.sql --schema prisma/schema.prisma
-- Chỉ xoá các dòng file prisma/sql/2026-12-24-ogs250-bank-sheet05-06.sql (và form chặng thu / khoản chi) tạo từ liên kết cũ
-- (legacy_ref "leg:<id>" / "exp:<id>"). Liên kết cũ chặng thu / khoản chi → giao dịch NH KHÔNG bị đụng (Đã thu / Đã trả giữ nguyên).
-- Dòng khớp "Thủ công", cột mới của giao dịch NH, bảng fin_bank_month_statement giữ nguyên. Bộ đếm MAT không kéo lùi (mã đã cấp không dùng lại).
-- Chạy lại file chính sau khi quay lui → tạo lại dòng "OS (cũ)" với mã MAT mới. Chạy lại nhiều lần vẫn an toàn.
-- Xem trước số dòng sẽ xoá:
--   SELECT count(*) FROM fin_bank_match WHERE source = 'OS (cũ)' AND legacy_ref IS NOT NULL;

BEGIN;

DELETE FROM "fin_bank_match" WHERE "source" = 'OS (cũ)' AND "legacy_ref" IS NOT NULL;

COMMIT;
