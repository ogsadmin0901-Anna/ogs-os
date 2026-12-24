-- Ogs OS — QUAY LUI OGS-235 (gỡ ngay cho Sang): bỏ Nhật Sang (sang.nhat) khỏi space Finance (mã FIN) — CHỈ khi Sang được thêm bằng file
-- prisma/sql/manual/2026-12-24-ogs235-1-them-sang-vao-fin.sql (có dòng audit_log source = OGS-235 trỏ đúng dòng thành viên đó). CHẠY TAY —
-- phát hành KHÔNG tự chạy file trong prisma/sql/manual/. Sang được thêm cách khác (màn Cài đặt → Thành viên) → chỉ báo, không gỡ.
-- Việc Sang đã tạo / được giao ở space FIN giữ nguyên (không xoá việc nào). Ghi thêm 1 dòng audit_log.
--
-- Cách chạy:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-24-ogs235-1-them-sang-vao-fin-rollback.sql
--   hoặc: npx prisma db execute --file prisma/sql/manual/2026-12-24-ogs235-1-them-sang-vao-fin-rollback.sql --schema prisma/schema.prisma

BEGIN;

DO $$
DECLARE
  v_username  TEXT := 'sang.nhat';
  v_space_key TEXT := 'FIN';
  v_user_id   VARCHAR(30);
  v_space_id  VARCHAR(30);
  v_member_id TEXT;
  v_deleted   INT;
BEGIN
  SELECT "id" INTO v_user_id FROM "user" WHERE "username" = v_username;
  SELECT "id" INTO v_space_id FROM "space" WHERE "key" = v_space_key;
  IF v_user_id IS NULL OR v_space_id IS NULL THEN
    RAISE NOTICE 'OGS-235: không thấy tài khoản "%" hoặc space "%" — không đổi gì', v_username, v_space_key;
    RETURN;
  END IF;

  SELECT "after"->>'memberId' INTO v_member_id FROM "audit_log"
  WHERE "action" = 'space.member.add' AND "entity_type" = 'space' AND "entity_id" = v_space_id
    AND "after"->>'source' = 'OGS-235' AND "after"->>'userId' = v_user_id
  ORDER BY "created_at" DESC LIMIT 1;
  IF v_member_id IS NULL THEN
    RAISE NOTICE 'OGS-235: không thấy lần thêm bằng file OGS-235 — không gỡ (Sang được thêm cách khác thì gỡ ở màn Thành viên của space)';
    RETURN;
  END IF;

  DELETE FROM "space_member" WHERE "id" = v_member_id AND "spaceId" = v_space_id AND "userId" = v_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted = 0 THEN
    RAISE NOTICE 'OGS-235: dòng thành viên do file OGS-235 thêm không còn (đã gỡ / đã thêm lại cách khác) — không đổi gì';
    RETURN;
  END IF;

  INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
  VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text), 1, 26), NULL, 'space.member.remove', 'space', v_space_id,
          jsonb_build_object('userId', v_user_id, 'memberId', v_member_id, 'source', 'OGS-235'), NULL, now());

  RAISE NOTICE 'OGS-235: đã bỏ "%" khỏi space % + 1 dòng audit_log', v_username, v_space_key;
END $$;

COMMIT;
