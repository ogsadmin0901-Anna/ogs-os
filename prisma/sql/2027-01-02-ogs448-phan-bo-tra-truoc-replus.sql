-- Ogs OS — OGS-448 (Anna chốt 02/01/2027 18:48 «Thêm vào 0614», nhắc 19:53): PHÂN BỔ CHI PHÍ TRẢ TRƯỚC.
-- EXP-2026-0103 Replus thuê văn phòng 20.280.000 trước VAT, TK 242, HĐ 36 tháng 12/10/2026 – 11/10/2029, trả trước, «phân bổ đều 36 tháng ở
-- sheet 08» → gắn lịch phân bổ 36 tháng từ 10/2026: P&L đưa 563.333,33 ₫/tháng vào Chi phí G&A (10/2026 – 09/2029) thay vì không lên P&L.
-- Cột prepaid_months / prepaid_start_month do db push tạo (schema.prisma) — file chạy SAU db push. Chỉ đổi 2 cột này, KHÔNG xoá dòng nào,
-- không đổi số tiền / cờ «Không ghi P&L» (P&L đọc khoản phân bổ qua PREPAID_EXPENSE_WHERE, bỏ qua cờ đó).
-- Xem trước: npm run data:v63 -- preview --only OGS-448 — mục ogs448-tra-truoc-replus (src/lib/import/data-fix-ogs448.ts, cùng điều kiện).
-- Ghi audit_log trước / sau. Chạy lại an toàn: khoản đã có lịch phân bổ (FO tự nhập) thì 0 dòng. Không BEGIN / COMMIT.

WITH old AS (
  SELECT e."id", e."code", e."date", e."amountExVat", e."account_override", e."exclude_from_pnl", e."sub_category_id", e."prepaid_months", e."prepaid_start_month"
    FROM "fin_expense" e
   WHERE e."code" = 'EXP-2026-0103' AND e."amountExVat" = 20280000 AND e."prepaid_months" IS NULL
), changed AS (
  UPDATE "fin_expense" e
     SET "prepaid_months" = 36, "prepaid_start_month" = '2026-10', "updatedAt" = CURRENT_TIMESTAMP
    FROM old
   WHERE e."id" = old."id"
  RETURNING e."id", old."code", old."date", old."amountExVat", old."account_override", old."exclude_from_pnl", old."sub_category_id", old."prepaid_months", old."prepaid_start_month"
)
INSERT INTO "audit_log" ("id", "actor_id", "action", "entity_type", "entity_id", "before", "after")
SELECT 'ogs448' || substr(md5(random()::text || clock_timestamp()::text || c."id"), 1, 20), NULL, 'fin.expense.prepaid.set', 'fin_expense', c."id",
       jsonb_build_object('ticket', 'OGS-448', 'code', c."code", 'date', c."date", 'amountExVat', c."amountExVat", 'account_override', c."account_override",
                          'exclude_from_pnl', c."exclude_from_pnl", 'sub_category_id', c."sub_category_id",
                          'prepaid_months', c."prepaid_months", 'prepaid_start_month', c."prepaid_start_month"),
       jsonb_build_object('ticket', 'OGS-448', 'prepaid_months', 36, 'prepaid_start_month', '2026-10',
                          'reason', 'Replus thuê văn phòng trả trước (TK 242), HĐ 36 tháng từ 12/10/2026 — phân bổ đều 36 tháng vào Chi phí G&A như sheet 08 FO (Anna chốt 02/01/2027 18:48)')
  FROM changed c;
