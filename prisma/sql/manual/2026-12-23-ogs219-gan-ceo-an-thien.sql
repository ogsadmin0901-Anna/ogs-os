-- Ogs OS — OGS-219: GÁN LẦN ĐẦU vai trò V6.3 CEO cho tài khoản Thiên An (tên đăng nhập an.thien). CHẠY TAY — phát hành KHÔNG tự chạy
-- file trong prisma/sql/manual/. Quay lui: prisma/sql/manual/2026-12-23-ogs219-gan-ceo-an-thien-rollback.sql.
--
-- Vì sao chạy tay: luật chỉ-CEO-gán-CEO (src/actions/v63-access.ts assertCeoV63Change) chặn Admin gán vai CEO, mà hiện chưa ai là CEO
-- V6.3 để gán qua ô "Vai trò V6.3" ở /users. File làm đúng 3 việc như setV63Role (src/lib/rbac/v63-admin.ts) với người làm để trống:
--   1. user.v63_role = 'ceo';
--   2. gán role v63_ceo (gỡ role v63_* khác nếu dữ liệu lệch; role cũ như admin giữ nguyên — loại tài khoản vẫn là ADMIN);
--   3. ghi 1 dòng audit_log (action user.v63_role.set, actor_id NULL, before {"v63Role": null}, after {"v63Role": "ceo"}).
--
-- Kiểm trước khi ghi (sai → dừng, không ghi gì): có tài khoản an.thien; không phải tài khoản hệ thống (bot); đã có role v63_ceo
-- (file OGS-166 đã chạy). Tài khoản ĐÃ có vai trò V6.3 (kể cả chạy lại lần 2) → chỉ báo, không đổi gì. Không chặn khi đã có CEO khác
-- (tài khoản thử V6.3 có thể là CEO) — file in số CEO đang hoạt động trước / sau để người chạy xem.
--
-- Cách chạy (sao lưu trước — xem PR OGS-219):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs219-gan-ceo-an-thien.sql      (hiện dòng NOTICE)
--   hoặc: npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs219-gan-ceo-an-thien.sql --schema prisma/schema.prisma
--         (không hiện NOTICE — chạy câu kiểm tra trong PR để xem kết quả).

BEGIN;

DO $$
DECLARE
  v_username  TEXT := 'an.thien';
  v_user      RECORD;
  v_role_id   VARCHAR(30);
  v_ceo_count INT;
BEGIN
  SELECT "id", "role"::text AS account_role, "v63_role" INTO v_user FROM "user" WHERE "username" = v_username;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OGS-219: không thấy tài khoản có tên đăng nhập "%" — dừng, không ghi gì', v_username;
  END IF;

  SELECT COUNT(*) INTO v_ceo_count FROM "user" u
  WHERE u."account_status" <> 'LOCKED'
    AND EXISTS (SELECT 1 FROM "user_role_assignment" a JOIN "role" r ON r."id" = a."roleId"
                WHERE a."userId" = u."id" AND r."key" IN ('ceo', 'v63_ceo'));
  RAISE NOTICE 'OGS-219: số CEO đang hoạt động (vai trò ceo / v63_ceo) TRƯỚC khi gán: %', v_ceo_count;

  IF v_user.v63_role IS NOT NULL THEN
    RAISE NOTICE 'OGS-219: "%" đã có vai trò V6.3 = % — không đổi gì', v_username, v_user.v63_role;
    RETURN;
  END IF;
  IF v_user.account_role = 'SYSTEM' THEN
    RAISE EXCEPTION 'OGS-219: "%" là tài khoản hệ thống (bot) — không gán vai trò V6.3', v_username;
  END IF;

  SELECT "id" INTO v_role_id FROM "role" WHERE "key" = 'v63_ceo';
  IF v_role_id IS NULL THEN
    RAISE EXCEPTION 'OGS-219: chưa có role v63_ceo — chạy prisma/sql/2026-12-19-ogs166-v63-roles.sql trước';
  END IF;

  -- Chỉ giữ đúng 1 role v63_* (như v63RoleSyncPlan); role cũ không đụng.
  DELETE FROM "user_role_assignment"
  WHERE "userId" = v_user.id AND "roleId" IN (SELECT "id" FROM "role" WHERE "key" IN ('v63_mgr', 'v63_staff', 'v63_fin', 'v63_ppl'));
  INSERT INTO "user_role_assignment" ("id", "userId", "roleId", "assignedById", "createdAt")
  VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text), 1, 26), v_user.id, v_role_id, NULL, now())
  ON CONFLICT ("userId", "roleId") DO NOTHING;

  UPDATE "user" SET "v63_role" = 'ceo', "updatedAt" = now() WHERE "id" = v_user.id;

  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
  VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text), 1, 26), NULL, 'user.v63_role.set', 'user', v_user.id,
          '{"v63Role": null}'::jsonb, '{"v63Role": "ceo"}'::jsonb, now());

  SELECT COUNT(*) INTO v_ceo_count FROM "user" u
  WHERE u."account_status" <> 'LOCKED'
    AND EXISTS (SELECT 1 FROM "user_role_assignment" a JOIN "role" r ON r."id" = a."roleId"
                WHERE a."userId" = u."id" AND r."key" IN ('ceo', 'v63_ceo'));
  RAISE NOTICE 'OGS-219: đã gán "%" (%) vai trò V6.3 CEO + role v63_ceo + 1 dòng audit_log. Số CEO đang hoạt động SAU khi gán: %',
    v_username, v_user.id, v_ceo_count;
END $$;

COMMIT;
