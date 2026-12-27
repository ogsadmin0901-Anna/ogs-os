-- Ogs OS — QUAY LUI OGS-272 (1): trả những người file …-ogs272-1-doi-vai.sql đã đổi về "Kinh doanh & Vận hành" (salesops) và gỡ các
-- quyền OGS-272 đã thêm cho Quản lý kinh doanh. CHẠY TAY — phát hành KHÔNG tự chạy file trong prisma/sql/manual/.
-- Quay lui cả code OGS-272 thì chạy file này SAU khi đã trả code cũ (code OGS-272 vẫn tính salesops như Quản lý kinh doanh).
--
--   1. Người: chỉ người có dòng audit_log của file 1 (after."source" = 'OGS-272', lấy dòng mới nhất mỗi người) VÀ vai hiện tại vẫn là
--      'mgr' (ai đã được đổi vai ở màn hình sau đó thì giữ nguyên). Trả cột v63_role về giá trị trước khi đổi, gán lại v63_salesops nếu
--      file 1 đã gỡ, gỡ v63_mgr nếu file 1 đã gán thêm. Role cũ không đụng. Ghi audit_log ("source": "OGS-272 rollback").
--   2. Quyền: gỡ commerce.view, commerce.manage khỏi v63_mgr — CHỈ các dòng OGS-272 đã thêm (id 'ogs272…' của file 1 hoặc file
--      tự chạy prisma/sql/2026-12-26-ogs272-quyen-quan-ly-kinh-doanh.sql). Quyền v63_mgr đã có từ trước giữ nguyên. Danh sách có cả
--      ot.submit để dọn dòng 'ogs272…' do bản thử đầu (đã bỏ Gửi OT cho Quản lý) có thể đã thêm ở DB thử; DB chưa có dòng đó thì thôi.
-- DỪNG, không ghi gì khi role v63_salesops không còn trong DB.
-- Chạy lại an toàn: người đã trả về không còn vai 'mgr' nên bỏ qua; quyền đã gỡ thì thôi.
--
-- Cách chạy:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-26-ogs272-1-doi-vai-rollback.sql

BEGIN;

DO $$
DECLARE
  v_mgr      TEXT;
  v_salesops TEXT;
  v_row      RECORD;
  v_count    INT := 0;
  v_perms    INT := 0;
BEGIN
  SELECT "id" INTO v_mgr FROM "role" WHERE "key" = 'v63_mgr';
  SELECT "id" INTO v_salesops FROM "role" WHERE "key" = 'v63_salesops';
  IF v_salesops IS NULL THEN
    RAISE EXCEPTION 'OGS-272: không còn role v63_salesops trong DB — không quay lui được, không ghi gì';
  END IF;

  -- 1. Trả người về vai cũ.
  FOR v_row IN
    SELECT DISTINCT ON (l."entity_id") l."entity_id" AS user_id, u."username", u."v63_role",
           l."before"->>'v63Role' AS old_role,
           COALESCE((l."after"->>'removedSalesops')::boolean, false) AS removed_salesops,
           COALESCE((l."after"->>'addedMgr')::boolean, false) AS added_mgr,
           l."created_at" AS done_at
    FROM "audit_log" l JOIN "user" u ON u."id" = l."entity_id"
    WHERE l."action" = 'user.v63_role.set' AND l."entity_type" = 'user' AND l."actor_id" IS NULL AND l."after"->>'source' = 'OGS-272'
    ORDER BY l."entity_id", l."created_at" DESC
  LOOP
    CONTINUE WHEN v_row.v63_role IS DISTINCT FROM 'mgr';
    -- Đã quay lui lần đổi này rồi (có dòng "OGS-272 rollback" mới hơn) → bỏ qua.
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM "audit_log" x
      WHERE x."entity_type" = 'user' AND x."entity_id" = v_row.user_id AND x."actor_id" IS NULL
        AND x."after"->>'source' = 'OGS-272 rollback' AND x."created_at" >= v_row.done_at
    );
    IF v_row.added_mgr THEN
      DELETE FROM "user_role_assignment" WHERE "userId" = v_row.user_id AND "roleId" = v_mgr;
    END IF;
    IF v_row.removed_salesops THEN
      INSERT INTO "user_role_assignment" ("id", "userId", "roleId", "assignedById", "createdAt")
      VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text || v_row.user_id), 1, 26), v_row.user_id, v_salesops, NULL, now())
      ON CONFLICT ("userId", "roleId") DO NOTHING;
    END IF;
    UPDATE "user" SET "v63_role" = v_row.old_role, "updatedAt" = now()
    WHERE "id" = v_row.user_id AND "v63_role" IS DISTINCT FROM v_row.old_role;
    INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
    VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text || v_row.user_id), 1, 26), NULL, 'user.v63_role.set', 'user',
            v_row.user_id, '{"v63Role": "mgr"}'::jsonb, jsonb_build_object('v63Role', v_row.old_role, 'source', 'OGS-272 rollback'), now());
    RAISE NOTICE 'OGS-272: % → %', v_row.username, COALESCE(v_row.old_role, 'trống');
    v_count := v_count + 1;
  END LOOP;

  -- 2. Gỡ đúng các quyền OGS-272 đã thêm cho v63_mgr.
  IF v_mgr IS NOT NULL THEN
    DELETE FROM "role_permission" rp
    USING "permission" p
    WHERE p."id" = rp."permissionId"
      AND rp."roleId" = v_mgr
      AND p."key" IN ('commerce.view', 'commerce.manage', 'ot.submit')
      AND rp."id" = 'ogs272' || substr(md5(v_mgr || ':' || p."id"), 1, 20);
    GET DIAGNOSTICS v_perms = ROW_COUNT;
  END IF;

  RAISE NOTICE 'OGS-272: đã trả % người về vai cũ; gỡ % quyền OGS-272 đã thêm khỏi Quản lý kinh doanh', v_count, v_perms;
END $$;

COMMIT;
