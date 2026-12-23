-- Ogs OS — OGS-226: XEM TRƯỚC (CHỈ ĐỌC — không ghi gì) cho 3 file SQL của OGS-226. Anna chạy để xem trước khi duyệt.
--   psql "$DATABASE_URL" -f prisma/sql/manual/2026-12-23-ogs226-0-xem-truoc.sql
--
-- Bảng quy đổi vai cũ → vai V6.3 (ĐỀ XUẤT, CHỜ ANNA DUYỆT — cùng luật với file 3 …-3-quy-doi-vai-cu.sql):
--   Kế toán (accountant) + HR / HR Admin (hr, hr_admin) → finppl  Tài chính & Nhân sự
--   Kế toán (accountant)                                  → fin     Tài chính
--   HR / HR Admin (hr, hr_admin)                          → ppl     Nhân sự
--   Business Development (sale, loại SALE)                → staff   Nhân viên kinh doanh
--   Operation (operation, loại OPERATION)                 → staff   Nhân viên kinh doanh
--   Dev, QA, vai tự tạo khác                              → (để trống — giữ như người chưa có vai V6.3 hiện nay)
-- Không đụng: người đã có vai V6.3, loại tài khoản Admin, bot (SYSTEM), người giữ vai CEO cũ (ceo) hoặc vai Admin.

-- ── A. Tài khoản Nhật Sang (file 2) ─────────────────────────────────────────────────────────────────────────────
SELECT u."username", u."name", u."role"::text AS loai_tai_khoan, u."v63_role" AS vai_v63_hien_tai,
       (SELECT string_agg(r."key", ', ' ORDER BY r."key") FROM "user_role_assignment" a JOIN "role" r ON r."id" = a."roleId"
        WHERE a."userId" = u."id") AS cac_role_dang_gan
FROM "user" u WHERE u."username" = 'sang.nhat';

-- ── B. Vai gộp (file 1): quyền sẽ có = quyền hiện tại của v63_fin + v63_ppl ─────────────────────────────────────
SELECT p."key" AS quyen, string_agg(r."key", ', ' ORDER BY r."key") AS lay_tu_vai
FROM "role_permission" rp JOIN "role" r ON r."id" = rp."roleId" JOIN "permission" p ON p."id" = rp."permissionId"
WHERE r."key" IN ('v63_fin', 'v63_ppl')
GROUP BY p."key" ORDER BY p."key";

-- ── C. Quy đổi vai cũ (file 3): từng người, vai cũ, vai V6.3 đề xuất, lý do không đổi ────────────────────────────
WITH roles_of AS (
  SELECT u."id" AS user_id,
         array_agg(r."key" ORDER BY r."key") FILTER (WHERE r."key" IS NOT NULL) AS keys,
         bool_or(COALESCE(r."isAdmin", false)) AS has_admin_role
  FROM "user" u
  LEFT JOIN "user_role_assignment" a ON a."userId" = u."id"
  LEFT JOIN "role" r ON r."id" = a."roleId"
  GROUP BY u."id"
), plan AS (
  SELECT u."id", u."username", u."name", u."role"::text AS loai_tai_khoan, u."account_status"::text AS trang_thai,
         u."v63_role" AS vai_v63_hien_tai, COALESCE(ro.keys, '{}') AS role_dang_gan,
         CASE
           WHEN u."role"::text = 'SYSTEM' THEN 'bỏ qua: bot'
           WHEN u."role"::text = 'ADMIN' OR ro.has_admin_role THEN 'bỏ qua: Admin'
           WHEN 'ceo' = ANY(COALESCE(ro.keys, '{}')) OR 'v63_ceo' = ANY(COALESCE(ro.keys, '{}')) THEN 'bỏ qua: CEO'
           WHEN u."v63_role" IS NOT NULL THEN 'bỏ qua: đã có vai V6.3'
         END AS bo_qua,
         CASE
           WHEN 'accountant' = ANY(COALESCE(ro.keys, '{}')) AND (COALESCE(ro.keys, '{}') && ARRAY['hr', 'hr_admin']::text[]) THEN 'finppl'
           WHEN 'accountant' = ANY(COALESCE(ro.keys, '{}')) THEN 'fin'
           WHEN COALESCE(ro.keys, '{}') && ARRAY['hr', 'hr_admin']::text[] THEN 'ppl'
           WHEN 'sale' = ANY(COALESCE(ro.keys, '{}')) OR u."role"::text = 'SALE' THEN 'staff'
           WHEN 'operation' = ANY(COALESCE(ro.keys, '{}')) OR u."role"::text = 'OPERATION' THEN 'staff'
         END AS vai_de_xuat
  FROM "user" u JOIN roles_of ro ON ro.user_id = u."id"
)
SELECT "username", "name", loai_tai_khoan, trang_thai, vai_v63_hien_tai, array_to_string(role_dang_gan, ', ') AS role_dang_gan,
       CASE WHEN bo_qua IS NOT NULL THEN bo_qua
            WHEN vai_de_xuat IS NULL THEN 'KHÔNG CÓ TRONG BẢNG — giữ như người chưa có vai V6.3'
            ELSE 'sẽ đổi → ' || vai_de_xuat END AS ket_qua
FROM plan
ORDER BY (bo_qua IS NOT NULL), (vai_de_xuat IS NULL), vai_de_xuat, "username";

-- ── D. Đếm theo kết quả ────────────────────────────────────────────────────────────────────────────────────────
SELECT u."v63_role" AS vai_v63, COUNT(*) AS so_nguoi FROM "user" u WHERE u."role"::text <> 'SYSTEM' GROUP BY u."v63_role" ORDER BY 1;
