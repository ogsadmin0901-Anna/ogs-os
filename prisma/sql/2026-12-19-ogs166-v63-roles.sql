-- Ogs OS — OGS-166 (V6.3 P1 · 01): nền vai trò V6.3, team, quyền riêng, nhật ký. Phương án A (Anna duyệt 19/12): CHỈ THÊM, không sửa /
-- xoá dữ liệu cũ, giữ cột vai trò cũ (User.role). Quay lui: prisma/sql/manual/2026-12-19-ogs166-v63-roles-rollback.sql.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy trước hoặc sau `prisma db push` đều được (cột / bảng / index / khoá ngoại tạo bằng
-- IF NOT EXISTS, đúng tên Prisma đặt — db push sau đó không thấy lệch). Chạy lại an toàn (IF NOT EXISTS, ON CONFLICT DO NOTHING).
--   1. Cột User.v63_role (CHECK 5 mã) + User.team_id; bảng teams, user_permissions (UNIQUE một phần: 1 dòng còn hiệu lực / người × quyền),
--      audit_log.
--   2. Khoá quyền V6.3 mới (theo catalog src/lib/rbac/catalog.ts) — app khởi động bản mới cũng tự thêm, ở đây thêm trước để cấp được.
--   3. 5 role hệ thống v63_ceo, v63_mgr, v63_staff, v63_fin, v63_ppl + quyền theo bảng quyền spec mục 8 (= V63_ROLE_GRANTS của
--      catalog.ts; test src/lib/rbac/v63-grants.test.ts so khớp). Không gán role cho ai: người dùng cũ giữ menu + quyền như trước.

-- ── 1. Cột + bảng ───────────────────────────────────────────────────────────────
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "v63_role" VARCHAR(10);
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "team_id" VARCHAR(30);

CREATE TABLE IF NOT EXISTS "teams" (
    "id" VARCHAR(30) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "manager_id" VARCHAR(30),
    "archived_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" VARCHAR(30),
    "updated_at" TIMESTAMPTZ NOT NULL,
    "updated_by" VARCHAR(30),
    CONSTRAINT "teams_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "user_permissions" (
    "id" VARCHAR(30) NOT NULL,
    "user_id" VARCHAR(30) NOT NULL,
    "permission" VARCHAR(80) NOT NULL,
    "granted_by" VARCHAR(30),
    "granted_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" VARCHAR(30),
    "updated_at" TIMESTAMPTZ NOT NULL,
    "updated_by" VARCHAR(30),
    CONSTRAINT "user_permissions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "audit_log" (
    "id" VARCHAR(30) NOT NULL,
    "actor_id" VARCHAR(30),
    "action" VARCHAR(60) NOT NULL,
    "entity_type" VARCHAR(40) NOT NULL,
    "entity_id" VARCHAR(30) NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "user_team_id_idx" ON "user"("team_id");
CREATE INDEX IF NOT EXISTS "teams_manager_id_idx" ON "teams"("manager_id");
CREATE INDEX IF NOT EXISTS "user_permissions_user_id_idx" ON "user_permissions"("user_id");
CREATE INDEX IF NOT EXISTS "audit_log_entity_type_entity_id_created_at_idx" ON "audit_log"("entity_type", "entity_id", "created_at");
CREATE INDEX IF NOT EXISTS "audit_log_actor_id_created_at_idx" ON "audit_log"("actor_id", "created_at");
-- Mỗi (người, quyền) tối đa 1 dòng còn hiệu lực (cũng có trong bootstrap.sql — db push không tạo được index một phần).
CREATE UNIQUE INDEX IF NOT EXISTS "user_permissions_active_uq" ON "user_permissions" ("user_id", "permission") WHERE "revoked_at" IS NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_team_id_fkey') THEN
    ALTER TABLE "user" ADD CONSTRAINT "user_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'teams_manager_id_fkey') THEN
    ALTER TABLE "teams" ADD CONSTRAINT "teams_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'user_permissions_user_id_fkey') THEN
    ALTER TABLE "user_permissions" ADD CONSTRAINT "user_permissions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Mã vai trò V6.3 cố định (src/lib/rbac/v63-model.ts V63_ROLES). Bot (enum SYSTEM) không nhận vai trò V6.3.
DO $$ BEGIN
  ALTER TABLE "user" ADD CONSTRAINT "user_v63_role_chk"
    CHECK ("v63_role" IS NULL OR ("v63_role" IN ('ceo', 'mgr', 'staff', 'fin', 'ppl') AND "role"::text <> 'SYSTEM'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── 2. Khoá quyền V6.3 ──────────────────────────────────────────────────────────
INSERT INTO "permission" ("id", "key", "module", "label")
SELECT 'ogs166' || substr(md5(p.key), 1, 20), p.key, p.module, p.label
FROM (VALUES
  ('ceo.overview', 'ceo', 'Xem CEO Overview (trang tổng quan của CEO)'),
  ('modulemap.view', 'roles', 'Xem Bản đồ module & quyền'),
  ('people.view', 'people', 'Xem People: thấy mục People và Trang chủ People'),
  ('clients.view', 'clients', 'Xem Clients: thấy mục Clients (Manager / Staff: khách team mình)'),
  ('clients.view_all', 'clients', 'Xem toàn bộ khách của mọi team'),
  ('clients.edit', 'clients', 'Sửa hồ sơ khách (CUS)'),
  ('client.create', 'clients', 'Tạo Client'),
  ('brand.create', 'clients', 'Tạo Brand'),
  ('commercial_ops.view', 'commercialOps', 'Xem Commercial Operations'),
  ('prj.issue', 'commercialOps', 'Cấp mã PRJ'),
  ('money.collected.view', 'finance', 'Xem Đã thu, Còn phải thu, Ngân sách'),
  ('contract.value.view', 'finance', 'Xem Giá trị hợp đồng (Manager / Staff: trong phạm vi)'),
  ('task.approve_submit', 'approvals', 'Duyệt việc để trình lên CEO (Manager)'),
  ('task.approve_final', 'approvals', 'Duyệt cuối (CEO)')
) AS p(key, module, label)
ON CONFLICT DO NOTHING;

-- ── 3. 5 role V6.3 + quyền ──────────────────────────────────────────────────────
INSERT INTO "role" ("id", "key", "name", "description", "isSystem", "isAdmin", "sortOrder", "updatedAt")
SELECT 'ogs166' || substr(md5(r.key), 1, 20), r.key, r.name, r.description, true, false, r.sort_order, CURRENT_TIMESTAMP
FROM (VALUES
  ('v63_ceo', 'CEO (V6.3)', 'V6.3: CEO — xem toàn bộ, duyệt cuối', 20),
  ('v63_mgr', 'Commercial Manager (V6.3)', 'V6.3: quản lý khách của team, tạo Client / Brand, duyệt để trình', 21),
  ('v63_staff', 'Commercial Staff (V6.3)', 'V6.3: làm việc với khách của team mình', 22),
  ('v63_fin', 'Finance (V6.3)', 'V6.3: Finance, Commercial Operations, xem toàn bộ khách (chỉ đọc), cấp PRJ', 23),
  ('v63_ppl', 'People (V6.3)', 'V6.3: People (nhân sự)', 24)
) AS r(key, name, description, sort_order)
ON CONFLICT ("key") DO NOTHING;

-- Chỉ cấp cho đúng role hệ thống v63_* (isSystem, không isAdmin). Role cũ không đổi.
INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs166' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('v63_ceo', 'ceo.overview'),
  ('v63_ceo', 'ceo.view'),
  ('v63_ceo', 'datahub.view'),
  ('v63_ceo', 'modulemap.view'),
  ('v63_ceo', 'finance.view'),
  ('v63_ceo', 'people.view'),
  ('v63_ceo', 'hr.view'),
  ('v63_ceo', 'hr.manage'),
  ('v63_ceo', 'clients.view'),
  ('v63_ceo', 'clients.view_all'),
  ('v63_ceo', 'clients.edit'),
  ('v63_ceo', 'client.create'),
  ('v63_ceo', 'brand.create'),
  ('v63_ceo', 'commercial_ops.view'),
  ('v63_ceo', 'prj.issue'),
  ('v63_ceo', 'money.collected.view'),
  ('v63_ceo', 'contract.value.view'),
  ('v63_ceo', 'task.approve_final'),
  ('v63_ceo', 'projects.view'),
  ('v63_ceo', 'work_items.view_all'),
  ('v63_ceo', 'users.view'),
  ('v63_ceo', 'roles.view'),
  ('v63_ceo', 'companyHub.view'),
  ('v63_mgr', 'clients.view'),
  ('v63_mgr', 'clients.edit'),
  ('v63_mgr', 'client.create'),
  ('v63_mgr', 'brand.create'),
  ('v63_mgr', 'contract.value.view'),
  ('v63_mgr', 'task.approve_submit'),
  ('v63_mgr', 'companyHub.view'),
  ('v63_staff', 'clients.view'),
  ('v63_staff', 'clients.edit'),
  ('v63_staff', 'contract.value.view'),
  ('v63_staff', 'companyHub.view'),
  ('v63_fin', 'finance.view'),
  ('v63_fin', 'finance.manage'),
  ('v63_fin', 'clients.view'),
  ('v63_fin', 'clients.view_all'),
  ('v63_fin', 'commercial_ops.view'),
  ('v63_fin', 'prj.issue'),
  ('v63_fin', 'money.collected.view'),
  ('v63_fin', 'contract.value.view'),
  ('v63_fin', 'companyHub.view'),
  ('v63_ppl', 'people.view'),
  ('v63_ppl', 'hr.view'),
  ('v63_ppl', 'hr.manage'),
  ('v63_ppl', 'companyHub.view')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;
