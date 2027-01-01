-- Ogs OS — OGS-424 (People Studio V1 · Tab 8 Working File /hr/files): thêm cột Type cho Working File khu Nhân sự.
-- File này CHỈ THÊM 1 dòng cấu hình cột vào bảng "office_working_file_column" — KHÔNG sửa / xoá dòng nào có sẵn:
--   - Cột Type (id cố định 'wfc_hr_type', key 'type', kiểu chọn 1) của khu HR với 5 lựa chọn: Lương, Hồ sơ nhân sự, Hợp đồng lao động, BHXH,
--     Other (id cố định — trùng src/lib/working-files/people-working-file-model.ts, peopleTypeColumn). Đã có thì bỏ qua (ON CONFLICT DO NOTHING).
--   - KHÔNG đụng bảng "office_working_file" (link đã lưu): cột Nhóm, tên, URL, ngày tạo, người tạo của mọi link giữ nguyên. Link cũ chưa có
--     Type được suy Type từ Nhóm LÚC ĐỌC trong code (Lương → Lương, Hợp đồng lao động → Hợp đồng lao động, BHXH → BHXH, còn lại → Other),
--     không ghi vào DB. Không đụng Working File Tài chính, không đụng Working link của khách.
--   - Bảng "office_working_file_column_pref" (bật / tắt cột theo từng người) đã có từ OGS-396, dùng chung cho khu HR — không đổi.
-- Phát hành tự chạy file này đúng 1 lần (bảng ogs_sql_applied, sau db push). Chạy lại an toàn. Không BEGIN / COMMIT.
-- Quay lui (nếu cần, chạy tay): DELETE FROM "office_working_file_column" WHERE "id" = 'wfc_hr_type';
--   UPDATE "office_working_file" SET "values" = "values" - 'wfc_hr_type' WHERE "area" = 'HR';

INSERT INTO "office_working_file_column" ("id", "area", "key", "name", "type", "position", "hidden", "options", "created_at", "updated_at") VALUES
  ('wfc_hr_type', 'HR', 'type', 'Type', 'SELECT', 2, false, '[
    {"id": "wfo_hr_type_payroll", "name": "Lương", "color": "green"},
    {"id": "wfo_hr_type_profile", "name": "Hồ sơ nhân sự", "color": "purple"},
    {"id": "wfo_hr_type_labor_contract", "name": "Hợp đồng lao động", "color": "default"},
    {"id": "wfo_hr_type_insurance", "name": "BHXH", "color": "blue"},
    {"id": "wfo_hr_type_other", "name": "Other", "color": "gray"}
  ]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;
