-- Ogs OS — OGS-177: Phụ lục V6.3, file hợp đồng hai bên ký và Cấp PRJ — phần db push không làm.
-- Bảng annexes, enum AnnexStatus, cột space_project.annex_id / contract_id / contract_status, fin_contract.signed_file_url / signed_at và
-- các khoá duy nhất (annexes.number, annexes.project_id, space_project.annex_id, space_project.contract_id) do `prisma db push` tạo từ
-- prisma/schema.prisma. Dữ liệu cũ không đổi: cột mới để trống. File này thêm:
--   1. CHECK Status HĐ của dự án = 1 trong 8 chữ của hợp đồng (src/lib/finance/finance-catalog.ts CONTRACT_STATUSES) hoặc trống.
--   2. CHECK số phụ lục không trống.
--   3. Trigger chỉ đọc của phụ lục: khách / nhãn / báo giá / việc nguồn / số / file final chỉ đổi khi Nháp; file ký chỉ ghi ở bước
--      CEO đã duyệt → Đã ký; dự án đã cấp không đổi sang dự án khác. Code (src/lib/annexes/annex-store.ts) đã chặn trước — trigger chặn
--      cả đường ghi khác.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại vẫn an toàn: ràng buộc đã có thì bỏ qua, hàm / trigger tạo lại.

-- ── 1. Status HĐ của dự án ─────────────────────────────────────────────────────
DO $$ BEGIN
  ALTER TABLE "space_project" ADD CONSTRAINT "space_project_contract_status_chk" CHECK (
    "contract_status" IS NULL OR "contract_status" IN (
      'Đang review HD', 'Chờ ký', 'Đã ký', 'Đang thực hiện', 'Tạm dừng', 'Hoàn thành', 'Đã thanh lý', 'Hủy'
    )
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── 2. Số phụ lục ──────────────────────────────────────────────────────────────
DO $$ BEGIN
  ALTER TABLE "annexes" ADD CONSTRAINT "annexes_number_not_blank_chk" CHECK (btrim("number") <> '');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── 3. Chỉ đọc ngoài Nháp ──────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ogs_annexes_read_only() RETURNS trigger AS $$
BEGIN
  IF NEW."created_by" IS DISTINCT FROM OLD."created_by" THEN
    RAISE EXCEPTION 'annexes: không đổi được người tạo phụ lục' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."status"::text <> 'DRAFT' AND (
       NEW."client_id" IS DISTINCT FROM OLD."client_id" OR NEW."brand_id" IS DISTINCT FROM OLD."brand_id"
       OR NEW."quote_id" IS DISTINCT FROM OLD."quote_id" OR NEW."source_task_id" IS DISTINCT FROM OLD."source_task_id"
       OR NEW."number" IS DISTINCT FROM OLD."number" OR NEW."final_file_url" IS DISTINCT FROM OLD."final_file_url"
     ) THEN
    -- Báo giá / việc nguồn bị xoá → khoá ngoại tự về NULL: cho qua.
    IF NOT (
      NEW."client_id" IS NOT DISTINCT FROM OLD."client_id" AND NEW."brand_id" IS NOT DISTINCT FROM OLD."brand_id"
      AND NEW."number" IS NOT DISTINCT FROM OLD."number" AND NEW."final_file_url" IS NOT DISTINCT FROM OLD."final_file_url"
      AND (NEW."quote_id" IS NOT DISTINCT FROM OLD."quote_id" OR NEW."quote_id" IS NULL)
      AND (NEW."source_task_id" IS NOT DISTINCT FROM OLD."source_task_id" OR NEW."source_task_id" IS NULL)
    ) THEN
      RAISE EXCEPTION 'annexes: phụ lục đã trình — chỉ đọc' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW."signed_file_url" IS DISTINCT FROM OLD."signed_file_url" AND OLD."status"::text <> 'CEO_APPROVED' THEN
    RAISE EXCEPTION 'annexes: file ký chỉ ghi khi phụ lục đã được CEO duyệt' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD."project_id" IS NOT NULL AND NEW."project_id" IS NOT NULL AND NEW."project_id" IS DISTINCT FROM OLD."project_id" THEN
    RAISE EXCEPTION 'annexes: phụ lục đã cấp PRJ — không đổi sang dự án khác' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS annexes_read_only ON "annexes";
CREATE TRIGGER annexes_read_only BEFORE UPDATE ON "annexes"
  FOR EACH ROW EXECUTE FUNCTION ogs_annexes_read_only();
