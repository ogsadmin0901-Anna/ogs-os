-- Ogs OS — OGS-203: QUAY LUI danh mục chi nạp bởi prisma/sql/2026-12-23-ogs203-fin-expense-categories.sql. CHẠY TAY, chỉ khi cần gỡ.
-- Chỉ xoá Sub-category / Category CHƯA có khoản chi nào dùng (khoản chi đã gắn thì giữ — gỡ khoản chi trước nếu thật sự muốn xoá).
-- Không đụng cột / bảng (bỏ cột = sửa prisma/schema.prisma rồi db push). Chạy lại an toàn.

DELETE FROM "fin_expense_sub_category" s
WHERE NOT EXISTS (SELECT 1 FROM "fin_expense" e WHERE e."sub_category_id" = s."id");

DELETE FROM "fin_expense_category" c
WHERE NOT EXISTS (SELECT 1 FROM "fin_expense" e WHERE e."category_id" = c."id")
  AND NOT EXISTS (SELECT 1 FROM "fin_expense_sub_category" s WHERE s."category_id" = c."id");
