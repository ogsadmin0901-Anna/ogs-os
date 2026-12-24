-- Ogs OS — OGS-226 (2/3): GÁN vai gộp "Tài chính & Nhân sự" cho tài khoản Nhật Sang (tên đăng nhập sang.nhat). CHẠY TAY sau file 1 và
-- sau khi Anna duyệt — phát hành KHÔNG tự chạy file trong prisma/sql/manual/. Quay lui: …-2-gan-sang-rollback.sql.
-- (Cách khác, không cần file này: sau file 1, Anna mở /users → Sửa Nhật Sang → ô "Vai trò" = Tài chính & Nhân sự → Lưu.)
--
-- Làm đúng như setV63Role (src/lib/rbac/v63-admin.ts) với người làm để trống:
--   1. user.v63_role = 'finppl';
--   2. gán role v63_finppl, gỡ role v63_* khác (role cũ / loại tài khoản giữ nguyên);
--   3. ghi 1 dòng audit_log (user.v63_role.set, actor_id NULL, before = vai đang có, after = finppl).
-- Kiểm trước khi ghi (sai → dừng, không ghi gì): có tài khoản; không phải bot; đã có role v63_finppl (file 1 đã chạy).
-- Chỉ đổi khi đang là Chưa gán / Finance / People; đã là vai gộp (chạy lại) hoặc vai khác (CEO, Manager, Staff) → chỉ báo, không đổi.
--
-- Cách chạy:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-2-gan-sang.sql      (hiện dòng NOTICE)
--   hoặc: npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs226-2-gan-sang.sql --schema prisma/schema.prisma

BEGIN;

DO $$
DECLARE
  v_username TEXT := 'sang.nhat';
  v_user     RECORD;
  v_role_id  VARCHAR(30);
BEGIN
  SELECT "id", "role"::text AS account_role, "v63_role" INTO v_user FROM "user" WHERE "username" = v_username;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OGS-226: không thấy tài khoản có tên đăng nhập "%" — dừng, không ghi gì', v_username;
  END IF;
  IF v_user.account_role = 'SYSTEM' THEN
    RAISE EXCEPTION 'OGS-226: "%" là tài khoản hệ thống (bot) — không gán vai', v_username;
  END IF;
  IF v_user.v63_role = 'finppl' THEN
    RAISE NOTICE 'OGS-226: "%" đã có vai Tài chính & Nhân sự — không đổi gì', v_username;
    RETURN;
  END IF;
  IF v_user.v63_role IS NOT NULL AND v_user.v63_role NOT IN ('fin', 'ppl') THEN
    RAISE NOTICE 'OGS-226: "%" đang có vai % (không phải Finance / People) — không đổi gì, Anna tự đổi ở /users nếu cần', v_username, v_user.v63_role;
    RETURN;
  END IF;

  SELECT "id" INTO v_role_id FROM "role" WHERE "key" = 'v63_finppl';
  IF v_role_id IS NULL THEN
    RAISE EXCEPTION 'OGS-226: chưa có role v63_finppl — chạy prisma/sql/manual/2026-12-23-ogs226-1-vai-gop.sql trước';
  END IF;

  -- Chỉ giữ đúng 1 role v63_* (như v63RoleSyncPlan); role cũ không đụng.
  DELETE FROM "user_role_assignment"
  WHERE "userId" = v_user.id
    AND "roleId" IN (SELECT "id" FROM "role" WHERE "key" IN ('v63_ceo', 'v63_mgr', 'v63_staff', 'v63_fin', 'v63_ppl', 'v63_salesops'));
  INSERT INTO "user_role_assignment" ("id", "userId", "roleId", "assignedById", "createdAt")
  VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text), 1, 26), v_user.id, v_role_id, NULL, now())
  ON CONFLICT ("userId", "roleId") DO NOTHING;

  UPDATE "user" SET "v63_role" = 'finppl', "updatedAt" = now() WHERE "id" = v_user.id;

  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
  VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text), 1, 26), NULL, 'user.v63_role.set', 'user', v_user.id,
          jsonb_build_object('v63Role', v_user.v63_role), '{"v63Role": "finppl"}'::jsonb, now());

  RAISE NOTICE 'OGS-226: đã gán "%" (%) vai Tài chính & Nhân sự (trước: %) + role v63_finppl + 1 dòng audit_log',
    v_username, v_user.id, COALESCE(v_user.v63_role, 'Chưa gán');
END $$;

COMMIT;
