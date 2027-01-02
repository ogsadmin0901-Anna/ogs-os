-- Ogs OS — OGS-448: đưa khoản chi lương Payroll (sheet 04) lên P&L (Anna chốt 02/01/2027 16:27). Chỉ bỏ cờ, KHÔNG xoá dòng nào.
-- Xem trước (Anna duyệt trước khi gộp): npm run data:v63 -- preview --only OGS-448 — mục src/lib/import/data-fix-ogs448.ts (cùng điều kiện;
-- kèm bảng Payroll 2026 theo tháng × Cost Center để đối chiếu FO sheet 08).
--
-- Nguyên nhân: OGS-446 đã bật "Ghi P&L = Có" cho Sub-category Payroll, nhưng bộ nhập sheet 04 (OGS-432) gắn cờ "không lên P&L"
-- (exclude_from_pnl = true) cho dòng có Account override (lương ghi 334 / 3383) hoặc FO ghi "Không ghi P&L". P&L (PNL_EXPENSE_WHERE) loại mọi
-- khoản mang cờ → Chi phí nhân sự = 0 và Chi phí trực tiếp thiếu lương CC01.
--
-- Bỏ cờ cho khoản chi Category Payroll, Account override trống / 334 / 3383. Giữ cờ cho thuế nộp thay 3335 / 3331 và tiền gửi 1281 (TK của
-- Sub-category), Mô tả là chứng chỉ tiền gửi / tiền gửi có kỳ hạn, và override khác (vd 242). Sau đó P&L tự xếp: CC01 → Chi phí trực tiếp,
-- CC02–CC04 / thiếu CC → Chi phí nhân sự (pnl-model.ts pnlLineOfExpense — không đổi).
-- Ghi audit_log trước / sau cho từng khoản chi. Chạy lại an toàn: điều kiện exclude_from_pnl = true → đã bỏ cờ thì 0 dòng. Không BEGIN / COMMIT.

WITH old AS (
  SELECT e."id", e."code", e."date", e."amountExVat", e."account_override", e."approval_status"::text AS "approval_status",
         e."sub_category_id", cc."code" AS "cc_code"
    FROM "fin_expense" e
    LEFT JOIN "fin_cost_center" cc ON cc."id" = e."costCenterId"
   WHERE e."category_id" = 'fincat_payroll' AND e."exclude_from_pnl" = true AND (e."account_override" IS NULL OR btrim(e."account_override") IN ('', '334', '3383')) AND NOT EXISTS (SELECT 1 FROM "fin_expense_sub_category" s WHERE s."id" = e."sub_category_id" AND btrim(s."account_code") IN ('3335', '3331', '1281')) AND lower(e."description") NOT LIKE '%chứng chỉ tiền gửi%' AND lower(e."description") NOT LIKE '%tiền gửi có kỳ hạn%'
), changed AS (
  UPDATE "fin_expense" e
     SET "exclude_from_pnl" = false, "updatedAt" = CURRENT_TIMESTAMP
    FROM old
   WHERE e."id" = old."id" AND e."exclude_from_pnl" = true
  RETURNING e."id", old."code", old."date", old."amountExVat", old."account_override", old."approval_status", old."sub_category_id", old."cc_code"
)
INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after")
SELECT 'ogs448' || substr(md5(random()::text || clock_timestamp()::text || c."id"), 1, 20), NULL, 'fin.expense.exclude_from_pnl', 'fin_expense', c."id",
       jsonb_build_object('ticket', 'OGS-448', 'code', c."code", 'date', c."date", 'amountExVat', c."amountExVat", 'cost_center', c."cc_code",
                          'sub_category_id', c."sub_category_id", 'account_override', c."account_override", 'approval_status', c."approval_status",
                          'exclude_from_pnl', true),
       jsonb_build_object('ticket', 'OGS-448', 'exclude_from_pnl', false,
                          'reason', 'Anna chốt 02/01/2027: lương lên P&L lấy từ khoản chi Payroll sheet 04 (CC01 → Chi phí trực tiếp, CC02–CC04 → Chi phí nhân sự)')
  FROM changed c;
