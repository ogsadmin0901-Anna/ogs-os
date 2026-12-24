-- Ogs OS — QUAY LUI OGS-226 (3/3): trả những người được file …-3-quy-doi-vai-cu.sql quy đổi về "Chưa gán" vai V6.3. CHẠY TAY — phát hành
-- KHÔNG tự chạy file trong prisma/sql/manual/. Chỉ đụng người có dòng audit_log của file 3 ("source": "OGS-226") VÀ vai hiện tại vẫn đúng
-- vai file 3 đã điền (ai đã được đổi vai ở màn hình sau đó thì giữ nguyên). Gỡ role v63_* tương ứng; role cũ không đụng. Ghi audit_log.
--
-- Cách chạy:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-3-quy-doi-vai-cu-rollback.sql

BEGIN;

DO $$
DECLARE
  v_row   RECORD;
  v_count INT := 0;
BEGIN
  FOR v_row IN
    SELECT DISTINCT ON (l."entity_id") l."entity_id" AS user_id, l."after"->>'v63Role' AS set_role, u."username", u."v63_role"
    FROM "audit_log" l JOIN "user" u ON u."id" = l."entity_id"
    WHERE l."action" = 'user.v63_role.set' AND l."entity_type" = 'user' AND l."actor_id" IS NULL AND l."after"->>'source' = 'OGS-226'
    ORDER BY l."entity_id", l."created_at" DESC
  LOOP
    CONTINUE WHEN v_row.v63_role IS DISTINCT FROM v_row.set_role;
    DELETE FROM "user_role_assignment"
    WHERE "userId" = v_row.user_id AND "roleId" IN (SELECT "id" FROM "role" WHERE "key" = 'v63_' || v_row.set_role);
    UPDATE "user" SET "v63_role" = NULL, "updatedAt" = now() WHERE "id" = v_row.user_id;
    INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
    VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text || v_row.user_id), 1, 26), NULL, 'user.v63_role.set', 'user',
            v_row.user_id, jsonb_build_object('v63Role', v_row.set_role), '{"v63Role": null, "source": "OGS-226 rollback"}'::jsonb, now());
    RAISE NOTICE 'OGS-226: % → Chưa gán', v_row.username;
    v_count := v_count + 1;
  END LOOP;
  RAISE NOTICE 'OGS-226: đã trả % người về Chưa gán', v_count;
END $$;

COMMIT;
