-- Ogs OS — OGS-272 (Anna 26/12): bỏ vai "Kinh doanh & Vận hành", gộp vào "Quản lý kinh doanh" — vai Quản lý kinh doanh (role v63_mgr)
-- được thêm quyền Vận hành thương mại xem + sửa (commerce.view, commerce.manage — có mục menu trái). KHÔNG thêm Gửi OT (ot.submit):
-- Thiên An 26/12 "Quản lý thì không được submit OT". Áp cho MỌI Quản lý kinh doanh = V63_MGR_EXTRA_GRANTS / DEFAULT_ROLE_GRANTS.v63_mgr ở src/lib/rbac/catalog.ts.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn (ON CONFLICT DO NOTHING). Không BEGIN / COMMIT.
-- Chỉ thêm dòng — không sửa, không xoá dữ liệu cũ. Role / quyền chưa có trong DB thì bỏ qua. Id 'ogs272…' cố định, trùng với file chạy tay
-- prisma/sql/manual/2026-12-26-ogs272-1-doi-vai.sql (chạy file nào trước cũng chỉ thêm 1 lần).
-- Đổi vai từng người (salesops → mgr) KHÔNG nằm ở đây: file chạy tay …-ogs272-1-doi-vai.sql (Anna duyệt file 0 xem trước).
-- Quay lui (chạy tay): prisma/sql/manual/2026-12-26-ogs272-1-doi-vai-rollback.sql — chỉ gỡ các dòng id 'ogs272…'.

INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs272' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('v63_mgr', 'commerce.view'),
  ('v63_mgr', 'commerce.manage')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;
