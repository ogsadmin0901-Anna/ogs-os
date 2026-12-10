-- Ogs OS — OGS-98 (CRM-09): nạp 6 dịch vụ theo SALES Sheet vào danh mục Service Category của MỌI space CRM.
-- Nguồn duy nhất của ô Service Category (form Thêm / Sửa deal, bộ lọc Pipeline, tab Deal của hồ sơ khách) là danh mục này
-- (Cài đặt space CRM → Service Category, src/actions/crm-service-categories.ts) — không có danh sách cứng thứ hai.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy tay (staging trước rồi production):
--   npx prisma db execute --file prisma/sql/2026-12-10-ogs98-crm-service-categories.sql --schema prisma/schema.prisma
-- Chạy lại nhiều lần vẫn an toàn: space đã có dịch vụ cùng tên (so không phân biệt hoa thường / khoảng trắng đầu cuối, kể cả
-- dịch vụ đã ngừng dùng) thì bỏ qua tên đó. Không sửa / xoá / ẩn dịch vụ có sẵn, không đổi dịch vụ của deal nào.
-- Dịch vụ mới đứng sau các dịch vụ đang có của space, theo đúng thứ tự dưới đây.

INSERT INTO "crm_service_category" ("id", "spaceId", "name", "order", "active", "createdAt")
SELECT
  substr(md5(random()::text || s."id" || v.name), 1, 25),
  s."id",
  v.name,
  COALESCE((SELECT MAX(c."order") FROM "crm_service_category" c WHERE c."spaceId" = s."id"), -1) + v.ord,
  true,
  now()
FROM "space" s
CROSS JOIN (VALUES
  ('Creative & Branding Content', 1),
  ('E-commerce Operations', 2),
  ('Commerce Strategy & Consulting', 3),
  ('Media Performance', 4),
  ('Affiliate Marketing', 5),
  ('Social Commerce Operations', 6)
) AS v(name, ord)
WHERE s."type" = 'CRM'
  AND NOT EXISTS (
    SELECT 1 FROM "crm_service_category" y
    WHERE y."spaceId" = s."id" AND lower(btrim(normalize(y."name", NFC))) = lower(normalize(v.name, NFC))
  )
ON CONFLICT ("spaceId", "name") DO NOTHING;
