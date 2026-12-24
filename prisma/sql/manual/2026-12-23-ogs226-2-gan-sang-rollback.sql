-- Ogs OS — QUAY LUI OGS-226 (2/3): trả tài khoản Nhật Sang (sang.nhat) về vai trước khi gán vai gộp. CHẠY TAY — phát hành KHÔNG tự chạy
-- file trong prisma/sql/manual/. Ngược với prisma/sql/manual/2026-12-23-ogs226-2-gan-sang.sql:
--   1. user.v63_role = vai ghi ở "before" của dòng audit_log lần gán (thường là 'fin'); không có dòng đó → 'fin' (vai Anna đã gán 23/12);
--   2. gỡ role v63_finppl, gán lại role v63_* của vai cũ (nếu có);
--   3. ghi thêm 1 dòng audit_log (nhật ký lần gán giữ nguyên).
-- Không đang là vai gộp (đã quay lui / đã đổi ở màn hình) → chỉ báo, không đổi gì.
--
-- Cách chạy:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-2-gan-sang-rollback.sql
--   hoặc: npx prisma db execute --file prisma/sql/manual/2026-12-23-ogs226-2-gan-sang-rollback.sql --schema prisma/schema.prisma

BEGIN;

DO $$
DECLARE
  v_username TEXT := 'sang.nhat';
  v_user     RECORD;
  v_prev     TEXT;
  v_role_id  VARCHAR(30);
BEGIN
  SELECT "id", "v63_role" INTO v_user FROM "user" WHERE "username" = v_username;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'OGS-226: không thấy tài khoản có tên đăng nhập "%" — dừng, không ghi gì', v_username;
  END IF;
  IF v_user.v63_role IS DISTINCT FROM 'finppl' THEN
    RAISE NOTICE 'OGS-226: "%" không đang là Tài chính & Nhân sự (đang: %) — không đổi gì', v_username, COALESCE(v_user.v63_role, 'Chưa gán');
    RETURN;
  END IF;

  SELECT "before"->>'v63Role' INTO v_prev FROM "audit_log"
  WHERE "entity_type" = 'user' AND "entity_id" = v_user.id AND "action" = 'user.v63_role.set' AND "actor_id" IS NULL
    AND "after"->>'v63Role' = 'finppl'
  ORDER BY "created_at" DESC LIMIT 1;
  IF NOT FOUND THEN v_prev := 'fin'; END IF;

  DELETE FROM "user_role_assignment"
  WHERE "userId" = v_user.id AND "roleId" IN (SELECT "id" FROM "role" WHERE "key" = 'v63_finppl');
  IF v_prev IS NOT NULL THEN
    SELECT "id" INTO v_role_id FROM "role" WHERE "key" = 'v63_' || v_prev;
    IF v_role_id IS NOT NULL THEN
      INSERT INTO "user_role_assignment" ("id", "userId", "roleId", "assignedById", "createdAt")
      VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text), 1, 26), v_user.id, v_role_id, NULL, now())
      ON CONFLICT ("userId", "roleId") DO NOTHING;
    END IF;
  END IF;

  UPDATE "user" SET "v63_role" = v_prev, "updatedAt" = now() WHERE "id" = v_user.id;

  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
  VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text), 1, 26), NULL, 'user.v63_role.set', 'user', v_user.id,
          '{"v63Role": "finppl"}'::jsonb, jsonb_build_object('v63Role', v_prev), now());

  RAISE NOTICE 'OGS-226: đã trả "%" về vai %', v_username, COALESCE(v_prev, 'Chưa gán');
END $$;

COMMIT;
