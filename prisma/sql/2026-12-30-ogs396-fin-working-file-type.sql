-- Ogs OS — OGS-396 (FIN Studio V4 · tab Working File của trang Tài chính): thêm cột Type cho Working File khu Tài chính và gán Type cho link
-- cũ theo Nhóm. Bảng "office_working_file_column_pref" (bật / tắt cột theo từng người) do `prisma db push` tạo từ prisma/schema.prisma —
-- chạy TRƯỚC file này. File này chỉ làm phần db push không làm:
--   1. Tạo cột Type (id cố định 'wfc_fin_type', key 'type', kiểu chọn 1) của khu FINANCE với 8 lựa chọn: Financial Planning, Finance SOP,
--      Contract, Tax, Report, Invoice, Bank, Other (id cố định — trùng src/lib/working-files/fin-working-file-model.ts, finTypeColumn).
--      Đã có thì bỏ qua (ON CONFLICT DO NOTHING).
--   2. Link Tài chính CŨ chưa có Type → gán theo ô Nhóm: Thuế → Tax, Hợp đồng → Contract, Hóa đơn → Invoice, Ngân hàng → Bank; Nhóm trống /
--      lựa chọn tự thêm → Other. Chỉ THÊM khoá 'wfc_fin_type' vào JSON "values" — giữ nguyên Nhóm, ID, URL, ngày tạo, người tạo, các ô khác,
--      cột updated_at. Không đụng link Nhân sự, không đụng bảng Working link của khách.
-- Phát hành tự chạy file này đúng 1 lần (bảng ogs_sql_applied, sau db push). Chạy lại an toàn: câu INSERT bỏ qua khi đã có, câu UPDATE chỉ
-- đụng link chưa có Type. Không BEGIN / COMMIT.
-- Xem trước cho người duyệt: `npm run data:v63 -- preview --only OGS-396` (src/lib/import/data-fix-ogs396.ts).
-- Quay lui (nếu cần, chạy tay): UPDATE "office_working_file" SET "values" = "values" - 'wfc_fin_type' WHERE "area" = 'FINANCE';
--   DELETE FROM "office_working_file_column" WHERE "id" = 'wfc_fin_type';

INSERT INTO "office_working_file_column" ("id", "area", "key", "name", "type", "position", "hidden", "options", "created_at", "updated_at") VALUES
  ('wfc_fin_type', 'FINANCE', 'type', 'Type', 'SELECT', 2, false, '[
    {"id": "wfo_fin_type_planning", "name": "Financial Planning", "color": "blue"},
    {"id": "wfo_fin_type_sop", "name": "Finance SOP", "color": "purple"},
    {"id": "wfo_fin_type_contract", "name": "Contract", "color": "default"},
    {"id": "wfo_fin_type_tax", "name": "Tax", "color": "red"},
    {"id": "wfo_fin_type_report", "name": "Report", "color": "yellow"},
    {"id": "wfo_fin_type_invoice", "name": "Invoice", "color": "orange"},
    {"id": "wfo_fin_type_bank", "name": "Bank", "color": "green"},
    {"id": "wfo_fin_type_other", "name": "Other", "color": "gray"}
  ]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

UPDATE "office_working_file" SET "values" = "values" || jsonb_build_object('wfc_fin_type', CASE "values" ->> 'wfc_fin_group' WHEN 'wfo_fin_grp_tax' THEN 'wfo_fin_type_tax' WHEN 'wfo_fin_grp_contract' THEN 'wfo_fin_type_contract' WHEN 'wfo_fin_grp_invoice' THEN 'wfo_fin_type_invoice' WHEN 'wfo_fin_grp_bank' THEN 'wfo_fin_type_bank' ELSE 'wfo_fin_type_other' END) WHERE "area" = 'FINANCE' AND jsonb_typeof("values") = 'object' AND NOT ("values" ? 'wfc_fin_type');
