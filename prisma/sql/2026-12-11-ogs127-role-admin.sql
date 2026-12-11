-- Ogs OS — OGS-127 (HR-05): Admin đổi tên / màu / mô tả, xoá role + đổi tên role "Sale" thành "Business Development".
-- 1. Cột màu role ("color", key bảng màu ở src/lib/rbac/role-admin-model.ts; null = màu tự tính theo key như trước).
-- 2. Bảng nhật ký đổi role (role_change_log): ai đổi, lúc nào, trường nào, cũ → mới. Không khoá ngoại (giữ khi role bị xoá).
-- 3. Đổi tên role hệ thống key 'sale' → "Business Development". Mã nội bộ 'sale' và quyền (role_permission) giữ nguyên.
--    Chỉ đổi khi role còn đúng tên cũ "Sale" (Admin đã tự đặt tên khác thì giữ). Có ghi 1 dòng nhật ký (người đổi = null: file SQL).
-- Phát hành tự chạy file này 1 lần (sau db push — db push thường đã tạo cột / bảng; mọi lệnh dưới chạy lại an toàn).
-- Thứ tự: code trước (bước đồng bộ không còn ghi đè tên role), rồi SQL — staging trước, production sau. Chạy tay:
--   npx prisma db execute --file prisma/sql/2026-12-11-ogs127-role-admin.sql --schema prisma/schema.prisma
-- Tên khoá / index đúng tên Prisma đặt cho model RoleChangeLog.

ALTER TABLE "role" ADD COLUMN IF NOT EXISTS "color" VARCHAR(20);

CREATE TABLE IF NOT EXISTS "role_change_log" (
  "id"          VARCHAR(30)  NOT NULL,
  "roleId"      VARCHAR(30)  NOT NULL,
  "roleKey"     VARCHAR(50)  NOT NULL,
  "roleName"    VARCHAR(100) NOT NULL,
  "field"       VARCHAR(20)  NOT NULL,
  "oldValue"    VARCHAR(500),
  "newValue"    VARCHAR(500),
  "changedById" VARCHAR(30),
  "createdAt"   TIMESTAMPTZ  NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "role_change_log_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "role_change_log_roleId_createdAt_idx" ON "role_change_log"("roleId", "createdAt");
CREATE INDEX IF NOT EXISTS "role_change_log_roleKey_field_idx" ON "role_change_log"("roleKey", "field");

-- ── 3. "Sale" → "Business Development" (lần 2 không khớp WHERE nữa → không đổi, không ghi thêm nhật ký) ──
WITH renamed AS (
  UPDATE "role"
  SET "name" = 'Business Development', "updatedAt" = CURRENT_TIMESTAMP
  WHERE "key" = 'sale' AND "isSystem" = true AND "name" = 'Sale'
  RETURNING "id", "key"
)
INSERT INTO "role_change_log" ("id", "roleId", "roleKey", "roleName", "field", "oldValue", "newValue", "changedById", "createdAt")
SELECT 'ogs127' || substr(md5(r."id" || ':name'), 1, 20), r."id", r."key", 'Business Development', 'name', 'Sale', 'Business Development', NULL, CURRENT_TIMESTAMP
FROM renamed r
ON CONFLICT DO NOTHING;
