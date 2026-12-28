-- Ogs OS — OGS-322: quyền Xoá Khách hàng / Nhãn hàng — chỉ CEO V6.3 (Anna 27/12: "Chỉ CEO có quyền này").
-- Không đổi bảng, không đụng dữ liệu cũ. Chỉ thêm khoá quyền client.delete và cấp cho vai CEO (V6.3) — = V63_CLIENT_DELETE_GRANTS ở
-- src/lib/rbac/catalog.ts. Quyền "chỉ gán" (EXPLICIT_ONLY_PERMISSIONS): Admin hệ thống KHÔNG tự có. Máy chủ còn kiểm thêm "là CEO V6.3"
-- (isSystemCeoUser — người thật, không bot / MCP) và đếm dữ liệu liên quan trước khi xoá (src/lib/crm/client-delete-server.ts).
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn (ON CONFLICT DO NOTHING). Không BEGIN / COMMIT.

INSERT INTO "permission" ("id", "key", "module", "label")
SELECT 'ogs322' || substr(md5(p.key), 1, 20), p.key, p.module, p.label
FROM (VALUES
  ('client.delete', 'clients', 'Xoá Khách hàng / Nhãn hàng không có dữ liệu liên quan (chỉ CEO V6.3, Admin không tự có)')
) AS p(key, module, label)
ON CONFLICT DO NOTHING;

INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs322' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('v63_ceo', 'client.delete')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;
