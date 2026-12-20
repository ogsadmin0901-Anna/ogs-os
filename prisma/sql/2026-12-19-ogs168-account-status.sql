-- Ogs OS — OGS-168: trạng thái tài khoản (Chờ kích hoạt / Đang hoạt động / Đã khóa), quyền quản lý tài khoản cho People (vai trò V6.3
-- v63_ppl — KHÔNG dùng HR Admin cũ) và CEO (vai trò CEO cũ + v63_ceo), hàng chờ phân công lại.
-- Chạy sau 2026-12-19-ogs166-v63-roles.sql (thứ tự tên file) — role v63_* đã có.
-- Phát hành tự chạy file này 1 lần (sau db push — cột "account_status", "salary_access", bảng "reassign_queue" đã có). Chạy lại an toàn:
--  - Trigger / ràng buộc / index: CREATE OR REPLACE, DROP TRIGGER IF EXISTS, IF NOT EXISTS (cùng nội dung ở bootstrap.sql).
--  - Chuyển dữ liệu cũ: chỉ đụng dòng còn "PENDING" (giá trị db push vừa điền) — đang khóa → LOCKED, còn lại → ACTIVE.
--  - Quyền: chỉ chèn, ON CONFLICT DO NOTHING (unique key quyền, unique (roleId, permissionId)). Không xoá / sửa quyền nào.

-- ── 1. Đồng bộ cột "locked" ↔ "account_status" (code cũ bật / tắt bot bằng "locked" vẫn đúng) ─────────────────────────
CREATE OR REPLACE FUNCTION ogs_user_account_status_sync() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."locked" THEN
      NEW."account_status" := 'LOCKED';
    ELSIF NEW."account_status" = 'LOCKED' THEN
      NEW."locked" := true;
    END IF;
  ELSIF NEW."account_status" IS DISTINCT FROM OLD."account_status" THEN
    NEW."locked" := (NEW."account_status" = 'LOCKED');
  ELSIF NEW."locked" IS DISTINCT FROM OLD."locked" THEN
    NEW."account_status" := CASE
      WHEN NEW."locked" THEN 'LOCKED'::"AccountStatus"
      WHEN OLD."account_status" = 'LOCKED' THEN 'ACTIVE'::"AccountStatus"
      ELSE OLD."account_status"
    END;
  END IF;
  IF NEW."role" = 'SYSTEM' AND NEW."account_status" = 'PENDING' THEN
    NEW."account_status" := 'ACTIVE';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS "user_account_status_sync" ON "user";
CREATE TRIGGER "user_account_status_sync" BEFORE INSERT OR UPDATE OF "locked", "account_status", "role" ON "user"
  FOR EACH ROW EXECUTE FUNCTION ogs_user_account_status_sync();

-- ── 2. Dữ liệu cũ: tài khoản đang khóa → Đã khóa, còn lại → Đang hoạt động (đã dùng được trước khi có bước kích hoạt) ──────
UPDATE "user"
SET "account_status" = CASE WHEN "locked" THEN 'LOCKED'::"AccountStatus" ELSE 'ACTIVE'::"AccountStatus" END
WHERE "account_status" = 'PENDING';

-- ── 3. Hàng chờ phân công lại: đúng 1 việc HOẶC 1 việc con; không trùng (người bị khóa, việc) khi đang Chờ ──────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reassign_queue_one_task_check') THEN
    ALTER TABLE "reassign_queue" ADD CONSTRAINT "reassign_queue_one_task_check" CHECK (num_nonnulls("work_item_id", "subtask_id") = 1);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "reassign_queue_pending_work_item_uq"
  ON "reassign_queue" ("user_id", "work_item_id") WHERE "status" = 'PENDING' AND "work_item_id" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "reassign_queue_pending_subtask_uq"
  ON "reassign_queue" ("user_id", "subtask_id") WHERE "status" = 'PENDING' AND "subtask_id" IS NOT NULL;

-- ── 4. Quyền: People (v63_ppl) quản lý tài khoản + hàng chờ; CEO (ceo, v63_ceo) thêm quản lý tài khoản, hàng chờ, cấp quyền xem lương ──
-- v63_ceo thêm xem lương + sửa bảng phân quyền như vai trò CEO cũ ("CEO toàn bộ"; chỉ CEO bật / tắt ô xem lương — Anna 19/12).
-- Seed chỉ cấp quyền mặc định cho vai trò CHƯA có quyền nào → DB đang chạy cấp ở đây (khớp DEFAULT_ROLE_GRANTS + V63_ACCOUNT_GRANTS,
-- src/lib/rbac/catalog.ts).
-- Admin hệ thống tự có users.* (bypass) trừ users.salary_grant (quyền "chỉ gán"). Chỉ cấp cho vai trò hệ thống (isSystem, không isAdmin).
INSERT INTO "permission" ("id", "key", "module", "label")
SELECT 'ogs168' || substr(md5(p.key), 1, 20), p.key, p.module, p.label
FROM (VALUES
  ('users.view', 'users', 'Xem Users (thấy menu)'),
  ('users.create', 'users', 'Tạo user'),
  ('users.edit', 'users', 'Sửa / khoá user, đặt lại mật khẩu'),
  ('users.role', 'users', 'Đổi vai trò (loại tài khoản) của user, tạo user với vai trò bất kỳ trừ Admin'),
  ('users.reassign', 'users', 'Hàng chờ phân công lại: xem và chọn người nhận việc của người bị khóa'),
  ('users.salary_grant', 'users', 'Cấp / thu quyền xem lương cho từng người (chỉ CEO — Admin không tự có)')
) AS p(key, module, label)
ON CONFLICT DO NOTHING;

INSERT INTO "role_permission" ("id", "roleId", "permissionId")
SELECT 'ogs168' || substr(md5(r."id" || ':' || p."id"), 1, 20), r."id", p."id"
FROM (VALUES
  ('v63_ppl', 'users.view'),
  ('v63_ppl', 'users.create'),
  ('v63_ppl', 'users.edit'),
  ('v63_ppl', 'users.role'),
  ('v63_ppl', 'users.reassign'),
  ('ceo', 'users.create'),
  ('ceo', 'users.edit'),
  ('ceo', 'users.role'),
  ('ceo', 'users.reassign'),
  ('ceo', 'users.salary_grant'),
  ('v63_ceo', 'users.create'),
  ('v63_ceo', 'users.edit'),
  ('v63_ceo', 'users.role'),
  ('v63_ceo', 'users.reassign'),
  ('v63_ceo', 'users.salary_grant'),
  ('v63_ceo', 'hr.salary'),
  ('v63_ceo', 'roles.manage')
) AS g(role_key, perm_key)
JOIN "role" r ON r."key" = g.role_key AND r."isSystem" = true AND r."isAdmin" = false
JOIN "permission" p ON p."key" = g.perm_key
ON CONFLICT DO NOTHING;
