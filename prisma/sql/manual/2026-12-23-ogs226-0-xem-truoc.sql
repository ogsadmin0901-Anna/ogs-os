-- Ogs OS — OGS-226: XEM TRƯỚC (CHỈ ĐỌC — không ghi gì) cho các file SQL của OGS-226. Anna chạy để xem trước khi duyệt.
--   psql "$DATABASE_URL" -f prisma/sql/manual/2026-12-23-ogs226-0-xem-truoc.sql
--
-- Thứ tự chạy các file (sau khi Anna duyệt): 1 (vai gộp Tài chính & Nhân sự) → 1b (vai Sales & Operation) → 2 (gán Sang) → 3 (quy đổi).
--
-- Bảng quy đổi vai cũ → vai V6.3 (Anna duyệt 23/12 21:43 — cùng luật với file 3 …-3-quy-doi-vai-cu.sql):
--   Kế toán (accountant) + HR / HR Admin (hr, hr_admin) → finppl    Tài chính & Nhân sự
--   Kế toán (accountant)                                  → fin       Tài chính
--   HR / HR Admin (hr, hr_admin)                          → ppl       Nhân sự
--   Business Development (sale, loại SALE)                → salesops  Sales & Operation
--   Operation (operation, loại OPERATION)                 → salesops  Sales & Operation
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

-- ── B2. Vai Sales & Operation (file 1b): quyền sẽ có = quyền hiện tại của v63_staff + commerce.* / goals.* / products.* của sale, operation
SELECT p."key" AS quyen, string_agg(r."key", ', ' ORDER BY r."key") AS lay_tu_vai
FROM "role_permission" rp JOIN "role" r ON r."id" = rp."roleId" JOIN "permission" p ON p."id" = rp."permissionId"
WHERE r."key" = 'v63_staff'
   OR (r."key" IN ('sale', 'operation') AND (p."key" LIKE 'commerce.%' OR p."key" LIKE 'goals.%' OR p."key" LIKE 'products.%'))
GROUP BY p."key" ORDER BY p."key";

-- ── C. Quy đổi vai cũ (file 3): từng người, vai cũ, vai V6.3 sẽ điền, lý do không đổi ────────────────────────────
WITH roles_of AS (
  SELECT u."id" AS user_id,
         array_agg(r."key"::text ORDER BY r."key") FILTER (WHERE r."key" IS NOT NULL) AS keys,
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
           WHEN 'sale' = ANY(COALESCE(ro.keys, '{}')) OR u."role"::text = 'SALE' THEN 'salesops'
           WHEN 'operation' = ANY(COALESCE(ro.keys, '{}')) OR u."role"::text = 'OPERATION' THEN 'salesops'
         END AS vai_de_xuat
  FROM "user" u JOIN roles_of ro ON ro.user_id = u."id"
)
SELECT "username", "name", loai_tai_khoan, trang_thai, vai_v63_hien_tai, array_to_string(role_dang_gan, ', ') AS role_dang_gan,
       CASE WHEN bo_qua IS NOT NULL THEN bo_qua
            WHEN vai_de_xuat IS NULL THEN 'KHÔNG CÓ TRONG BẢNG — giữ như người chưa có vai V6.3'
            ELSE 'sẽ đổi → ' || vai_de_xuat END AS ket_qua
FROM plan
ORDER BY (bo_qua IS NOT NULL), (vai_de_xuat IS NULL), vai_de_xuat, "username";

-- ── D. Đếm theo vai V6.3 hiện tại ─────────────────────────────────────────────────────────────────────────────────
SELECT u."v63_role" AS vai_v63, COUNT(*) AS so_nguoi FROM "user" u WHERE u."role"::text <> 'SYSTEM' GROUP BY u."v63_role" ORDER BY 1;

-- ── E. CẦN ANNA XEM (spec mục 9 + bỏ vai cũ): những người có thể cần sửa tay ở /users ───────────────────────────────
-- Sau khi gộp code OGS-226, chỗ kiểm theo TÊN VAI (Không gian của việc, nhóm xem việc, Trang chủ Tài chính, duyệt cấp CEO, ô đổi vai,
-- luật CEO cuối cùng, Vận hành Ecom) CHỈ đọc vai V6.3. Quyền của vai cũ vẫn giữ (phương án A). Danh sách dưới đây là người mà vai cũ
-- đang cho một nhóm vai (CEO / Tài chính / Nhân sự) nhưng vai V6.3 (sau file 3) KHÔNG có nhóm đó, hoặc rơi vào ngoại lệ spec mục 9 —
-- gán đúng vai ở /users trước khi gộp nếu cần. Admin (loại ADMIN / vai Admin) và bot không nằm trong danh sách: quyền giữ nguyên.
WITH roles_of AS (
  SELECT u."id" AS user_id, COALESCE(array_agg(r."key"::text) FILTER (WHERE r."key" IS NOT NULL), '{}') AS keys,
         bool_or(COALESCE(r."isAdmin", false)) AS has_admin_role
  FROM "user" u
  LEFT JOIN "user_role_assignment" a ON a."userId" = u."id"
  LEFT JOIN "role" r ON r."id" = a."roleId"
  GROUP BY u."id"
), after3 AS (
  -- Vai V6.3 sau file 3 (cùng luật file 3).
  SELECT u."username", u."name", u."role"::text AS loai_tai_khoan, ro.keys, u."v63_role" AS vai_truoc,
         ro.keys && ARRAY['sale', 'operation']::text[] OR u."role"::text IN ('SALE', 'OPERATION') AS is_sale_ops,
         COALESCE(u."v63_role",
           CASE
             WHEN ro.keys && ARRAY['ceo', 'v63_ceo']::text[] THEN NULL
             WHEN 'accountant' = ANY(ro.keys) AND ro.keys && ARRAY['hr', 'hr_admin']::text[] THEN 'finppl'
             WHEN 'accountant' = ANY(ro.keys) THEN 'fin'
             WHEN ro.keys && ARRAY['hr', 'hr_admin']::text[] THEN 'ppl'
             WHEN 'sale' = ANY(ro.keys) OR u."role"::text = 'SALE' THEN 'salesops'
             WHEN 'operation' = ANY(ro.keys) OR u."role"::text = 'OPERATION' THEN 'salesops'
           END) AS vai_sau
  FROM "user" u JOIN roles_of ro ON ro.user_id = u."id"
  WHERE u."role"::text NOT IN ('SYSTEM', 'ADMIN') AND NOT ro.has_admin_role
), flags AS (
  SELECT a.*, ARRAY_REMOVE(ARRAY[
    CASE WHEN 'ceo' = ANY(keys) AND vai_sau IS DISTINCT FROM 'ceo'
         THEN 'CEO cũ nhưng chưa có vai CEO V6.3 → mất quyền đổi vai, duyệt cấp CEO, xem mọi việc (gán vai CEO)' END,
    CASE WHEN 'accountant' = ANY(keys) AND COALESCE(vai_sau, '') NOT IN ('fin', 'finppl', 'ceo')
         THEN 'Kế toán cũ nhưng vai V6.3 không có Tài chính → không còn nhóm Tài chính khi xem / tạo việc' END,
    CASE WHEN keys && ARRAY['hr', 'hr_admin']::text[] AND COALESCE(vai_sau, '') NOT IN ('ppl', 'finppl', 'ceo')
         THEN 'HR cũ nhưng vai V6.3 không có Nhân sự → không còn nhóm Nhân sự khi xem / tạo việc' END,
    CASE WHEN is_sale_ops AND keys && ARRAY['accountant', 'hr', 'hr_admin']::text[] AND vai_truoc IS NULL
         THEN 'Có cả Sale / Operation và Kế toán / HR → theo dòng Kế toán / HR (spec mục 9)' END,
    CASE WHEN is_sale_ops AND vai_sau IS NOT NULL AND vai_sau <> 'salesops'
         THEN 'Sale / Operation nhưng vai V6.3 khác Sales & Operation → menu không có Vận hành thương mại, Mục tiêu, Sản phẩm' END
  ], NULL) AS can_xem
  FROM after3 a
)
SELECT "username", "name", loai_tai_khoan, array_to_string(keys, ', ') AS role_dang_gan, COALESCE(vai_truoc, 'Chưa gán') AS vai_v63_hien_tai,
       COALESCE(vai_sau, 'Chưa gán') AS vai_v63_sau_file_3, array_to_string(can_xem, ' · ') AS can_xem
FROM flags
WHERE cardinality(can_xem) > 0
ORDER BY "username";
