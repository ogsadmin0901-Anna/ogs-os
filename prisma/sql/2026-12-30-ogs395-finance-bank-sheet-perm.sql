-- Ogs OS — OGS-395 (Anna 29/12 "Làm, giữ công thức"): tab Giao dịch NH + tab Đối soát — nút "Nhập từ Sheet" và "Xuất Excel (FO)".
--   Quyền riêng finance.bank.sheet (nhập file FO sheet 05 + 06, xuất file 2 sheet giữ công thức; máy chủ kiểm ở action + route xuất).
--   Cấp cho vai trò hệ thống ceo (CEO cũ), v63_ceo (CEO V6.3), v63_fin (Finance V6.3) và v63_finppl (vai gộp Tài chính & Nhân sự — có
--   mọi quyền của Finance) = FINANCE_BANK_SHEET_GRANTS / DEFAULT_ROLE_GRANTS ở src/lib/rbac/catalog.ts. Kế toán (accountant) KHÔNG có.
--   Admin hệ thống có qua bypass như mọi quyền Finance.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn (ON CONFLICT DO NOTHING). Không BEGIN / COMMIT.
-- Chỉ thêm dòng — không sửa, không xoá dữ liệu cũ. Vai trò chưa có trong DB (vd v63_finppl) thì bỏ qua.
-- Quay lui (nếu cần, chạy tay): DELETE FROM "role_permission" WHERE "permissionId" IN (SELECT "id" FROM "permission" WHERE "key" = 'finance.bank.sheet');

INSERT INTO "permission" ("id", "key", "module", "label")
SELECT 'ogs395' || substr(md5(p.key), 1, 20), p.key, p.module, p.label
FROM (VALUES
  ('finance.bank.sheet', 'finance', 'Nhập từ Sheet / Xuất Excel file FO (sheet 05, 06) ở tab Giao dịch NH và tab Đối soát')
) AS p(key, module, label)
ON CONFLICT DO NOTHING;

INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs395' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('ceo', 'finance.bank.sheet'),
  ('v63_ceo', 'finance.bank.sheet'),
  ('v63_fin', 'finance.bank.sheet'),
  ('v63_finppl', 'finance.bank.sheet')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;
