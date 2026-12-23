-- Ogs OS — QUAY LUI OGS-202 (Hạn thanh toán của khoản chi + quyền finance.recon.view). CHẠY TAY khi cần bỏ phần này — phát hành KHÔNG
-- tự chạy file trong prisma/sql/manual/.
--   npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs202-expense-due-date-recon-perm-rollback.sql --schema prisma/schema.prisma
-- Mất Hạn thanh toán đã nhập của mọi khoản chi. Cần giữ thì sao lưu trước:
--   psql … -c "\copy (SELECT id, code, due_date FROM fin_expense WHERE due_date IS NOT NULL) TO 'ogs202-expense-due-date.csv' CSV HEADER"
-- Triển khai bản code trước OGS-202 TRƯỚC (schema.prisma không còn FinExpense.dueDate, catalog không còn finance.recon.view) — nếu không,
-- lần db push sau tạo lại cột rỗng và app khởi động nạp lại khoá quyền.
-- Quyền cấp riêng từng người (user_permissions) KHÔNG xoá (bảng đó thu hồi bằng revoked_at) — khoá không còn trong catalog thì app bỏ qua.
-- Chạy lại nhiều lần vẫn an toàn. Không đụng bảng nào khác.

BEGIN;

DELETE FROM "role_permission" rp
USING "permission" p
WHERE rp."permissionId" = p."id" AND p."key" = 'finance.recon.view';

DELETE FROM "permission" WHERE "key" = 'finance.recon.view';

ALTER TABLE "fin_expense" DROP COLUMN IF EXISTS "due_date";

COMMIT;
