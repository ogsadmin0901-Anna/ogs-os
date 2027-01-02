-- Ogs OS — OGS-448 (Thiên An trả lời 02/01/2027 20:58, spec v3): PHÂN BỔ CHI PHÍ TRẢ TRƯỚC — 3 khoản phần mềm.
-- Dòng «Phân bổ chi phí trả trước» sheet 08 FO (dòng 32) = bảng phân bổ dòng 69–78. Ngoài Replus (file 2027-01-02-ogs448-phan-bo-tra-truoc-replus.sql)
-- còn 3 khoản phần mềm, cộng lại 139.444 ₫/tháng từ 01/2026:
--   EXP-2026-0003 Phần mềm CKS từ xa Esign   2.485.000 chưa VAT · 36 tháng từ 2026-01 · 69.028 ₫/tháng
--   EXP-2026-0004 Phần mềm HĐ điện tử Misa   1.450.000 chưa VAT · 24 tháng từ 2026-01 · 60.417 ₫/tháng
--   EXP-2026-0007 Phần mềm AMIS Thuế TNCN      240.000 chưa VAT · 24 tháng từ 2026-01 · 10.000 ₫/tháng
-- → P&L chia đều vào Chi phí G&A từng tháng (prepaid-model.ts, PREPAID_EXPENSE_WHERE — bỏ qua cờ «Không ghi P&L», không cần TK 242).
-- Chỉ đổi 2 cột prepaid_months / prepaid_start_month (db push tạo — file chạy SAU db push). KHÔNG xoá dòng, không đổi số tiền / cờ.
-- Khoản không có, hoặc số tiền chưa VAT khác bảng trên → bỏ qua (bản xem trước ghi «CHẶN»).
-- Xem trước: npm run data:v63 -- preview --only OGS-448 — mục ogs448-tra-truoc-phan-mem (src/lib/import/data-fix-ogs448.ts, cùng điều kiện)
-- và ogs448-ga-2026-thang (G&A 2026 theo tháng trước / sau).
-- Ghi audit_log trước / sau. Chạy lại an toàn: khoản đã có lịch phân bổ (file đã chạy / FO tự nhập) thì bỏ qua. Không BEGIN / COMMIT.

WITH plan ("code", "amount", "months", "start_month") AS (
  VALUES ('EXP-2026-0003', 2485000, 36, '2026-01'),
         ('EXP-2026-0004', 1450000, 24, '2026-01'),
         ('EXP-2026-0007', 240000, 24, '2026-01')
), old AS (
  SELECT e."id", e."code", e."date", e."amountExVat", e."account_override", e."exclude_from_pnl", e."sub_category_id", e."prepaid_months", e."prepaid_start_month",
         p."months" AS "new_months", p."start_month" AS "new_start_month"
    FROM "fin_expense" e
    JOIN plan p ON p."code" = e."code"
   WHERE e."amountExVat" = p."amount" AND e."prepaid_months" IS NULL AND e."prepaid_start_month" IS NULL
), changed AS (
  UPDATE "fin_expense" e
     SET "prepaid_months" = old."new_months", "prepaid_start_month" = old."new_start_month", "updatedAt" = CURRENT_TIMESTAMP
    FROM old
   WHERE e."id" = old."id" AND e."prepaid_months" IS NULL
  RETURNING e."id", old."code", old."date", old."amountExVat", old."account_override", old."exclude_from_pnl", old."sub_category_id", old."prepaid_months",
            old."prepaid_start_month", old."new_months", old."new_start_month"
)
INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after")
SELECT 'ogs448' || substr(md5(random()::text || clock_timestamp()::text || c."id"), 1, 20), NULL, 'fin.expense.prepaid.set', 'fin_expense', c."id",
       jsonb_build_object('ticket', 'OGS-448', 'code', c."code", 'date', c."date", 'amountExVat', c."amountExVat", 'account_override', c."account_override",
                          'exclude_from_pnl', c."exclude_from_pnl", 'sub_category_id', c."sub_category_id",
                          'prepaid_months', c."prepaid_months", 'prepaid_start_month', c."prepaid_start_month"),
       jsonb_build_object('ticket', 'OGS-448', 'prepaid_months', c."new_months", 'prepaid_start_month', c."new_start_month",
                          'reason', 'Phần mềm trả trước — phân bổ đều vào Chi phí G&A theo bảng phân bổ sheet 08 FO dòng 69–78 (Thiên An 02/01/2027 20:58)')
  FROM changed c;
