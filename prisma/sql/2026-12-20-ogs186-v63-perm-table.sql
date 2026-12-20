-- Ogs OS — OGS-186 (V6.3 P1 · 18): quyền 5 vai trò V6.3 theo bảng Anna chốt 20/12 (8 cột: Tất cả việc · Tổng quan CEO · Tài chính ·
-- Hệ thống · Company Hub · Clients · People · Duyệt việc). CHỈ sửa role_permission của 5 role hệ thống v63_* — role cũ, quyền cấp riêng
-- từng người (user_permissions), bảng permission KHÔNG đổi (khoá commercial_ops.view vẫn còn trong danh mục).
-- Quay lui: prisma/sql/manual/2026-12-20-ogs186-v63-perm-table-rollback.sql.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn (DELETE theo điều kiện, INSERT … ON CONFLICT DO NOTHING).
--   CEO                 = cả 8 cột
--   Commercial Manager  = Company Hub, Clients, Duyệt việc
--   Commercial Staff    = Company Hub, Clients
--   Finance             = Tài chính, Company Hub, Clients
--   People              = Company Hub, People
-- Khoá vào phân hệ của từng cột: src/lib/rbac/v63-role-matrix-model.ts (V63_MATRIX_COLUMNS); bảng quyền: V63_ROLE_GRANTS (catalog.ts).
-- Test src/lib/rbac/v63-grants.test.ts so khớp file này với 2 nơi đó.

-- ── 1. Bỏ Commercial Operations: gỡ commercial_ops.view khỏi CEO và Finance V6.3 ─────────────────────────────────
DELETE FROM "role_permission" rp
USING "role" r, "permission" p
WHERE rp."roleId" = r."id" AND rp."permissionId" = p."id"
  AND r."isSystem" = true AND r."isAdmin" = false
  AND r."key" IN ('v63_ceo', 'v63_fin')
  AND p."key" = 'commercial_ops.view';

-- ── 2. Phòng hờ: Commercial Manager / Staff không vào Tài chính (finance.*) ─────────────────────────────────────
DELETE FROM "role_permission" rp
USING "role" r, "permission" p
WHERE rp."roleId" = r."id" AND rp."permissionId" = p."id"
  AND r."isSystem" = true AND r."isAdmin" = false
  AND r."key" IN ('v63_mgr', 'v63_staff')
  AND p."key" LIKE 'finance.%';

-- ── 3. Phòng hờ: gỡ khoá vào phân hệ ở các ô "–" của bảng (vai không được vào cột đó) ────────────────────────────
DELETE FROM "role_permission" rp
USING "role" r, "permission" p, (VALUES
  ('v63_mgr', 'work_items.view_all'),
  ('v63_mgr', 'ceo.overview'),
  ('v63_mgr', 'finance.view'),
  ('v63_mgr', 'finance.manage'),
  ('v63_mgr', 'datahub.view'),
  ('v63_mgr', 'people.view'),
  ('v63_staff', 'work_items.view_all'),
  ('v63_staff', 'ceo.overview'),
  ('v63_staff', 'finance.view'),
  ('v63_staff', 'finance.manage'),
  ('v63_staff', 'datahub.view'),
  ('v63_staff', 'people.view'),
  ('v63_staff', 'task.approve_submit'),
  ('v63_staff', 'task.approve_final'),
  ('v63_fin', 'work_items.view_all'),
  ('v63_fin', 'ceo.overview'),
  ('v63_fin', 'datahub.view'),
  ('v63_fin', 'people.view'),
  ('v63_fin', 'task.approve_submit'),
  ('v63_fin', 'task.approve_final'),
  ('v63_ppl', 'work_items.view_all'),
  ('v63_ppl', 'ceo.overview'),
  ('v63_ppl', 'finance.view'),
  ('v63_ppl', 'finance.manage'),
  ('v63_ppl', 'datahub.view'),
  ('v63_ppl', 'clients.view'),
  ('v63_ppl', 'task.approve_submit'),
  ('v63_ppl', 'task.approve_final')
) AS d(role_key, perm_key)
WHERE rp."roleId" = r."id" AND rp."permissionId" = p."id"
  AND r."isSystem" = true AND r."isAdmin" = false
  AND r."key" = d.role_key AND p."key" = d.perm_key;

-- ── 4. Đảm bảo các ô ✓ của bảng: cấp khoá vào phân hệ nếu còn thiếu ─────────────────────────────────────────────
INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs186' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('v63_ceo', 'work_items.view_all'),
  ('v63_ceo', 'ceo.overview'),
  ('v63_ceo', 'finance.view'),
  ('v63_ceo', 'datahub.view'),
  ('v63_ceo', 'companyHub.view'),
  ('v63_ceo', 'clients.view'),
  ('v63_ceo', 'people.view'),
  ('v63_ceo', 'task.approve_final'),
  ('v63_mgr', 'companyHub.view'),
  ('v63_mgr', 'clients.view'),
  ('v63_mgr', 'task.approve_submit'),
  ('v63_staff', 'companyHub.view'),
  ('v63_staff', 'clients.view'),
  ('v63_fin', 'finance.view'),
  ('v63_fin', 'finance.manage'),
  ('v63_fin', 'companyHub.view'),
  ('v63_fin', 'clients.view'),
  ('v63_ppl', 'companyHub.view'),
  ('v63_ppl', 'people.view')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;
