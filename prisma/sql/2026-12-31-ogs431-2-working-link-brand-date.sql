-- Ogs OS — OGS-431 (file 2/2): làm 2 bảng link khớp nhau (Anna 31/12). Chạy SAU file 1 (2026-12-31-ogs431-1-enum-brand.sql — thêm kiểu ô
-- BRAND). Chỉ thêm / sửa cấu hình, KHÔNG xoá dòng nào, KHÔNG đụng link nào (ID, URL, ngày tạo, người thêm giữ nguyên), không đụng /hr/files.
--   1. Client Studio · tab Working link (cấu hình cột dùng chung mọi khách): cột URL bật hiện (1 dòng).
--   2. Cột Created bật hiện + đổi tên "Created time" → "Created date" (chỉ khi tên đang đúng "Created time"; tên tự đặt khác giữ nguyên) (1 dòng).
--   3. FIN · tab Working File: thêm cột Brand (id cố định 'wfc_fin_brand', kiểu BRAND, không bắt buộc — trùng
--      src/lib/working-files/fin-working-file-model.ts finBrandColumn). Link cũ để trống Brand. Đã có thì bỏ qua (1 dòng mới).
--   4. Lựa chọn cột đã lưu của từng người ở FIN: thêm 'wfc_fin_brand' vào danh sách cột đang bật — các cột người đó đã bật / tắt giữ
--      nguyên; người đã có Brand thì bỏ qua (số dòng = số người đã lưu lựa chọn). Không đổi updated_at của lựa chọn.
-- Phát hành tự chạy file này đúng 1 lần (bảng ogs_sql_applied, sau db push). Chạy lại an toàn: mỗi câu có WHERE / ON CONFLICT chặn làm lại.
-- Không BEGIN / COMMIT.
-- Xem trước cho người duyệt: `npm run data:v63 -- preview --only OGS-431` (src/lib/import/data-fix-ogs431.ts).
-- Quay lui (nếu cần, chạy tay):
--   UPDATE "customer_working_link_column" SET "hidden" = true, "name" = CASE WHEN "name" = 'Created date' THEN 'Created time' ELSE "name" END
--     WHERE "key" IN ('url', 'created_time');
--   UPDATE "office_working_file_column_pref" SET "visible" = "visible" - 'wfc_fin_brand' WHERE "area" = 'FINANCE';
--   UPDATE "office_working_file" SET "values" = "values" - 'wfc_fin_brand' WHERE "area" = 'FINANCE';
--   DELETE FROM "office_working_file_column" WHERE "id" = 'wfc_fin_brand';

UPDATE "customer_working_link_column" SET "hidden" = false, "updated_at" = CURRENT_TIMESTAMP WHERE "key" = 'url' AND "hidden" = true;

UPDATE "customer_working_link_column" SET "hidden" = false, "name" = CASE WHEN "name" = 'Created time' THEN 'Created date' ELSE "name" END, "updated_at" = CURRENT_TIMESTAMP WHERE "key" = 'created_time' AND ("hidden" = true OR "name" = 'Created time');

INSERT INTO "office_working_file_column" ("id", "area", "key", "name", "type", "position", "hidden", "options", "created_at", "updated_at") VALUES
  ('wfc_fin_brand', 'FINANCE', 'brand', 'Brand', 'BRAND', 1, false, '[]'::jsonb, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT DO NOTHING;

UPDATE "office_working_file_column_pref" SET "visible" = "visible" || '["wfc_fin_brand"]'::jsonb WHERE "area" = 'FINANCE' AND jsonb_typeof("visible") = 'array' AND NOT ("visible" ? 'wfc_fin_brand');
