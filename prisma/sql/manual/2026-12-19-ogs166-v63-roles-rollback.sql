-- Ogs OS — QUAY LUI OGS-166 (vai trò V6.3, team, quyền riêng, audit_log). CHẠY TAY khi cần bỏ phần mới — phát hành KHÔNG tự chạy file
-- trong prisma/sql/manual/. Chỉ bỏ phần OGS-166 thêm (phương án A): cột / bảng mới, 5 role v63_* và khoá quyền V6.3; dữ liệu cũ
-- (User.role, role / quyền cũ) không đổi.
--   npx prisma db execute --file prisma/sql/manual/2026-12-19-ogs166-v63-roles-rollback.sql --schema prisma/schema.prisma
-- Sau đó: bỏ model Team / UserPermission / AuditLog + cột v63Role / teamId khỏi prisma/schema.prisma và triển khai bản code trước
-- OGS-166 (nếu không, db push lần sau tạo lại bảng rỗng). MẤT dữ liệu của phần mới (vai trò V6.3 đã gán, team, quyền riêng, nhật ký) —
-- sao lưu trước nếu cần giữ: pg_dump -t teams -t user_permissions -t audit_log.

BEGIN;

-- 5 role V6.3: gỡ gán + quyền (cascade theo khoá ngoại) rồi xoá role.
DELETE FROM "user_role_assignment" WHERE "roleId" IN (SELECT "id" FROM "role" WHERE "key" IN ('v63_ceo', 'v63_mgr', 'v63_staff', 'v63_fin', 'v63_ppl'));
DELETE FROM "role_permission" WHERE "roleId" IN (SELECT "id" FROM "role" WHERE "key" IN ('v63_ceo', 'v63_mgr', 'v63_staff', 'v63_fin', 'v63_ppl'));
DELETE FROM "role" WHERE "key" IN ('v63_ceo', 'v63_mgr', 'v63_staff', 'v63_fin', 'v63_ppl');

-- Khoá quyền chỉ V6.3 dùng (role cũ không được cấp các khoá này).
DELETE FROM "role_permission" WHERE "permissionId" IN (SELECT "id" FROM "permission" WHERE "key" IN (
  'ceo.overview', 'modulemap.view', 'people.view', 'clients.view', 'clients.view_all', 'clients.edit', 'client.create', 'brand.create',
  'commercial_ops.view', 'prj.issue', 'money.collected.view', 'contract.value.view', 'task.approve_submit', 'task.approve_final'));
DELETE FROM "permission" WHERE "key" IN (
  'ceo.overview', 'modulemap.view', 'people.view', 'clients.view', 'clients.view_all', 'clients.edit', 'client.create', 'brand.create',
  'commercial_ops.view', 'prj.issue', 'money.collected.view', 'contract.value.view', 'task.approve_submit', 'task.approve_final');

-- Cột + bảng mới.
ALTER TABLE "user" DROP CONSTRAINT IF EXISTS "user_v63_role_chk";
ALTER TABLE "user" DROP CONSTRAINT IF EXISTS "user_team_id_fkey";
DROP INDEX IF EXISTS "user_team_id_idx";
ALTER TABLE "user" DROP COLUMN IF EXISTS "team_id";
ALTER TABLE "user" DROP COLUMN IF EXISTS "v63_role";
DROP TABLE IF EXISTS "user_permissions";
DROP TABLE IF EXISTS "audit_log";
DROP TABLE IF EXISTS "teams";

COMMIT;
