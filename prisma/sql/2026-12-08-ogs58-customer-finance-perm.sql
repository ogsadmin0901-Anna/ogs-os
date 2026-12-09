-- OGS-58 · Quyền mới "Xem hợp đồng & thanh toán khách" (customer.finance.view) — gán mặc định cho vai trò Kế toán của các
-- space CRM ĐÃ CÓ. Owner (Admin space) tự có mọi quyền, không cần dòng nào. Vai trò khác không được gán.
-- Chạy TAY 1 lần sau khi phát hành (staging trước, rồi production) — không nằm trong đường phát hành:
--   npx prisma db execute --file prisma/sql/2026-12-08-ogs58-customer-finance-perm.sql --schema prisma/schema.prisma
-- Chạy lại an toàn (đã có quyền thì bỏ qua). Lưu ý: chạy lại SAU KHI quản trị space đã bỏ tick quyền này ở vai trò Kế toán
-- thì quyền được gán lại — chỉ chạy 1 lần.
UPDATE "space_role" r
SET "permissions" = array_append(r."permissions", 'customer.finance.view'),
    "updatedAt" = now()
FROM "space" s
WHERE s."id" = r."spaceId"
  AND s."type" = 'CRM'
  AND r."builtIn" = false
  AND (r."key" = 'ke-toan' OR lower(r."name") = lower('Kế toán'))
  AND NOT ('customer.finance.view' = ANY (r."permissions"));
