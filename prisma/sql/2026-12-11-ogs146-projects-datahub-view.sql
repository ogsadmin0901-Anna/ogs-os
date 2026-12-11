-- Ogs OS — OGS-146 (PERM-05): quyền "Xem Dự án & Công việc" (projects.view), "Xem Data Hub" (datahub.view) và "Xem Nhân sự & Phân
-- quyền" (hr.view) cho vai trò CEO đã có trên DB. Vai trò có hr.manage (HR, HR Admin) tự vào được Nhân sự, không cần hr.view.
-- Seed chỉ cấp quyền mặc định cho vai trò CHƯA có quyền nào, nên thêm quyền vào DEFAULT_ROLE_GRANTS.ceo (src/lib/rbac/catalog.ts)
-- không tự tới DB đang chạy. Admin hệ thống tự có 2 quyền này (bypass), không cần cấp. Vai trò khác (vd vai trò của Bình) bật tay ở
-- tab Phân quyền.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn: ON CONFLICT DO NOTHING (unique key quyền, unique (roleId, permissionId)).
-- Chỉ chèn, không xoá / sửa dòng nào. Chỉ cấp cho vai trò hệ thống (isSystem, không isAdmin) đúng key 'ceo'.
-- Quyền chưa có trong bảng permission (app chưa khởi động bản mới) → thêm theo catalog trước rồi mới cấp.

INSERT INTO "permission" ("id", "key", "module", "label")
SELECT 'ogs146' || substr(md5(p.key), 1, 20), p.key, p.module, p.label
FROM (VALUES
  ('projects.view', 'projects', 'Xem Dự án & Công việc: thấy mục Dự án & Công việc, vào các space loại Dự án (Scrum) mình là thành viên'),
  ('datahub.view', 'datahub', 'Xem Data Hub: thấy mục Data Hub, mở trang Data Hub'),
  ('hr.view', 'hr', 'Xem Nhân sự & Phân quyền: thấy mục Nhân sự & Phân quyền, xem danh sách nhân viên, sơ đồ tổ chức, hồ sơ người khác')
) AS p(key, module, label)
ON CONFLICT DO NOTHING;

INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs146' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('ceo', 'projects.view'),
  ('ceo', 'datahub.view'),
  ('ceo', 'hr.view')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;
