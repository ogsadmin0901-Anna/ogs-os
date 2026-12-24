-- Ogs OS — OGS-226 (3/3): QUY ĐỔI VAI CŨ → VAI V6.3 theo bảng Anna duyệt 23/12 21:43 (spec v2 mục 6). Anna duyệt file trước khi chạy.
-- CHẠY TAY — phát hành KHÔNG tự chạy file trong prisma/sql/manual/. Chạy sau file 1 và 1b (cần role v63_finppl, v63_salesops).
-- Quay lui: …-3-quy-doi-vai-cu-rollback.sql.
-- Xem trước kết quả từng người (chỉ đọc): prisma/sql/manual/2026-12-23-ogs226-0-xem-truoc.sql (phần C — cùng luật với file này).
--
-- Bảng quy đổi (theo role cũ đang gán + loại tài khoản):
--   accountant + (hr hoặc hr_admin) → finppl · accountant → fin · hr / hr_admin → ppl · sale / loại SALE → salesops · operation / loại
--   OPERATION → salesops · còn lại (dev, qa, vai tự tạo) → không đổi (giữ như người chưa có vai V6.3).
-- Có cả Sale / Operation và Kế toán / HR → dòng Kế toán / HR thắng (spec mục 9 — danh sách ở file xem trước, phần E).
-- CHỈ điền cho người đang để trống vai V6.3 (không đè vai đã gán). KHÔNG đụng: loại tài khoản Admin, bot (SYSTEM), người giữ vai CEO cũ /
-- vai Admin. Không gỡ role cũ nào (quyền cũ giữ nguyên — không ai mất quyền); cột / role cũ trong DB giữ để khôi phục.
-- Mỗi người đổi: user.v63_role + role v63_* tương ứng + 1 dòng audit_log (actor_id NULL, after có "source": "OGS-226" để quay lui).
-- Chạy lại an toàn: người đã có vai V6.3 bị bỏ qua.
--
-- Cách chạy (sao lưu trước):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/manual/2026-12-23-ogs226-3-quy-doi-vai-cu.sql      (hiện dòng NOTICE)

BEGIN;

DO $$
DECLARE
  v_row   RECORD;
  v_count INT := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "role" WHERE "key" = 'v63_finppl') THEN
    RAISE EXCEPTION 'OGS-226: chưa có role v63_finppl — chạy prisma/sql/manual/2026-12-23-ogs226-1-vai-gop.sql trước';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "role" WHERE "key" = 'v63_salesops') THEN
    RAISE EXCEPTION 'OGS-226: chưa có role v63_salesops — chạy prisma/sql/manual/2026-12-23-ogs226-1b-vai-salesops.sql trước';
  END IF;

  FOR v_row IN
    WITH roles_of AS (
      SELECT u."id" AS user_id,
             COALESCE(array_agg(r."key"::text) FILTER (WHERE r."key" IS NOT NULL), '{}') AS keys,
             bool_or(COALESCE(r."isAdmin", false)) AS has_admin_role
      FROM "user" u
      LEFT JOIN "user_role_assignment" a ON a."userId" = u."id"
      LEFT JOIN "role" r ON r."id" = a."roleId"
      GROUP BY u."id"
    )
    SELECT u."id", u."username",
           CASE
             WHEN 'accountant' = ANY(ro.keys) AND (ro.keys && ARRAY['hr', 'hr_admin']::text[]) THEN 'finppl'
             WHEN 'accountant' = ANY(ro.keys) THEN 'fin'
             WHEN ro.keys && ARRAY['hr', 'hr_admin']::text[] THEN 'ppl'
             WHEN 'sale' = ANY(ro.keys) OR u."role"::text = 'SALE' THEN 'salesops'
             WHEN 'operation' = ANY(ro.keys) OR u."role"::text = 'OPERATION' THEN 'salesops'
           END AS next_role
    FROM "user" u JOIN roles_of ro ON ro.user_id = u."id"
    WHERE u."v63_role" IS NULL
      AND u."role"::text NOT IN ('SYSTEM', 'ADMIN')
      AND NOT ro.has_admin_role
      AND NOT (ro.keys && ARRAY['ceo', 'v63_ceo']::text[])
  LOOP
    CONTINUE WHEN v_row.next_role IS NULL;
    DELETE FROM "user_role_assignment"
    WHERE "userId" = v_row.id
      AND "roleId" IN (SELECT "id" FROM "role" WHERE "key" IN ('v63_ceo', 'v63_mgr', 'v63_staff', 'v63_fin', 'v63_ppl', 'v63_finppl', 'v63_salesops'));
    INSERT INTO "user_role_assignment" ("id", "userId", "roleId", "assignedById", "createdAt")
    SELECT 'sql' || substr(md5(random()::text || clock_timestamp()::text || v_row.id), 1, 26), v_row.id, r."id", NULL, now()
    FROM "role" r WHERE r."key" = 'v63_' || v_row.next_role
    ON CONFLICT ("userId", "roleId") DO NOTHING;
    UPDATE "user" SET "v63_role" = v_row.next_role, "updatedAt" = now() WHERE "id" = v_row.id;
    INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after", "created_at")
    VALUES ('sql' || substr(md5(random()::text || clock_timestamp()::text || v_row.id), 1, 26), NULL, 'user.v63_role.set', 'user', v_row.id,
            '{"v63Role": null}'::jsonb, jsonb_build_object('v63Role', v_row.next_role, 'source', 'OGS-226'), now());
    RAISE NOTICE 'OGS-226: % → %', v_row.username, v_row.next_role;
    v_count := v_count + 1;
  END LOOP;

  RAISE NOTICE 'OGS-226: đã quy đổi % người. Người không có trong bảng giữ như người chưa có vai V6.3 (xem file xem trước, phần C).', v_count;
END $$;

COMMIT;
