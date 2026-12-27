-- Ogs OS — OGS-268 (tiếp OGS-258) · FILE 01b: LIỆT KÊ MÃ SẼ XOÁ ĐỢT 2 theo danh sách Anna duyệt 25/12/2026.
-- CHỈ ĐỌC — không ghi, không xoá gì trong DB.
--
-- CÁCH CHẠY (root trên server, đứng ở thư mục có file này):
--   runuser -u postgres -- psql -X -d ogs_os -v ON_ERROR_STOP=1 -f - < ogs-xoa-nguoi-01b-liet-ke-ma-dot2.sql > ket-qua-01b.txt 2>&1
--   Dán toàn bộ ket-qua-01b.txt lên task OGS-268. KHÔNG chạy gì khác: Dev viết 02 sao lưu / 03 xoá / 04 khôi phục theo kết quả này.
--   File chạy hết thì dòng cuối là ROLLBACK. Có chữ ERROR thì dán nguyên văn lên task.
--
-- VÌ SAO CHẮC CHỈ ĐỌC: file tạo vài bảng tạm / hàm tạm (TEMP — chỉ sống trong phiên psql này, tự mất khi xong), rồi chuyển
--   transaction sang READ ONLY: từ đó mọi lệnh ghi vào bảng thật đều bị Postgres chặn. Cuối file ROLLBACK.
--
-- MỐC THỜI GIAN (Anna chốt 27/12 14:50, spec OGS-268 v3): CHỈ xoá dòng có ngày tạo TRƯỚC 25/12/2026 16:17 giờ VN
--   (= 2026-12-25 09:17:00 UTC). Dòng tạo từ mốc trở đi GIỮ, của ai cũng vậy. Mốc ghi 1 chỗ duy nhất: hàm pg_temp.ogs268_moc()
--   ngay sau BEGIN bên dưới. "Ngày tạo" = cột createdAt / created_at của bảng. Bảng con không có cột đó → lấy theo dòng cha gần
--   nhất trong dây chuyền. Bảng gốc không có cột đó (brand_sales_actual, brand_sales_target_upload, import_batch, ot_approvals)
--   → lấy cột thời gian file 01 dùng (updated_at / uploaded_at / startedAt / decided_at).
--
-- LUẬT CHỌN MÃ (Anna duyệt 25/12/2026, spec OGS-268 mục 4) — mọi luật chỉ lấy dòng tạo TRƯỚC mốc.
--   Nhóm XOÁ / CHƯA CHẮC / GIỮ tính đúng như file 01 (ogs-xoa-nguoi-01-liet-ke.sql — phần CTE acc … nhom chép nguyên văn bên dưới).
--   Luật 1. trang.thu (37), sang.nhat (8), binh.lt (6): mọi dòng nhóm XOÁ.
--   Luật 2. an.thien: chỉ dòng nhóm XOÁ của chat_message (40), attendance_logs (2), fin_invoice (2), fin_contract (1),
--           fin_expense (1), fin_bank_txn (1), notification (12).
--   Luật 3. Khách CUS001 ở space FIN ("Abc") + nhãn hàng của khách + việc space FIN có khách CUS001 (cột khách hoặc bảng nối
--           khách – việc) hoặc gắn nhãn hàng của CUS001, kèm việc con (mọi tầng) + thông báo của các việc đó.
--           Bình luận / file / việc nhỏ của các việc này bị xoá theo (kéo theo).
--   (số trong ngoặc = số đếm ngày 25/12 15:48, khi chưa có mốc)
--   CHƯA CHẮC: giữ hết. Dữ liệu khác của an.thien: giữ hết.
--
-- ĐỌC KẾT QUẢ:
--   MỐC    In lại mốc (UTC và giờ VN) để soát.
--   PHẦN 0  Khách CUS001 ở space FIN — phải đúng 1 dòng, truoc_moc = có.
--   PHẦN 1  Mã sẽ xoá (gốc, CHỈ dòng tạo trước mốc):
--           1a mỗi nhóm 3 số: so_truoc_moc (sẽ xoá) · so_tu_moc_bi_loai (tạo từ mốc → GIỮ) · so_ngay_25_12 (đối chiếu).
--              so_truoc_moc phải ≤ so_ngay_25_12 (nhỏ hơn là bình thường: có dòng đã bị xoá / đổi sau 25/12).
--           1b đếm theo luật × bảng, 1c từng mã (kèm giờ tạo), 1d mã gọn.
--   PHẦN 2  Dòng con: dò theo MỌI khoá ngoại thật trong DB, nhiều tầng. 2a tổng theo bảng, 2b từng dòng (kèm giờ tạo).
--           Kiểu: kéo theo = Postgres tự xoá theo · chặn xoá = phải xoá dòng này trước mới xoá được dòng cha ·
--                 mất liên kết = dòng còn nhưng cột trỏ bị đặt trống (02 sẽ lưu giá trị cũ để 04 nối lại).
--   PHẦN 3  CHẠM DỮ LIỆU GIỮ — PHẢI RỖNG "(0 rows)". Có dòng → dừng, báo CẦN NGƯỜI (chưa viết 02–04).
--           Gồm cả: dòng con tạo từ mốc trở đi bị xoá theo / bị đặt trống cột trỏ khi xoá dòng gốc.
--   PHẦN 4  Đếm dữ liệu GIỮ hiện tại (khách CRM, đầu mối, dự án, Company Hub của an.thien, tài khoản, bot, backlog OGS) để 03 so lại.
--           4b đếm dòng tạo từ mốc trở đi theo bảng (GIỮ hết, 03 so lại).
--
-- NGÀY GIỜ hiện theo giờ Việt Nam. Mô tả đã che email, SĐT, số tiền như file 01; không xuất cột tiền / lương / liên hệ.

BEGIN;

-- ══ MỐC THỜI GIAN — hằng số duy nhất của file. Chỉ dòng tạo TRƯỚC mốc mới vào danh sách xoá. ══
CREATE FUNCTION pg_temp.ogs268_moc() RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $f$
  SELECT '2026-12-25 09:17:00+00'::timestamptz
$f$;

SET LOCAL TIME ZONE 'UTC';
SET LOCAL search_path TO public;

DO $$
BEGIN
  IF to_regclass('public.work_item') IS NULL OR to_regclass('public."user"') IS NULL THEN
    RAISE EXCEPTION 'Không thấy bảng public.work_item / public.user — sai DB (cần ogs_os). Dừng, không làm gì.';
  END IF;
END $$;

-- Bảng tạm (TEMP, tự mất khi hết transaction)
CREATE TEMP TABLE ogs268_acc (id text PRIMARY KEY, username text, loai text) ON COMMIT DROP;
CREATE TEMP TABLE ogs268_phan_loai (
  bang text, khoa text, nguoi_tao text, loai text, nhom text, ly_do text, space_key text, dac_biet text, mo_ta text, ngay_vn text,
  ngay_tao timestamptz
) ON COMMIT DROP;
CREATE INDEX ON ogs268_phan_loai (bang, khoa);
-- ogs268_goc: MỌI dòng khớp luật (cả dòng tạo từ mốc); truoc_moc = true mới là mã sẽ xoá.
CREATE TEMP TABLE ogs268_goc (
  bang text, khoa text, luat int, nguoi text, nguon text, ngay_tao timestamptz, nguon_ngay text, truoc_moc boolean
) ON COMMIT DROP;
CREATE TEMP TABLE ogs268_cay (
  bang text, khoa text, kieu text, cha_bang text, cha_khoa text, rang_buoc text, cot text, tang int, nhanh text,
  ngay_tao timestamptz, nguon_ngay text
) ON COMMIT DROP;
CREATE INDEX ON ogs268_cay (bang, khoa);
CREATE INDEX ON ogs268_cay (tang, bang);
CREATE TEMP TABLE ogs268_xoa (bang text, khoa text, kieu text, tang int, cha_bang text, cha_khoa text, rang_buoc text, nhanh text,
                              ngay_tao timestamptz, nguon_ngay text)
  ON COMMIT DROP;
CREATE INDEX ON ogs268_xoa (bang, khoa);
CREATE TEMP TABLE ogs268_mlk (bang text, khoa text, cot text, cha_bang text, cha_khoa text, rang_buoc text,
                              ngay_tao timestamptz, nguon_ngay text) ON COMMIT DROP;
CREATE TEMP TABLE ogs268_tao (bang text, khoa text, cot text, nguoi_tao text, loai text) ON COMMIT DROP;
CREATE TEMP TABLE ogs268_noi (bang text, khoa text, cot text, toi_bang text, toi_khoa text) ON COMMIT DROP;

-- Biểu thức khoá chính của 1 bảng (1 cột → giá trị dạng chữ; nhiều cột → mảng JSON) — dùng làm "mã dòng" cho mọi bảng.
CREATE FUNCTION pg_temp.ogs268_khoa(p_bang text, p_bi_danh text) RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT CASE WHEN count(*) = 0 THEN format('%I.ctid::text', p_bi_danh)
              WHEN count(*) = 1 THEN format('%I.%I::text', p_bi_danh, min(a.attname))
              ELSE 'jsonb_build_array(' || string_agg(format('%I.%I', p_bi_danh, a.attname), ', ' ORDER BY k.ord) || ')::text' END
  FROM pg_index i
  JOIN pg_class c ON c.oid = i.indrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
  CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY k(attnum, ord)
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
  WHERE c.relname = p_bang AND i.indisprimary
$f$;

-- Cột ngày tạo của 1 bảng: createdAt, không có thì created_at, không có cả hai → NULL (lấy theo dòng cha).
CREATE FUNCTION pg_temp.ogs268_cot_tao(p_bang text) RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT a.attname::text
  FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
  WHERE c.relname = p_bang AND a.attnum > 0 AND NOT a.attisdropped AND a.attname IN ('createdAt', 'created_at')
  ORDER BY (a.attname = 'createdAt') DESC
  LIMIT 1
$f$;

-- Giờ VN để in ra
CREATE FUNCTION pg_temp.ogs268_vn(p timestamptz) RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT COALESCE(to_char(p AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI:SS'), '?')
$f$;

-- Từ đây chỉ đọc: Postgres chặn mọi lệnh ghi vào bảng thật (bảng tạm vẫn ghi được).
SET TRANSACTION READ ONLY;

INSERT INTO ogs268_acc (id, username, loai)
SELECT u."id", u."username",
       CASE WHEN u."role"::text = 'SYSTEM' OR EXISTS (SELECT 1 FROM "agent_token" t WHERE t."userId" = u."id") THEN 'bot'
            WHEN lower(u."username") IN ('appreview', 'appreview.team') THEN 'duyet_app'
            ELSE 'nguoi' END
FROM "user" u;

-- ── Phân nhóm XOÁ / CHƯA CHẮC / GIỮ: chép nguyên văn CTE của file 01 (acc … nhom) ─────────────────────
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
--    ngoai_ds = bảng ngoài danh sách XOÁ (người tạo → CHƯA CHẮC). Quan hệ cha – con nằm riêng ở CTE canh.
r (bang, nhom_nv, cot_tao, id, tao, space_id, ngoai_ds, mo_ta, ngay_tao) AS (
  -- Khách hàng
  SELECT 'crm_customer'::text, 'Khách hàng'::text, 'createdById'::text, c."id"::text, c."createdById"::text, c."spaceId"::text,
         NULL::text, concat_ws(' · ', c."code", c."name"), c."createdAt"::timestamptz
  FROM "crm_customer" c
  UNION ALL
  SELECT 'crm_customer_contact', 'Khách hàng', '(theo khách)', x."id", c."createdById", c."spaceId",
         NULL, concat_ws(' · ', x."fullName", x."title"), x."createdAt"
  FROM "crm_customer_contact" x JOIN "crm_customer" c ON c."id" = x."customerId"
  UNION ALL
  SELECT 'crm_customer_activity', 'Khách hàng', 'createdById', x."id", x."createdById", c."spaceId",
         NULL, concat_ws(' · ', x."type"::text, x."title"), x."createdAt"
  FROM "crm_customer_activity" x JOIN "crm_customer" c ON c."id" = x."customerId"
  UNION ALL
  SELECT 'crm_customer_insight', 'Khách hàng', 'createdById', x."id", x."createdById", c."spaceId",
         NULL, x."title", x."createdAt"
  FROM "crm_customer_insight" x JOIN "crm_customer" c ON c."id" = x."customerId"
  UNION ALL
  SELECT 'crm_customer_brief', 'Brief', 'updatedById (người sửa cuối)', x."id", x."updatedById", c."spaceId",
         NULL, concat_ws(' · ', 'brief khách', c."code"), x."createdAt"
  FROM "crm_customer_brief" x JOIN "crm_customer" c ON c."id" = x."customerId"
  UNION ALL
  SELECT 'crm_customer_brief_version', 'Brief', 'createdById', v."id", v."createdById", c."spaceId",
         NULL, concat_ws(' · ', 'brief khách', c."code", 'bản ' || v."versionNo"), v."createdAt"
  FROM "crm_customer_brief_version" v JOIN "crm_customer_brief" b ON b."id" = v."briefId" JOIN "crm_customer" c ON c."id" = b."customerId"
  -- Nhãn hàng
  UNION ALL
  SELECT 'customer_brand', 'Nhãn hàng', 'created_by_id', b."id", b."created_by_id", c."spaceId",
         NULL, concat_ws(' · ', b."name", 'khách ' || c."code"), b."created_at"
  FROM "customer_brand" b JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'brand_brief', 'Brief', 'updated_by (người sửa cuối)', x."id", x."updated_by", c."spaceId",
         NULL, concat_ws(' · ', 'brief nhãn', b."name", x."status"::text), x."created_at"
  FROM "brand_brief" x JOIN "customer_brand" b ON b."id" = x."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'proposal_draft_requests', 'Brief', 'created_by', x."id", x."created_by", c."spaceId",
         NULL, concat_ws(' · ', 'đề xuất nhãn', b."name", 'vòng ' || x."round"), x."created_at"
  FROM "proposal_draft_requests" x JOIN "brand_brief" bb ON bb."id" = x."brief_id"
  JOIN "customer_brand" b ON b."id" = bb."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'brand_sales_target_upload', 'Lô nhập', 'uploaded_by', x."id", x."uploaded_by", c."spaceId",
         NULL, concat_ws(' · ', 'chỉ tiêu nhãn', b."name", x."year"::text, x."file_name"), x."uploaded_at"
  FROM "brand_sales_target_upload" x JOIN "customer_brand" b ON b."id" = x."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'brand_sales_actual', 'Nhãn hàng', 'updated_by (người sửa cuối)', x."id", x."updated_by", c."spaceId",
         NULL, concat_ws(' · ', 'doanh số nhãn', b."name", x."year" || '-' || x."month"), x."updated_at"
  FROM "brand_sales_actual" x JOIN "customer_brand" b ON b."id" = x."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'budget_plans', 'Nhãn hàng', 'created_by', x."id", x."created_by", c."spaceId",
         NULL, concat_ws(' · ', 'kế hoạch ngân sách', b."name", x."period", x."status"::text), x."created_at"
  FROM "budget_plans" x JOIN "customer_brand" b ON b."id" = x."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'budgets', 'Nhãn hàng', '(theo kế hoạch ngân sách)', x."id", p."created_by", c."spaceId",
         NULL, concat_ws(' · ', 'ngân sách', b."name", x."period", x."status"::text), x."created_at"
  FROM "budgets" x JOIN "budget_plans" p ON p."id" = x."plan_id"
  JOIN "customer_brand" b ON b."id" = p."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'spend_requests', 'Nhãn hàng', 'requested_by', x."id", x."requested_by", c."spaceId",
         NULL, concat_ws(' · ', 'đề nghị chi', x."item"), x."created_at"
  FROM "spend_requests" x JOIN "budgets" g ON g."id" = x."budget_id" JOIN "budget_plans" p ON p."id" = g."plan_id"
  JOIN "customer_brand" b ON b."id" = p."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  -- Báo giá / phụ lục
  UNION ALL
  SELECT 'quotes', 'Báo giá', 'created_by', q."id", q."created_by", c."spaceId",
         NULL, concat_ws(' · ', 'báo giá', b."name", 'v' || q."version", q."status"::text), q."created_at"
  FROM "quotes" q JOIN "customer_brand" b ON b."id" = q."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'quote_confirmations', 'Báo giá', 'recorded_by', x."id", x."recorded_by", c."spaceId",
         NULL, concat_ws(' · ', 'xác nhận báo giá', b."name", 'v' || x."confirmed_version", x."result"::text), x."created_at"
  FROM "quote_confirmations" x JOIN "quotes" q ON q."id" = x."quote_id"
  JOIN "customer_brand" b ON b."id" = q."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  UNION ALL
  SELECT 'annexes', 'Phụ lục', 'created_by', a."id", a."created_by", c."spaceId",
         NULL, concat_ws(' · ', 'phụ lục', a."number", b."name", a."status"::text), a."created_at"
  FROM "annexes" a JOIN "customer_brand" b ON b."id" = a."brand_id" JOIN "crm_customer" c ON c."id" = b."customer_id"
  -- Dự án
  UNION ALL
  SELECT 'space_project', 'Dự án', 'createdById', p."id", p."createdById", p."spaceId",
         NULL, concat_ws(' · ', p."projectCode", p."name"), p."createdAt"
  FROM "space_project" p
  UNION ALL
  SELECT 'space_project_file', 'Dự án', 'createdById', x."id", x."createdById", p."spaceId",
         NULL, concat_ws(' · ', p."projectCode", x."name"), x."createdAt"
  FROM "space_project_file" x JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'space_project_note', 'Dự án', 'authorId', x."id", x."authorId", p."spaceId",
         NULL, concat_ws(' · ', p."projectCode", x."kind", x."title"), x."createdAt"
  FROM "space_project_note" x JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'space_project_check_in', 'Dự án', 'authorId', x."id", x."authorId", p."spaceId",
         NULL, concat_ws(' · ', p."projectCode", x."status", x."note"), x."createdAt"
  FROM "space_project_check_in" x JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'project_weekly_check_in', 'Dự án', 'createdById', x."id", x."createdById", p."spaceId",
         NULL, concat_ws(' · ', p."projectCode", 'tuần ' || x."weekStart"::date, x."status"), x."createdAt"
  FROM "project_weekly_check_in" x JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'project_external_channel', 'Dự án', 'createdById', x."id", x."createdById", p."spaceId",
         NULL, concat_ws(' · ', p."projectCode", x."platform", x."label"), x."createdAt"
  FROM "project_external_channel" x JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'commerce_ops_record', 'Dự án', 'createdById', x."id", x."createdById", p."spaceId",
         NULL, concat_ws(' · ', p."projectCode", x."type"::text, x."name"), x."createdAt"
  FROM "commerce_ops_record" x LEFT JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'commerce_ads_campaign', 'Dự án', 'createdById', x."id", x."createdById", p."spaceId",
         NULL, concat_ws(' · ', p."projectCode", x."name"), x."createdAt"
  FROM "commerce_ads_campaign" x LEFT JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'commerce_creator_booking', 'Dự án', 'createdById', x."id", x."createdById", p."spaceId",
         NULL, concat_ws(' · ', p."projectCode", 'booking creator', x."creatorName"), x."createdAt"
  FROM "commerce_creator_booking" x JOIN "space_project" p ON p."id" = x."projectId"
  UNION ALL
  SELECT 'commerce_video_booking', 'Dự án', 'createdById', x."id", x."createdById", p."spaceId",
         NULL, concat_ws(' · ', p."projectCode", 'video', x."title"), x."createdAt"
  FROM "commerce_video_booking" x JOIN "space_project" p ON p."id" = x."projectId"
  -- Tài chính
  UNION ALL
  SELECT 'fin_contract', 'Hợp đồng', 'createdById', x."id", x."createdById", NULL,
         NULL, concat_ws(' · ', x."code", x."kind", x."title", x."status"), x."createdAt"
  FROM "fin_contract" x
  UNION ALL
  SELECT 'fin_invoice', 'Hoá đơn', 'createdById', x."id", x."createdById", NULL,
         NULL, concat_ws(' · ', x."code", x."invoiceNo", 'HĐ ' || k."code"), x."createdAt"
  FROM "fin_invoice" x LEFT JOIN "fin_contract" k ON k."id" = x."contractId"
  UNION ALL
  SELECT 'fin_invoice_leg', 'Hoá đơn', 'createdById', x."id", x."createdById", NULL,
         NULL, concat_ws(' · ', 'thu của', i."code", x."route", x."date"::date::text), x."createdAt"
  FROM "fin_invoice_leg" x JOIN "fin_invoice" i ON i."id" = x."invoiceId"
  UNION ALL
  SELECT 'fin_expense', 'Khoản chi', 'createdById', x."id", x."createdById", NULL,
         NULL, concat_ws(' · ', x."code", x."date"::date::text, x."description"), x."createdAt"
  FROM "fin_expense" x
  UNION ALL
  SELECT 'fin_bank_txn', 'Giao dịch NH', 'createdById', x."id", x."createdById", NULL,
         NULL, concat_ws(' · ', x."code", x."date"::date::text, x."direction"), x."createdAt"
  FROM "fin_bank_txn" x
  UNION ALL
  SELECT 'fin_bank_match', 'Đối soát', 'created_by_id', x."id", x."created_by_id", NULL,
         NULL, concat_ws(' · ', x."code", 'GD ' || t."code", x."doc_type", x."doc_code"), x."created_at"
  FROM "fin_bank_match" x JOIN "fin_bank_txn" t ON t."id" = x."bank_txn_id"
  UNION ALL
  SELECT 'fin_bank_month_statement', 'Đối soát', 'updated_by_id (người sửa cuối)', x."id", x."updated_by_id", NULL,
         NULL, concat_ws(' · ', 'sao kê tháng', x."month"), x."created_at"
  FROM "fin_bank_month_statement" x
  UNION ALL
  SELECT 'import_batch', 'Lô nhập', 'confirmedById, không có thì tên trong createdBy', x."id",
         COALESCE(x."confirmedById", (SELECT u."id" FROM "user" u WHERE u."username" = x."createdBy" OR u."name" = x."createdBy"
                                      ORDER BY (u."username" = x."createdBy") DESC LIMIT 1)),
         x."spaceId", NULL, concat_ws(' · ', x."code", x."kind", x."fileName", x."status"::text), x."startedAt"
  FROM "import_batch" x
  -- Chấm công / OT
  UNION ALL
  SELECT 'attendance_logs', 'Chấm công', 'user_id (chính nhân viên)', x."id", x."user_id", NULL,
         NULL, concat_ws(' · ', 'ngày công', x."work_date"::text), x."created_at"
  FROM "attendance_logs" x
  UNION ALL
  SELECT 'ot_requests', 'OT', 'user_id (chính nhân viên)', x."id", x."user_id", NULL,
         NULL, concat_ws(' · ', x."code", x."ot_date"::text, x."status"), x."created_at"
  FROM "ot_requests" x
  UNION ALL
  SELECT 'ot_approvals', 'OT', '(theo phiếu OT)', x."id", o."user_id", NULL,
         NULL, concat_ws(' · ', 'duyệt', o."code", 'cấp ' || x."level", x."decision"), x."decided_at"
  FROM "ot_approvals" x JOIN "ot_requests" o ON o."id" = x."ot_id"
  -- Công việc
  UNION ALL
  SELECT 'work_item', 'Công việc', 'reporterId', w."id", w."reporterId", w."spaceId",
         NULL, concat_ws(' · ', w."task_code", w."title"), w."createdAt"
  FROM "work_item" w
  UNION ALL
  SELECT 'subtask', 'Công việc', 'reporterId', x."id", x."reporterId", w."spaceId",
         NULL, concat_ws(' · ', w."task_code", x."title"), x."createdAt"
  FROM "subtask" x JOIN "work_item" w ON w."id" = x."workItemId"
  UNION ALL
  SELECT 'attachment', 'Công việc', 'uploadedById', x."id", x."uploadedById", COALESCE(w."spaceId", bg."spaceId"),
         NULL, concat_ws(' · ', COALESCE(w."task_code", 'bug ' || bg."bugNumber", CASE WHEN x."goalId" IS NOT NULL THEN 'mục tiêu' END),
                         x."fileName"), x."createdAt"
  FROM "attachment" x LEFT JOIN "work_item" w ON w."id" = x."workItemId" LEFT JOIN "bug" bg ON bg."id" = x."bugId"
  UNION ALL
  SELECT 'time_log', 'Công việc', 'userId', x."id", x."userId", w."spaceId",
         NULL, concat_ws(' · ', w."task_code", 'ghi giờ', x."description"), x."createdAt"
  FROM "time_log" x JOIN "work_item" w ON w."id" = x."workItemId"
  UNION ALL
  SELECT 'comment', 'Bình luận', 'authorId', x."id", x."authorId",
         COALESCE(w."spaceId", sw."spaceId", i."spaceId", c."spaceId", bg."spaceId", tc."spaceId"),
         NULL, concat_ws(' · ', COALESCE(w."task_code", sw."task_code", c."code"), x."content"), x."createdAt"
  FROM "comment" x
  LEFT JOIN "work_item" w ON w."id" = x."workItemId"
  LEFT JOIN "subtask" s ON s."id" = x."subtaskId" LEFT JOIN "work_item" sw ON sw."id" = s."workItemId"
  LEFT JOIN "idea" i ON i."id" = x."ideaId"
  LEFT JOIN "crm_customer" c ON c."id" = x."customerId"
  LEFT JOIN "bug" bg ON bg."id" = x."bugId"
  LEFT JOIN "test_case" tc ON tc."id" = x."testCaseId"
  UNION ALL
  SELECT 'idea', 'Góp ý', 'createdById', x."id", x."createdById", x."spaceId",
         NULL, concat_ws(' · ', x."feedbackType", x."title"), x."createdAt"
  FROM "idea" x
  -- Lịch (giờ bắt đầu đổi sang giờ VN)
  UNION ALL
  SELECT 'time_block', 'Sự kiện lịch', 'createdById', x."id", x."createdById", x."spaceId",
         NULL, concat_ws(' · ', to_char(x."startAt"::timestamptz AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD HH24:MI'), x."title"),
         x."createdAt"
  FROM "time_block" x
  UNION ALL
  SELECT 'time_block_comment', 'Sự kiện lịch', 'authorId', x."id", x."authorId", b."spaceId",
         NULL, concat_ws(' · ', b."title", x."body"), x."createdAt"
  FROM "time_block_comment" x JOIN "time_block" b ON b."id" = x."blockId"
  -- Chat (kênh: spec chỉ ghi xoá tin nhắn → kênh do người tạo vào CHƯA CHẮC)
  UNION ALL
  SELECT 'chat_channel', 'Chat', 'createdById', x."id", x."createdById", NULL,
         'kênh chat — spec chỉ ghi xoá tin nhắn; Anna chọn xoá cả kênh hay giữ kênh (xoá kênh thì mất cả tin trong kênh)',
         concat_ws(' · ', x."type"::text, x."kind", COALESCE(x."name", '(nhắn riêng)')), x."createdAt"
  FROM "chat_channel" x
  UNION ALL
  SELECT 'chat_message', 'Chat', 'authorId', x."id", x."authorId", NULL,
         NULL, concat_ws(' · ', COALESCE(ch."name", '(nhắn riêng)'), x."content"), x."createdAt"
  FROM "chat_message" x JOIN "chat_channel" ch ON ch."id" = x."channelId"
  -- Thông báo: không có người tạo → lấy người tạo việc gốc; không gắn việc → không rõ người tạo
  UNION ALL
  SELECT 'notification', 'Thông báo', 'người tạo việc gốc (work_item.reporterId)', x."id", w."reporterId", w."spaceId",
         NULL, concat_ws(' · ', x."type", w."task_code", x."title"), x."createdAt"
  FROM "notification" x LEFT JOIN "work_item" w ON w."id" = x."work_item_id"
  -- Company Hub (không có cột người tạo → người sửa cuối)
  UNION ALL
  SELECT 'hub_company_info', 'Company Hub', 'updated_by_id (người sửa cuối)', x."id", x."updated_by_id", NULL,
         NULL, concat_ws(' · ', x."kind", x."name"), x."created_at"
  FROM "hub_company_info" x
  UNION ALL
  SELECT 'hub_template', 'Company Hub', 'updated_by_id (người sửa cuối)', x."id", x."updated_by_id", NULL,
         'mẫu biểu Company Hub — spec vừa ghi xoá tài liệu Hub vừa ghi giữ mẫu',
         concat_ws(' · ', x."kind", x."name"), x."created_at"
  FROM "hub_template" x
  UNION ALL
  SELECT 'hub_template_version', 'Company Hub', 'created_by_id', x."id", x."created_by_id", NULL,
         NULL, concat_ws(' · ', t."name", x."version_label"), x."created_at"
  FROM "hub_template_version" x JOIN "hub_template" t ON t."id" = x."template_id"
  UNION ALL
  SELECT 'hub_training', 'Company Hub', 'updated_by_id (người sửa cuối)', x."id", x."updated_by_id", NULL,
         NULL, concat_ws(' · ', x."kind", x."topic"), x."created_at"
  FROM "hub_training" x WHERE x."seed_key" IS NULL   -- bài có seed_key là mẫu hệ thống (bảng 3)
  UNION ALL
  SELECT 'hub_market_update', 'Company Hub', 'updated_by_id (người sửa cuối)', x."id", x."updated_by_id", NULL,
         NULL, concat_ws(' · ', x."category", x."topic"), x."created_at"
  FROM "hub_market_update" x
  UNION ALL
  SELECT 'hub_file', 'Company Hub', 'uploaded_by_id', x."id", x."uploaded_by_id", NULL,
         NULL, x."file_name", x."created_at"
  FROM "hub_file" x
  -- Ngoài danh sách XOÁ của spec (người tạo → CHƯA CHẮC)
  UNION ALL
  SELECT 'goal', 'Khác (ngoài danh sách)', 'createdById', x."id", x."createdById", NULL,
         'mục tiêu — không có trong danh sách XOÁ', x."title", x."createdAt"
  FROM "goal" x
  UNION ALL
  SELECT 'bug', 'Khác (ngoài danh sách)', 'reporterId', x."id", x."reporterId", x."spaceId",
         'bug — không có trong danh sách XOÁ', concat_ws(' · ', 'bug ' || x."bugNumber", x."title"), x."createdAt"
  FROM "bug" x
  UNION ALL
  SELECT 'test_case', 'Khác (ngoài danh sách)', 'createdById', x."id", x."createdById", x."spaceId",
         'test case — không có trong danh sách XOÁ', concat_ws(' · ', 'TC ' || x."tcNumber", x."title"), x."createdAt"
  FROM "test_case" x
  UNION ALL
  SELECT 'crm_campaign', 'Khác (ngoài danh sách)', 'createdById', x."id", x."createdById", x."spaceId",
         'chiến dịch khách — không có trong danh sách XOÁ', concat_ws(' · ', x."code", x."name"), x."createdAt"
  FROM "crm_campaign" x
  UNION ALL
  SELECT 'fin_vendor', 'Khác (ngoài danh sách)', 'createdById', x."id", x."createdById", NULL,
         'nhà cung cấp — danh mục tài chính, không có trong danh sách XOÁ', concat_ws(' · ', x."code", x."name"), x."createdAt"
  FROM "fin_vendor" x
  UNION ALL
  SELECT 'fin_cost_center', 'Khác (ngoài danh sách)', 'createdById', x."id", x."createdById", NULL,
         'trung tâm chi phí — danh mục tài chính, không có trong danh sách XOÁ', concat_ws(' · ', x."code", x."name"), x."createdAt"
  FROM "fin_cost_center" x
  UNION ALL
  SELECT 'freelancer', 'Khác (ngoài danh sách)', 'createdById', x."id", x."createdById", NULL,
         'freelancer — không có trong danh sách XOÁ', x."name", x."createdAt"
  FROM "freelancer" x
  UNION ALL
  SELECT 'discussion_session', 'Khác (ngoài danh sách)', 'createdById', x."id", x."createdById", x."spaceId",
         'phiên thảo luận — không có trong danh sách XOÁ', x."title", x."createdAt"
  FROM "discussion_session" x
),
-- canh: quan hệ cha – con, mỗi khoá ngoại giữa các bảng ở r 1 nhánh (1 dòng có thể có nhiều cha). kieu = xoá cha thì dòng con
--   bị "kéo theo" (xoá theo), "chặn xoá" (Postgres không cho xoá cha khi còn con) hay "mất liên kết" (cột trỏ tới cha thành trống).
canh (con_bang, con_id, cha_bang, cha_id, kieu) AS (
  SELECT 'crm_customer_contact'::text, x."id"::text, 'crm_customer'::text, x."customerId"::text, 'kéo theo'::text FROM "crm_customer_contact" x WHERE x."customerId" IS NOT NULL
  UNION ALL SELECT 'crm_customer_activity', x."id", 'crm_customer', x."customerId", 'kéo theo' FROM "crm_customer_activity" x WHERE x."customerId" IS NOT NULL
  UNION ALL SELECT 'crm_customer_insight', x."id", 'crm_customer', x."customerId", 'kéo theo' FROM "crm_customer_insight" x WHERE x."customerId" IS NOT NULL
  UNION ALL SELECT 'crm_customer_brief', x."id", 'crm_customer', x."customerId", 'kéo theo' FROM "crm_customer_brief" x WHERE x."customerId" IS NOT NULL
  UNION ALL SELECT 'crm_customer_brief_version', x."id", 'crm_customer_brief', x."briefId", 'kéo theo' FROM "crm_customer_brief_version" x WHERE x."briefId" IS NOT NULL
  UNION ALL SELECT 'customer_brand', x."id", 'crm_customer', x."customer_id", 'kéo theo' FROM "customer_brand" x WHERE x."customer_id" IS NOT NULL
  UNION ALL SELECT 'brand_brief', x."id", 'customer_brand', x."brand_id", 'kéo theo' FROM "brand_brief" x WHERE x."brand_id" IS NOT NULL
  UNION ALL SELECT 'proposal_draft_requests', x."id", 'brand_brief', x."brief_id", 'kéo theo' FROM "proposal_draft_requests" x WHERE x."brief_id" IS NOT NULL
  UNION ALL SELECT 'brand_sales_target_upload', x."id", 'customer_brand', x."brand_id", 'kéo theo' FROM "brand_sales_target_upload" x WHERE x."brand_id" IS NOT NULL
  UNION ALL SELECT 'brand_sales_actual', x."id", 'customer_brand', x."brand_id", 'kéo theo' FROM "brand_sales_actual" x WHERE x."brand_id" IS NOT NULL
  UNION ALL SELECT 'budget_plans', x."id", 'customer_brand', x."brand_id", 'kéo theo' FROM "budget_plans" x WHERE x."brand_id" IS NOT NULL
  UNION ALL SELECT 'budgets', x."id", 'budget_plans', x."plan_id", 'kéo theo' FROM "budgets" x WHERE x."plan_id" IS NOT NULL
  UNION ALL SELECT 'budgets', x."id", 'space_project', x."project_id", 'kéo theo' FROM "budgets" x WHERE x."project_id" IS NOT NULL
  UNION ALL SELECT 'spend_requests', x."id", 'budgets', x."budget_id", 'kéo theo' FROM "spend_requests" x WHERE x."budget_id" IS NOT NULL
  UNION ALL SELECT 'quotes', x."id", 'crm_customer', x."client_id", 'kéo theo' FROM "quotes" x WHERE x."client_id" IS NOT NULL
  UNION ALL SELECT 'quotes', x."id", 'customer_brand', x."brand_id", 'kéo theo' FROM "quotes" x WHERE x."brand_id" IS NOT NULL
  UNION ALL SELECT 'quote_confirmations', x."id", 'quotes', x."quote_id", 'chặn xoá' FROM "quote_confirmations" x WHERE x."quote_id" IS NOT NULL
  UNION ALL SELECT 'annexes', x."id", 'crm_customer', x."client_id", 'kéo theo' FROM "annexes" x WHERE x."client_id" IS NOT NULL
  UNION ALL SELECT 'annexes', x."id", 'customer_brand', x."brand_id", 'kéo theo' FROM "annexes" x WHERE x."brand_id" IS NOT NULL
  UNION ALL SELECT 'annexes', x."id", 'quotes', x."quote_id", 'mất liên kết' FROM "annexes" x WHERE x."quote_id" IS NOT NULL
  UNION ALL SELECT 'annexes', x."id", 'work_item', x."source_task_id", 'mất liên kết' FROM "annexes" x WHERE x."source_task_id" IS NOT NULL
  UNION ALL SELECT 'annexes', x."id", 'space_project', x."project_id", 'mất liên kết' FROM "annexes" x WHERE x."project_id" IS NOT NULL
  UNION ALL SELECT 'space_project', x."id", 'annexes', x."annex_id", 'mất liên kết' FROM "space_project" x WHERE x."annex_id" IS NOT NULL
  UNION ALL SELECT 'space_project', x."id", 'fin_contract', x."contract_id", 'mất liên kết' FROM "space_project" x WHERE x."contract_id" IS NOT NULL
  UNION ALL SELECT 'space_project', x."id", 'space_project', x."predecessor_project_id", 'mất liên kết' FROM "space_project" x WHERE x."predecessor_project_id" IS NOT NULL
  UNION ALL SELECT 'space_project', x."id", 'customer_brand', x."brand_id", 'mất liên kết' FROM "space_project" x WHERE x."brand_id" IS NOT NULL
  UNION ALL SELECT 'space_project_file', x."id", 'space_project', x."projectId", 'kéo theo' FROM "space_project_file" x WHERE x."projectId" IS NOT NULL
  UNION ALL SELECT 'space_project_note', x."id", 'space_project', x."projectId", 'kéo theo' FROM "space_project_note" x WHERE x."projectId" IS NOT NULL
  UNION ALL SELECT 'space_project_note', x."id", 'project_weekly_check_in', x."weeklyCheckInId", 'mất liên kết' FROM "space_project_note" x WHERE x."weeklyCheckInId" IS NOT NULL
  UNION ALL SELECT 'space_project_check_in', x."id", 'space_project', x."projectId", 'kéo theo' FROM "space_project_check_in" x WHERE x."projectId" IS NOT NULL
  UNION ALL SELECT 'project_weekly_check_in', x."id", 'space_project', x."projectId", 'kéo theo' FROM "project_weekly_check_in" x WHERE x."projectId" IS NOT NULL
  UNION ALL SELECT 'project_external_channel', x."id", 'space_project', x."projectId", 'kéo theo' FROM "project_external_channel" x WHERE x."projectId" IS NOT NULL
  UNION ALL SELECT 'commerce_ops_record', x."id", 'crm_customer', x."customerId", 'mất liên kết' FROM "commerce_ops_record" x WHERE x."customerId" IS NOT NULL
  UNION ALL SELECT 'commerce_ops_record', x."id", 'space_project', x."projectId", 'mất liên kết' FROM "commerce_ops_record" x WHERE x."projectId" IS NOT NULL
  UNION ALL SELECT 'commerce_ads_campaign', x."id", 'crm_customer', x."customerId", 'mất liên kết' FROM "commerce_ads_campaign" x WHERE x."customerId" IS NOT NULL
  UNION ALL SELECT 'commerce_ads_campaign', x."id", 'space_project', x."projectId", 'mất liên kết' FROM "commerce_ads_campaign" x WHERE x."projectId" IS NOT NULL
  UNION ALL SELECT 'commerce_creator_booking', x."id", 'crm_customer', x."customerId", 'mất liên kết' FROM "commerce_creator_booking" x WHERE x."customerId" IS NOT NULL
  UNION ALL SELECT 'commerce_creator_booking', x."id", 'space_project', x."projectId", 'kéo theo' FROM "commerce_creator_booking" x WHERE x."projectId" IS NOT NULL
  UNION ALL SELECT 'commerce_video_booking', x."id", 'crm_customer', x."customerId", 'mất liên kết' FROM "commerce_video_booking" x WHERE x."customerId" IS NOT NULL
  UNION ALL SELECT 'commerce_video_booking', x."id", 'space_project', x."projectId", 'kéo theo' FROM "commerce_video_booking" x WHERE x."projectId" IS NOT NULL
  UNION ALL SELECT 'fin_contract', x."id", 'fin_contract', x."parentContractId", 'chặn xoá' FROM "fin_contract" x WHERE x."parentContractId" IS NOT NULL
  UNION ALL SELECT 'fin_contract', x."id", 'space_project', x."projectId", 'mất liên kết' FROM "fin_contract" x WHERE x."projectId" IS NOT NULL
  UNION ALL SELECT 'fin_contract', x."id", 'fin_cost_center', x."costCenterId", 'chặn xoá' FROM "fin_contract" x WHERE x."costCenterId" IS NOT NULL
  UNION ALL SELECT 'fin_contract', x."id", 'fin_vendor', x."partnerVendorId", 'chặn xoá' FROM "fin_contract" x WHERE x."partnerVendorId" IS NOT NULL
  UNION ALL SELECT 'fin_invoice', x."id", 'fin_contract', x."contractId", 'chặn xoá' FROM "fin_invoice" x WHERE x."contractId" IS NOT NULL
  UNION ALL SELECT 'fin_invoice', x."id", 'crm_customer', x."customer_id", 'chặn xoá' FROM "fin_invoice" x WHERE x."customer_id" IS NOT NULL
  UNION ALL SELECT 'fin_invoice', x."id", 'space_project', x."project_id", 'mất liên kết' FROM "fin_invoice" x WHERE x."project_id" IS NOT NULL
  UNION ALL SELECT 'fin_invoice_leg', x."id", 'fin_invoice', x."invoiceId", 'chặn xoá' FROM "fin_invoice_leg" x WHERE x."invoiceId" IS NOT NULL
  UNION ALL SELECT 'fin_invoice_leg', x."id", 'fin_bank_txn', x."bankTransactionId", 'chặn xoá' FROM "fin_invoice_leg" x WHERE x."bankTransactionId" IS NOT NULL
  UNION ALL SELECT 'fin_expense', x."id", 'fin_vendor', x."vendorId", 'chặn xoá' FROM "fin_expense" x WHERE x."vendorId" IS NOT NULL
  UNION ALL SELECT 'fin_expense', x."id", 'fin_cost_center', x."costCenterId", 'chặn xoá' FROM "fin_expense" x WHERE x."costCenterId" IS NOT NULL
  UNION ALL SELECT 'fin_expense', x."id", 'fin_contract', x."contractId", 'chặn xoá' FROM "fin_expense" x WHERE x."contractId" IS NOT NULL
  UNION ALL SELECT 'fin_expense', x."id", 'fin_bank_txn', x."bankTransactionId", 'chặn xoá' FROM "fin_expense" x WHERE x."bankTransactionId" IS NOT NULL
  UNION ALL SELECT 'fin_bank_match', x."id", 'fin_bank_txn', x."bank_txn_id", 'chặn xoá' FROM "fin_bank_match" x WHERE x."bank_txn_id" IS NOT NULL
  UNION ALL SELECT 'fin_bank_match', x."id", 'fin_invoice', x."invoice_id", 'chặn xoá' FROM "fin_bank_match" x WHERE x."invoice_id" IS NOT NULL
  UNION ALL SELECT 'fin_bank_match', x."id", 'fin_expense', x."expense_id", 'chặn xoá' FROM "fin_bank_match" x WHERE x."expense_id" IS NOT NULL
  UNION ALL SELECT 'ot_approvals', x."id", 'ot_requests', x."ot_id", 'kéo theo' FROM "ot_approvals" x WHERE x."ot_id" IS NOT NULL
  UNION ALL SELECT 'work_item', x."id", 'work_item', x."parentId", 'mất liên kết' FROM "work_item" x WHERE x."parentId" IS NOT NULL
  UNION ALL SELECT 'work_item', x."id", 'goal', x."goalId", 'mất liên kết' FROM "work_item" x WHERE x."goalId" IS NOT NULL
  UNION ALL SELECT 'work_item', x."id", 'customer_brand', x."brand_id", 'mất liên kết' FROM "work_item" x WHERE x."brand_id" IS NOT NULL
  UNION ALL SELECT 'work_item', x."id", 'work_item', x."finance_work_item_id", 'mất liên kết' FROM "work_item" x WHERE x."finance_work_item_id" IS NOT NULL
  UNION ALL SELECT 'work_item', x."id", 'idea', x."ideaId", 'mất liên kết' FROM "work_item" x WHERE x."ideaId" IS NOT NULL
  UNION ALL SELECT 'work_item', x."id", 'space_project', x."handoverProjectId", 'mất liên kết' FROM "work_item" x WHERE x."handoverProjectId" IS NOT NULL
  UNION ALL SELECT 'work_item', x."id", 'space_project', x."discoveryProjectId", 'mất liên kết' FROM "work_item" x WHERE x."discoveryProjectId" IS NOT NULL
  UNION ALL SELECT 'work_item', x."id", 'crm_customer', x."customerId", 'mất liên kết' FROM "work_item" x WHERE x."customerId" IS NOT NULL
  UNION ALL SELECT 'subtask', x."id", 'work_item', x."workItemId", 'kéo theo' FROM "subtask" x WHERE x."workItemId" IS NOT NULL
  UNION ALL SELECT 'attachment', x."id", 'bug', x."bugId", 'kéo theo' FROM "attachment" x WHERE x."bugId" IS NOT NULL
  UNION ALL SELECT 'attachment', x."id", 'work_item', x."workItemId", 'kéo theo' FROM "attachment" x WHERE x."workItemId" IS NOT NULL
  UNION ALL SELECT 'attachment', x."id", 'goal', x."goalId", 'kéo theo' FROM "attachment" x WHERE x."goalId" IS NOT NULL
  UNION ALL SELECT 'time_log', x."id", 'work_item', x."workItemId", 'kéo theo' FROM "time_log" x WHERE x."workItemId" IS NOT NULL
  UNION ALL SELECT 'comment', x."id", 'bug', x."bugId", 'kéo theo' FROM "comment" x WHERE x."bugId" IS NOT NULL
  UNION ALL SELECT 'comment', x."id", 'test_case', x."testCaseId", 'kéo theo' FROM "comment" x WHERE x."testCaseId" IS NOT NULL
  UNION ALL SELECT 'comment', x."id", 'work_item', x."workItemId", 'kéo theo' FROM "comment" x WHERE x."workItemId" IS NOT NULL
  UNION ALL SELECT 'comment', x."id", 'subtask', x."subtaskId", 'kéo theo' FROM "comment" x WHERE x."subtaskId" IS NOT NULL
  UNION ALL SELECT 'comment', x."id", 'idea', x."ideaId", 'kéo theo' FROM "comment" x WHERE x."ideaId" IS NOT NULL
  UNION ALL SELECT 'comment', x."id", 'goal', x."goalId", 'kéo theo' FROM "comment" x WHERE x."goalId" IS NOT NULL
  UNION ALL SELECT 'comment', x."id", 'crm_customer', x."customerId", 'kéo theo' FROM "comment" x WHERE x."customerId" IS NOT NULL
  UNION ALL SELECT 'idea', x."id", 'goal', x."goalId", 'mất liên kết' FROM "idea" x WHERE x."goalId" IS NOT NULL
  UNION ALL SELECT 'idea', x."id", 'work_item', x."epicId", 'mất liên kết' FROM "idea" x WHERE x."epicId" IS NOT NULL
  UNION ALL SELECT 'idea', x."id", 'space_project', x."projectId", 'mất liên kết' FROM "idea" x WHERE x."projectId" IS NOT NULL
  UNION ALL SELECT 'time_block', x."id", 'work_item', x."workItemId", 'mất liên kết' FROM "time_block" x WHERE x."workItemId" IS NOT NULL
  UNION ALL SELECT 'time_block', x."id", 'subtask', x."subtaskId", 'mất liên kết' FROM "time_block" x WHERE x."subtaskId" IS NOT NULL
  UNION ALL SELECT 'time_block_comment', x."id", 'time_block', x."blockId", 'kéo theo' FROM "time_block_comment" x WHERE x."blockId" IS NOT NULL
  UNION ALL SELECT 'chat_channel', x."id", 'space_project', x."projectId", 'mất liên kết' FROM "chat_channel" x WHERE x."projectId" IS NOT NULL
  UNION ALL SELECT 'chat_message', x."id", 'chat_channel', x."channelId", 'kéo theo' FROM "chat_message" x WHERE x."channelId" IS NOT NULL
  UNION ALL SELECT 'chat_message', x."id", 'chat_message', x."parentId", 'kéo theo' FROM "chat_message" x WHERE x."parentId" IS NOT NULL
  UNION ALL SELECT 'notification', x."id", 'work_item', x."work_item_id", 'mất liên kết' FROM "notification" x WHERE x."work_item_id" IS NOT NULL
  UNION ALL SELECT 'hub_template_version', x."id", 'hub_template', x."template_id", 'kéo theo' FROM "hub_template_version" x WHERE x."template_id" IS NOT NULL
  UNION ALL SELECT 'hub_file', x."id", 'hub_company_info', x."company_info_id", 'kéo theo' FROM "hub_file" x WHERE x."company_info_id" IS NOT NULL
  UNION ALL SELECT 'hub_file', x."id", 'hub_template', x."template_id", 'kéo theo' FROM "hub_file" x WHERE x."template_id" IS NOT NULL
  UNION ALL SELECT 'hub_file', x."id", 'hub_training', x."training_id", 'kéo theo' FROM "hub_file" x WHERE x."training_id" IS NOT NULL
  UNION ALL SELECT 'hub_file', x."id", 'hub_market_update', x."market_update_id", 'kéo theo' FROM "hub_file" x WHERE x."market_update_id" IS NOT NULL
  UNION ALL SELECT 'goal', x."id", 'goal', x."parentId", 'mất liên kết' FROM "goal" x WHERE x."parentId" IS NOT NULL
  UNION ALL SELECT 'bug', x."id", 'work_item', x."workItemId", 'mất liên kết' FROM "bug" x WHERE x."workItemId" IS NOT NULL
  UNION ALL SELECT 'discussion_session', x."id", 'space_project', x."projectId", 'mất liên kết' FROM "discussion_session" x WHERE x."projectId" IS NOT NULL

),
k AS (  -- loại người tạo: bot / duyet_app (appreview, appreview.team — GIỮ như bot) / nguoi / khong_ro
  SELECT r.*,
         a."username" AS nguoi_tao,
         CASE WHEN r.tao IS NULL OR a."id" IS NULL THEN 'khong_ro'
              WHEN a.la_bot THEN 'bot'
              WHEN lower(a."username") IN ('appreview', 'appreview.team') THEN 'duyet_app'
              ELSE 'nguoi' END AS loai,
         s."key" AS space_key, s.dac_biet,
         (dk."id" IS NOT NULL) AS kenh_demo
  FROM r
  LEFT JOIN acc a ON a."id" = r.tao
  LEFT JOIN sp s ON s."id" = r.space_id
  LEFT JOIN "chat_message" cm ON r.bang = 'chat_message' AND cm."id" = r.id
  LEFT JOIN demo_kenh dk ON dk."id" = CASE WHEN r.bang = 'chat_channel' THEN r.id ELSE cm."channelId" END
),
cap AS (  -- cặp cha – con khác loại người tạo: 1 bên là người, bên kia là bot / tài khoản duyệt app
  SELECT e.con_bang, e.con_id, e.cha_bang, e.cha_id, e.kieu,
         con.loai AS con_loai, con.nguoi_tao AS con_nguoi_tao, cha.loai AS cha_loai, cha.nguoi_tao AS cha_nguoi_tao
  FROM canh e
  JOIN k con ON con.bang = e.con_bang AND con.id = e.con_id
  JOIN k cha ON cha.bang = e.cha_bang AND cha.id = e.cha_id
  WHERE (con.loai = 'nguoi' AND cha.loai IN ('bot', 'duyet_app'))
     OR (cha.loai = 'nguoi' AND con.loai IN ('bot', 'duyet_app'))
),
cap_dong AS (  -- mỗi dòng có cặp khác loại (là con, là cha hay cả hai) + mô tả tối đa 5 cặp
  SELECT d.bang, d.id, bool_or(d.la_con) AS la_con, bool_or(NOT d.la_con) AS la_cha,
         string_agg(d.mo_ta, '; ' ORDER BY d.stt) FILTER (WHERE d.stt <= 5)
           || CASE WHEN count(*) > 5 THEN '; … và ' || (count(*) - 5) || ' cặp khác' ELSE '' END AS mo_ta
  FROM (
    SELECT x.*, row_number() OVER (PARTITION BY x.bang, x.id ORDER BY x.la_con DESC, x.mo_ta) AS stt
    FROM (
      SELECT c.con_bang AS bang, c.con_id AS id, true AS la_con,
             'cha ' || c.cha_bang || ' ' || c.cha_id || ' ('
               || CASE c.cha_loai WHEN 'bot' THEN 'bot ' WHEN 'duyet_app' THEN 'duyệt app ' ELSE 'người ' END
               || c.cha_nguoi_tao || '; ' || c.kieu || ')' AS mo_ta
      FROM cap c
      UNION ALL
      SELECT c.cha_bang, c.cha_id, false,
             'con ' || c.con_bang || ' ' || c.con_id || ' ('
               || CASE c.con_loai WHEN 'bot' THEN 'bot ' WHEN 'duyet_app' THEN 'duyệt app ' ELSE 'người ' END
               || c.con_nguoi_tao || '; ' || c.kieu || ')'
      FROM cap c
    ) x
  ) d
  GROUP BY d.bang, d.id
),
nhom AS (
  SELECT k.*,
         CASE
           WHEN k.dac_biet = 'DEMO' OR k.kenh_demo THEN 'GIỮ'
           WHEN k.dac_biet = 'OGS' THEN 'CHƯA CHẮC'
           WHEN cd.id IS NOT NULL THEN 'CHƯA CHẮC'
           WHEN k.loai IN ('bot', 'duyet_app') THEN 'GIỮ'
           WHEN k.loai = 'khong_ro' THEN 'CHƯA CHẮC'
           WHEN k.ngoai_ds IS NOT NULL THEN 'CHƯA CHẮC'
           WHEN k.loai = 'nguoi' THEN 'XOÁ'
           ELSE 'CHƯA CHẮC'
         END AS nhom,
         CASE
           WHEN k.dac_biet = 'DEMO' OR k.kenh_demo THEN 'space / kênh DEMO (tài khoản duyệt app)'
           WHEN k.dac_biet = 'OGS' THEN 'gắn space OGS (backlog build OS)'
           WHEN cd.id IS NOT NULL THEN 'cặp cha – con khác loại người tạo (dòng này là '
                                       || CASE WHEN cd.la_con AND cd.la_cha THEN 'con và cha' WHEN cd.la_con THEN 'con' ELSE 'cha' END || ')'
           WHEN k.loai = 'bot' THEN 'bot tạo'
           WHEN k.loai = 'duyet_app' THEN 'tài khoản duyệt app tạo'
           WHEN k.loai = 'khong_ro' AND k.tao IS NOT NULL THEN 'không rõ người tạo (tài khoản không còn)'
           WHEN k.loai = 'khong_ro' THEN 'không rõ người tạo (cột trống' || CASE WHEN k.bang = 'notification' THEN ', không gắn việc' ELSE '' END || ')'
           WHEN k.ngoai_ds IS NOT NULL THEN k.ngoai_ds
           WHEN k.loai = 'nguoi' THEN 'người tạo'
           ELSE '?'
         END AS ly_do,
         COALESCE(cd.mo_ta, '') AS cap_cha_con
  FROM k
  LEFT JOIN cap_dong cd ON cd.bang = k.bang AND cd.id = k.id
)
INSERT INTO ogs268_phan_loai (bang, khoa, nguoi_tao, loai, nhom, ly_do, space_key, dac_biet, mo_ta, ngay_vn, ngay_tao)
SELECT n.bang, n.id, n.nguoi_tao, n.loai, n.nhom, n.ly_do, n.space_key,
       CASE WHEN n.kenh_demo THEN 'DEMO' ELSE n.dac_biet END,
       left(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
         COALESCE(n.mo_ta, ''), '\s+', ' ', 'g'),
         '[[:alnum:]._%+-]+@[[:alnum:]-]+(\.[[:alnum:]-]+)+', '[email]', 'g'),
         '\d+([.,]\d+)*\s*(k|tr|triệu|trieu|tỷ|ty|đ|vnđ|vnd)(?![[:alpha:]])', '[tiền]', 'gi'),
         '\+?\d[\d .,]{4,}\d', '[số]', 'g'), 80),
       COALESCE(to_char(n.ngay_tao AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD'), '?'),
       n.ngay_tao
FROM nhom n;

-- ── Mã gốc theo luật Anna duyệt (1 dòng có thể khớp nhiều luật — giữ cả, để thấy chồng chéo) ─────────
-- Luật 1: trang.thu, sang.nhat, binh.lt — mọi dòng nhóm XOÁ.
INSERT INTO ogs268_goc (bang, khoa, luat, nguoi, nguon)
SELECT p.bang, p.khoa, 1, lower(p.nguoi_tao), 'Luật 1: nhóm XOÁ của ' || lower(p.nguoi_tao)
FROM ogs268_phan_loai p
WHERE p.nhom = 'XOÁ' AND lower(p.nguoi_tao) IN ('trang.thu', 'sang.nhat', 'binh.lt');

-- Luật 2: an.thien — chỉ các bảng dữ liệu thử Anna nêu, nhóm XOÁ.
INSERT INTO ogs268_goc (bang, khoa, luat, nguoi, nguon)
SELECT p.bang, p.khoa, 2, 'an.thien', 'Luật 2: an.thien ' || p.bang || ' nhóm XOÁ'
FROM ogs268_phan_loai p
WHERE p.nhom = 'XOÁ' AND lower(p.nguoi_tao) = 'an.thien'
  AND p.bang IN ('chat_message', 'attendance_logs', 'fin_invoice', 'fin_contract', 'fin_expense', 'fin_bank_txn', 'notification');

-- Luật 3: khách CUS001 space FIN và mọi dòng gắn với khách (không xét nhóm — Anna duyệt đích danh; dòng bot / OGS vẫn bị PHẦN 3 bắt).
INSERT INTO ogs268_goc (bang, khoa, luat, nguoi, nguon)
WITH RECURSIVE
kh AS (
  SELECT c."id" FROM "crm_customer" c JOIN "space" s ON s."id" = c."spaceId"
  WHERE upper(s."key") = 'FIN' AND c."code" = 'CUS001'
),
nh AS (SELECT b."id" FROM "customer_brand" b WHERE b."customer_id" IN (SELECT kh."id" FROM kh)),
viec AS (
  SELECT w."id" FROM "work_item" w JOIN "space" s ON s."id" = w."spaceId"
  WHERE upper(s."key") = 'FIN'
    AND (w."customerId" IN (SELECT kh."id" FROM kh)
         OR w."brand_id" IN (SELECT nh."id" FROM nh)
         OR w."id" IN (SELECT x."workItemId" FROM "crm_customer_work_item" x WHERE x."customerId" IN (SELECT kh."id" FROM kh)))
  UNION
  SELECT c."id" FROM "work_item" c JOIN viec v ON c."parentId" = v."id"   -- việc con mọi tầng
),
ds AS (
            SELECT 'crm_customer'::text AS bang, kh."id"::text AS khoa, 'Luật 3: CUS001 — khách'::text AS nguon FROM kh
  UNION ALL SELECT 'customer_brand', nh."id", 'Luật 3: CUS001 — nhãn hàng của khách' FROM nh
  UNION ALL SELECT 'work_item', viec."id", 'Luật 3: CUS001 — việc gắn khách / nhãn, kèm việc con' FROM viec
  UNION ALL SELECT 'notification', n."id", 'Luật 3: CUS001 — thông báo của các việc trên'
            FROM "notification" n WHERE n."work_item_id" IN (SELECT viec."id" FROM viec)
)
SELECT DISTINCT ds.bang, ds.khoa, 3, 'CUS001', ds.nguon FROM ds;

-- ── Mốc thời gian cho dòng gốc (mọi luật, kể cả CUS001): chỉ dòng tạo TRƯỚC mốc mới là mã sẽ xoá ─────────
--    Dòng tạo từ mốc trở đi: truoc_moc = false → GIỮ (chỉ đếm ở PHẦN 1a / 1b, không dò dây chuyền).
DO $$
DECLARE
  b record;
  v_cot text;
BEGIN
  FOR b IN SELECT DISTINCT g.bang FROM ogs268_goc g LOOP
    v_cot := pg_temp.ogs268_cot_tao(b.bang);
    IF v_cot IS NOT NULL THEN
      EXECUTE format(
        'UPDATE ogs268_goc g SET ngay_tao = c.%1$I::timestamptz, nguon_ngay = %1$L
         FROM public.%2$I c WHERE g.bang = %2$L AND g.khoa = %3$s',
        v_cot, b.bang, pg_temp.ogs268_khoa(b.bang, 'c'));
    END IF;
  END LOOP;
  -- Bảng gốc không có cột ngày tạo: lấy cột thời gian file 01 dùng cho bảng đó
  UPDATE ogs268_goc g SET ngay_tao = p.ngay_tao, nguon_ngay = 'thời gian file 01 (bảng không có cột ngày tạo)'
  FROM ogs268_phan_loai p
  WHERE g.ngay_tao IS NULL AND g.nguon_ngay IS NULL AND p.bang = g.bang AND p.khoa = g.khoa;
  -- Không rõ ngày tạo → không xoá (GIỮ), đếm vào cột "từ mốc bị loại"
  UPDATE ogs268_goc g SET truoc_moc = COALESCE(g.ngay_tao < pg_temp.ogs268_moc(), false);
END $$;

-- ── Dò dây chuyền theo khoá ngoại thật trong DB (mọi tầng) ─────────────────────────────────────────────
-- Mỗi tầng: với mọi khoá ngoại trỏ VÀO bảng có dòng bị xoá ở tầng trước, tìm dòng con:
--   ON DELETE CASCADE → "kéo theo" (xoá theo, dò tiếp) · RESTRICT / NO ACTION → "chặn xoá" (phải xoá trước, dò tiếp) ·
--   SET NULL / SET DEFAULT → "mất liên kết" (dòng còn, cột trỏ bị đặt trống, không dò tiếp).
-- nhanh = dòng thuộc dây chuyền của CUS001 (luật 3) hay của luật 1 / 2.
DO $$
DECLARE
  v_tang int := 0;
  fk record;
  v_noi text;
  v_kieu text;
  v_bang text;
  v_cot text;
BEGIN
  INSERT INTO ogs268_cay (bang, khoa, kieu, tang, nhanh, ngay_tao, nguon_ngay)
  SELECT g.bang, g.khoa, 'gốc', 0, CASE WHEN bool_or(g.luat = 3) THEN 'CUS001' ELSE 'luật 1/2' END, min(g.ngay_tao), min(g.nguon_ngay)
  FROM ogs268_goc g WHERE g.truoc_moc GROUP BY g.bang, g.khoa;

  LOOP
    FOR fk IN
      SELECT con.conname::text AS ten, cc.relname::text AS con_bang, pc.relname::text AS cha_bang, con.confdeltype::text AS xoa,
             (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(con.conkey) WITH ORDINALITY k(attnum, ord)
                JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = k.attnum) AS con_cot,
             (SELECT array_agg(a.attname::text ORDER BY k.ord) FROM unnest(con.confkey) WITH ORDINALITY k(attnum, ord)
                JOIN pg_attribute a ON a.attrelid = con.confrelid AND a.attnum = k.attnum) AS cha_cot
      FROM pg_constraint con
      JOIN pg_class cc ON cc.oid = con.conrelid JOIN pg_namespace cn ON cn.oid = cc.relnamespace AND cn.nspname = 'public'
      JOIN pg_class pc ON pc.oid = con.confrelid JOIN pg_namespace pn ON pn.oid = pc.relnamespace AND pn.nspname = 'public'
      WHERE con.contype = 'f'
        AND pc.relname IN (SELECT DISTINCT t.bang FROM ogs268_cay t WHERE t.tang = v_tang AND t.kieu <> 'mất liên kết')
      ORDER BY 2, 1
    LOOP
      v_kieu := CASE fk.xoa WHEN 'c' THEN 'kéo theo' WHEN 'n' THEN 'mất liên kết' WHEN 'd' THEN 'mất liên kết' ELSE 'chặn xoá' END;
      SELECT string_agg(format('c.%I = p.%I', x.cc, x.pc), ' AND ') INTO v_noi FROM unnest(fk.con_cot, fk.cha_cot) AS x(cc, pc);
      EXECUTE format(
        'INSERT INTO ogs268_cay (bang, khoa, kieu, cha_bang, cha_khoa, rang_buoc, cot, tang, nhanh)
         SELECT DISTINCT ON (%5$s) %1$L, %5$s, %3$L, %2$L, t.khoa, %4$L, %6$L, %7$s, t.nhanh
         FROM public.%1$I c
         JOIN public.%2$I p ON %8$s
         JOIN ogs268_cay t ON t.bang = %2$L AND t.khoa = %9$s AND t.tang = %10$s AND t.kieu <> ''mất liên kết''
         WHERE NOT EXISTS (SELECT 1 FROM ogs268_cay x WHERE x.bang = %1$L AND x.khoa = %5$s
                             AND CASE WHEN %3$L = ''mất liên kết'' THEN x.kieu = ''mất liên kết'' AND x.cot = %6$L
                                      ELSE x.kieu <> ''mất liên kết'' END)',
        fk.con_bang, fk.cha_bang, v_kieu, fk.ten, pg_temp.ogs268_khoa(fk.con_bang, 'c'), array_to_string(fk.con_cot, ','),
        v_tang + 1, v_noi, pg_temp.ogs268_khoa(fk.cha_bang, 'p'), v_tang);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM ogs268_cay t WHERE t.tang = v_tang + 1 AND t.kieu <> 'mất liên kết');
    v_tang := v_tang + 1;
    IF v_tang > 60 THEN
      RAISE EXCEPTION 'Dây chuyền sâu hơn 60 tầng — có vòng lặp lạ. Dừng, báo Dev.';
    END IF;
  END LOOP;

  -- Ngày tạo của dòng con: cột ngày tạo của chính bảng; bảng không có cột đó → theo dòng cha gần nhất (dò từ tầng trên xuống)
  FOR v_bang IN SELECT DISTINCT t.bang FROM ogs268_cay t WHERE t.tang > 0 LOOP
    v_cot := pg_temp.ogs268_cot_tao(v_bang);
    IF v_cot IS NOT NULL THEN
      EXECUTE format(
        'UPDATE ogs268_cay t SET ngay_tao = c.%1$I::timestamptz, nguon_ngay = %1$L
         FROM public.%2$I c WHERE t.tang > 0 AND t.bang = %2$L AND t.khoa = %3$s',
        v_cot, v_bang, pg_temp.ogs268_khoa(v_bang, 'c'));
    END IF;
  END LOOP;
  FOR i IN 1 .. (SELECT COALESCE(max(t.tang), 0) FROM ogs268_cay t) LOOP
    UPDATE ogs268_cay t
    SET ngay_tao = p.ngay_tao,
        nguon_ngay = 'theo dòng cha ' || p.bang || CASE WHEN p.nguon_ngay LIKE 'theo dòng cha %' THEN ' (' || p.nguon_ngay || ')' ELSE '' END
    FROM ogs268_cay p
    WHERE t.tang = i AND t.ngay_tao IS NULL AND t.nguon_ngay IS NULL
      AND p.tang = i - 1 AND p.bang = t.cha_bang AND p.khoa = t.cha_khoa AND p.kieu <> 'mất liên kết';
  END LOOP;

  -- Dòng sẽ bị xoá (mỗi dòng 1 lần, lấy lần gặp đầu) và dòng chỉ bị đặt trống cột trỏ (không tính dòng đã bị xoá)
  INSERT INTO ogs268_xoa (bang, khoa, kieu, tang, cha_bang, cha_khoa, rang_buoc, nhanh, ngay_tao, nguon_ngay)
  SELECT DISTINCT ON (t.bang, t.khoa) t.bang, t.khoa, t.kieu, t.tang, t.cha_bang, t.cha_khoa, t.rang_buoc, t.nhanh,
         t.ngay_tao, t.nguon_ngay
  FROM ogs268_cay t WHERE t.kieu <> 'mất liên kết'
  ORDER BY t.bang, t.khoa, t.tang, (t.nhanh = 'CUS001') DESC;

  INSERT INTO ogs268_mlk (bang, khoa, cot, cha_bang, cha_khoa, rang_buoc, ngay_tao, nguon_ngay)
  SELECT t.bang, t.khoa, t.cot, t.cha_bang, t.cha_khoa, t.rang_buoc, t.ngay_tao, t.nguon_ngay
  FROM ogs268_cay t
  WHERE t.kieu = 'mất liên kết'
    AND NOT EXISTS (SELECT 1 FROM ogs268_xoa x WHERE x.bang = t.bang AND x.khoa = t.khoa);
END $$;

-- ── Người tạo của dòng bị xoá / mất liên kết ở bảng file 01 không liệt kê (bảng con: theo cột người tạo nếu có) ─────
--    và các dòng phụ trỏ tới khách / dự án / đầu mối (để bắt dòng nối bị xoá mà khách / dự án vẫn giữ).
DO $$
DECLARE
  b record;
  c record;
BEGIN
  FOR b IN
    SELECT DISTINCT d.bang FROM (SELECT x.bang FROM ogs268_xoa x UNION SELECT m.bang FROM ogs268_mlk m) d
    WHERE d.bang NOT IN (SELECT DISTINCT p.bang FROM ogs268_phan_loai p)
  LOOP
    FOR c IN
      SELECT a.attname::text AS cot, pc.relname::text AS toi
      FROM pg_constraint con
      JOIN pg_class cc ON cc.oid = con.conrelid JOIN pg_namespace cn ON cn.oid = cc.relnamespace AND cn.nspname = 'public'
      JOIN pg_class pc ON pc.oid = con.confrelid
      JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
      WHERE con.contype = 'f' AND cc.relname = b.bang AND array_length(con.conkey, 1) = 1
        AND ((con.confrelid = 'public."user"'::regclass
              AND a.attname IN ('createdById', 'created_by_id', 'created_by', 'createdBy', 'authorId', 'author_id',
                                'uploadedById', 'uploaded_by_id', 'uploaded_by', 'reporterId', 'reporter_id'))
          OR pc.relname IN ('crm_customer', 'crm_customer_contact', 'space_project'))
    LOOP
      IF c.toi = 'user' THEN
        EXECUTE format(
          'INSERT INTO ogs268_tao (bang, khoa, cot, nguoi_tao, loai)
           SELECT %1$L, %2$s, %3$L, u.username, u.loai FROM public.%1$I c JOIN ogs268_acc u ON u.id = c.%3$I::text
           WHERE %2$s IN (SELECT x.khoa FROM ogs268_xoa x WHERE x.bang = %1$L UNION SELECT m.khoa FROM ogs268_mlk m WHERE m.bang = %1$L)',
          b.bang, pg_temp.ogs268_khoa(b.bang, 'c'), c.cot);
      ELSE
        EXECUTE format(
          'INSERT INTO ogs268_noi (bang, khoa, cot, toi_bang, toi_khoa)
           SELECT %1$L, %2$s, %3$L, %4$L, c.%3$I::text FROM public.%1$I c
           WHERE c.%3$I IS NOT NULL AND %2$s IN (SELECT x.khoa FROM ogs268_xoa x WHERE x.bang = %1$L)',
          b.bang, pg_temp.ogs268_khoa(b.bang, 'c'), c.cot, c.toi);
      END IF;
    END LOOP;
  END LOOP;
END $$;

-- ══ MỐC — in lại mốc thời gian để soát ════════════════════════════════════════════════════════════
SELECT 'MỐC — chỉ xoá dòng tạo TRƯỚC' AS phan, to_char(pg_temp.ogs268_moc(), 'YYYY-MM-DD HH24:MI:SS') || ' UTC' AS moc_utc,
       pg_temp.ogs268_vn(pg_temp.ogs268_moc()) || ' giờ VN' AS moc_vn;

-- ══ PHẦN 0 — Khách CUS001 ở space FIN (phải đúng 1 dòng, truoc_moc = có) ═════════════════════════════
SELECT 'PHẦN 0 — khách CUS001 space FIN' AS phan, c."id", c."code", c."name", s."key" AS space, u."username" AS nguoi_tao,
       pg_temp.ogs268_vn(c."createdAt"::timestamptz) AS ngay_tao_vn,
       CASE WHEN c."createdAt"::timestamptz < pg_temp.ogs268_moc() THEN 'có' ELSE 'KHÔNG (tạo từ mốc → giữ)' END AS truoc_moc,
       (SELECT count(*) FROM "customer_brand" b WHERE b."customer_id" = c."id") AS so_nhan_hang,
       (SELECT count(*) FROM ogs268_goc g WHERE g.luat = 3 AND g.bang = 'work_item' AND g.truoc_moc) AS so_viec_truoc_moc,
       (SELECT count(*) FROM ogs268_goc g WHERE g.luat = 3 AND g.bang = 'work_item' AND NOT g.truoc_moc) AS so_viec_tu_moc_bi_loai
FROM "crm_customer" c JOIN "space" s ON s."id" = c."spaceId" LEFT JOIN "user" u ON u."id" = c."createdById"
WHERE upper(s."key") = 'FIN' AND c."code" = 'CUS001';

-- ══ PHẦN 1 — MÃ SẼ XOÁ (gốc, CHỈ dòng tạo trước mốc) ═══════════════════════════════════════════════
-- 1a. Mỗi nhóm 3 số: trước mốc (sẽ xoá) · từ mốc bị loại (GIỮ) · số đếm ngày 25/12 (đối chiếu).
--     so_truoc_moc phải ≤ so_ngay_25_12; nhỏ hơn là bình thường (dòng đã bị xoá / đổi sau 25/12).
WITH mong_doi (thu_tu, luat, nguoi, bang, so_duyet) AS (VALUES
  (1, 1, 'trang.thu', '(mọi bảng)', 37), (2, 1, 'sang.nhat', '(mọi bảng)', 8), (3, 1, 'binh.lt', '(mọi bảng)', 6),
  (4, 2, 'an.thien', 'chat_message', 40), (5, 2, 'an.thien', 'attendance_logs', 2), (6, 2, 'an.thien', 'fin_invoice', 2),
  (7, 2, 'an.thien', 'fin_contract', 1), (8, 2, 'an.thien', 'fin_expense', 1), (9, 2, 'an.thien', 'fin_bank_txn', 1),
  (10, 2, 'an.thien', 'notification', 12), (11, 3, 'CUS001', 'crm_customer', 1)
)
SELECT 'PHẦN 1a — số theo mốc' AS phan, d.nguoi, d.bang, d.so_truoc_moc, d.so_tu_moc_bi_loai, d.so_ngay_25_12,
       CASE WHEN d.so_truoc_moc <= d.so_ngay_25_12 THEN 'đúng (≤ số 25/12)' ELSE 'LỚN HƠN số 25/12 — báo Dev' END AS kiem
FROM (
  SELECT m.thu_tu, m.nguoi, m.bang, m.so_duyet AS so_ngay_25_12,
         count(*) FILTER (WHERE g.truoc_moc) AS so_truoc_moc,
         count(*) FILTER (WHERE g.khoa IS NOT NULL AND NOT g.truoc_moc) AS so_tu_moc_bi_loai
  FROM mong_doi m
  LEFT JOIN ogs268_goc g ON g.luat = m.luat AND g.nguoi = m.nguoi AND (m.bang = '(mọi bảng)' OR g.bang = m.bang)
  GROUP BY m.thu_tu, m.nguoi, m.bang, m.so_duyet
) d
ORDER BY d.thu_tu;

-- 1b. Đếm theo luật × bảng (luật 3 không có số duyệt sẵn — xem để biết CUS001 kéo theo bao nhiêu)
SELECT 'PHẦN 1b — đếm theo luật × bảng' AS phan, g.nguon, g.bang,
       count(*) FILTER (WHERE g.truoc_moc) AS so_truoc_moc, count(*) FILTER (WHERE NOT g.truoc_moc) AS so_tu_moc_bi_loai
FROM ogs268_goc g GROUP BY g.luat, g.nguon, g.bang ORDER BY g.luat, g.nguon, g.bang;

-- 1c. Từng mã gốc (1 mã khớp nhiều luật thì cột luat ghi đủ)
SELECT 'PHẦN 1c — mã gốc' AS phan, g.bang, g.khoa AS ma, string_agg(g.nguon, ' + ' ORDER BY g.luat) AS luat,
       min(p.nguoi_tao) AS nguoi_tao, min(p.nhom) AS nhom_file01, min(p.space_key) AS space,
       pg_temp.ogs268_vn(min(g.ngay_tao)) AS ngay_tao_vn, min(p.mo_ta) AS mo_ta_da_che
FROM ogs268_goc g LEFT JOIN ogs268_phan_loai p ON p.bang = g.bang AND p.khoa = g.khoa
WHERE g.truoc_moc
GROUP BY g.bang, g.khoa
ORDER BY min(g.luat), min(g.nguoi), g.bang, min(g.ngay_tao), g.khoa;

-- 1d. Mã gọn theo bảng (Dev chép vào 02 / 03)
SELECT 'PHẦN 1d — mã gọn' AS phan, d.bang, count(*) AS so_dong, string_agg(quote_literal(d.khoa), ',' ORDER BY d.khoa) AS ma
FROM (SELECT DISTINCT g.bang, g.khoa FROM ogs268_goc g WHERE g.truoc_moc) d
GROUP BY d.bang ORDER BY d.bang;

-- ══ PHẦN 2 — DÒNG CON BỊ KÉO THEO / MẤT LIÊN KẾT ══════════════════════════════════════════════════
-- 2a. Tổng theo bảng (số 03 sẽ so: tong_bi_xoa = gốc + kéo theo + chặn xoá)
SELECT 'PHẦN 2a — tổng theo bảng' AS phan, t.bang,
       sum(t.goc) AS goc, sum(t.keo_theo) AS keo_theo, sum(t.chan_xoa) AS chan_xoa,
       sum(t.goc + t.keo_theo + t.chan_xoa) AS tong_bi_xoa, sum(t.mat_lien_ket) AS mat_lien_ket,
       sum(t.tu_moc) AS dong_con_tu_moc
FROM (
  SELECT x.bang, (x.kieu = 'gốc')::int AS goc, (x.kieu = 'kéo theo')::int AS keo_theo, (x.kieu = 'chặn xoá')::int AS chan_xoa,
         0 AS mat_lien_ket, (x.kieu <> 'gốc' AND (x.ngay_tao IS NULL OR x.ngay_tao >= pg_temp.ogs268_moc()))::int AS tu_moc
  FROM ogs268_xoa x
  UNION ALL
  SELECT m.bang, 0, 0, 0, 1, (m.ngay_tao IS NULL OR m.ngay_tao >= pg_temp.ogs268_moc())::int FROM ogs268_mlk m
) t
GROUP BY t.bang ORDER BY t.bang;

-- 2b. Từng dòng con (không gồm dòng gốc ở PHẦN 1c)
SELECT 'PHẦN 2b — dòng con' AS phan, d.bang, d.ma, d.kieu, d.tang, d.cha_bang, d.cha_ma, d.rang_buoc, d.cot, d.nhanh,
       COALESCE(p.nguoi_tao, tc.nguoi_tao) AS nguoi_tao, p.nhom AS nhom_file01, p.space_key AS space,
       pg_temp.ogs268_vn(d.ngay_tao) AS ngay_tao_vn, d.nguon_ngay,
       CASE WHEN d.ngay_tao < pg_temp.ogs268_moc() THEN 'trước mốc' ELSE 'TỪ MỐC (chạm GIỮ)' END AS so_voi_moc,
       p.mo_ta AS mo_ta_da_che
FROM (
  SELECT x.bang, x.khoa AS ma, x.kieu, x.tang, x.cha_bang, x.cha_khoa AS cha_ma, x.rang_buoc, NULL::text AS cot, x.nhanh,
         x.ngay_tao, x.nguon_ngay
  FROM ogs268_xoa x WHERE x.kieu <> 'gốc'
  UNION ALL
  SELECT m.bang, m.khoa, 'mất liên kết', NULL, m.cha_bang, m.cha_khoa, m.rang_buoc, m.cot, NULL, m.ngay_tao, m.nguon_ngay
  FROM ogs268_mlk m
) d
LEFT JOIN ogs268_phan_loai p ON p.bang = d.bang AND p.khoa = d.ma
LEFT JOIN LATERAL (SELECT min(t.nguoi_tao) AS nguoi_tao FROM ogs268_tao t WHERE t.bang = d.bang AND t.khoa = d.ma) tc ON true
ORDER BY d.kieu, d.bang, d.tang NULLS LAST, d.cha_bang, d.cha_ma, d.ma;

-- ══ PHẦN 3 — CHẠM DỮ LIỆU GIỮ (PHẢI RỖNG) ═════════════════════════════════════════════════════════
WITH
loai_dong AS (  -- người tạo của mọi dòng bị xoá / mất liên kết: theo file 01, không có thì theo cột người tạo của bảng con
  SELECT d.bang, d.khoa,
         COALESCE(p.loai, tc.loai) AS loai, COALESCE(p.nguoi_tao, tc.nguoi_tao) AS nguoi_tao,
         p.nhom, p.ly_do, p.space_key, p.dac_biet, (p.bang IS NOT NULL) AS co_phan_loai,
         d.bang IN (SELECT DISTINCT q.bang FROM ogs268_phan_loai q) AS bang_file01
  FROM (SELECT x.bang, x.khoa FROM ogs268_xoa x UNION SELECT m.bang, m.khoa FROM ogs268_mlk m) d
  LEFT JOIN ogs268_phan_loai p ON p.bang = d.bang AND p.khoa = d.khoa
  LEFT JOIN LATERAL (
    SELECT min(t.nguoi_tao) AS nguoi_tao,
           CASE WHEN bool_or(t.loai = 'bot') THEN 'bot' WHEN bool_or(t.loai = 'duyet_app') THEN 'duyet_app' ELSE min(t.loai) END AS loai
    FROM ogs268_tao t WHERE t.bang = d.bang AND t.khoa = d.khoa
  ) tc ON true
),
kh_xoa AS (SELECT x.khoa FROM ogs268_xoa x WHERE x.bang = 'crm_customer'),
cham (ly_do_cham, bang, ma, kieu, cha_bang, cha_ma, nguoi_tao, nhom_file01, space, ngay_tao) AS (
  -- (1) Dòng do bot / tài khoản duyệt app tạo bị xoá
  SELECT 'Dòng do bot / tài khoản duyệt app tạo bị xoá', x.bang, x.khoa, x.kieu, x.cha_bang, x.cha_khoa, l.nguoi_tao, l.nhom, l.space_key,
         x.ngay_tao
  FROM ogs268_xoa x JOIN loai_dong l ON l.bang = x.bang AND l.khoa = x.khoa
  WHERE l.loai IN ('bot', 'duyet_app')
  UNION ALL
  -- (2) Dòng backlog OGS / space DEMO bị xoá
  SELECT 'Dòng ' || l.dac_biet || ' bị xoá (' || CASE l.dac_biet WHEN 'OGS' THEN 'backlog OGS' ELSE 'dữ liệu duyệt app' END || ')',
         x.bang, x.khoa, x.kieu, x.cha_bang, x.cha_khoa, l.nguoi_tao, l.nhom, l.space_key, x.ngay_tao
  FROM ogs268_xoa x JOIN loai_dong l ON l.bang = x.bang AND l.khoa = x.khoa
  WHERE l.dac_biet IN ('OGS', 'DEMO')
  UNION ALL
  -- (3) Khách / đầu mối / dự án được giữ bị xoá (khách CUS001 và đầu mối của CUS001 được phép)
  SELECT 'Khách / đầu mối / dự án được giữ bị xoá', x.bang, x.khoa, x.kieu, x.cha_bang, x.cha_khoa, l.nguoi_tao, l.nhom, l.space_key,
         x.ngay_tao
  FROM ogs268_xoa x JOIN loai_dong l ON l.bang = x.bang AND l.khoa = x.khoa
  WHERE x.bang = 'space_project'
     OR (x.bang = 'crm_customer'
         AND NOT EXISTS (SELECT 1 FROM ogs268_goc g WHERE g.luat = 3 AND g.truoc_moc AND g.bang = 'crm_customer' AND g.khoa = x.khoa))
     OR (x.bang = 'crm_customer_contact'
         AND NOT EXISTS (SELECT 1 FROM "crm_customer_contact" cc
                         JOIN ogs268_goc g ON g.luat = 3 AND g.truoc_moc AND g.bang = 'crm_customer' AND g.khoa = cc."customerId"
                         WHERE cc."id"::text = x.khoa))
  UNION ALL
  -- (4) Dòng "chặn xoá" ngoài danh sách gốc: muốn xoá dòng cha thì phải xoá dòng này — Anna chưa duyệt
  SELECT 'Dòng chặn xoá chưa được duyệt (phải xoá nó thì mới xoá được dòng cha)', x.bang, x.khoa, x.kieu, x.cha_bang, x.cha_khoa,
         l.nguoi_tao, l.nhom, l.space_key, x.ngay_tao
  FROM ogs268_xoa x JOIN loai_dong l ON l.bang = x.bang AND l.khoa = x.khoa
  WHERE x.kieu = 'chặn xoá'
  UNION ALL
  -- (5) Dòng nghiệp vụ (bảng file 01) bị kéo theo mà không nằm trong danh sách gốc, ngoài dây chuyền CUS001:
  --     dữ liệu GIỮ / CHƯA CHẮC / của người khác (vd tin trả lời của người khác hoặc bot, bình luận an.thien trên việc của trang.thu)
  SELECT CASE WHEN x.bang = 'chat_message' THEN 'Tin trả lời ngoài danh sách bị xoá theo tin gốc'
              ELSE 'Dòng ngoài danh sách bị kéo theo (nhóm ' || COALESCE(l.nhom, 'không phân loại') || ')' END,
         x.bang, x.khoa, x.kieu, x.cha_bang, x.cha_khoa, l.nguoi_tao, l.nhom, l.space_key, x.ngay_tao
  FROM ogs268_xoa x JOIN loai_dong l ON l.bang = x.bang AND l.khoa = x.khoa
  WHERE x.kieu = 'kéo theo' AND l.bang_file01 AND x.nhanh <> 'CUS001'
  UNION ALL
  -- (6) Dòng nối (bảng phụ) bị xoá theo mà trỏ tới khách / đầu mối / dự án vẫn giữ
  SELECT 'Dòng nối tới ' || n.toi_bang || ' ' || n.toi_khoa || ' (được giữ) bị xoá theo — cột ' || n.cot,
         x.bang, x.khoa, x.kieu, x.cha_bang, x.cha_khoa, NULL, NULL, NULL, x.ngay_tao
  FROM ogs268_noi n JOIN ogs268_xoa x ON x.bang = n.bang AND x.khoa = n.khoa
  WHERE x.kieu <> 'gốc'
    AND NOT EXISTS (SELECT 1 FROM ogs268_xoa y WHERE y.bang = n.toi_bang AND y.khoa = n.toi_khoa)
  UNION ALL
  -- (7) Dòng được giữ bị đặt trống cột trỏ: khách / đầu mối / dự án, dòng bot / duyệt app tạo, dòng OGS / DEMO
  SELECT 'Dòng được giữ bị đặt trống cột ' || m.cot || ' (mất liên kết)', m.bang, m.khoa, 'mất liên kết', m.cha_bang, m.cha_khoa,
         l.nguoi_tao, l.nhom, l.space_key, m.ngay_tao
  FROM ogs268_mlk m JOIN loai_dong l ON l.bang = m.bang AND l.khoa = m.khoa
  WHERE m.bang IN ('crm_customer', 'crm_customer_contact', 'space_project')
     OR l.loai IN ('bot', 'duyet_app') OR l.dac_biet IN ('OGS', 'DEMO')
  UNION ALL
  -- (8) Khách CUS001 ở space FIN không đúng 1 dòng
  SELECT 'Khách CUS001 ở space FIN có ' || count(*) || ' dòng (phải đúng 1)', 'crm_customer', string_agg(g.khoa, ','), 'gốc',
         NULL, NULL, NULL, NULL, 'FIN', min(g.ngay_tao)
  FROM ogs268_goc g WHERE g.luat = 3 AND g.bang = 'crm_customer'
  HAVING count(*) <> 1
  UNION ALL
  -- (9) Dòng con tạo TỪ MỐC trở đi bị xoá theo / chặn xoá khi xoá dòng gốc (mốc áp cho cả dây chuyền; ngày tạo không rõ cũng tính)
  SELECT 'Dòng con tạo từ mốc 25/12 16:17 bị ' || CASE x.kieu WHEN 'kéo theo' THEN 'xoá theo' ELSE 'chặn xoá (phải xoá nó trước)' END
           || ' — ngày tạo ' || COALESCE(x.nguon_ngay, 'không rõ'),
         x.bang, x.khoa, x.kieu, x.cha_bang, x.cha_khoa, l.nguoi_tao, l.nhom, l.space_key, x.ngay_tao
  FROM ogs268_xoa x JOIN loai_dong l ON l.bang = x.bang AND l.khoa = x.khoa
  WHERE x.kieu <> 'gốc' AND (x.ngay_tao IS NULL OR x.ngay_tao >= pg_temp.ogs268_moc())
  UNION ALL
  SELECT 'Dòng tạo từ mốc 25/12 16:17 bị đặt trống cột ' || m.cot || ' (mất liên kết) — ngày tạo ' || COALESCE(m.nguon_ngay, 'không rõ'),
         m.bang, m.khoa, 'mất liên kết', m.cha_bang, m.cha_khoa, l.nguoi_tao, l.nhom, l.space_key, m.ngay_tao
  FROM ogs268_mlk m JOIN loai_dong l ON l.bang = m.bang AND l.khoa = m.khoa
  WHERE m.ngay_tao IS NULL OR m.ngay_tao >= pg_temp.ogs268_moc()
  UNION ALL
  -- (10) Phòng hờ: dòng gốc tạo từ mốc lọt vào danh sách xoá (không được xảy ra)
  SELECT 'Dòng gốc tạo từ mốc lọt vào danh sách xoá — báo Dev', x.bang, x.khoa, x.kieu, NULL, NULL, l.nguoi_tao, l.nhom, l.space_key,
         x.ngay_tao
  FROM ogs268_xoa x JOIN loai_dong l ON l.bang = x.bang AND l.khoa = x.khoa
  WHERE x.kieu = 'gốc' AND (x.ngay_tao IS NULL OR x.ngay_tao >= pg_temp.ogs268_moc())
)
SELECT 'PHẦN 3 — CHẠM DỮ LIỆU GIỮ' AS phan, c.ly_do_cham, c.bang, c.ma, c.kieu, c.cha_bang, c.cha_ma, c.nguoi_tao, c.nhom_file01, c.space,
       pg_temp.ogs268_vn(c.ngay_tao) AS ngay_tao_vn
FROM cham c
ORDER BY c.ly_do_cham, c.bang, c.ma;

-- ══ PHẦN 4 — ĐẾM DỮ LIỆU GIỮ HIỆN TẠI (03 đếm lại sau khi xoá, phải bằng) ═════════════════════════
SELECT 'PHẦN 4 — dữ liệu GIỮ hiện tại' AS phan, x.muc, x.so_anna_neu, x.so_hien_tai FROM (
            SELECT 1 AS thu_tu, 'Khách space CRM do an.thien tạo' AS muc, '24' AS so_anna_neu,
                   (SELECT count(*) FROM "crm_customer" c JOIN "space" s ON s."id" = c."spaceId" JOIN "user" u ON u."id" = c."createdById"
                    WHERE upper(s."key") = 'CRM' AND lower(u."username") = 'an.thien') AS so_hien_tai
  UNION ALL SELECT 2, 'Khách space CRM (mọi người tạo)', '', (SELECT count(*) FROM "crm_customer" c JOIN "space" s ON s."id" = c."spaceId" WHERE upper(s."key") = 'CRM')
  UNION ALL SELECT 3, 'Khách (mọi space, trừ CUS001 FIN)', '',
                   (SELECT count(*) FROM "crm_customer" c WHERE NOT EXISTS (SELECT 1 FROM ogs268_goc g WHERE g.luat = 3 AND g.truoc_moc AND g.bang = 'crm_customer' AND g.khoa = c."id"))
  UNION ALL SELECT 4, 'Đầu mối khách (crm_customer_contact) của khách do an.thien tạo', '16',
                   (SELECT count(*) FROM "crm_customer_contact" x JOIN "crm_customer" c ON c."id" = x."customerId" JOIN "user" u ON u."id" = c."createdById"
                    WHERE lower(u."username") = 'an.thien'
                      AND NOT EXISTS (SELECT 1 FROM ogs268_goc g WHERE g.luat = 3 AND g.truoc_moc AND g.bang = 'crm_customer' AND g.khoa = c."id"))
  UNION ALL SELECT 5, 'Đầu mối khách (mọi khách, trừ của CUS001 FIN)', '',
                   (SELECT count(*) FROM "crm_customer_contact" x WHERE NOT EXISTS (SELECT 1 FROM ogs268_goc g WHERE g.luat = 3 AND g.truoc_moc AND g.bang = 'crm_customer' AND g.khoa = x."customerId"))
  UNION ALL SELECT 6, 'Dự án (space_project) do an.thien tạo', '19',
                   (SELECT count(*) FROM "space_project" p JOIN "user" u ON u."id" = p."createdById" WHERE lower(u."username") = 'an.thien')
  UNION ALL SELECT 7, 'Dự án (mọi người tạo)', '', (SELECT count(*) FROM "space_project")
  UNION ALL SELECT 8, 'Company Hub: hub_company_info an.thien sửa cuối', '',
                   (SELECT count(*) FROM "hub_company_info" h JOIN "user" u ON u."id" = h."updated_by_id" WHERE lower(u."username") = 'an.thien')
  UNION ALL SELECT 9, 'Company Hub: hub_market_update an.thien sửa cuối', '',
                   (SELECT count(*) FROM "hub_market_update" h JOIN "user" u ON u."id" = h."updated_by_id" WHERE lower(u."username") = 'an.thien')
  UNION ALL SELECT 10, 'Company Hub: hub_training an.thien sửa cuối (không tính bài mẫu)', '13',
                   (SELECT count(*) FROM "hub_training" h JOIN "user" u ON u."id" = h."updated_by_id" WHERE lower(u."username") = 'an.thien' AND h."seed_key" IS NULL)
  UNION ALL SELECT 11, 'Lô nhập (import_batch) an.thien', '2',
                   (SELECT count(*) FROM "import_batch" b JOIN "user" u ON u."id" = b."confirmedById" OR (b."confirmedById" IS NULL AND u."username" = b."createdBy")
                    WHERE lower(u."username") = 'an.thien')
  UNION ALL SELECT 12, 'Bình luận do an.thien viết', '2',
                   (SELECT count(*) FROM "comment" c JOIN "user" u ON u."id" = c."authorId" WHERE lower(u."username") = 'an.thien')
  UNION ALL SELECT 13, 'Brief khách (crm_customer_brief) / phiên bản brief', '',
                   (SELECT count(*) FROM "crm_customer_brief") + (SELECT count(*) FROM "crm_customer_brief_version")
  UNION ALL SELECT 14, 'Nhãn hàng space CRM', '',
                   (SELECT count(*) FROM "customer_brand" b JOIN "crm_customer" c ON c."id" = b."customer_id" JOIN "space" s ON s."id" = c."spaceId" WHERE upper(s."key") = 'CRM')
  UNION ALL SELECT 15, 'Tài khoản (user)', '', (SELECT count(*) FROM "user")
  UNION ALL SELECT 16, 'Tài khoản bot (vai SYSTEM hoặc có token agent)', '', (SELECT count(*) FROM ogs268_acc a WHERE a.loai = 'bot')
  UNION ALL SELECT 17, 'Token agent (agent_token)', '', (SELECT count(*) FROM "agent_token")
  UNION ALL SELECT 18, 'Backlog OGS: việc', '', (SELECT count(*) FROM "work_item" w JOIN "space" s ON s."id" = w."spaceId" WHERE upper(s."key") = 'OGS')
  UNION ALL SELECT 19, 'Backlog OGS: bình luận trên việc OGS', '',
                   (SELECT count(*) FROM "comment" c JOIN "work_item" w ON w."id" = c."workItemId" JOIN "space" s ON s."id" = w."spaceId" WHERE upper(s."key") = 'OGS')
  UNION ALL SELECT 20, 'Backlog OGS: góp ý', '', (SELECT count(*) FROM "idea" i JOIN "space" s ON s."id" = i."spaceId" WHERE upper(s."key") = 'OGS')
  UNION ALL SELECT 21, 'Backlog OGS: dự án', '', (SELECT count(*) FROM "space_project" p JOIN "space" s ON s."id" = p."spaceId" WHERE upper(s."key") = 'OGS')
) x
ORDER BY x.thu_tu;

-- 4b. Dòng tạo TỪ MỐC trở đi theo bảng (bảng nghiệp vụ của file 01) — GIỮ hết; 03 đếm lại sau khi xoá, phải bằng.
SELECT 'PHẦN 4b — dòng tạo từ mốc (GIỮ)' AS phan, p.bang, count(*) AS so_dong
FROM ogs268_phan_loai p
WHERE p.ngay_tao >= pg_temp.ogs268_moc()
GROUP BY p.bang ORDER BY p.bang;

ROLLBACK;
