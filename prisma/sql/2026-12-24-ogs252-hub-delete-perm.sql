-- Ogs OS — OGS-252 (Anna 24/12): Company Hub — chỉ CEO và People được Xoá tài liệu.
--   Quyền riêng companyHub.delete (xoá tài liệu, mẫu, bài đào tạo, bản tin — ở danh sách và trang chi tiết; máy chủ kiểm ở 4 hàm xoá).
--   Cấp cho vai trò hệ thống ceo (CEO cũ), v63_ceo (CEO V6.3), v63_ppl (People V6.3) và v63_finppl (vai gộp Tài chính & Nhân sự — có
--   mọi quyền của People) = HUB_DELETE_GRANTS / DEFAULT_ROLE_GRANTS ở src/lib/rbac/catalog.ts.
--   Quyền "chỉ gán" (EXPLICIT_ONLY_PERMISSIONS): Admin hệ thống KHÔNG tự có. Thêm / Sửa vẫn theo companyHub.manage như cũ (không đổi).
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn (ON CONFLICT DO NOTHING). Không BEGIN / COMMIT.
-- Chỉ thêm dòng — không sửa, không xoá dữ liệu cũ. Vai trò chưa có trong DB (vd v63_finppl) thì bỏ qua.
-- Quay lui (nếu cần, chạy tay): DELETE FROM "role_permission" WHERE "permissionId" IN (SELECT "id" FROM "permission" WHERE "key" = 'companyHub.delete');

INSERT INTO "permission" ("id", "key", "module", "label")
SELECT 'ogs252' || substr(md5(p.key), 1, 20), p.key, p.module, p.label
FROM (VALUES
  ('companyHub.delete', 'companyHub', 'Xoá tài liệu Company Hub: xoá tài liệu, mẫu, bài đào tạo, bản tin (chỉ CEO và Nhân sự)')
) AS p(key, module, label)
ON CONFLICT DO NOTHING;

INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs252' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('ceo', 'companyHub.delete'),
  ('v63_ceo', 'companyHub.delete'),
  ('v63_ppl', 'companyHub.delete'),
  ('v63_finppl', 'companyHub.delete')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;
