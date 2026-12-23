-- Ogs OS — QUAY LUI OGS-219: trả tài khoản Thiên An (an.thien) về vai trò V6.3 "Chưa gán". CHẠY TAY — phát hành KHÔNG tự chạy file
-- trong prisma/sql/manual/. Ngược với prisma/sql/manual/2026-12-23-ogs219-gan-ceo-an-thien.sql:
--   1. user.v63_role = NULL (menu về menu cũ sau khi tải lại trang);
--   2. gỡ role v63_ceo (role cũ như admin giữ nguyên — loại tài khoản vẫn là ADMIN);
--   3. ghi thêm 1 dòng audit_log (action user.v63_role.set, actor_id NULL, before {"v63Role": "ceo"}, after {"v63Role": null}).
-- Dòng audit_log của lần gán giữ nguyên (nhật ký không xoá).
--
-- Kiểm trước khi ghi: không thấy tài khoản → dừng, không ghi gì. Tài khoản không đang là CEO V6.3 (đã quay lui, hoặc đã đổi sang vai
-- khác qua màn hình) → chỉ báo, không đổi gì. In số CEO đang hoạt động sau khi gỡ.
--
-- Cách chạy:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs219-gan-ceo-an-thien-rollback.sql
--   hoặc: npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs219-gan-ceo-an-thien-rollback.sql --schema prisma/schema.prisma

BEGIN;

DO $$
DECLARE
  v_username  TEXT := 'an.thien';
  v_user      RECORD;
  v_ceo_count INT;
BEGIN
  SELECT "id", "v63_role" INTO v_user FROM "user" WHERE "username" = v_username;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OGS-219 quay lui: không thấy tài khoản có tên đăng nhập "%" — dừng, không ghi gì', v_username;
  END IF;

  IF v_user.v63_role IS DISTINCT FROM 'ceo' THEN
    RAISE NOTICE 'OGS-219 quay lui: "%" không đang là CEO V6.3 (vai trò V6.3 = %) — không đổi gì', v_username, COALESCE(v_user.v63_role, 'Chưa gán');
    RETURN;
  END IF;

  DELETE FROM "user_role_assignment"
  WHERE "userId" = v_user.id AND "roleId" IN (SELECT "id" FROM "role" WHERE "key" = 'v63_ceo');

  UPDATE "user" SET "v63_role" = NULL, "updatedAt" = now() WHERE "id" = v_user.id;

  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
  VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text), 1, 26), NULL, 'user.v63_role.set', 'user', v_user.id,
          '{"v63Role": "ceo"}'::jsonb, '{"v63Role": null}'::jsonb, now());

  SELECT COUNT(*) INTO v_ceo_count FROM "user" u
  WHERE u."account_status" <> 'LOCKED'
    AND EXISTS (SELECT 1 FROM "user_role_assignment" a JOIN "role" r ON r."id" = a."roleId"
                WHERE a."userId" = u."id" AND r."key" IN ('ceo', 'v63_ceo'));
  RAISE NOTICE 'OGS-219 quay lui: "%" về Chưa gán, đã gỡ role v63_ceo + 1 dòng audit_log. Số CEO đang hoạt động sau khi gỡ: %',
    v_username, v_ceo_count;
END $$;

COMMIT;
