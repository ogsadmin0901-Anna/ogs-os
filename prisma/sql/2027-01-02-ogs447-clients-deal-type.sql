-- Ogs OS — OGS-447: "+ Tạo nhanh → Thương vụ" trên Client 360 tìm khách trong space Clients (mã CRM, loại CRM). Tạo thương vụ cần space đó có
-- loại việc "Deal" (space CRM tạo trên web luôn có — src/actions/spaces.ts; space dựng bằng cách khác có thể thiếu). File này CHỈ THÊM loại
-- việc "Deal" cho space Clients khi còn thiếu — không sửa / xoá dòng nào đang có, không đụng space khác.
-- Phát hành tự chạy file này 1 lần (sau db push, trong 1 transaction). Chạy lại an toàn: đã có "Deal" (khoá duy nhất spaceId + name) → bỏ qua.
-- Giai đoạn phễu (crm_pipeline_stage) của space CRM đã có từ prisma/sql/2026-12-09-ogs60-crm-deal.sql / lúc tạo space — không thêm ở đây.
-- Không BEGIN / COMMIT.

INSERT INTO "work_item_type" ("id", "name", "icon", "color", "sortOrder", "spaceId")
SELECT substr(md5(random()::text || s."id" || 'ogs447-deal'), 1, 25), 'Deal', '💰', '#22c55e', 0, s."id"
FROM "space" s
WHERE upper(btrim(s."key")) = 'CRM'
  AND s."type" = 'CRM'
  AND NOT EXISTS (SELECT 1 FROM "work_item_type" t WHERE t."spaceId" = s."id" AND t."name" = 'Deal')
ON CONFLICT ("spaceId", "name") DO NOTHING;
