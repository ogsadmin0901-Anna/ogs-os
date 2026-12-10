-- Ogs OS — OGS-87 (FIX-02): vai trò CEO xem tất cả, vai trò HR xem 05 Finance + tab Phân quyền (chốt của CEO ngày 10/12).
-- Cấp thêm quyền cho 2 vai trò hệ thống đã có trên DB (seed chỉ cấp quyền mặc định cho vai trò CHƯA có quyền nào, nên sửa
-- DEFAULT_ROLE_GRANTS ở src/lib/rbac/catalog.ts không tự tới DB đang chạy):
--   - ceo: mọi quyền *.view (goals, quality, activity, users, roles, products, notifications, ceo, finance, commerce, companyHub,
--          datahub.formula, companyHub.core) + roles.manage. Không thêm quyền sửa nào khác.
--   - hr : finance.view (chỉ xem — finance.manage giữ nguyên) + roles.view. KHÔNG users.view. Không đụng hr_admin.
-- CHẠY TAY sau khi phát hành, staging trước rồi production:
--   npx prisma db execute --file prisma/sql/2026-12-10-ogs87-ceo-hr-perms.sql --schema prisma/schema.prisma
-- Chỉ chèn, không xoá / sửa dòng nào. Chạy lại an toàn: ON CONFLICT DO NOTHING (unique key quyền, unique (roleId, permissionId)) — không tạo dòng trùng.
-- Quyền chưa có trong bảng permission (app chưa khởi động bản mới) → thêm theo catalog trước rồi mới cấp.
-- Lưu ý: nếu Admin đã gỡ một trong các quyền dưới khỏi vai trò CEO / HR thì chạy file này sẽ cấp lại (CEO đã chốt cấp).
-- Chỉ cấp cho vai trò hệ thống (isSystem) đúng key 'ceo' / 'hr' — vai trò tự tạo trùng key thì bỏ qua.

INSERT INTO "permission" ("id", "key", "module", "label")
SELECT 'ogs87' || substr(md5(p.key), 1, 20), p.key, p.module, p.label
FROM (VALUES
  ('goals.view', 'goals', 'Xem Goals (thấy menu)'),
  ('quality.view', 'quality', 'Xem Quality (thấy menu)'),
  ('activity.view', 'activity', 'Xem Activity (thấy menu)'),
  ('users.view', 'users', 'Xem Users (thấy menu)'),
  ('roles.view', 'roles', 'Xem Roles & phân quyền (thấy menu)'),
  ('roles.manage', 'roles', 'Tạo / sửa role, chỉnh phân quyền, gán role cho user'),
  ('products.view', 'products', 'Xem Products (thấy menu)'),
  ('notifications.view', 'notifications', 'Vào trang Gửi thông báo + xem lịch sử đã gửi (thấy menu)'),
  ('ceo.view', 'ceo', 'Xem Tổng quan CEO (thấy menu, mở trang, danh sách chung, Xuất CSV)'),
  ('finance.view', 'finance', 'Xem Finance: thấy mục 05, mở /finance, xem số tiền, công nợ, chi tiết'),
  ('commerce.view', 'commerce', 'Xem Commerce Operations: thấy mục 04, mở /commerce, xem hồ sơ vận hành, chiến dịch Ads, số liệu, log thay đổi'),
  ('datahub.formula.view', 'datahub', 'Xem công thức nội bộ (công thức KPI, công thức các trường tự tính)'),
  ('companyHub.view', 'companyHub', 'Xem Company Hub: thấy mục 08, xem tài liệu Nội bộ và Có thể chia sẻ'),
  ('companyHub.core.view', 'companyHub', 'Xem tài liệu Nội bộ cốt lõi của Company Hub: thấy, tạo và sửa bản ghi Nội bộ cốt lõi')
) AS p(key, module, label)
ON CONFLICT DO NOTHING;

INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs87' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('ceo', 'goals.view'),
  ('ceo', 'quality.view'),
  ('ceo', 'activity.view'),
  ('ceo', 'users.view'),
  ('ceo', 'roles.view'),
  ('ceo', 'roles.manage'),
  ('ceo', 'products.view'),
  ('ceo', 'notifications.view'),
  ('ceo', 'ceo.view'),
  ('ceo', 'finance.view'),
  ('ceo', 'commerce.view'),
  ('ceo', 'datahub.formula.view'),
  ('ceo', 'companyHub.view'),
  ('ceo', 'companyHub.core.view'),
  ('hr', 'finance.view'),
  ('hr', 'roles.view')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;
