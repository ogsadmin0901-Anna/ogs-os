-- Ogs OS — OGS-141 (CEO-04): quyền "Xem tất cả việc" (work_items.view_all) cho vai trò CEO đã có trên DB.
-- Seed chỉ cấp quyền mặc định cho vai trò CHƯA có quyền nào, nên thêm quyền vào DEFAULT_ROLE_GRANTS.ceo (src/lib/rbac/catalog.ts)
-- không tự tới DB đang chạy. Admin hệ thống tự có quyền này (bypass), không cần cấp.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn: ON CONFLICT DO NOTHING (unique key quyền, unique (roleId, permissionId)).
-- Chỉ chèn, không xoá / sửa dòng nào. Chỉ cấp cho vai trò hệ thống (isSystem, không isAdmin) đúng key 'ceo'.
-- Quyền chưa có trong bảng permission (app chưa khởi động bản mới) → thêm theo catalog trước rồi mới cấp.

INSERT INTO "permission" ("id", "key", "module", "label")
SELECT 'ogs141' || substr(md5(p.key), 1, 20), p.key, p.module, p.label
FROM (VALUES
  ('work_items.view_all', 'workItems', 'Xem tất cả việc: thấy mục Tất cả việc, xem chỉ đọc mọi việc ở mọi space (kể cả space chưa là thành viên, việc có Mức bảo mật)')
) AS p(key, module, label)
ON CONFLICT DO NOTHING;

INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs141' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('ceo', 'work_items.view_all')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;
