-- Ogs OS — OGS-201 (V6.3 Bổ sung · 08, màn W09): thu quyền Finance của vai trò HR cũ (Anna duyệt 21/12, Q1 chọn A).
-- Chỉ CEO (vai cũ "ceo" + V6.3 "v63_ceo"), Finance / Kế toán ("accountant", "v63_fin") và Admin mở được /finance và gọi API Finance.
-- OGS-87 đã cấp finance.view cho vai trò hệ thống "hr" (prisma/sql/2026-12-10-ogs87-ceo-hr-perms.sql — đã chạy, không sửa file đó);
-- catalog (src/lib/rbac/catalog.ts DEFAULT_ROLE_GRANTS.hr) đã bỏ khoá này. File này xoá các dòng role_permission đang chạy:
--   vai trò hệ thống key 'hr' (isSystem, không phải Admin) × quyền finance.view / finance.manage.
-- Không đụng vai trò khác, không đụng quyền riêng từng người (user_permissions), không xoá vai trò hay người dùng.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn: dòng đã xoá thì không còn gì để xoá. Không BEGIN / COMMIT.
-- Xem trước các dòng sẽ xoá (chỉ đọc, trước khi phát hành): npm run data:v63 -- preview --only OGS-201
--   (mục chỉ xem trước "ogs201-hr-finance-revoke" — src/lib/import/data-fix-ogs201.ts, cùng điều kiện với câu DELETE dưới đây).

DELETE FROM "role_permission" rp
USING "role" r, "permission" p
WHERE rp."roleId" = r."id"
  AND rp."permissionId" = p."id"
  AND r."key" = 'hr' AND r."isSystem" = true AND r."isAdmin" = false
  AND p."key" IN ('finance.view', 'finance.manage');
