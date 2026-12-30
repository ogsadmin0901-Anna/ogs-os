-- Ogs OS — OGS-368: cấp PRJ theo báo giá CEO đã duyệt + link email khách đồng ý; phụ lục theo dõi SAU trong Project (6 trạng thái).
-- Phần `prisma db push` làm (từ prisma/schema.prisma): thêm 6 giá trị mới vào enum AnnexStatus (giữ 4 giá trị cũ để dữ liệu cũ đọc được),
-- annexes.number cho trống, cột mới của annexes (draft_pic_id, sent_date, follow_up_date, signed_date), bảng annex_history, cột mới của
-- space_project (quote_confirmation_id — khoá duy nhất: 1 xác nhận báo giá = 1 PRJ, quote_version, customer_email_url). File này thêm:
--   1. CHECK Status HĐ của dự án: thêm «Chuẩn bị» (11 chữ = src/lib/projects/client-project-model.ts PROJECT_CONTRACT_STATUSES).
--   2. ĐỔI DỮ LIỆU CŨ — trạng thái phụ lục (Anna duyệt bản xem trước: npm run data:v63 -- preview --only OGS-368):
--        Nháp (DRAFT) / Chờ CEO duyệt (SUBMITTED) / CEO đã duyệt (CEO_APPROVED) → Đang soạn (DRAFTING)
--        Đã ký (SIGNED, giữ) / Đã cấp PRJ (PROJECT_ISSUED)                     → Đã ký (SIGNED)
--      Người + lúc CEO duyệt giữ nguyên ở ceo_approved_by / ceo_approved_at. Mỗi dòng đổi ghi 1 dòng annex_history (người = trống = hệ thống).
--      Ngày ký (signed_date) lấy theo giờ VN của lúc tải file ký cũ (signed_at) nếu còn trống. PRJ đã cấp KHÔNG đổi (mã, Status HĐ, việc).
--   3. Trigger chỉ đọc của phụ lục (thay bản OGS-177): bỏ khoá theo bước (trạng thái chuyển tự do — PIC sửa số, link, ngày bất kỳ lúc nào);
--      giữ: không đổi người tạo / khách / nhãn; báo giá / việc nguồn chỉ được về trống (bị xoá); PRJ đã gắn không đổi sang PRJ khác.
-- Phát hành tự chạy file này 1 lần (sau db push, trong 1 transaction). Chạy lại an toàn: CHECK tạo lại cùng tên; bước 2 chỉ đụng dòng còn
-- trạng thái cũ; hàm / trigger tạo lại. Không BEGIN / COMMIT.

-- ── 1. Status HĐ của dự án: thêm «Chuẩn bị» ─────────────────────────────────────
ALTER TABLE "space_project" DROP CONSTRAINT IF EXISTS "space_project_contract_status_chk";
ALTER TABLE "space_project" ADD CONSTRAINT "space_project_contract_status_chk" CHECK (
  "contract_status" IS NULL OR "contract_status" IN (
    'Chuẩn bị', 'Đang review HD', 'Chờ ký', 'Đã ký', 'Đang thực hiện', 'Đang nghiệm thu', 'Hoàn thành', 'Đã thanh lý', 'Hủy', 'Tạm dừng', 'Đã kết thúc'
  )
);

-- ── 2. Trạng thái phụ lục cũ → mới (ghi lịch sử TRƯỚC khi đổi) ──────────────────
INSERT INTO "annex_history" ("id", "annex_id", "user_id", "field", "old_value", "new_value", "created_at")
SELECT
  'm368' || substr(md5(a."id" || ':status'), 1, 24),
  a."id",
  NULL,
  'status',
  a."status"::text,
  CASE WHEN a."status"::text = 'PROJECT_ISSUED' THEN 'SIGNED' ELSE 'DRAFTING' END,
  now()
FROM "annexes" a
WHERE a."status"::text IN ('DRAFT', 'SUBMITTED', 'CEO_APPROVED', 'PROJECT_ISSUED')
ON CONFLICT ("id") DO NOTHING;

UPDATE "annexes" SET "status" = 'DRAFTING', "updated_at" = now() WHERE "status"::text IN ('DRAFT', 'SUBMITTED', 'CEO_APPROVED');
UPDATE "annexes" SET "status" = 'SIGNED', "updated_at" = now() WHERE "status"::text = 'PROJECT_ISSUED';

UPDATE "annexes"
SET "signed_date" = ("signed_at" AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
WHERE "signed_date" IS NULL AND "signed_at" IS NOT NULL;

-- ── 3. Trigger chỉ đọc của phụ lục (luật mới) ───────────────────────────────────
CREATE OR REPLACE FUNCTION ogs_annexes_read_only() RETURNS trigger AS $$ BEGIN
  IF NEW."created_by" IS DISTINCT FROM OLD."created_by" THEN
    RAISE EXCEPTION 'annexes: không đổi được người tạo phụ lục' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."client_id" IS DISTINCT FROM OLD."client_id" OR NEW."brand_id" IS DISTINCT FROM OLD."brand_id" THEN
    RAISE EXCEPTION 'annexes: không đổi khách / nhãn của phụ lục' USING ERRCODE = 'check_violation';
  END IF;
  -- Báo giá / việc nguồn bị xoá → khoá ngoại tự về NULL: cho qua; đổi sang cái khác: chặn.
  IF (NEW."quote_id" IS DISTINCT FROM OLD."quote_id" AND NEW."quote_id" IS NOT NULL)
     OR (NEW."source_task_id" IS DISTINCT FROM OLD."source_task_id" AND NEW."source_task_id" IS NOT NULL) THEN
    RAISE EXCEPTION 'annexes: không đổi báo giá / việc nguồn của phụ lục' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."project_id" IS NOT NULL AND NEW."project_id" IS NOT NULL AND NEW."project_id" IS DISTINCT FROM OLD."project_id" THEN
    RAISE EXCEPTION 'annexes: phụ lục đã gắn PRJ — không đổi sang dự án khác' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS annexes_read_only ON "annexes";
CREATE TRIGGER annexes_read_only BEFORE UPDATE ON "annexes"
  FOR EACH ROW EXECUTE FUNCTION ogs_annexes_read_only();
