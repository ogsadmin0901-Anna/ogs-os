-- Ogs OS — OGS-174 (V6.3 P1 · 09): quyền xem việc / khách theo Không gian + team.
-- 1. Cột "team_id" trên khách (crm_customer) → phòng ban (hr_department), cùng danh mục với work_item.team_id (OGS-171). db push thường
--    đã tạo cột / khoá / index; các lệnh dưới chạy lại an toàn (IF NOT EXISTS / kiểm pg_constraint).
--    KHÔNG gán team cho khách cũ (Anna chốt 19/12: không suy ra từ phòng ban của người phụ trách — CEO / Admin gắn team ở đầu hồ sơ khách
--    sau khi phát hành). Khách chưa gắn team: chỉ CEO, Finance, người phụ trách thấy.
-- 2. Vai trò toàn app "Commercial Manager" (key commercial_manager) = Manager của bảng quyền V6.3 — không gán cho ai (gán tay ở Tài khoản &
--    quyền). Quyền mặc định như Business Development (DEFAULT_ROLE_GRANTS.commercial_manager ở src/lib/rbac/catalog.ts), chỉ cấp khi vai trò
--    chưa có quyền nào. Vai trò Admin đã xoá (nhật ký role_change_log field = 'delete') thì không tạo lại.
-- Phát hành tự chạy file này 1 lần (sau db push). Không BEGIN / COMMIT.

ALTER TABLE "crm_customer" ADD COLUMN IF NOT EXISTS "team_id" VARCHAR(30);

CREATE INDEX IF NOT EXISTS "crm_customer_team_id_idx" ON "crm_customer"("team_id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'crm_customer_team_id_fkey') THEN
    ALTER TABLE "crm_customer"
      ADD CONSTRAINT "crm_customer_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "hr_department"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

INSERT INTO "role" ("id", "key", "name", "description", "isSystem", "isAdmin", "sortOrder", "createdAt", "updatedAt")
SELECT 'ogs174' || substr(md5('commercial_manager'), 1, 20), 'commercial_manager', 'Commercial Manager',
       'Quản lý thương mại: xem việc và khách của team mình', true, false, 9, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
WHERE NOT EXISTS (SELECT 1 FROM "role" WHERE "key" = 'commercial_manager')
  AND NOT EXISTS (SELECT 1 FROM "role_change_log" WHERE "roleKey" = 'commercial_manager' AND "field" = 'delete');

INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs174' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM "role" r
JOIN "permission" p ON p."key" IN ('spaces.create', 'goals.edit_own', 'goals.view', 'activity.view', 'products.view', 'companyHub.view')
WHERE r."key" = 'commercial_manager'
  AND NOT EXISTS (SELECT 1 FROM "role_permission" rp WHERE rp."roleId" = r."id")
ON CONFLICT DO NOTHING;
