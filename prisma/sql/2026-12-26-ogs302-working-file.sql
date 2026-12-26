-- Ogs OS — OGS-302: tab "Working File" của trang Tài chính (/finance) và trang Nhân sự (/hr/files) — bảng link file như Working link của khách.
-- Bảng "office_working_file" (dòng) + "office_working_file_column" (cột, riêng từng khu) + enum "OfficeWorkingFileArea" do `prisma db push`
-- tạo từ prisma/schema.prisma — chạy TRƯỚC file này. File này chỉ bổ sung phần db push không làm:
--   1. Ràng buộc CHECK của dòng: Name không rỗng, URL bắt đầu bằng http:// hoặc https://.
--   2. Tạo sẵn 6 cột mỗi khu: Name, URL, Nhóm, Source, Status, Created time (id cố định, trùng
--      src/lib/working-files/working-file-model.ts — defaultWorkingFileColumns). Nhóm mặc định: Tài chính = Hóa đơn, Thuế, Hợp đồng, Ngân hàng;
--      Nhân sự = Lương, Hợp đồng lao động, BHXH. Đã có thì bỏ qua (ON CONFLICT DO NOTHING).
-- Chỉ thêm bảng / dữ liệu mới, không sửa / xoá dữ liệu cũ (không đụng bảng Working link của khách). Phát hành tự chạy file này 1 lần (sau
-- db push). Chạy lại an toàn. Không BEGIN / COMMIT.
-- Quay lui (nếu cần, chạy tay): DROP TABLE IF EXISTS "office_working_file"; DROP TABLE IF EXISTS "office_working_file_column";
--   DROP TYPE IF EXISTS "OfficeWorkingFileArea";

-- ── 1. Ràng buộc dữ liệu của dòng (bảng mới, chưa có dòng nào vi phạm) ──────────────
ALTER TABLE "office_working_file" DROP CONSTRAINT IF EXISTS "office_working_file_name_check";
ALTER TABLE "office_working_file" ADD CONSTRAINT "office_working_file_name_check" CHECK (btrim("name") <> '');
ALTER TABLE "office_working_file" DROP CONSTRAINT IF EXISTS "office_working_file_url_check";
ALTER TABLE "office_working_file" ADD CONSTRAINT "office_working_file_url_check" CHECK ("url" ~* '^https?://.+');

-- ── 2. 6 cột mặc định mỗi khu ──────────────
INSERT INTO "office_working_file_column" ("id", "area", "key", "name", "type", "position", "hidden", "options", "created_at", "updated_at") VALUES
  ('wfc_fin_name', 'FINANCE', 'name', 'Name', 'TEXT', 0, false, '[]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wfc_fin_url', 'FINANCE', 'url', 'URL', 'URL', 1, false, '[]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wfc_fin_group', 'FINANCE', 'group', 'Nhóm', 'SELECT', 2, false, '[
    {"id": "wfo_fin_grp_invoice", "name": "Hóa đơn", "color": "orange"},
    {"id": "wfo_fin_grp_tax", "name": "Thuế", "color": "red"},
    {"id": "wfo_fin_grp_contract", "name": "Hợp đồng", "color": "blue"},
    {"id": "wfo_fin_grp_bank", "name": "Ngân hàng", "color": "green"}
  ]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wfc_fin_source', 'FINANCE', NULL, 'Source', 'SELECT', 3, false, '[
    {"id": "wfo_fin_src_internal", "name": "Internal", "color": "red"},
    {"id": "wfo_fin_src_external", "name": "External", "color": "blue"}
  ]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wfc_fin_status', 'FINANCE', 'status', 'Status', 'SELECT', 4, false, '[
    {"id": "wfo_fin_st_active", "name": "Active", "color": "green", "key": "active"},
    {"id": "wfo_fin_st_closed", "name": "Closed", "color": "gray", "key": "closed"}
  ]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wfc_fin_created', 'FINANCE', 'created_time', 'Created time', 'CREATED_TIME', 5, false, '[]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wfc_hr_name', 'HR', 'name', 'Name', 'TEXT', 0, false, '[]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wfc_hr_url', 'HR', 'url', 'URL', 'URL', 1, false, '[]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wfc_hr_group', 'HR', 'group', 'Nhóm', 'SELECT', 2, false, '[
    {"id": "wfo_hr_grp_payroll", "name": "Lương", "color": "green"},
    {"id": "wfo_hr_grp_labor_contract", "name": "Hợp đồng lao động", "color": "blue"},
    {"id": "wfo_hr_grp_insurance", "name": "BHXH", "color": "purple"}
  ]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wfc_hr_source', 'HR', NULL, 'Source', 'SELECT', 3, false, '[
    {"id": "wfo_hr_src_internal", "name": "Internal", "color": "red"},
    {"id": "wfo_hr_src_external", "name": "External", "color": "blue"}
  ]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wfc_hr_status', 'HR', 'status', 'Status', 'SELECT', 4, false, '[
    {"id": "wfo_hr_st_active", "name": "Active", "color": "green", "key": "active"},
    {"id": "wfo_hr_st_closed", "name": "Closed", "color": "gray", "key": "closed"}
  ]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('wfc_hr_created', 'HR', 'created_time', 'Created time', 'CREATED_TIME', 5, false, '[]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;
