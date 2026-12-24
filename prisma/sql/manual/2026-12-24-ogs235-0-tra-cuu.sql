-- Ogs OS — OGS-235: TRA CỨU (CHỈ ĐỌC — chỉ SELECT, không ghi gì). Anna chạy để biết 2 việc Sang báo đang ở đâu và vì sao.
--   psql "$DATABASE_URL" -f prisma/sql/manual/2026-12-24-ogs235-0-tra-cuu.sql
-- Phát hành KHÔNG tự chạy file trong prisma/sql/manual/. Việc bị xoá là xoá hẳn (không có thùng rác): không thấy ở mục B = đã xoá hoặc
-- chưa từng tạo — mục D / E cho biết đã có lần tạo nào chưa.

-- ── A. Tài khoản Nhật Sang: vai, role đang gán, các space đang là thành viên ─────────────────────────────────────
SELECT u."id", u."username", u."name", u."role"::text AS loai_tai_khoan, u."v63_role" AS vai_v63,
       (SELECT string_agg(r."key", ', ' ORDER BY r."key") FROM "user_role_assignment" a JOIN "role" r ON r."id" = a."roleId"
        WHERE a."userId" = u."id") AS role_dang_gan
FROM "user" u WHERE u."username" = 'sang.nhat';

SELECT s."key" AS space, s."name", s."type"::text AS loai_space, m."role"::text AS vai_enum, sr."key" AS vai_trong_space
FROM "space_member" m
JOIN "space" s ON s."id" = m."spaceId"
JOIN "user" u ON u."id" = m."userId"
LEFT JOIN "space_role" sr ON sr."id" = m."spaceRoleId"
WHERE u."username" = 'sang.nhat'
ORDER BY s."key";

-- ── B. Hai việc "PL2A-deposit-follow" và "PL2A-Adiva-Deposit" (tìm gần đúng theo tên, không phân biệt hoa thường) ─────────
-- Người làm = assignee, Người phụ trách = manager, Người tạo = reporter. Không có dòng = đã xoá hoặc chưa tạo được.
SELECT w."id", w."task_code" AS ma, w."title" AS ten, s."key" AS space, s."name" AS ten_space, s."type"::text AS loai_space,
       w."area"::text AS khong_gian, w."workspace"::text, w."status"::text AS trang_thai, w."is_private" AS rieng_tu,
       asg."username" AS nguoi_lam, mgr."username" AS nguoi_phu_trach, rep."username" AS nguoi_tao, own."username" AS phu_trach_deal,
       (SELECT COUNT(*) FROM "space_member" m WHERE m."spaceId" = w."spaceId" AND m."userId" = rep."id") > 0 AS nguoi_tao_la_thanh_vien,
       (SELECT COUNT(*) FROM "space_member" m WHERE m."spaceId" = w."spaceId" AND m."userId" = asg."id") > 0 AS nguoi_lam_la_thanh_vien,
       w."createdAt" AS tao_luc, w."updatedAt" AS sua_luc
FROM "work_item" w
LEFT JOIN "space" s ON s."id" = w."spaceId"
LEFT JOIN "user" asg ON asg."id" = w."assigneeId"
LEFT JOIN "user" mgr ON mgr."id" = w."managerId"
LEFT JOIN "user" rep ON rep."id" = w."reporterId"
LEFT JOIN "user" own ON own."id" = w."ownerId"
WHERE w."title" ILIKE '%PL2A%deposit%follow%' OR w."title" ILIKE '%PL2A%Adiva%Deposit%'
ORDER BY w."createdAt";

-- ── C. Lịch sử sửa của 2 việc (đổi Người làm / Người phụ trách / trạng thái…) — ai sửa, lúc nào ─────────────────────
SELECT w."title" AS viec, a."createdAt" AS luc, u."username" AS nguoi_sua, a."field" AS truong, a."oldValue" AS cu, a."newValue" AS moi
FROM "task_activity" a
JOIN "work_item" w ON w."id" = a."workItemId"
LEFT JOIN "user" u ON u."id" = a."userId"
WHERE w."title" ILIKE '%PL2A%deposit%follow%' OR w."title" ILIKE '%PL2A%Adiva%Deposit%'
ORDER BY w."title", a."createdAt";

-- ── D. Các lần Sang bấm Lưu form tạo việc 3 ngày gần đây (khoá chống trùng của form) ───────────────────────────────
-- work_item_id trống = lần đó không tạo được việc (bị báo lỗi) hoặc việc đã bị xoá.
SELECT k."created_at" AS luc, k."key" AS khoa_form, k."work_item_id", w."title" AS viec_da_tao, s."key" AS space
FROM "idempotency_key" k
JOIN "user" u ON u."id" = k."user_id"
LEFT JOIN "work_item" w ON w."id" = k."work_item_id"
LEFT JOIN "space" s ON s."id" = w."spaceId"
WHERE u."username" = 'sang.nhat' AND k."created_at" > now() - interval '3 days'
ORDER BY k."created_at";

-- ── E. Thông báo nhắc tới 2 việc (kể cả việc đã xoá — work_item_id trống) — ai nhận, lúc nào ──────────────────────────
SELECT n."createdAt" AS luc, u."username" AS nguoi_nhan, n."type", n."title", n."context", n."link", n."work_item_id"
FROM "notification" n
JOIN "user" u ON u."id" = n."userId"
WHERE n."title" ILIKE '%PL2A%' OR n."message" ILIKE '%PL2A%' OR n."context" ILIKE '%PL2A%'
ORDER BY n."createdAt";

-- ── F. Các space HR & FIN và Sang có là thành viên không (file 1 thêm Sang vào space FIN) ─────────────────────────
SELECT s."key", s."name", s."type"::text,
       EXISTS (SELECT 1 FROM "space_member" m JOIN "user" u ON u."id" = m."userId" WHERE m."spaceId" = s."id" AND u."username" = 'sang.nhat') AS sang_la_thanh_vien,
       (SELECT COUNT(*) FROM "space_member" m WHERE m."spaceId" = s."id") AS so_thanh_vien
FROM "space" s WHERE s."type" = 'HR_FIN' ORDER BY s."key";
