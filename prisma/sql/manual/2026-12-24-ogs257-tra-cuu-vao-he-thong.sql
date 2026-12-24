-- Ogs OS — OGS-257: TRA CỨU (CHỈ ĐỌC — chỉ SELECT, không ghi gì). Liệt kê tài khoản người thật đang vào được Hệ thống (/data-hub) TRƯỚC
-- khi khoá chỉ CEO, để gửi Anna. Chạy trên bản đang chạy (trước khi phát hành OGS-257):
--   psql "$DATABASE_URL" -f prisma/sql/manual/2026-12-24-ogs257-tra-cuu-vao-he-thong.sql
-- Phát hành KHÔNG tự chạy file trong prisma/sql/manual/.
-- Luật cũ (trước OGS-257): người thật (không phải SYSTEM, không có token agent) + (Admin hệ thống HOẶC có quyền datahub.view qua vai
-- hoặc quyền riêng còn hiệu lực). Tab Quyền theo vai trò / Không gian và /module-map thêm điều kiện modulemap.view (Admin có sẵn).
-- Cột vao_duoc_sau_khoa = chỉ người có v63_role = 'ceo' (luật mới). Dòng vao_duoc_truoc_khoa = false là người có v63_role = 'ceo' nhưng
-- trước đây chưa vào được (để biết ai sẽ được mở thêm).

WITH human AS (
  SELECT u.*
  FROM "user" u
  WHERE u."role"::text <> 'SYSTEM'
    AND NOT EXISTS (SELECT 1 FROM "agent_token" t WHERE t."userId" = u."id")
),
role_perm AS (
  SELECT a."userId", p."key"
  FROM "user_role_assignment" a
  JOIN "role_permission" rp ON rp."roleId" = a."roleId"
  JOIN "permission" p ON p."id" = rp."permissionId"
),
own_perm AS (
  SELECT up."user_id" AS "userId", up."permission" AS "key"
  FROM "user_permissions" up
  WHERE up."revoked_at" IS NULL
),
flags AS (
  SELECT h."id", h."username", h."name", h."role"::text AS loai_tai_khoan, h."v63_role" AS vai_v63, h."account_status"::text AS trang_thai,
         (h."role"::text = 'ADMIN' OR EXISTS (SELECT 1 FROM "user_role_assignment" a JOIN "role" r ON r."id" = a."roleId"
                                             WHERE a."userId" = h."id" AND r."isAdmin")) AS admin_he_thong,
         EXISTS (SELECT 1 FROM role_perm x WHERE x."userId" = h."id" AND x."key" = 'datahub.view') AS vai_co_datahub_view,
         EXISTS (SELECT 1 FROM own_perm x WHERE x."userId" = h."id" AND x."key" = 'datahub.view') AS quyen_rieng_datahub_view,
         EXISTS (SELECT 1 FROM role_perm x WHERE x."userId" = h."id" AND x."key" = 'modulemap.view') AS vai_co_modulemap_view,
         EXISTS (SELECT 1 FROM own_perm x WHERE x."userId" = h."id" AND x."key" = 'modulemap.view') AS quyen_rieng_modulemap_view,
         (SELECT string_agg(r."key", ', ' ORDER BY r."key") FROM "user_role_assignment" a JOIN "role" r ON r."id" = a."roleId"
          WHERE a."userId" = h."id") AS role_dang_gan
  FROM human h
)
SELECT f.*,
       (f.admin_he_thong OR f.vai_co_datahub_view OR f.quyen_rieng_datahub_view) AS vao_duoc_truoc_khoa,
       (f.vai_v63 = 'ceo') AS vao_duoc_sau_khoa
FROM flags f
WHERE f.admin_he_thong
   OR f.vai_co_datahub_view OR f.quyen_rieng_datahub_view
   OR f.vai_co_modulemap_view OR f.quyen_rieng_modulemap_view
   OR f.vai_v63 = 'ceo'
ORDER BY vao_duoc_sau_khoa DESC, f.admin_he_thong DESC, f."username";

-- Kiểm riêng tài khoản an.thien phải có vai V6.3 CEO trước khi phát hành (không có dòng / vai_v63 khác 'ceo' → DỪNG phát hành, báo người
-- phụ trách; gán vai trên /users → Sửa → ô "Vai trò", không gán bằng SQL).
SELECT u."username", u."v63_role" AS vai_v63, u."account_status"::text AS trang_thai, (u."v63_role" = 'ceo') AS vao_duoc_sau_khoa
FROM "user" u WHERE u."username" = 'an.thien';
