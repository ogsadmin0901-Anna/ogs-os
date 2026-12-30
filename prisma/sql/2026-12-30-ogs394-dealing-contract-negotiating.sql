-- Ogs OS — OGS-394: dải trạng thái Client 360 hiện đúng hồ sơ khách. Khi chuyển dữ liệu ở OGS-169, khách có "Trạng thái hồ sơ" cũ
-- "Dealing contract" bị gộp vào Đang chào dịch vụ (PITCHING); OGS-356 thêm Đang đàm phán HĐ (NEGOTIATING) nhưng không chuyển lại khách cũ.
-- ĐỔI DỮ LIỆU CŨ (Anna duyệt bản xem trước trước khi gộp: npm run data:v63 -- preview --only OGS-394):
--   CHỈ khách thỏa CẢ HAI điều kiện: Trạng thái hồ sơ cũ = "Dealing contract" (so tên như profileStatusLabelKey: không phân biệt hoa thường /
--   khoảng trắng thừa) VÀ trạng thái mới đang là PITCHING → NEGOTIATING. Không đụng khách nào khác, không đổi Trạng thái hồ sơ cũ (đã đúng
--   "Dealing contract" = ánh xạ ngược của NEGOTIATING — src/lib/crm/client-status-model.ts).
-- Phát hành tự chạy file này 1 lần (sau db push, trong 1 transaction). Chạy lại an toàn: chỉ đụng khách còn PITCHING + "Dealing contract".
-- Không BEGIN / COMMIT.

UPDATE "crm_customer" c
SET "status" = 'NEGOTIATING', "updatedAt" = now()
FROM "crm_profile_status" p
WHERE p."id" = c."profileStatusId"
  AND c."status" = 'PITCHING'
  AND lower(regexp_replace(regexp_replace(normalize(p."name", NFC), '\s+', ' ', 'g'), '^ | $', '', 'g')) = 'dealing contract';
