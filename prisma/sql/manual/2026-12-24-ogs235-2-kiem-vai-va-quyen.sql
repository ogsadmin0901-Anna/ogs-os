-- Ogs OS — OGS-235 (rework 24/12): KIỂM VAI + QUYỀN (CHỈ ĐỌC — chỉ SELECT, không ghi gì). Anna chạy để biết:
--   (1) SQL OGS-226 (file 1, 1b, 2, 3) đã chạy trên DB này chưa — bảng "Quyền theo vai trò" toàn dấu "–" ở 2 dòng Tài chính & Nhân sự /
--       Kinh doanh & Vận hành nghĩa là 2 vai này chưa có quyền nào trong DB (file 1 / 1b chưa chạy);
--   (2) Sang đang giữ vai V6.3 nào (chưa chạy file 1 thì DB không nhận vai "finppl" — Sang chỉ có thể là Tài chính "fin");
--   (3) vai "Thành viên" của Sang trong space Finance (FIN) có quyền tạo việc / sửa việc của mình không.
--   psql "$DATABASE_URL" -f prisma/sql/manual/2026-12-24-ogs235-2-kiem-vai-va-quyen.sql
-- Phát hành KHÔNG tự chạy file trong prisma/sql/manual/. Hướng dẫn chạy SQL OGS-226: …-ogs235-3-huong-dan-chay-ogs226.md (cùng thư mục).

-- ── A. Hai vai mới của OGS-226 đã có trong DB chưa, mỗi vai bao nhiêu quyền, bao nhiêu người đang giữ ──────────────────────
-- Không có dòng v63_finppl → file 1 chưa chạy. Không có dòng v63_salesops → file 1b chưa chạy. so_quyen = 0 → bảng quyền hiện "–".
SELECT k.key AS vai, r."name" AS ten, (r."id" IS NOT NULL) AS da_co_trong_db,
       (SELECT COUNT(*) FROM "role_permission" rp WHERE rp."roleId" = r."id") AS so_quyen,
       (SELECT COUNT(*) FROM "user_role_assignment" a WHERE a."roleId" = r."id") AS so_nguoi_giu
FROM (VALUES ('v63_fin'), ('v63_ppl'), ('v63_finppl'), ('v63_staff'), ('v63_salesops')) AS k(key)
LEFT JOIN "role" r ON r."key" = k.key
ORDER BY k.key;

-- ── B. Luật kiểm cột vai V6.3: có 'finppl', 'salesops' chưa (file 1 / 1b thêm vào; chưa có thì /users không lưu được 2 vai này) ──
SELECT pg_get_constraintdef(c."oid") AS luat_kiem_vai_v63
FROM pg_constraint c WHERE c."conname" = 'user_v63_role_chk';

-- ── C. Đã chạy file 2 (gán Sang) / file 3 (quy đổi vai cũ) chưa — theo nhật ký audit_log ─────────────────────────────────
SELECT l."created_at" AS luc, u."username", l."before"->>'v63Role' AS vai_truoc, l."after"->>'v63Role' AS vai_sau,
       COALESCE(l."after"->>'source', CASE WHEN l."actor_id" IS NULL THEN 'SQL tay' ELSE 'màn hình /users' END) AS nguon
FROM "audit_log" l JOIN "user" u ON u."id" = l."entity_id"
WHERE l."action" = 'user.v63_role.set' AND l."entity_type" = 'user'
  AND (u."username" = 'sang.nhat' OR l."after"->>'source' LIKE 'OGS-226%')
ORDER BY l."created_at";

-- ── D. Sang hiện giữ vai V6.3 nào + role đang gán ─────────────────────────────────────────────────────────────────────────
-- vai_v63 = 'fin' → Tạo việc chọn được Clients / Finance / Nội bộ (không có People). 'finppl' → thêm People.
SELECT u."username", u."name", u."v63_role" AS vai_v63,
       (SELECT string_agg(r."key", ', ' ORDER BY r."key") FROM "user_role_assignment" a JOIN "role" r ON r."id" = a."roleId"
        WHERE a."userId" = u."id") AS role_dang_gan
FROM "user" u WHERE u."username" = 'sang.nhat';

-- ── E. Vai của Sang trong từng space HR & FIN + có quyền tạo việc / sửa việc của mình không ─────────────────────────────────
-- Thành viên chưa gán vai riêng → theo vai "Thành viên" của space (dòng space_role key 'member'; space chưa có dòng này → mặc định:
-- có tạo việc + sửa việc của mình). Owner → mọi quyền.
WITH m AS (
  SELECT s."key" AS space, s."name", m."role"::text AS vai_enum,
         COALESCE(sr."id", def."id") AS role_id, COALESCE(sr."key", def."key") AS role_key,
         COALESCE(sr."name", def."name", 'Thành viên (mặc định)') AS vai_trong_space,
         COALESCE(sr."permissions", def."permissions") AS perms
  FROM "space" s
  JOIN "space_member" m ON m."spaceId" = s."id"
  JOIN "user" u ON u."id" = m."userId"
  LEFT JOIN "space_role" sr ON sr."id" = m."spaceRoleId"
  LEFT JOIN "space_role" def ON def."spaceId" = s."id" AND def."key" = CASE WHEN m."role"::text = 'OWNER' THEN 'owner' ELSE 'member' END
  WHERE u."username" = 'sang.nhat' AND s."type" = 'HR_FIN'
)
SELECT space, "name", vai_enum, vai_trong_space,
       CASE WHEN vai_enum = 'OWNER' OR role_key = 'owner' OR role_id IS NULL THEN true
            ELSE 'issue.create' = ANY(perms) END AS tao_viec_duoc,
       CASE WHEN vai_enum = 'OWNER' OR role_key = 'owner' OR role_id IS NULL THEN true
            ELSE perms && ARRAY['issue.edit_own', 'issue.edit']::text[] END AS sua_viec_cua_minh_duoc,
       array_to_string(perms, ', ') AS quyen_cua_vai
FROM m ORDER BY space;

-- ── F. Vai "Thành viên" (member) của space FIN có bị chỉnh bớt quyền không (so với mặc định) ───────────────────────────────
SELECT s."key" AS space, sr."key", sr."name", 'issue.create' = ANY(sr."permissions") AS co_tao_viec,
       sr."permissions" && ARRAY['issue.edit_own', 'issue.edit']::text[] AS co_sua_viec_cua_minh,
       array_to_string(sr."permissions", ', ') AS quyen
FROM "space_role" sr JOIN "space" s ON s."id" = sr."spaceId"
WHERE s."type" = 'HR_FIN' AND sr."key" = 'member'
ORDER BY s."key";
