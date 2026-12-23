-- Ogs OS — OGS-222 · ĐỢT 1: LIỆT KÊ dữ liệu giả / dữ liệu test trên OS thật (os.ogs.vn) trước go live. CHỈ ĐỌC — KHÔNG ghi gì.
-- CHẠY TAY (phát hành KHÔNG tự chạy file trong prisma/sql/manual/). Người chạy: Bình (người có quyền server). Agent không chạy.
--
-- AN TOÀN: cả file nằm trong 1 transaction READ ONLY (Postgres từ chối mọi lệnh ghi) và kết thúc bằng ROLLBACK. Không tạo bảng, không
-- tạo view, không sửa dòng nào. Giới hạn mỗi câu 120 giây.
--
-- CÁCH CHẠY (dùng psql để có bảng kết quả; cột rộng nên xuất ra file rồi dán file vào bình luận OGS-222):
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -P pager=off -f prisma/sql/manual/ogs-222-01-liet-ke.sql > ogs-222-ket-qua.txt
--   (muốn mở bằng Excel: thêm  --csv  ngay sau -P pager=off)
--
-- KẾT QUẢ: 2 bảng.
--   Bảng 1 — tên DB + giờ chạy (để biết đã chạy đúng DB thật).
--   Bảng 2 — cột "phan":
--     "1 TỔNG"     : mỗi dòng = 1 nhóm × 1 bảng × 1 cách nhận biết (ly_do) → so_dong + 3 dòng mẫu (cột ten). Dòng bang = "(cả nhóm)" là
--                    tổng cả nhóm.
--     "2 CHI TIẾT" : từng bản ghi (mã id + mã hiển thị + tên). Đợt 2 (sao lưu / xoá / khôi phục) ghi cứng các mã id Anna duyệt ở đây.
--                    Nhóm GIỮ chỉ hiện chi tiết tài khoản + space; phần còn lại của GIỮ chỉ có số đếm + mẫu ở "1 TỔNG".
--
-- 4 NHÓM (spec OGS-222 mục 4):
--   1 XOÁ       : team / phòng ban / hồ sơ nhân viên giả của V6.3 (scripts/create-v63-test-accounts.ts); dữ liệu kinh doanh do 5 tài khoản
--                 v63.* tạo; bản ghi có dấu FAKE_SEED / 1FAKE / "(giả)" (các script seed-*-fake.ts); con trực tiếp của khách bị xoá
--                 (nhãn, báo giá, phụ lục, hoá đơn — hoá đơn chặn xoá khách nên phải xoá cùng).
--   2 KHOÁ      : 5 tài khoản v63.ceo / mgr / staff / fin / ppl — khoá (account_status LOCKED), KHÔNG xoá.
--   3 CHƯA CHẮC : tên có từ khoá test / giả / demo / fake / QA mà không thuộc nhóm XOÁ; dữ liệu kinh doanh do tài khoản bot tạo (cột
--                 nguoi_tao cho biết bot nào — bot Tester xem ở dòng tài khoản bot, cột ten có "vai agent"); brief do v63 sửa cuối.
--   4 GIỮ       : space Arena Demo (DEMO) + 2 tài khoản duyệt app (appreview, appreview.team); mọi tài khoản bot / có token agent; việc
--                 space OGS / dây chuyền agent có từ khoá (vd "Agent Tester"); bình luận của bot; khách thật đang gắn team test V6.3
--                 (xoá team chỉ bỏ gắn team, khách giữ nguyên).
--   Một bản ghi khớp nhiều cách nhận biết → vào nhóm ưu tiên cao nhất: GIỮ (space DEMO / bot / dây chuyền) > KHOÁ > XOÁ > CHƯA CHẮC.
--
-- CHE DỮ LIỆU: KHÔNG xuất cột tiền, lương, SĐT, email, địa chỉ, nội dung liên hệ, đối tác giao dịch ngân hàng. Cột "ten" bị cắt 80 ký tự
-- và che: email → [email]; dãy số dài (SĐT, số tiền) → ###; số kèm đơn vị tiền (5tr, 200.000đ, 10 USD…) → ###.
-- Tên đăng nhập (cột nguoi_tao) giữ để Anna biết ai tạo.

BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '120s';

-- ── Bảng 1: đang chạy trên DB nào ───────────────────────────────────────────────────────────────────────────────────────────────
SELECT current_database() AS db, now() AS luc_chay, 'OGS-222 đợt 1 — chỉ đọc' AS ghi_chu;

-- ── Bảng 2: danh sách theo nhóm ─────────────────────────────────────────────────────────────────────────────────────────────────
WITH
-- Từ khoá "Chưa chắc" (so trên chữ thường): test · demo · fake · "qa" đứng riêng · "giả" đứng riêng (không bắt "giải", "giảm", "giản").
k AS (
  SELECT '(test|demo|fake|(^|[^a-z0-9])qa([^a-z0-9]|$)|gi[ảẢ]([^a-z]|$))'::text AS re,
         '(\(gi[ảẢ]\)|1fake)'::text AS dau          -- dấu XOÁ của script dữ liệu giả: "(giả)" / link 1FAKE (so trên chữ thường)
),
u_v63 AS (
  SELECT "id", "username" FROM "user" WHERE "username" IN ('v63.ceo', 'v63.mgr', 'v63.staff', 'v63.fin', 'v63.ppl')
),
u_review AS (
  SELECT "id", "username" FROM "user" WHERE lower("username") IN ('appreview', 'appreview.team')
),
-- Bot = tài khoản hệ thống (SYSTEM) hoặc có token agent (kể cả token đã thu hồi) hoặc có hồ sơ agent; trừ 2 tài khoản duyệt app.
u_bot AS (
  SELECT u."id", u."username" FROM "user" u
  WHERE u."id" NOT IN (SELECT "id" FROM u_review)
    AND (u."role"::text = 'SYSTEM'
         OR EXISTS (SELECT 1 FROM "agent_token" t WHERE t."userId" = u."id")
         OR EXISTS (SELECT 1 FROM "agent_role_profile" p WHERE p."userId" = u."id"))
),
sp_demo AS (SELECT "id" FROM "space" WHERE "key" = 'DEMO'),
sp_ogs  AS (SELECT "id" FROM "space" WHERE "key" = 'OGS'),
team_v63 AS (SELECT "id" FROM "teams" WHERE "name" = 'Team Commercial (test V6.3)'),
dept_v63 AS (SELECT "id" FROM "hr_department" WHERE "name" = 'Phòng thử V6.3 (dữ liệu giả)'),
-- Khách chắc chắn giả (dùng để kéo theo con trực tiếp: nhãn, báo giá, phụ lục, hoá đơn).
kh_xoa AS (
  SELECT c."id" FROM "crm_customer" c CROSS JOIN k
  WHERE c."spaceId" NOT IN (SELECT "id" FROM sp_demo)
    AND (c."createdById" IN (SELECT "id" FROM u_v63)
         OR lower(concat_ws(' ', c."name", c."company", c."brand", c."tags", c."website")) ~ k.dau)
),
-- uu_tien: 1 = GIỮ (bảo vệ) · 2 = KHOÁ · 3 = XOÁ · 4 = CHƯA CHẮC · 5 = GIỮ (chỉ để biết).
tho AS (
  -- ─ Tài khoản ─
  SELECT r.uu_tien, 'user' AS bang, u."id", u."username"::text AS ma,
         (u."name" || COALESCE(' · vai agent: ' || (SELECT string_agg(DISTINCT p."role", ', ') FROM "agent_role_profile" p WHERE p."userId" = u."id"), '')
          || ' · trạng thái: ' || u."account_status"::text
          || ' · token còn hạn: ' || (SELECT count(*) FROM "agent_token" t WHERE t."userId" = u."id" AND t."revokedAt" IS NULL)) AS ten,
         r.ly_do, NULL::text AS nguoi_tao, u."createdAt" AS tao_luc, r.chi_dem
  FROM "user" u CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (2, 'Tài khoản test V6.3 — khoá, không xoá', u."id" IN (SELECT "id" FROM u_v63), false),
    (1, 'Tài khoản duyệt app Apple / Google', u."id" IN (SELECT "id" FROM u_review), false),
    (1, 'Tài khoản bot / có token agent', u."id" IN (SELECT "id" FROM u_bot), false),
    (4, 'Tên tài khoản có từ khoá (tài khoản người — spec không xoá, chỉ để Anna biết)', lower(u."username" || ' ' || u."name") ~ k.re, false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  -- ─ Space ─
  UNION ALL
  SELECT r.uu_tien, 'space', s."id", s."key", s."name", r.ly_do, NULL, s."createdAt", r.chi_dem
  FROM "space" s CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (1, 'Space Arena Demo (duyệt app) — giữ', s."id" IN (SELECT "id" FROM sp_demo), false),
    (4, 'Tên space có từ khoá', lower(s."key" || ' ' || s."name") ~ k.re, false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  -- ─ Team / phòng ban / hồ sơ nhân viên ─
  UNION ALL
  SELECT r.uu_tien, 'teams', t."id", NULL, t."name", r.ly_do, t."created_by", t."created_at", r.chi_dem
  FROM "teams" t CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Team test V6.3 (script create-v63-test-accounts)', t."id" IN (SELECT "id" FROM team_v63), false),
    (3, 'Do tài khoản test V6.3 tạo', t."created_by" IN (SELECT "id" FROM u_v63), false),
    (4, 'Tên team có từ khoá', lower(t."name") ~ k.re, false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'hr_department', d."id", NULL, d."name", r.ly_do, NULL, d."createdAt", r.chi_dem
  FROM "hr_department" d CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Phòng ban giả V6.3 (script create-v63-test-accounts)', d."id" IN (SELECT "id" FROM dept_v63), false),
    (4, 'Tên phòng ban có từ khoá', lower(d."name") ~ k.re, false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'hr_employee', e."id", e."code", e."fullName", r.ly_do, NULL, e."createdAt", r.chi_dem
  FROM "hr_employee" e CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Hồ sơ nhân viên của tài khoản test V6.3', e."userId" IN (SELECT "id" FROM u_v63), false),
    (4, 'Hồ sơ thuộc phòng ban giả V6.3 nhưng không phải tài khoản v63', e."departmentId" IN (SELECT "id" FROM dept_v63), false),
    (4, 'Tên nhân viên có từ khoá', lower(e."fullName") ~ k.re, false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  -- ─ Clients (khách) ─
  UNION ALL
  SELECT r.uu_tien, 'crm_customer', c."id", c."code", c."name", r.ly_do, c."createdById", c."createdAt", r.chi_dem
  FROM "crm_customer" c CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (1, 'Khách trong space DEMO — giữ', c."spaceId" IN (SELECT "id" FROM sp_demo), true),
    (3, 'Do tài khoản test V6.3 tạo', c."createdById" IN (SELECT "id" FROM u_v63), false),
    (3, 'Có dấu (giả) / 1FAKE', lower(concat_ws(' ', c."name", c."company", c."brand", c."tags", c."website")) ~ k.dau, false),
    (4, 'Tên khách có từ khoá', lower(concat_ws(' ', c."name", c."company", c."brand", c."tags")) ~ k.re, false),
    (4, 'Do bot tạo', c."createdById" IN (SELECT "id" FROM u_bot), false),
    (5, 'Khách gắn team test V6.3 — xoá team chỉ bỏ gắn, khách giữ', c."team_id" IN (SELECT "id" FROM team_v63), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  -- ─ Nhãn hàng ─
  UNION ALL
  SELECT r.uu_tien, 'customer_brand', b."id", c."code", c."name" || ' / ' || b."name", r.ly_do, b."created_by_id", b."created_at", r.chi_dem
  FROM "customer_brand" b JOIN "crm_customer" c ON c."id" = b."customer_id" CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (1, 'Nhãn của khách trong space DEMO — giữ', c."spaceId" IN (SELECT "id" FROM sp_demo), true),
    (3, 'Do tài khoản test V6.3 tạo', b."created_by_id" IN (SELECT "id" FROM u_v63), false),
    (3, 'Có dấu (giả) / 1FAKE', lower(b."name") ~ k.dau, false),
    (3, 'Thuộc khách bị xoá', b."customer_id" IN (SELECT "id" FROM kh_xoa), false),
    (4, 'Tên nhãn có từ khoá', lower(b."name") ~ k.re, false),
    (4, 'Do bot tạo', b."created_by_id" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  -- ─ Brief khách (người tạo = người viết bản đầu tiên) / brief nhãn (chỉ có người sửa cuối) — KHÔNG xuất nội dung brief ─
  UNION ALL
  SELECT r.uu_tien, 'crm_customer_brief', cb."id", c."code", c."name", r.ly_do, f.nguoi_dau, cb."createdAt", r.chi_dem
  FROM "crm_customer_brief" cb JOIN "crm_customer" c ON c."id" = cb."customerId" CROSS JOIN k
  CROSS JOIN LATERAL (
    SELECT (SELECT v."createdById" FROM "crm_customer_brief_version" v WHERE v."briefId" = cb."id" ORDER BY v."createdAt" LIMIT 1) AS nguoi_dau
  ) f
  CROSS JOIN LATERAL (VALUES
    (3, 'Brief do tài khoản test V6.3 viết bản đầu', f.nguoi_dau IN (SELECT "id" FROM u_v63), false),
    (4, 'Brief do tài khoản test V6.3 sửa cuối', cb."updatedById" IN (SELECT "id" FROM u_v63), false),
    (3, 'Có dấu (giả) / 1FAKE', lower(cb."content") ~ k.dau, false),
    (4, 'Brief do bot viết / sửa', f.nguoi_dau IN (SELECT "id" FROM u_bot) OR cb."updatedById" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung AND c."id" NOT IN (SELECT "id" FROM kh_xoa)   -- brief của khách bị xoá đi theo khách

  UNION ALL
  SELECT r.uu_tien, 'brand_brief', bb."id", c."code", c."name" || ' / ' || b."name", r.ly_do, bb."updated_by", bb."created_at", r.chi_dem
  FROM "brand_brief" bb JOIN "customer_brand" b ON b."id" = bb."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id" CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Có dấu (giả) / 1FAKE', lower(bb."fields"::text) ~ k.dau, false),
    (4, 'Brief nhãn do tài khoản test V6.3 sửa cuối', bb."updated_by" IN (SELECT "id" FROM u_v63), false),
    (4, 'Brief nhãn do bot sửa cuối', bb."updated_by" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung AND c."id" NOT IN (SELECT "id" FROM kh_xoa)

  -- ─ Bản DRAFT báo giá / deck (OGS-200 seed-proposal-draft-fake: link 1FAKE, tên "(giả)") ─
  UNION ALL
  SELECT r.uu_tien, 'proposal_draft_requests', q."id", 'vòng ' || q."round", c."code" || ' ' || c."name", r.ly_do, q."created_by", q."created_at", r.chi_dem
  FROM "proposal_draft_requests" q JOIN "brand_brief" bb ON bb."id" = q."brief_id" JOIN "customer_brand" b ON b."id" = bb."brand_id"
  JOIN "crm_customer" c ON c."id" = b."customer_id"
  CROSS JOIN LATERAL (VALUES
    (3, 'Do tài khoản test V6.3 tạo', q."created_by" IN (SELECT "id" FROM u_v63), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'proposal_draft_files', pf."id", pf."kind"::text || ' vòng ' || pf."round", pf."title", r.ly_do, NULL, pf."created_at", r.chi_dem
  FROM "proposal_draft_files" pf CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Có dấu (giả) / 1FAKE', lower(pf."title" || ' ' || pf."url") ~ k.dau, false),
    (4, 'Tên bản DRAFT có từ khoá', lower(pf."title") ~ k.re, false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  -- ─ Dự án ─
  UNION ALL
  SELECT r.uu_tien, 'space_project', p."id", p."projectCode", p."name", r.ly_do, p."createdById", p."createdAt", r.chi_dem
  FROM "space_project" p CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (1, 'Dự án trong space DEMO — giữ', p."spaceId" IN (SELECT "id" FROM sp_demo), true),
    (3, 'Do tài khoản test V6.3 tạo', p."createdById" IN (SELECT "id" FROM u_v63), false),
    (3, 'Có dấu (giả) / 1FAKE', lower(p."name") ~ k.dau, false),
    (4, 'Tên dự án có từ khoá', lower(p."name") ~ k.re, false),
    (4, 'Do bot tạo', p."createdById" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  -- ─ Công việc ─ (việc space OGS / có bước dây chuyền agent = dữ liệu thật, giữ; người tạo = người báo cáo "reporterId")
  UNION ALL
  SELECT r.uu_tien, 'work_item', w."id", COALESCE(s."key" || '-' || w."taskNumber", w."task_code"), w."title", r.ly_do, w."reporterId", w."createdAt", r.chi_dem
  FROM "work_item" w LEFT JOIN "space" s ON s."id" = w."spaceId" CROSS JOIN k
  CROSS JOIN LATERAL (
    SELECT (w."spaceId" IN (SELECT "id" FROM sp_ogs) OR w."ai_step" IS NOT NULL OR w."workflow_id" IS NOT NULL) IS TRUE AS day_chuyen,
           (w."reporterId" IN (SELECT "id" FROM u_v63)) IS TRUE AS boi_v63,
           (lower(w."title") ~ k.dau) AS co_dau,
           (lower(w."title") ~ k.re) AS co_tu_khoa
  ) f
  CROSS JOIN LATERAL (VALUES
    (1, 'Việc trong space DEMO — giữ', w."spaceId" IN (SELECT "id" FROM sp_demo), true),
    (1, 'Việc space OGS / dây chuyền agent có dấu hiệu test — giữ', f.day_chuyen AND (f.boi_v63 OR f.co_dau OR f.co_tu_khoa), true),
    (3, 'Do tài khoản test V6.3 tạo', f.boi_v63, false),
    (3, 'Có dấu (giả) / 1FAKE', f.co_dau, false),
    (4, 'Tên việc có từ khoá', f.co_tu_khoa, false),
    (4, 'Do bot tạo, ngoài space OGS và không thuộc dây chuyền agent', w."reporterId" IN (SELECT "id" FROM u_bot) AND NOT f.day_chuyen, false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  -- ─ Báo giá / phụ lục ─
  UNION ALL
  SELECT r.uu_tien, 'quotes', q."id", 'v' || q."version", c."code" || ' ' || c."name" || ' / ' || b."name", r.ly_do, q."created_by", q."created_at", r.chi_dem
  FROM "quotes" q JOIN "crm_customer" c ON c."id" = q."client_id" JOIN "customer_brand" b ON b."id" = q."brand_id" CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Do tài khoản test V6.3 tạo', q."created_by" IN (SELECT "id" FROM u_v63), false),
    (3, 'Có dấu (giả) / 1FAKE', lower(q."file_url") ~ k.dau, false),
    (3, 'Thuộc khách bị xoá', q."client_id" IN (SELECT "id" FROM kh_xoa), false),
    (4, 'Do bot tạo', q."created_by" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'annexes', a."id", a."number", c."code" || ' ' || c."name", r.ly_do, a."created_by", a."created_at", r.chi_dem
  FROM "annexes" a JOIN "crm_customer" c ON c."id" = a."client_id" CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Do tài khoản test V6.3 tạo', a."created_by" IN (SELECT "id" FROM u_v63), false),
    (3, 'Thuộc khách bị xoá', a."client_id" IN (SELECT "id" FROM kh_xoa), false),
    (4, 'Số phụ lục có từ khoá', lower(a."number") ~ k.re, false),
    (4, 'Do bot tạo', a."created_by" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  -- ─ Finance ─ (không xuất số tiền, thuế suất, tài khoản / đối tác ngân hàng)
  UNION ALL
  SELECT r.uu_tien, 'fin_vendor', v."id", v."code", v."name", r.ly_do, v."createdById", v."createdAt", r.chi_dem
  FROM "fin_vendor" v CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Do tài khoản test V6.3 tạo', v."createdById" IN (SELECT "id" FROM u_v63), false),
    (3, 'Có dấu (giả) / 1FAKE', lower(v."name") ~ k.dau, false),
    (4, 'Tên nhà cung cấp có từ khoá', lower(v."name") ~ k.re, false),
    (4, 'Do bot tạo', v."createdById" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'fin_cost_center', cc."id", cc."code", cc."name", r.ly_do, cc."createdById", cc."createdAt", r.chi_dem
  FROM "fin_cost_center" cc CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Do tài khoản test V6.3 tạo', cc."createdById" IN (SELECT "id" FROM u_v63), false),
    (3, 'Có dấu (giả) / 1FAKE', lower(cc."name") ~ k.dau, false),
    (4, 'Tên cost center có từ khoá', lower(cc."name") ~ k.re, false),
    (4, 'Do bot tạo', cc."createdById" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'fin_contract', fc."id", fc."code", fc."title", r.ly_do, fc."createdById", fc."createdAt", r.chi_dem
  FROM "fin_contract" fc CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Do tài khoản test V6.3 tạo', fc."createdById" IN (SELECT "id" FROM u_v63), false),
    (3, 'Có dấu (giả) / 1FAKE', lower(concat_ws(' ', fc."title", fc."note", fc."docUrl", fc."signed_file_url")) ~ k.dau, false),
    (4, 'Tên hợp đồng có từ khoá', lower(concat_ws(' ', fc."title", fc."note")) ~ k.re, false),
    (4, 'Do bot tạo', fc."createdById" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'fin_invoice', i."id", i."code", COALESCE(i."installment", i."service_period", i."invoiceNo"), r.ly_do, i."createdById", i."createdAt", r.chi_dem
  FROM "fin_invoice" i CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Do tài khoản test V6.3 tạo', i."createdById" IN (SELECT "id" FROM u_v63), false),
    (3, 'Có dấu (giả) / 1FAKE', lower(concat_ws(' ', i."installment", i."service_period", i."note", i."docUrl")) ~ k.dau, false),
    (3, 'Hoá đơn của khách bị xoá (hoá đơn chặn xoá khách)', i."customer_id" IN (SELECT "id" FROM kh_xoa), false),
    (4, 'Đợt / ghi chú hoá đơn có từ khoá', lower(concat_ws(' ', i."installment", i."service_period", i."invoiceNo", i."note")) ~ k.re, false),
    (4, 'Do bot tạo', i."createdById" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'fin_expense', x."id", x."code", x."description", r.ly_do, x."createdById", x."createdAt", r.chi_dem
  FROM "fin_expense" x CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Do tài khoản test V6.3 tạo', x."createdById" IN (SELECT "id" FROM u_v63), false),
    (3, 'Có dấu (giả) / 1FAKE', lower(concat_ws(' ', x."description", x."docUrl")) ~ k.dau, false),
    (4, 'Mô tả khoản chi có từ khoá', lower(x."description") ~ k.re, false),
    (4, 'Do bot tạo', x."createdById" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'fin_bank_txn', t."id", t."code",
         CASE WHEN t."direction" = 'IN' THEN 'Tiền vào' ELSE 'Tiền ra' END || ' · ' || COALESCE(t."content", ''), r.ly_do, t."createdById", t."createdAt", r.chi_dem
  FROM "fin_bank_txn" t CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Do tài khoản test V6.3 tạo', t."createdById" IN (SELECT "id" FROM u_v63), false),
    (3, 'Có dấu (giả) / 1FAKE', lower(concat_ws(' ', t."content", t."reference", t."counterparty")) ~ k.dau, false),
    (4, 'Nội dung giao dịch có từ khoá', lower(concat_ws(' ', t."content", t."reference", t."counterparty")) ~ k.re, false),
    (4, 'Do bot tạo', t."createdById" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT 3, 'fin_plan_line', pl."id", pl."month", 'Dòng kế hoạch ' || pl."lineKey", 'Nguồn FAKE_SEED (seed-finance-fake)', NULL, pl."createdAt", false
  FROM "fin_plan_line" pl WHERE pl."source" = 'FAKE_SEED'

  UNION ALL
  SELECT r.uu_tien, 'budget_plans', bp."id", bp."period", c."code" || ' ' || c."name" || ' / ' || b."name", r.ly_do, bp."created_by", bp."created_at", r.chi_dem
  FROM "budget_plans" bp JOIN "customer_brand" b ON b."id" = bp."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  CROSS JOIN LATERAL (VALUES
    (3, 'Do tài khoản test V6.3 tạo', bp."created_by" IN (SELECT "id" FROM u_v63), false),
    (3, 'Thuộc nhãn của khách bị xoá', b."customer_id" IN (SELECT "id" FROM kh_xoa), false),
    (4, 'Do bot tạo', bp."created_by" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'spend_requests', sr."id", NULL, sr."item", r.ly_do, sr."requested_by", sr."created_at", r.chi_dem
  FROM "spend_requests" sr CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Do tài khoản test V6.3 tạo', sr."requested_by" IN (SELECT "id" FROM u_v63), false),
    (3, 'Có dấu (giả) / 1FAKE', lower(sr."item") ~ k.dau, false),
    (4, 'Hạng mục chi có từ khoá', lower(sr."item") ~ k.re, false),
    (4, 'Do bot tạo', sr."requested_by" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  -- ─ Lô nhập ─
  UNION ALL
  SELECT r.uu_tien, 'import_batch', ib."id", ib."code", COALESCE(ib."fileName", ib."kind"), r.ly_do, ib."confirmedById", ib."startedAt", r.chi_dem
  FROM "import_batch" ib CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Do tài khoản test V6.3 nhập / xác nhận',
        ib."confirmedById" IN (SELECT "id" FROM u_v63) OR ib."createdBy" IN (SELECT "username" FROM u_v63) OR ib."createdBy" IN (SELECT "id" FROM u_v63), false),
    (4, 'Tên file / người nhập có từ khoá', lower(concat_ws(' ', ib."fileName", ib."createdBy")) ~ k.re, false),
    (4, 'Do bot nhập / xác nhận',
        ib."confirmedById" IN (SELECT "id" FROM u_bot) OR ib."createdBy" IN (SELECT "username" FROM u_bot) OR ib."createdBy" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'brand_sales_target_upload', bu."id", bu."year"::text, c."code" || ' / ' || b."name" || ' · ' || bu."file_name", r.ly_do, bu."uploaded_by", bu."uploaded_at", r.chi_dem
  FROM "brand_sales_target_upload" bu JOIN "customer_brand" b ON b."id" = bu."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id" CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Do tài khoản test V6.3 tải lên', bu."uploaded_by" IN (SELECT "id" FROM u_v63), false),
    (4, 'Tên file có từ khoá', lower(bu."file_name") ~ k.re, false),
    (4, 'Do bot tải lên', bu."uploaded_by" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  -- ─ Company Hub (seed-company-hub-fake: tên "(giả)", link 1FAKE) ─
  UNION ALL
  SELECT r.uu_tien, 'hub_company_info', h."id", h."kind", h."name", r.ly_do, h."updated_by_id", h."created_at", r.chi_dem
  FROM "hub_company_info" h CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Có dấu (giả) / 1FAKE', lower(concat_ws(' ', h."name", h."url")) ~ k.dau
        OR EXISTS (SELECT 1 FROM "hub_link" l WHERE l."company_info_id" = h."id" AND lower(l."url") ~ k.dau), false),
    (3, 'Do tài khoản test V6.3 sửa cuối', h."updated_by_id" IN (SELECT "id" FROM u_v63), false),
    (4, 'Tên có từ khoá', lower(h."name") ~ k.re, false),
    (4, 'Do bot sửa cuối', h."updated_by_id" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'hub_template', h."id", h."kind", h."name", r.ly_do, h."updated_by_id", h."created_at", r.chi_dem
  FROM "hub_template" h CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Có dấu (giả) / 1FAKE', lower(concat_ws(' ', h."name", h."url")) ~ k.dau
        OR EXISTS (SELECT 1 FROM "hub_link" l WHERE l."template_id" = h."id" AND lower(l."url") ~ k.dau), false),
    (3, 'Do tài khoản test V6.3 sửa cuối', h."updated_by_id" IN (SELECT "id" FROM u_v63), false),
    (4, 'Tên có từ khoá', lower(h."name") ~ k.re, false),
    (4, 'Do bot sửa cuối', h."updated_by_id" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'hub_training', h."id", h."kind", h."topic", r.ly_do, h."updated_by_id", h."created_at", r.chi_dem
  FROM "hub_training" h CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Có dấu (giả) / 1FAKE', lower(concat_ws(' ', h."topic", h."url")) ~ k.dau
        OR EXISTS (SELECT 1 FROM "hub_link" l WHERE l."training_id" = h."id" AND lower(l."url") ~ k.dau), false),
    (3, 'Do tài khoản test V6.3 sửa cuối', h."updated_by_id" IN (SELECT "id" FROM u_v63), false),
    (4, 'Tên có từ khoá (bài đào tạo kiểu "test" cũng khớp — xem kỹ)', lower(h."topic") ~ k.re, false),
    (4, 'Do bot sửa cuối', h."updated_by_id" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'hub_market_update', h."id", h."category", h."topic", r.ly_do, h."updated_by_id", h."created_at", r.chi_dem
  FROM "hub_market_update" h CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Có dấu (giả) / 1FAKE', lower(concat_ws(' ', h."topic", h."notion_url")) ~ k.dau
        OR EXISTS (SELECT 1 FROM "hub_link" l WHERE l."market_update_id" = h."id" AND lower(l."url") ~ k.dau), false),
    (3, 'Do tài khoản test V6.3 sửa cuối', h."updated_by_id" IN (SELECT "id" FROM u_v63), false),
    (4, 'Tên có từ khoá', lower(h."topic") ~ k.re, false),
    (4, 'Do bot sửa cuối', h."updated_by_id" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  -- ─ Từ điển KPI (seed-data-hub-fake: tên "(giả)") ─
  UNION ALL
  SELECT r.uu_tien, 'kpi_definition', kd."id", kd."code", kd."name", r.ly_do, kd."createdById", kd."createdAt", r.chi_dem
  FROM "kpi_definition" kd CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Có dấu (giả) / 1FAKE', lower(concat_ws(' ', kd."name", kd."source")) ~ k.dau, false),
    (3, 'Do tài khoản test V6.3 tạo', kd."createdById" IN (SELECT "id" FROM u_v63), false),
    (4, 'Tên KPI có từ khoá', lower(concat_ws(' ', kd."name", kd."source")) ~ k.re, false),
    (4, 'Do bot tạo', kd."createdById" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  -- ─ Commerce Operations (seed-commerce-*: tên có chữ "giả") ─
  UNION ALL
  SELECT r.uu_tien, 'commerce_ops_record', o."id", o."type"::text, o."name", r.ly_do, o."createdById", o."createdAt", r.chi_dem
  FROM "commerce_ops_record" o CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Có dấu (giả) / 1FAKE', lower(o."name") ~ k.dau, false),
    (3, 'Do tài khoản test V6.3 tạo', o."createdById" IN (SELECT "id" FROM u_v63), false),
    (4, 'Tên có từ khoá', lower(o."name") ~ k.re, false),
    (4, 'Do bot tạo', o."createdById" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'commerce_ads_campaign', o."id", NULL, o."name", r.ly_do, o."createdById", o."createdAt", r.chi_dem
  FROM "commerce_ads_campaign" o CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Có dấu (giả) / 1FAKE', lower(o."name") ~ k.dau, false),
    (3, 'Do tài khoản test V6.3 tạo', o."createdById" IN (SELECT "id" FROM u_v63), false),
    (4, 'Tên có từ khoá', lower(o."name") ~ k.re, false),
    (4, 'Do bot tạo', o."createdById" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'commerce_creator_booking', o."id", NULL, o."creatorName", r.ly_do, o."createdById", o."createdAt", r.chi_dem
  FROM "commerce_creator_booking" o CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Có dấu (giả) / 1FAKE', lower(concat_ws(' ', o."creatorName", o."postUrl")) ~ k.dau, false),
    (3, 'Do tài khoản test V6.3 tạo', o."createdById" IN (SELECT "id" FROM u_v63), false),
    (4, 'Tên có từ khoá', lower(o."creatorName") ~ k.re, false),
    (4, 'Do bot tạo', o."createdById" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  UNION ALL
  SELECT r.uu_tien, 'commerce_video_booking', o."id", NULL, o."title", r.ly_do, o."createdById", o."createdAt", r.chi_dem
  FROM "commerce_video_booking" o CROSS JOIN k
  CROSS JOIN LATERAL (VALUES
    (3, 'Có dấu (giả) / 1FAKE', lower(o."title") ~ k.dau, false),
    (3, 'Do tài khoản test V6.3 tạo', o."createdById" IN (SELECT "id" FROM u_v63), false),
    (4, 'Tên có từ khoá', lower(o."title") ~ k.re, false),
    (4, 'Do bot tạo', o."createdById" IN (SELECT "id" FROM u_bot), false)
  ) r(uu_tien, ly_do, dung, chi_dem)
  WHERE r.dung

  -- ─ Bình luận của bot (dây chuyền agent) — giữ, chỉ đếm ─
  UNION ALL
  SELECT 1, 'comment', cm."id", COALESCE(s."key" || '-' || w."taskNumber", w."task_code"), NULL, 'Bình luận của bot (dây chuyền agent) — giữ', cm."authorId", cm."createdAt", true
  FROM "comment" cm LEFT JOIN "work_item" w ON w."id" = cm."workItemId" LEFT JOIN "space" s ON s."id" = w."spaceId"
  WHERE cm."authorId" IN (SELECT "id" FROM u_bot)
),
-- Mỗi bản ghi chỉ vào 1 nhóm: nhóm ưu tiên cao nhất; gộp mọi cách nhận biết cùng mức ưu tiên.
muc AS (SELECT bang, id, min(uu_tien) AS uu_tien FROM tho GROUP BY bang, id),
kq AS (
  SELECT t.bang, t.id, m.uu_tien,
         max(t.ma) AS ma, max(t.ten) AS ten, string_agg(DISTINCT t.ly_do, ' + ') AS ly_do,
         max(t.nguoi_tao) AS nguoi_tao, max(t.tao_luc) AS tao_luc, bool_and(t.chi_dem) AS chi_dem
  FROM tho t JOIN muc m ON m.bang = t.bang AND m.id = t.id AND m.uu_tien = t.uu_tien
  GROUP BY t.bang, t.id, m.uu_tien
),
ra AS (
  SELECT CASE kq.uu_tien WHEN 3 THEN '1 XOÁ' WHEN 2 THEN '2 KHOÁ' WHEN 4 THEN '3 CHƯA CHẮC' ELSE '4 GIỮ' END AS nhom,
         kq.bang, kq.ly_do, kq.id, kq.ma,
         -- Che: email → [email]; số kèm đơn vị tiền → ###; dãy số dài (SĐT, số tiền) → ###; cắt 80 ký tự.
         left(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
           COALESCE(kq.ten, ''),
           '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+', '[email]', 'g'),
           '[0-9][0-9.,]*\s*(tr|triệu|tỷ|đ|vnđ|vnd|usd)([^a-z]|$)', '### ', 'gi'),
           '\+?[0-9][0-9 .,-]{4,}[0-9]', '###', 'g'),
           '\s+', ' ', 'g'), 80) AS ten,
         nu."username" AS nguoi_tao, kq.tao_luc, kq.chi_dem
  FROM kq LEFT JOIN "user" nu ON nu."id" = kq.nguoi_tao
)
SELECT '1 TỔNG' AS phan, nhom, COALESCE(bang, '(cả nhóm)') AS bang, ly_do, count(*) AS so_dong,
       NULL::text AS id, NULL::text AS ma,
       array_to_string((array_agg(concat_ws(' · ', ma, ten, nguoi_tao) ORDER BY tao_luc DESC NULLS LAST))[1:3], ' | ') AS ten,
       NULL::text AS nguoi_tao, NULL::date AS tao_ngay
FROM ra
GROUP BY GROUPING SETS ((nhom, bang, ly_do), (nhom))
UNION ALL
SELECT '2 CHI TIẾT', nhom, bang, ly_do, NULL, id, ma, ten, nguoi_tao, tao_luc::date
FROM ra
WHERE NOT chi_dem
ORDER BY phan, nhom, bang, ly_do NULLS FIRST, ma, id;

ROLLBACK;
