-- Ogs OS — OGS-258 ĐỢT 1: LIỆT KÊ dữ liệu nghiệp vụ theo người tạo (CHỈ ĐỌC — không ghi, không xoá gì).
--
-- AI CHẠY: bên kỹ thuật có quyền root vào server (Anna không vào được server). Phát hành KHÔNG tự chạy file trong prisma/sql/manual/.
-- File mở transaction READ ONLY, ROLLBACK ở cuối: lệnh ghi nào lỡ có trong file cũng bị Postgres chặn.
--
-- CÁCH CHẠY (trên server, thư mục ogs-os):
--   1) Bản đọc nhanh:
--      psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -f prisma/sql/manual/ogs-xoa-nguoi-01-liet-ke.sql > /tmp/ogs258-liet-ke.txt
--   2) Bản mở bằng Excel / Google Sheets (cùng nội dung, dạng CSV, mỗi kết quả nối tiếp nhau):
--      psql "$DATABASE_URL" -v ON_ERROR_STOP=1 --csv -f prisma/sql/manual/ogs-xoa-nguoi-01-liet-ke.sql > /tmp/ogs258-liet-ke.csv
--   Gửi 2 file cho Anna duyệt. KHÔNG chạy gì khác — đợt 2 (sao lưu / xoá / khôi phục) Dev viết sau khi Anna duyệt.
--
-- THỨ TỰ CẢ VIỆC: 01 liệt kê (file này) → Anna duyệt → Dev viết 02 sao lưu, 03 xoá, 04 khôi phục với đúng các mã đã duyệt →
--   bên kỹ thuật chạy 02 rồi 03 NGAY sau khi Anna duyệt (người nhập thêm trong khoảng đó → 03 lệch số dòng, tự ROLLBACK).
--
-- ĐỌC KẾT QUẢ (4 bảng kết quả):
--   1. Tài khoản: ai là BOT (vai SYSTEM hoặc có token agent — cách nhận biết như OGS-257), ai là NGƯỜI (kể cả vai DEV, admin).
--      Mọi tài khoản đều GIỮ, không xoá tài khoản nào.
--   2. Space: space nào là OGS (backlog build OS → CHƯA CHẮC), DEMO (tài khoản duyệt app → GIỮ), còn lại xét theo người tạo.
--   3. Bảng GIỮ nguyên, không đụng (tài khoản, vai, quyền, team, phòng ban, cấu hình, danh mục, mẫu): chỉ đếm.
--   4. Dữ liệu nghiệp vụ, 2 loại dòng (cột muc):
--      - "A. TỔNG": mỗi nhóm × bảng × space × người tạo 1 dòng: số bản ghi + 3 dòng mẫu (mã | ngày tạo | mô tả).
--      - "B. CHI TIẾT": từng bản ghi (mã bản ghi) — đợt 2 ghi cứng đúng các mã Anna giữ lại trong nhóm XOÁ.
--      Nhóm: XOÁ (người tạo là người) · GIỮ (bot tạo / space DEMO) · CHƯA CHẮC (Anna quyết — cột ly_do ghi vì sao).
--      Nhóm XOÁ tách theo từng username: muốn giữ dữ liệu của ai (vd một dev thật) thì gạch username đó khi duyệt.
--      Cột cap_cha_con: cặp cha – con khác loại người tạo (người – bot hoặc bot – người), ghi rõ mã và người tạo của bên kia.
--
-- QUY TẮC PHÂN NHÓM (theo thứ tự, gặp quy tắc nào trước thì dừng):
--   1. Gắn space DEMO (key DEMO hoặc mọi thành viên là tài khoản duyệt app appreview / appreview.team) → GIỮ.
--   2. Gắn space OGS (việc, bình luận, góp ý, dự án… của backlog OGS) → CHƯA CHẮC.
--   3. Bot tạo → GIỮ (trừ khi là cặp cha – con khác loại, xem 6).
--   4. Bảng ngoài danh sách XOÁ của spec / bảng spec chưa rõ (kênh chat, mẫu biểu Company Hub, mục tiêu, bug, test case, chiến dịch,
--      nhà cung cấp, trung tâm chi phí, freelancer, phiên thảo luận) mà người tạo → CHƯA CHẮC.
--   5. Không rõ người tạo (cột trống, tài khoản không còn, thông báo không gắn việc) → CHƯA CHẮC.
--   6. Cặp cha – con khác loại người tạo → cả cha và con vào CHƯA CHẮC.
--   7. Còn lại: người tạo → XOÁ.
--
-- CỘT "NGƯỜI TẠO" TỪNG BẢNG: cột người tạo nếu bảng có; bảng không có thì dùng cột gần nhất và ghi trong cột cot_nguoi_tao
--   (vd brief, tài liệu Company Hub = người sửa cuối; chấm công / OT = chính nhân viên; thông báo = người tạo việc gốc).
--   Dòng con không có cột người tạo (liên hệ khách, giá trị trường tùy chỉnh, nhật ký thay đổi, file chat…) không liệt kê từng dòng
--   ở đây trừ liên hệ khách / ngân sách / duyệt OT; đợt 2 sao lưu đủ mọi dòng con theo mã cha trước khi xoá.
--
-- CHE DỮ LIỆU NHẠY CẢM: không xuất cột tiền, lương, SĐT, email, địa chỉ. Nội dung tự do (tiêu đề, tin nhắn, bình luận) cắt 80 ký tự,
--   che email, dãy số từ 6 ký tự (SĐT, số tiền) và số kèm đơn vị tiền (k, tr, triệu, tỷ, đ, vnd).

BEGIN TRANSACTION READ ONLY;

-- ── 1. Tài khoản: BOT hay NGƯỜI (tất cả GIỮ) ─────────────────────────────────────
SELECT CASE WHEN (u."role"::text = 'SYSTEM' OR EXISTS (SELECT 1 FROM "agent_token" t WHERE t."userId" = u."id"))
            THEN 'BOT' ELSE 'NGƯỜI' END AS loai,
       u."username", u."name", u."role"::text AS vai_he_thong, u."v63_role" AS vai_v63, u."account_status"::text AS trang_thai,
       EXISTS (SELECT 1 FROM "agent_token" t WHERE t."userId" = u."id") AS co_token_agent,
       lower(u."username") IN ('appreview', 'appreview.team') AS tai_khoan_duyet_app
FROM "user" u
ORDER BY loai, u."username";

-- ── 2. Space: OGS / DEMO / thường ────────────────────────────────────────────────
SELECT s."key", s."name",
       CASE WHEN upper(s."key") = 'OGS' THEN 'OGS — việc, bình luận, góp ý… vào CHƯA CHẮC'
            WHEN upper(s."key") = 'DEMO'
              OR (EXISTS (SELECT 1 FROM "space_member" m WHERE m."spaceId" = s."id")
                  AND NOT EXISTS (SELECT 1 FROM "space_member" m JOIN "user" u ON u."id" = m."userId"
                                  WHERE m."spaceId" = s."id" AND lower(u."username") NOT IN ('appreview', 'appreview.team')))
              THEN 'DEMO — GIỮ'
            ELSE 'thường — xét theo người tạo' END AS cach_xu_ly,
       (SELECT count(*) FROM "work_item" w WHERE w."spaceId" = s."id") AS so_viec,
       (SELECT count(*) FROM "space_project" p WHERE p."spaceId" = s."id") AS so_du_an
FROM "space" s
ORDER BY cach_xu_ly, s."key";

-- ── 3. Bảng GIỮ nguyên, không đụng (chỉ đếm) ─────────────────────────────────────
SELECT x.nhom, x.bang, x.so_ban_ghi FROM (
            SELECT 1 AS thu_tu, 'Tài khoản' AS nhom, 'user' AS bang, (SELECT count(*) FROM "user") AS so_ban_ghi
  UNION ALL SELECT 2, 'Tài khoản', 'agent_token (token bot)', (SELECT count(*) FROM "agent_token")
  UNION ALL SELECT 3, 'Vai / quyền', 'role', (SELECT count(*) FROM "role")
  UNION ALL SELECT 4, 'Vai / quyền', 'permission', (SELECT count(*) FROM "permission")
  UNION ALL SELECT 5, 'Vai / quyền', 'role_permission', (SELECT count(*) FROM "role_permission")
  UNION ALL SELECT 6, 'Vai / quyền', 'user_role_assignment', (SELECT count(*) FROM "user_role_assignment")
  UNION ALL SELECT 7, 'Vai / quyền', 'user_permissions', (SELECT count(*) FROM "user_permissions")
  UNION ALL SELECT 8, 'Team / phòng ban', 'teams', (SELECT count(*) FROM "teams")
  UNION ALL SELECT 9, 'Team / phòng ban', 'hr_department', (SELECT count(*) FROM "hr_department")
  UNION ALL SELECT 10, 'Team / phòng ban', 'hr_job_title', (SELECT count(*) FROM "hr_job_title")
  UNION ALL SELECT 11, 'Nhân sự', 'hr_employee (hồ sơ nhân viên — không có trong danh sách XOÁ)', (SELECT count(*) FROM "hr_employee")
  UNION ALL SELECT 12, 'Space', 'space', (SELECT count(*) FROM "space")
  UNION ALL SELECT 13, 'Space', 'space_member', (SELECT count(*) FROM "space_member")
  UNION ALL SELECT 14, 'Space', 'work_item_type', (SELECT count(*) FROM "work_item_type")
  UNION ALL SELECT 15, 'Cấu hình', 'app_setting', (SELECT count(*) FROM "app_setting")
  UNION ALL SELECT 16, 'Cấu hình', 'system_config', (SELECT count(*) FROM "system_config")
  UNION ALL SELECT 17, 'Cấu hình', 'attendance_settings', (SELECT count(*) FROM "attendance_settings")
  UNION ALL SELECT 18, 'Cấu hình', 'agent_workflow', (SELECT count(*) FROM "agent_workflow")
  UNION ALL SELECT 19, 'Cấu hình', 'agent_role_prompt', (SELECT count(*) FROM "agent_role_prompt")
  UNION ALL SELECT 20, 'Cấu hình', 'agent_memory (bộ nhớ agent)', (SELECT count(*) FROM "agent_memory")
  UNION ALL SELECT 21, 'Danh mục', 'crm_service_category', (SELECT count(*) FROM "crm_service_category")
  UNION ALL SELECT 22, 'Danh mục', 'crm_industry', (SELECT count(*) FROM "crm_industry")
  UNION ALL SELECT 23, 'Danh mục', 'crm_pipeline_stage', (SELECT count(*) FROM "crm_pipeline_stage")
  UNION ALL SELECT 24, 'Danh mục', 'crm_lead_source', (SELECT count(*) FROM "crm_lead_source")
  UNION ALL SELECT 25, 'Danh mục', 'fin_expense_category', (SELECT count(*) FROM "fin_expense_category")
  UNION ALL SELECT 26, 'Danh mục', 'fin_expense_sub_category', (SELECT count(*) FROM "fin_expense_sub_category")
  UNION ALL SELECT 27, 'Danh mục', 'service_catalog', (SELECT count(*) FROM "service_catalog")
  UNION ALL SELECT 28, 'Danh mục', 'holiday', (SELECT count(*) FROM "holiday")
  UNION ALL SELECT 29, 'Mẫu', 'process_template', (SELECT count(*) FROM "process_template")
  UNION ALL SELECT 30, 'Mẫu', 'hr_fin_template', (SELECT count(*) FROM "hr_fin_template")
  UNION ALL SELECT 31, 'Mẫu', 'hub_training có seed_key (bài học mẫu của hệ thống)',
                   (SELECT count(*) FROM "hub_training" WHERE "seed_key" IS NOT NULL)
) x
ORDER BY x.thu_tu;

-- ── 4. Dữ liệu nghiệp vụ theo người tạo ─────────────────────────────────────────
WITH
acc AS (
  SELECT u."id", u."username",
         (u."role"::text = 'SYSTEM' OR EXISTS (SELECT 1 FROM "agent_token" t WHERE t."userId" = u."id")) AS la_bot
  FROM "user" u
),
sp AS (
  SELECT s."id", s."key",
         CASE WHEN upper(s."key") = 'OGS' THEN 'OGS'
              WHEN upper(s."key") = 'DEMO'
                OR (EXISTS (SELECT 1 FROM "space_member" m WHERE m."spaceId" = s."id")
                    AND NOT EXISTS (SELECT 1 FROM "space_member" m JOIN "user" u ON u."id" = m."userId"
                                    WHERE m."spaceId" = s."id" AND lower(u."username") NOT IN ('appreview', 'appreview.team')))
                THEN 'DEMO'
         END AS dac_biet
  FROM "space" s
),
demo_kenh AS (  -- kênh chat chỉ có tài khoản duyệt app
  SELECT c."id"
  FROM "chat_channel" c
  WHERE EXISTS (SELECT 1 FROM "channel_member" m WHERE m."channelId" = c."id")
    AND NOT EXISTS (SELECT 1 FROM "channel_member" m JOIN "user" u ON u."id" = m."userId"
                    WHERE m."channelId" = c."id" AND lower(u."username") NOT IN ('appreview', 'appreview.team'))
),
-- r: mỗi bản ghi 1 dòng. tao = id người tạo; space_id = space gắn với bản ghi (để áp luật OGS / DEMO);
--    cha_* = dòng cha bị xoá thì kéo theo / chặn xoá dòng này; ngoai_ds = bảng ngoài danh sách XOÁ (người tạo → CHƯA CHẮC).
r (bang, nhom_nv, cot_tao, id, tao, space_id, cha_bang, cha_id, cha_tao, ngoai_ds, mo_ta, ngay_tao) AS (
  -- Khách hàng
  SELECT 'crm_customer'::text, 'Khách hàng'::text, 'createdById'::text, c."id"::text, c."createdById"::text, c."spaceId"::text,
         NULL::text, NULL::text, NULL::text, NULL::text, concat_ws(' · ', c."code", c."name"), c."createdAt"::timestamptz
  FROM "crm_customer" c
  UNION ALL
  SELECT 'crm_customer_contact', 'Khách hàng', '(theo khách)', x."id", c."createdById", c."spaceId",
         'crm_customer', c."id", c."createdById", NULL, concat_ws(' · ', x."fullName", x."title"), x."createdAt"
  FROM "crm_customer_contact" x JOIN "crm_customer" c ON c."id" = x."customerId"
  UNION ALL
  SELECT 'crm_customer_activity', 'Khách hàng', 'createdById', x."id", x."createdById", c."spaceId",
         'crm_customer', c."id", c."createdById", NULL, concat_ws(' · ', x."type"::text, x."title"), x."createdAt"
  FROM "crm_customer_activity" x JOIN "crm_customer" c ON c."id" = x."customerId"
  UNION ALL
  SELECT 'crm_customer_insight', 'Khách hàng', 'createdById', x."id", x."createdById", c."spaceId",
         'crm_customer', c."id", c."createdById", NULL, x."title", x."createdAt"
  FROM "crm_customer_insight" x JOIN "crm_customer" c ON c."id" = x."customerId"
  UNION ALL
  SELECT 'crm_customer_brief', 'Brief', 'updatedById (người sửa cuối)', x."id", x."updatedById", c."spaceId",
         'crm_customer', c."id", c."createdById", NULL, concat_ws(' · ', 'brief khách', c."code"), x."createdAt"
  FROM "crm_customer_brief" x JOIN "crm_customer" c ON c."id" = x."customerId"
  UNION ALL
  SELECT 'crm_customer_brief_version', 'Brief', 'createdById', v."id", v."createdById", c."spaceId",
         'crm_customer_brief', b."id", b."updatedById", NULL, concat_ws(' · ', 'brief khách', c."code", 'bản ' || v."versionNo"), v."createdAt"
  FROM "crm_customer_brief_version" v JOIN "crm_customer_brief" b ON b."id" = v."briefId" JOIN "crm_customer" c ON c."id" = b."customerId"
  -- Nhãn hàng
  UNION ALL
  SELECT 'customer_brand', 'Nhãn hàng', 'created_by_id', b."id", b."created_by_id", c."spaceId",
         'crm_customer', c."id", c."createdById", NULL, concat_ws(' · ', b."name", 'khách ' || c."code"), b."created_at"
  FROM "customer_brand" b JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'brand_brief', 'Brief', 'updated_by (người sửa cuối)', x."id", x."updated_by", c."spaceId",
         'customer_brand', b."id", b."created_by_id", NULL, concat_ws(' · ', 'brief nhãn', b."name", x."status"::text), x."created_at"
  FROM "brand_brief" x JOIN "customer_brand" b ON b."id" = x."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'proposal_draft_requests', 'Brief', 'created_by', x."id", x."created_by", c."spaceId",
         'brand_brief', bb."id", bb."updated_by", NULL, concat_ws(' · ', 'đề xuất nhãn', b."name", 'vòng ' || x."round"), x."created_at"
  FROM "proposal_draft_requests" x JOIN "brand_brief" bb ON bb."id" = x."brief_id"
  JOIN "customer_brand" b ON b."id" = bb."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'brand_sales_target_upload', 'Lô nhập', 'uploaded_by', x."id", x."uploaded_by", c."spaceId",
         'customer_brand', b."id", b."created_by_id", NULL, concat_ws(' · ', 'chỉ tiêu nhãn', b."name", x."year"::text, x."file_name"), x."uploaded_at"
  FROM "brand_sales_target_upload" x JOIN "customer_brand" b ON b."id" = x."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'brand_sales_actual', 'Nhãn hàng', 'updated_by (người sửa cuối)', x."id", x."updated_by", c."spaceId",
         'customer_brand', b."id", b."created_by_id", NULL, concat_ws(' · ', 'doanh số nhãn', b."name", x."year" || '-' || x."month"), x."updated_at"
  FROM "brand_sales_actual" x JOIN "customer_brand" b ON b."id" = x."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'budget_plans', 'Nhãn hàng', 'created_by', x."id", x."created_by", c."spaceId",
         'customer_brand', b."id", b."created_by_id", NULL, concat_ws(' · ', 'kế hoạch ngân sách', b."name", x."period", x."status"::text), x."created_at"
  FROM "budget_plans" x JOIN "customer_brand" b ON b."id" = x."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'budgets', 'Nhãn hàng', '(theo kế hoạch ngân sách)', x."id", p."created_by", c."spaceId",
         'budget_plans', p."id", p."created_by", NULL, concat_ws(' · ', 'ngân sách', b."name", x."period", x."status"::text), x."created_at"
  FROM "budgets" x JOIN "budget_plans" p ON p."id" = x."plan_id"
  JOIN "customer_brand" b ON b."id" = p."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'spend_requests', 'Nhãn hàng', 'requested_by', x."id", x."requested_by", c."spaceId",
         'budget_plans', p."id", p."created_by", NULL, concat_ws(' · ', 'đề nghị chi', x."item"), x."created_at"
  FROM "spend_requests" x JOIN "budgets" g ON g."id" = x."budget_id" JOIN "budget_plans" p ON p."id" = g."plan_id"
  JOIN "customer_brand" b ON b."id" = p."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  -- Báo giá / phụ lục
  UNION ALL
  SELECT 'quotes', 'Báo giá', 'created_by', q."id", q."created_by", c."spaceId",
         'customer_brand', b."id", b."created_by_id", NULL, concat_ws(' · ', 'báo giá', b."name", 'v' || q."version", q."status"::text), q."created_at"
  FROM "quotes" q JOIN "customer_brand" b ON b."id" = q."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'quote_confirmations', 'Báo giá', 'recorded_by', x."id", x."recorded_by", c."spaceId",
         'quotes', q."id", q."created_by", NULL, concat_ws(' · ', 'xác nhận báo giá', b."name", 'v' || x."confirmed_version", x."result"::text), x."created_at"
  FROM "quote_confirmations" x JOIN "quotes" q ON q."id" = x."quote_id"
  JOIN "customer_brand" b ON b."id" = q."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'annexes', 'Phụ lục', 'created_by', a."id", a."created_by", c."spaceId",
         'customer_brand', b."id", b."created_by_id", NULL, concat_ws(' · ', 'phụ lục', a."number", b."name", a."status"::text), a."created_at"
  FROM "annexes" a JOIN "customer_brand" b ON b."id" = a."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  -- Dự án
  UNION ALL
  SELECT 'space_project', 'Dự án', 'createdById', p."id", p."createdById", p."spaceId",
         NULL, NULL, NULL, NULL, concat_ws(' · ', p."projectCode", p."name"), p."createdAt"
  FROM "space_project" p
  UNION ALL
  SELECT 'space_project_file', 'Dự án', 'createdById', x."id", x."createdById", p."spaceId",
         'space_project', p."id", p."createdById", NULL, concat_ws(' · ', p."projectCode", x."name"), x."createdAt"
  FROM "space_project_file" x JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'space_project_note', 'Dự án', 'authorId', x."id", x."authorId", p."spaceId",
         'space_project', p."id", p."createdById", NULL, concat_ws(' · ', p."projectCode", x."kind", x."title"), x."createdAt"
  FROM "space_project_note" x JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'space_project_check_in', 'Dự án', 'authorId', x."id", x."authorId", p."spaceId",
         'space_project', p."id", p."createdById", NULL, concat_ws(' · ', p."projectCode", x."status", x."note"), x."createdAt"
  FROM "space_project_check_in" x JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'project_weekly_check_in', 'Dự án', 'createdById', x."id", x."createdById", p."spaceId",
         'space_project', p."id", p."createdById", NULL, concat_ws(' · ', p."projectCode", 'tuần ' || x."weekStart"::date, x."status"), x."createdAt"
  FROM "project_weekly_check_in" x JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'project_external_channel', 'Dự án', 'createdById', x."id", x."createdById", p."spaceId",
         'space_project', p."id", p."createdById", NULL, concat_ws(' · ', p."projectCode", x."platform", x."label"), x."createdAt"
  FROM "project_external_channel" x JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'commerce_ops_record', 'Dự án', 'createdById', x."id", x."createdById", p."spaceId",
         NULL, NULL, NULL, NULL, concat_ws(' · ', p."projectCode", x."type"::text, x."name"), x."createdAt"
  FROM "commerce_ops_record" x LEFT JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'commerce_ads_campaign', 'Dự án', 'createdById', x."id", x."createdById", p."spaceId",
         NULL, NULL, NULL, NULL, concat_ws(' · ', p."projectCode", x."name"), x."createdAt"
  FROM "commerce_ads_campaign" x LEFT JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'commerce_creator_booking', 'Dự án', 'createdById', x."id", x."createdById", p."spaceId",
         'space_project', p."id", p."createdById", NULL, concat_ws(' · ', p."projectCode", 'booking creator', x."creatorName"), x."createdAt"
  FROM "commerce_creator_booking" x JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'commerce_video_booking', 'Dự án', 'createdById', x."id", x."createdById", p."spaceId",
         'space_project', p."id", p."createdById", NULL, concat_ws(' · ', p."projectCode", 'video', x."title"), x."createdAt"
  FROM "commerce_video_booking" x JOIN "space_project" p ON p."id" = x."projectId"
  -- Tài chính
  UNION ALL
  SELECT 'fin_contract', 'Hợp đồng', 'createdById', x."id", x."createdById", NULL,
         'fin_contract', pc."id", pc."createdById", NULL, concat_ws(' · ', x."code", x."kind", x."title", x."status"), x."createdAt"
  FROM "fin_contract" x LEFT JOIN "fin_contract" pc ON pc."id" = x."parentContractId"
  UNION ALL
  SELECT 'fin_invoice', 'Hoá đơn', 'createdById', x."id", x."createdById", NULL,
         'fin_contract', k."id", k."createdById", NULL, concat_ws(' · ', x."code", x."invoiceNo", 'HĐ ' || k."code"), x."createdAt"
  FROM "fin_invoice" x LEFT JOIN "fin_contract" k ON k."id" = x."contractId"
  UNION ALL
  SELECT 'fin_invoice_leg', 'Hoá đơn', 'createdById', x."id", x."createdById", NULL,
         'fin_invoice', i."id", i."createdById", NULL, concat_ws(' · ', 'thu của', i."code", x."route", x."date"::date::text), x."createdAt"
  FROM "fin_invoice_leg" x JOIN "fin_invoice" i ON i."id" = x."invoiceId"
  UNION ALL
  SELECT 'fin_expense', 'Khoản chi', 'createdById', x."id", x."createdById", NULL,
         NULL, NULL, NULL, NULL, concat_ws(' · ', x."code", x."date"::date::text, x."description"), x."createdAt"
  FROM "fin_expense" x
  UNION ALL
  SELECT 'fin_bank_txn', 'Giao dịch NH', 'createdById', x."id", x."createdById", NULL,
         NULL, NULL, NULL, NULL, concat_ws(' · ', x."code", x."date"::date::text, x."direction"), x."createdAt"
  FROM "fin_bank_txn" x
  UNION ALL
  SELECT 'fin_bank_match', 'Đối soát', 'created_by_id', x."id", x."created_by_id", NULL,
         'fin_bank_txn', t."id", t."createdById", NULL, concat_ws(' · ', x."code", 'GD ' || t."code", x."doc_type", x."doc_code"), x."created_at"
  FROM "fin_bank_match" x JOIN "fin_bank_txn" t ON t."id" = x."bank_txn_id"
  UNION ALL
  SELECT 'fin_bank_month_statement', 'Đối soát', 'updated_by_id (người sửa cuối)', x."id", x."updated_by_id", NULL,
         NULL, NULL, NULL, NULL, concat_ws(' · ', 'sao kê tháng', x."month"), x."created_at"
  FROM "fin_bank_month_statement" x
  UNION ALL
  SELECT 'import_batch', 'Lô nhập', 'confirmedById, không có thì tên trong createdBy', x."id",
         COALESCE(x."confirmedById", (SELECT u."id" FROM "user" u WHERE u."username" = x."createdBy" OR u."name" = x."createdBy"
                                      ORDER BY (u."username" = x."createdBy") DESC LIMIT 1)),
         x."spaceId", NULL, NULL, NULL, NULL, concat_ws(' · ', x."code", x."kind", x."fileName", x."status"::text), x."startedAt"
  FROM "import_batch" x
  -- Chấm công / OT
  UNION ALL
  SELECT 'attendance_logs', 'Chấm công', 'user_id (chính nhân viên)', x."id", x."user_id", NULL,
         NULL, NULL, NULL, NULL, concat_ws(' · ', 'ngày công', x."work_date"::text), x."created_at"
  FROM "attendance_logs" x
  UNION ALL
  SELECT 'ot_requests', 'OT', 'user_id (chính nhân viên)', x."id", x."user_id", NULL,
         NULL, NULL, NULL, NULL, concat_ws(' · ', x."code", x."ot_date"::text, x."status"), x."created_at"
  FROM "ot_requests" x
  UNION ALL
  SELECT 'ot_approvals', 'OT', '(theo phiếu OT)', x."id", o."user_id", NULL,
         'ot_requests', o."id", o."user_id", NULL, concat_ws(' · ', 'duyệt', o."code", 'cấp ' || x."level", x."decision"), x."decided_at"
  FROM "ot_approvals" x JOIN "ot_requests" o ON o."id" = x."ot_id"
  -- Công việc
  UNION ALL
  SELECT 'work_item', 'Công việc', 'reporterId', w."id", w."reporterId", w."spaceId",
         NULL, NULL, NULL, NULL, concat_ws(' · ', w."task_code", w."title"), w."createdAt"
  FROM "work_item" w
  UNION ALL
  SELECT 'subtask', 'Công việc', 'reporterId', x."id", x."reporterId", w."spaceId",
         'work_item', w."id", w."reporterId", NULL, concat_ws(' · ', w."task_code", x."title"), x."createdAt"
  FROM "subtask" x JOIN "work_item" w ON w."id" = x."workItemId"
  UNION ALL
  SELECT 'attachment', 'Công việc', 'uploadedById', x."id", x."uploadedById", COALESCE(w."spaceId", bg."spaceId"),
         CASE WHEN w."id" IS NOT NULL THEN 'work_item' WHEN bg."id" IS NOT NULL THEN 'bug' WHEN g."id" IS NOT NULL THEN 'goal' END,
         COALESCE(w."id", bg."id", g."id"), COALESCE(w."reporterId", bg."reporterId", g."createdById"), NULL,
         concat_ws(' · ', COALESCE(w."task_code", 'bug ' || bg."bugNumber", 'mục tiêu'), x."fileName"), x."createdAt"
  FROM "attachment" x LEFT JOIN "work_item" w ON w."id" = x."workItemId" LEFT JOIN "bug" bg ON bg."id" = x."bugId"
  LEFT JOIN "goal" g ON g."id" = x."goalId"
  UNION ALL
  SELECT 'time_log', 'Công việc', 'userId', x."id", x."userId", w."spaceId",
         'work_item', w."id", w."reporterId", NULL, concat_ws(' · ', w."task_code", 'ghi giờ', x."description"), x."createdAt"
  FROM "time_log" x JOIN "work_item" w ON w."id" = x."workItemId"
  UNION ALL
  SELECT 'comment', 'Bình luận', 'authorId', x."id", x."authorId",
         COALESCE(w."spaceId", sw."spaceId", i."spaceId", c."spaceId", bg."spaceId", tc."spaceId"),
         CASE WHEN w."id" IS NOT NULL THEN 'work_item' WHEN s."id" IS NOT NULL THEN 'subtask' WHEN i."id" IS NOT NULL THEN 'idea'
              WHEN c."id" IS NOT NULL THEN 'crm_customer' WHEN bg."id" IS NOT NULL THEN 'bug' WHEN g."id" IS NOT NULL THEN 'goal'
              WHEN tc."id" IS NOT NULL THEN 'test_case' END,
         COALESCE(w."id", s."id", i."id", c."id", bg."id", g."id", tc."id"),
         COALESCE(w."reporterId", s."reporterId", i."createdById", c."createdById", bg."reporterId", g."createdById", tc."createdById"),
         NULL, concat_ws(' · ', COALESCE(w."task_code", sw."task_code", c."code"), x."content"), x."createdAt"
  FROM "comment" x
  LEFT JOIN "work_item" w ON w."id" = x."workItemId"
  LEFT JOIN "subtask" s ON s."id" = x."subtaskId" LEFT JOIN "work_item" sw ON sw."id" = s."workItemId"
  LEFT JOIN "idea" i ON i."id" = x."ideaId"
  LEFT JOIN "crm_customer" c ON c."id" = x."customerId"
  LEFT JOIN "bug" bg ON bg."id" = x."bugId"
  LEFT JOIN "goal" g ON g."id" = x."goalId"
  LEFT JOIN "test_case" tc ON tc."id" = x."testCaseId"
  UNION ALL
  SELECT 'idea', 'Góp ý', 'createdById', x."id", x."createdById", x."spaceId",
         NULL, NULL, NULL, NULL, concat_ws(' · ', x."feedbackType", x."title"), x."createdAt"
  FROM "idea" x
  -- Lịch
  UNION ALL
  SELECT 'time_block', 'Sự kiện lịch', 'createdById', x."id", x."createdById", x."spaceId",
         NULL, NULL, NULL, NULL, concat_ws(' · ', to_char(x."startAt", 'YYYY-MM-DD HH24:MI'), x."title"), x."createdAt"
  FROM "time_block" x
  UNION ALL
  SELECT 'time_block_comment', 'Sự kiện lịch', 'authorId', x."id", x."authorId", b."spaceId",
         'time_block', b."id", b."createdById", NULL, concat_ws(' · ', b."title", x."body"), x."createdAt"
  FROM "time_block_comment" x JOIN "time_block" b ON b."id" = x."blockId"
  -- Chat (kênh: spec chỉ ghi xoá tin nhắn → kênh do người tạo vào CHƯA CHẮC)
  UNION ALL
  SELECT 'chat_channel', 'Chat', 'createdById', x."id", x."createdById", NULL,
         NULL, NULL, NULL, 'kênh chat — spec chỉ ghi xoá tin nhắn; Anna chọn xoá cả kênh hay giữ kênh',
         concat_ws(' · ', x."type"::text, x."kind", COALESCE(x."name", '(nhắn riêng)')), x."createdAt"
  FROM "chat_channel" x
  UNION ALL
  SELECT 'chat_message', 'Chat', 'authorId', x."id", x."authorId", NULL,
         CASE WHEN pm."id" IS NOT NULL THEN 'chat_message' END, pm."id", pm."authorId", NULL,
         concat_ws(' · ', COALESCE(ch."name", '(nhắn riêng)'), x."content"), x."createdAt"
  FROM "chat_message" x JOIN "chat_channel" ch ON ch."id" = x."channelId" LEFT JOIN "chat_message" pm ON pm."id" = x."parentId"
  -- Thông báo: không có người tạo → lấy người tạo việc gốc; không gắn việc → không rõ người tạo
  UNION ALL
  SELECT 'notification', 'Thông báo', 'người tạo việc gốc (work_item.reporterId)', x."id", w."reporterId", w."spaceId",
         NULL, NULL, NULL, NULL, concat_ws(' · ', x."type", w."task_code", x."title"), x."createdAt"
  FROM "notification" x LEFT JOIN "work_item" w ON w."id" = x."work_item_id"
  -- Company Hub (không có cột người tạo → người sửa cuối)
  UNION ALL
  SELECT 'hub_company_info', 'Company Hub', 'updated_by_id (người sửa cuối)', x."id", x."updated_by_id", NULL,
         NULL, NULL, NULL, NULL, concat_ws(' · ', x."kind", x."name"), x."created_at"
  FROM "hub_company_info" x
  UNION ALL
  SELECT 'hub_template', 'Company Hub', 'updated_by_id (người sửa cuối)', x."id", x."updated_by_id", NULL,
         NULL, NULL, NULL, 'mẫu biểu Company Hub — spec vừa ghi xoá tài liệu Hub vừa ghi giữ mẫu',
         concat_ws(' · ', x."kind", x."name"), x."created_at"
  FROM "hub_template" x
  UNION ALL
  SELECT 'hub_template_version', 'Company Hub', 'created_by_id', x."id", x."created_by_id", NULL,
         'hub_template', t."id", t."updated_by_id", NULL, concat_ws(' · ', t."name", x."version_label"), x."created_at"
  FROM "hub_template_version" x JOIN "hub_template" t ON t."id" = x."template_id"
  UNION ALL
  SELECT 'hub_training', 'Company Hub', 'updated_by_id (người sửa cuối)', x."id", x."updated_by_id", NULL,
         NULL, NULL, NULL, NULL, concat_ws(' · ', x."kind", x."topic"), x."created_at"
  FROM "hub_training" x WHERE x."seed_key" IS NULL   -- bài có seed_key là mẫu hệ thống (bảng 3)
  UNION ALL
  SELECT 'hub_market_update', 'Company Hub', 'updated_by_id (người sửa cuối)', x."id", x."updated_by_id", NULL,
         NULL, NULL, NULL, NULL, concat_ws(' · ', x."category", x."topic"), x."created_at"
  FROM "hub_market_update" x
  UNION ALL
  SELECT 'hub_file', 'Company Hub', 'uploaded_by_id', x."id", x."uploaded_by_id", NULL,
         CASE WHEN x."company_info_id" IS NOT NULL THEN 'hub_company_info' WHEN x."template_id" IS NOT NULL THEN 'hub_template'
              WHEN x."training_id" IS NOT NULL THEN 'hub_training' WHEN x."market_update_id" IS NOT NULL THEN 'hub_market_update' END,
         COALESCE(x."company_info_id", x."template_id", x."training_id", x."market_update_id"),
         COALESCE(ci."updated_by_id", ht."updated_by_id", tr."updated_by_id", mu."updated_by_id"), NULL, x."file_name", x."created_at"
  FROM "hub_file" x
  LEFT JOIN "hub_company_info" ci ON ci."id" = x."company_info_id" LEFT JOIN "hub_template" ht ON ht."id" = x."template_id"
  LEFT JOIN "hub_training" tr ON tr."id" = x."training_id" LEFT JOIN "hub_market_update" mu ON mu."id" = x."market_update_id"
  -- Ngoài danh sách XOÁ của spec (người tạo → CHƯA CHẮC)
  UNION ALL
  SELECT 'goal', 'Khác (ngoài danh sách)', 'createdById', x."id", x."createdById", NULL,
         NULL, NULL, NULL, 'mục tiêu — không có trong danh sách XOÁ', x."title", x."createdAt"
  FROM "goal" x
  UNION ALL
  SELECT 'bug', 'Khác (ngoài danh sách)', 'reporterId', x."id", x."reporterId", x."spaceId",
         NULL, NULL, NULL, 'bug — không có trong danh sách XOÁ', concat_ws(' · ', 'bug ' || x."bugNumber", x."title"), x."createdAt"
  FROM "bug" x
  UNION ALL
  SELECT 'test_case', 'Khác (ngoài danh sách)', 'createdById', x."id", x."createdById", x."spaceId",
         NULL, NULL, NULL, 'test case — không có trong danh sách XOÁ', concat_ws(' · ', 'TC ' || x."tcNumber", x."title"), x."createdAt"
  FROM "test_case" x
  UNION ALL
  SELECT 'crm_campaign', 'Khác (ngoài danh sách)', 'createdById', x."id", x."createdById", x."spaceId",
         NULL, NULL, NULL, 'chiến dịch khách — không có trong danh sách XOÁ', concat_ws(' · ', x."code", x."name"), x."createdAt"
  FROM "crm_campaign" x
  UNION ALL
  SELECT 'fin_vendor', 'Khác (ngoài danh sách)', 'createdById', x."id", x."createdById", NULL,
         NULL, NULL, NULL, 'nhà cung cấp — danh mục tài chính, không có trong danh sách XOÁ', concat_ws(' · ', x."code", x."name"), x."createdAt"
  FROM "fin_vendor" x
  UNION ALL
  SELECT 'fin_cost_center', 'Khác (ngoài danh sách)', 'createdById', x."id", x."createdById", NULL,
         NULL, NULL, NULL, 'trung tâm chi phí — danh mục tài chính, không có trong danh sách XOÁ', concat_ws(' · ', x."code", x."name"), x."createdAt"
  FROM "fin_cost_center" x
  UNION ALL
  SELECT 'freelancer', 'Khác (ngoài danh sách)', 'createdById', x."id", x."createdById", NULL,
         NULL, NULL, NULL, 'freelancer — không có trong danh sách XOÁ', x."name", x."createdAt"
  FROM "freelancer" x
  UNION ALL
  SELECT 'discussion_session', 'Khác (ngoài danh sách)', 'createdById', x."id", x."createdById", x."spaceId",
         NULL, NULL, NULL, 'phiên thảo luận — không có trong danh sách XOÁ', x."title", x."createdAt"
  FROM "discussion_session" x
),
k AS (  -- loại người tạo của dòng và của dòng cha
  SELECT r.*,
         a."username" AS nguoi_tao,
         CASE WHEN r.tao IS NULL OR a."id" IS NULL THEN 'khong_ro' WHEN a.la_bot THEN 'bot' ELSE 'nguoi' END AS loai,
         ca."username" AS cha_nguoi_tao,
         CASE WHEN r.cha_id IS NULL THEN NULL WHEN r.cha_tao IS NULL OR ca."id" IS NULL THEN 'khong_ro'
              WHEN ca.la_bot THEN 'bot' ELSE 'nguoi' END AS cha_loai,
         s."key" AS space_key, s.dac_biet,
         (dk."id" IS NOT NULL) AS kenh_demo
  FROM r
  LEFT JOIN acc a ON a."id" = r.tao
  LEFT JOIN acc ca ON ca."id" = r.cha_tao
  LEFT JOIN sp s ON s."id" = r.space_id
  LEFT JOIN "chat_message" cm ON r.bang = 'chat_message' AND cm."id" = r.id
  LEFT JOIN demo_kenh dk ON dk."id" = CASE WHEN r.bang = 'chat_channel' THEN r.id ELSE cm."channelId" END
),
cap AS (  -- cặp cha – con khác loại người tạo (người – bot / bot – người)
  SELECT * FROM k WHERE k.loai IN ('bot', 'nguoi') AND k.cha_loai IN ('bot', 'nguoi') AND k.loai <> k.cha_loai
),
cap_cha AS (  -- dòng cha có con khác loại
  SELECT c.cha_bang AS bang, c.cha_id AS id,
         string_agg(DISTINCT c.bang || ' ' || c.id || ' (' || CASE c.loai WHEN 'bot' THEN 'bot ' ELSE 'người ' END || c.nguoi_tao || ')', '; ')
           AS con
  FROM cap c GROUP BY c.cha_bang, c.cha_id
),
nhom AS (
  SELECT k.*,
         CASE
           WHEN k.dac_biet = 'DEMO' OR k.kenh_demo THEN 'GIỮ'
           WHEN k.dac_biet = 'OGS' THEN 'CHƯA CHẮC'
           WHEN k.loai = 'bot' AND cc.id IS NULL AND (k.cha_loai IS DISTINCT FROM 'nguoi') THEN 'GIỮ'
           WHEN k.loai = 'nguoi' AND k.ngoai_ds IS NOT NULL THEN 'CHƯA CHẮC'
           WHEN k.loai = 'khong_ro' THEN 'CHƯA CHẮC'
           WHEN cp.id IS NOT NULL OR cc.id IS NOT NULL THEN 'CHƯA CHẮC'
           WHEN k.loai = 'nguoi' THEN 'XOÁ'
           ELSE 'CHƯA CHẮC'
         END AS nhom,
         CASE
           WHEN k.dac_biet = 'DEMO' OR k.kenh_demo THEN 'space / kênh DEMO (tài khoản duyệt app)'
           WHEN k.dac_biet = 'OGS' THEN 'gắn space OGS (backlog build OS)'
           WHEN k.loai = 'bot' AND cc.id IS NULL AND (k.cha_loai IS DISTINCT FROM 'nguoi') THEN 'bot tạo'
           WHEN k.loai = 'nguoi' AND k.ngoai_ds IS NOT NULL THEN k.ngoai_ds
           WHEN k.loai = 'khong_ro' AND k.tao IS NOT NULL THEN 'không rõ người tạo (tài khoản không còn)'
           WHEN k.loai = 'khong_ro' THEN 'không rõ người tạo (cột trống' || CASE WHEN k.bang = 'notification' THEN ', không gắn việc' ELSE '' END || ')'
           WHEN cp.id IS NOT NULL THEN 'cặp cha – con khác loại (dòng này là con)'
           WHEN cc.id IS NOT NULL THEN 'cặp cha – con khác loại (dòng này là cha)'
           WHEN k.loai = 'nguoi' THEN 'người tạo'
           ELSE '?'
         END AS ly_do,
         concat_ws(' | ',
           CASE WHEN cp.id IS NOT NULL THEN 'cha ' || k.cha_bang || ' ' || k.cha_id || ' ('
                  || CASE k.cha_loai WHEN 'bot' THEN 'bot ' ELSE 'người ' END || k.cha_nguoi_tao || ')' END,
           CASE WHEN cc.id IS NOT NULL THEN 'con ' || cc.con END) AS cap_cha_con
  FROM k
  LEFT JOIN cap cp ON cp.bang = k.bang AND cp.id = k.id
  LEFT JOIN cap_cha cc ON cc.bang = k.bang AND cc.id = k.id
),
hien AS (  -- che dữ liệu nhạy cảm trong mô tả
  SELECT n.*,
         left(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
           COALESCE(n.mo_ta, ''), '\s+', ' ', 'g'),
           '[[:alnum:]._%+-]+@[[:alnum:]-]+(\.[[:alnum:]-]+)+', '[email]', 'g'),
           '\d+([.,]\d+)*\s*(k|tr|triệu|trieu|tỷ|ty|đ|vnđ|vnd)(?![[:alpha:]])', '[tiền]', 'gi'),
           '\+?\d[\d .,]{4,}\d', '[số]', 'g'), 80) AS mo_ta_che,
         COALESCE(n.nguoi_tao, CASE WHEN n.tao IS NULL THEN '(trống)' ELSE '(tài khoản không còn: ' || n.tao || ')' END) AS nguoi_tao_hien,
         row_number() OVER (PARTITION BY n.nhom, n.ly_do, n.bang, n.space_key, n.nguoi_tao, n.tao ORDER BY n.ngay_tao, n.id) AS stt
  FROM nhom n
)
SELECT muc, nhom, ly_do, nhom_nv, bang, space, nguoi_tao, cot_nguoi_tao, so_ban_ghi, ma_ban_ghi, mau_hoac_mo_ta, cap_cha_con
FROM (
  SELECT 'A. TỔNG' AS muc, h.nhom, h.ly_do, h.nhom_nv, h.bang, h.space_key AS space, h.nguoi_tao_hien AS nguoi_tao,
         h.cot_tao AS cot_nguoi_tao, count(*) AS so_ban_ghi,
         string_agg(h.id, ', ' ORDER BY h.stt) FILTER (WHERE h.stt <= 3) AS ma_ban_ghi,
         string_agg(h.id || ' | ' || COALESCE(to_char(h.ngay_tao, 'YYYY-MM-DD'), '?') || ' | ' || h.mo_ta_che, ' ;; ' ORDER BY h.stt)
           FILTER (WHERE h.stt <= 3) AS mau_hoac_mo_ta,
         NULLIF(count(*) FILTER (WHERE h.cap_cha_con <> ''), 0)::text || ' dòng có cặp khác loại' AS cap_cha_con,
         0 AS loai_dong, NULL::bigint AS stt
  FROM hien h
  GROUP BY h.nhom, h.ly_do, h.nhom_nv, h.bang, h.space_key, h.nguoi_tao_hien, h.cot_tao
  UNION ALL
  SELECT 'B. CHI TIẾT', h.nhom, h.ly_do, h.nhom_nv, h.bang, h.space_key, h.nguoi_tao_hien, h.cot_tao, 1, h.id,
         COALESCE(to_char(h.ngay_tao, 'YYYY-MM-DD'), '?') || ' | ' || h.mo_ta_che, NULLIF(h.cap_cha_con, ''),
         1, h.stt
  FROM hien h
) z
ORDER BY loai_dong,
         CASE nhom WHEN 'XOÁ' THEN 1 WHEN 'CHƯA CHẮC' THEN 2 ELSE 3 END,
         CASE WHEN nhom = 'XOÁ' THEN nguoi_tao END, nhom_nv, bang, space NULLS FIRST, nguoi_tao, ly_do, stt;

ROLLBACK;
