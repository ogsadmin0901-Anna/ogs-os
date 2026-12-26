-- Ogs OS — OGS-272 (1): ĐỔI VAI "Kinh doanh & Vận hành" (salesops) → "Quản lý kinh doanh" (mgr). Anna duyệt file 0 trước khi chạy.
-- CHẠY TAY — phát hành KHÔNG tự chạy file trong prisma/sql/manual/. Nên chạy TRƯỚC khi phát hành code OGS-272 (code mới vẫn tính người
-- còn salesops như Quản lý kinh doanh nên chạy sau cũng không ai mất menu / quyền).
-- Xem trước (chỉ đọc): prisma/sql/manual/2026-12-26-ogs272-0-xem-truoc.sql. Quay lui: …-ogs272-1-doi-vai-rollback.sql.
--
-- Làm trong 1 giao dịch:
--   1. Thêm quyền commerce.view, commerce.manage cho role v63_mgr nếu chưa có (áp cho MỌI Quản lý kinh doanh). KHÔNG thêm Gửi OT
--      (ot.submit): Quản lý không gửi OT (Thiên An 26/12) — người chuyển từ salesops sang mất Gửi OT, đã chốt. Dòng thêm có
--      id 'ogs272…' cố định — file quay lui chỉ gỡ đúng các dòng này (cùng id với file tự chạy
--      prisma/sql/2026-12-26-ogs272-quyen-quan-ly-kinh-doanh.sql: chạy file nào trước cũng chỉ thêm 1 lần).
--   2. Người đang giữ salesops (cột v63_role = 'salesops' HOẶC đang gán role v63_salesops): v63_role → 'mgr', gán role v63_mgr (đã có thì
--      không gán trùng), gỡ gán v63_salesops. Role cũ (Sale / Operation…) giữ nguyên. Mỗi người 1 dòng audit_log (actor_id NULL,
--      after."source" = 'OGS-272') — đây là danh sách cố định để file quay lui trả đúng người.
--   Role v63_salesops vẫn để trong DB (không ai giữ). Không đổi cấu trúc bảng, không đổi luật kiểm cột v63_role.
-- DỪNG, không ghi gì khi: chưa có role v63_mgr / v63_salesops; có người giữ role v63_salesops mà vai hiện tại là vai khác (vd CEO) hoặc
-- là bot — xử lý tay người đó ở /users trước (file 0, cột canh_bao).
-- Chạy lại an toàn: người đã đổi không còn giữ salesops nên bỏ qua; quyền đã có bỏ qua.
--
-- Cách chạy (sao lưu trước):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-26-ogs272-1-doi-vai.sql      (hiện dòng NOTICE)

BEGIN;

DO $$
DECLARE
  v_mgr      TEXT;
  v_salesops TEXT;
  v_blocked  TEXT;
  v_perms    TEXT;
  v_row      RECORD;
  v_count    INT := 0;
BEGIN
  SELECT "id" INTO v_mgr FROM "role" WHERE "key" = 'v63_mgr';
  SELECT "id" INTO v_salesops FROM "role" WHERE "key" = 'v63_salesops';
  IF v_mgr IS NULL THEN
    RAISE EXCEPTION 'OGS-272: chưa có role v63_mgr — không ghi gì';
  END IF;
  IF v_salesops IS NULL THEN
    RAISE EXCEPTION 'OGS-272: chưa có role v63_salesops (DB chưa chạy OGS-226 1b) — không có ai để đổi, không ghi gì';
  END IF;

  SELECT string_agg(u."username" || ' (' || COALESCE(u."v63_role", u."role"::text) || ')', ', ' ORDER BY u."username") INTO v_blocked
  FROM "user" u
  WHERE EXISTS (SELECT 1 FROM "user_role_assignment" a WHERE a."userId" = u."id" AND a."roleId" = v_salesops)
    AND (u."role"::text = 'SYSTEM' OR (u."v63_role" IS NOT NULL AND u."v63_role" NOT IN ('salesops', 'mgr')));
  IF v_blocked IS NOT NULL THEN
    RAISE EXCEPTION 'OGS-272: người sau còn gán role v63_salesops nhưng vai hiện tại khác / là bot — đổi vai ở /users trước, không ghi gì: %', v_blocked;
  END IF;

  -- 1. Quyền thêm cho Quản lý kinh doanh.
  WITH added AS (
    INSERT INTO "role_permission" ("id", "roleId", "permissionId")
    SELECT 'ogs272' || substr(md5(v_mgr || ':' || p."id"), 1, 20), v_mgr, p."id"
    FROM "permission" p
    WHERE p."key" IN ('commerce.view', 'commerce.manage')
    ON CONFLICT DO NOTHING
    RETURNING "permissionId"
  )
  SELECT string_agg(p."key", ', ' ORDER BY p."key") INTO v_perms FROM added JOIN "permission" p ON p."id" = added."permissionId";
  RAISE NOTICE 'OGS-272: thêm quyền cho Quản lý kinh doanh (v63_mgr): %', COALESCE(v_perms, '(đã có đủ)');

  -- 2. Đổi vai từng người.
  FOR v_row IN
    SELECT u."id", u."username", u."v63_role",
           EXISTS (SELECT 1 FROM "user_role_assignment" a WHERE a."userId" = u."id" AND a."roleId" = v_salesops) AS had_salesops,
           EXISTS (SELECT 1 FROM "user_role_assignment" a WHERE a."userId" = u."id" AND a."roleId" = v_mgr)      AS had_mgr
    FROM "user" u
    WHERE u."v63_role" = 'salesops'
       OR EXISTS (SELECT 1 FROM "user_role_assignment" a WHERE a."userId" = u."id" AND a."roleId" = v_salesops)
    ORDER BY u."username"
  LOOP
    DELETE FROM "user_role_assignment" WHERE "userId" = v_row.id AND "roleId" = v_salesops;
    INSERT INTO "user_role_assignment" ("id", "userId", "roleId", "assignedById", "createdAt")
    VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text || v_row.id), 1, 26), v_row.id, v_mgr, NULL, now())
    ON CONFLICT ("userId", "roleId") DO NOTHING;
    UPDATE "user" SET "v63_role" = 'mgr', "updatedAt" = now() WHERE "id" = v_row.id AND "v63_role" IS DISTINCT FROM 'mgr';
    INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
    VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text || v_row.id), 1, 26), NULL, 'user.v63_role.set', 'user', v_row.id,
            jsonb_build_object('v63Role', v_row.v63_role),
            jsonb_build_object('v63Role', 'mgr', 'source', 'OGS-272', 'removedSalesops', v_row.had_salesops, 'addedMgr', NOT v_row.had_mgr),
            now());
    RAISE NOTICE 'OGS-272: % (%) → mgr', v_row.username, COALESCE(v_row.v63_role, 'trống');
    v_count := v_count + 1;
  END LOOP;

  RAISE NOTICE 'OGS-272: đã đổi % người sang Quản lý kinh doanh. Role v63_salesops vẫn để trong DB, không ai giữ.', v_count;
END $$;

COMMIT;
