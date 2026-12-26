-- Ogs OS — OGS-272 (0): XEM TRƯỚC — CHỈ ĐỌC (chỉ SELECT, không ghi gì). Anna chạy và duyệt TRƯỚC khi chạy file 1 (đổi vai).
-- Bỏ vai "Kinh doanh & Vận hành" (cột user.v63_role = 'salesops', role v63_salesops — OGS-226 v2), người đang giữ chuyển sang
-- "Quản lý kinh doanh" (v63_role = 'mgr', role v63_mgr). Phát hành KHÔNG tự chạy file trong prisma/sql/manual/.
--
-- Cách chạy (bản đang chạy, chạy lúc nào cũng được — không đổi dữ liệu):
--   psql "$DATABASE_URL" -f prisma/sql/manual/2026-12-26-ogs272-0-xem-truoc.sql
--
-- Kết quả có 3 bảng:
--   A. Người sẽ đổi vai: ai đang giữ salesops (cột v63_role HOẶC đang gán role v63_salesops), vai hiện tại → vai mới, các role cũ khác
--      đang giữ (Sale / Operation… giữ nguyên, không gỡ). Cột canh_bao khác rỗng = file 1 sẽ DỪNG, cần xử lý tay người đó trước.
--   B. So quyền THẬT trong DB giữa v63_salesops và v63_mgr (chỉ các quyền khác nhau). Dòng "chỉ Kinh doanh & Vận hành có" mà
--      file_1_them = false → người chuyển sang sẽ MẤT quyền đó: báo Dev trước khi chạy file 1 (spec mục 12).
--   C. Số Quản lý kinh doanh hiện có sẽ được thêm 2 quyền Vận hành thương mại (áp cho mọi Quản lý kinh doanh — spec mục 8).

-- ── A. Người sẽ đổi vai ─────────────────────────────────────────────────────────────────────────────────────────────
WITH roles_of AS (
  SELECT a."userId" AS user_id, array_agg(r."key"::text ORDER BY r."key") AS keys
  FROM "user_role_assignment" a
  JOIN "role" r ON r."id" = a."roleId"
  GROUP BY a."userId"
)
SELECT u."username"                                                         AS tai_khoan,
       u."name"                                                             AS ten,
       u."account_status"::text                                             AS trang_thai,
       COALESCE(u."v63_role", '(trống)')                                    AS vai_hien_tai,
       COALESCE('v63_salesops' = ANY(ro.keys), false)                       AS dang_gan_role_v63_salesops,
       COALESCE('v63_mgr' = ANY(ro.keys), false)                            AS da_co_role_v63_mgr,
       'mgr — Quản lý kinh doanh'                                           AS vai_moi,
       COALESCE((SELECT string_agg(k, ', ' ORDER BY k) FROM unnest(ro.keys) k WHERE k NOT IN ('v63_salesops', 'v63_mgr')), '') AS role_khac_giu_nguyen,
       CASE
         WHEN u."role"::text = 'SYSTEM' THEN 'Tài khoản hệ thống (bot) — không nhận vai V6.3, file 1 sẽ dừng'
         WHEN u."v63_role" IS NOT NULL AND u."v63_role" NOT IN ('salesops', 'mgr')
           THEN 'Vai hiện tại là ' || u."v63_role" || ' nhưng còn gán role v63_salesops — file 1 sẽ dừng, đổi vai người này ở /users trước'
         ELSE ''
       END                                                                  AS canh_bao
FROM "user" u
LEFT JOIN roles_of ro ON ro.user_id = u."id"
WHERE u."v63_role" = 'salesops' OR 'v63_salesops' = ANY(ro.keys)
ORDER BY u."username";

-- ── B. So quyền thật trong DB: v63_salesops ↔ v63_mgr ───────────────────────────────────────────────────────────────
WITH perms AS (
  SELECT r."key" AS role_key, p."key" AS perm_key, p."label"
  FROM "role_permission" rp
  JOIN "role" r ON r."id" = rp."roleId"
  JOIN "permission" p ON p."id" = rp."permissionId"
  WHERE r."key" IN ('v63_salesops', 'v63_mgr')
),
cmp AS (
  SELECT perm_key, max("label") AS label,
         bool_or(role_key = 'v63_salesops') AS salesops_co,
         bool_or(role_key = 'v63_mgr')      AS mgr_co
  FROM perms
  GROUP BY perm_key
)
SELECT CASE WHEN salesops_co THEN 'chỉ Kinh doanh & Vận hành có' ELSE 'chỉ Quản lý kinh doanh có' END AS khac_biet,
       perm_key                                                                                      AS khoa_quyen,
       label                                                                                         AS ten_quyen,
       perm_key IN ('commerce.view', 'commerce.manage')                                              AS file_1_them,
       CASE
         WHEN salesops_co AND perm_key = 'ot.submit'
           THEN 'Người chuyển sang mất Gửi OT — đã chốt: Quản lý không gửi OT (Thiên An 26/12)'
         WHEN salesops_co AND perm_key NOT IN ('commerce.view', 'commerce.manage')
           THEN 'Người chuyển sang sẽ mất quyền này — báo Dev trước khi chạy file 1'
         WHEN salesops_co THEN 'File 1 thêm quyền này vào Quản lý kinh doanh'
         ELSE 'Người chuyển sang được thêm'
       END                                                                                           AS ghi_chu
FROM cmp
WHERE salesops_co IS DISTINCT FROM mgr_co
ORDER BY salesops_co DESC, perm_key;

-- ── C. Quản lý kinh doanh hiện có sẽ được thêm quyền ───────────────────────────────────────────────────────────────
SELECT p."key"                                                            AS khoa_quyen,
       EXISTS (SELECT 1 FROM "role_permission" rp JOIN "role" r ON r."id" = rp."roleId"
               WHERE r."key" = 'v63_mgr' AND rp."permissionId" = p."id")  AS v63_mgr_da_co,
       (SELECT COUNT(*) FROM "user" u WHERE u."v63_role" = 'mgr')         AS so_quan_ly_kinh_doanh_hien_co
FROM "permission" p
WHERE p."key" IN ('commerce.view', 'commerce.manage')
ORDER BY p."key";
