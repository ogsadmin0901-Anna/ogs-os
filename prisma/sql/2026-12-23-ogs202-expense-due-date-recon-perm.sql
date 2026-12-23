-- Ogs OS — OGS-202 (V6.3 Bổ sung · 09, màn W09): Finance → Bank Reconciliation + AR & AP Tracker (Anna duyệt 21/12).
--   1. Cột Hạn thanh toán của khoản chi: fin_expense.due_date (DATE, không bắt buộc, mặc định trống) — đúng prisma/schema.prisma
--      (FinExpense.dueDate @map("due_date")); `prisma db push` cũng tạo, ở đây IF NOT EXISTS nên chạy trước hay sau db push đều không lệch.
--      Không điền dữ liệu cho khoản chi cũ (trống = xếp "Chưa đến hạn").
--   2. Quyền riêng finance.recon.view (xem 2 tab + gọi API của 2 tab) — cấp cho vai trò hệ thống ceo, v63_ceo, v63_fin, accountant
--      (= FINANCE_RECON_GRANTS ở src/lib/rbac/catalog.ts). HR cũ và vai khác không có. Admin hệ thống có qua bypass như mọi quyền Finance.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn (IF NOT EXISTS, ON CONFLICT DO NOTHING). Không BEGIN / COMMIT.
-- Chỉ thêm cột / thêm dòng — không sửa, không xoá dữ liệu cũ.
-- Quay lui: prisma/sql/manual/2026-12-23-ogs202-expense-due-date-recon-perm-rollback.sql.

-- ── 1. Hạn thanh toán của khoản chi ────────────────────────────────────────────
ALTER TABLE "fin_expense" ADD COLUMN IF NOT EXISTS "due_date" DATE;

-- ── 2. Quyền finance.recon.view ────────────────────────────────────────────────
INSERT INTO "permission" ("id", "key", "module", "label")
SELECT 'ogs202' || substr(md5(p.key), 1, 20), p.key, p.module, p.label
FROM (VALUES
  ('finance.recon.view', 'finance', 'Xem Bank Reconciliation và AR & AP Tracker: thấy 2 tab ở /finance, gọi API của 2 tab')
) AS p(key, module, label)
ON CONFLICT DO NOTHING;

INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs202' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('ceo', 'finance.recon.view'),
  ('v63_ceo', 'finance.recon.view'),
  ('v63_fin', 'finance.recon.view'),
  ('accountant', 'finance.recon.view')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;
