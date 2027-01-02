-- Ogs OS — OGS-448 (Thiên An bổ sung 02/01/2027 18:29): EXP-2026-0125 "Chứng chỉ tiền gửi Bảo Lộc" 03/11/2026 (202.548.000) vẫn để
-- G&A / Others / 6428 → chuyển sang Sub-category "Tiền gửi / Đầu tư" (G&A, TK 1281, Ghi P&L = Không) như 2 dòng tháng 12 ở OGS-446.
-- Tiền gửi không phải chi phí: không lên P&L, không vào Thực chi Ngân sách. Chỉ đổi Category / Sub-category, KHÔNG xoá dòng nào.
-- Xem trước: npm run data:v63 -- preview --only OGS-448 — mục ogs448-tien-gui-thang11 (src/lib/import/data-fix-ogs448.ts, cùng điều kiện).
-- Ghi audit_log trước / sau. Chạy lại an toàn: đã ở Sub-category đích thì 0 dòng; chưa có Sub-category đích thì 0 dòng. Không BEGIN / COMMIT.

WITH target AS (
  SELECT t."id", t."category_id" FROM "fin_expense_sub_category" t WHERE t."category_id" = 'fincat_ga' AND t."name" = 'Tiền gửi / Đầu tư' AND btrim(t."account_code") = '1281' ORDER BY (t."id" = 'finsub_ga_10') DESC, t."id" LIMIT 1
), old AS (
  SELECT e."id", e."code", e."category_id", e."sub_category_id", e."amountExVat", e."date", e."account_override"
    FROM "fin_expense" e CROSS JOIN target
   WHERE e."code" = 'EXP-2026-0125' AND lower(e."description") LIKE '%tiền gửi%'
     AND e."sub_category_id" IS DISTINCT FROM target."id"
), changed AS (
  UPDATE "fin_expense" e
     SET "category_id" = target."category_id", "sub_category_id" = target."id", "updatedAt" = CURRENT_TIMESTAMP
    FROM old, target
   WHERE e."id" = old."id"
  RETURNING e."id", old."code", old."category_id" AS "old_category", old."sub_category_id" AS "old_sub", target."id" AS "new_sub", old."amountExVat", old."date", old."account_override"
)
INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after")
SELECT 'ogs448' || substr(md5(random()::text || clock_timestamp()::text || c."id"), 1, 20), NULL, 'fin.expense.sub_category.change', 'fin_expense', c."id",
       jsonb_build_object('ticket', 'OGS-448', 'code', c."code", 'date', c."date", 'amountExVat', c."amountExVat", 'category_id', c."old_category",
                          'sub_category_id', c."old_sub", 'account_override', c."account_override"),
       jsonb_build_object('ticket', 'OGS-448', 'category_id', 'fincat_ga', 'sub_category_id', c."new_sub",
                          'reason', 'Chứng chỉ tiền gửi là tiền gửi, không phải chi phí (không lên P&L, không vào Thực chi Ngân sách) — như 2 dòng tháng 12 (OGS-446)')
  FROM changed c;
