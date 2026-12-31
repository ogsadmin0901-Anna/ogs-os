-- Ogs OS — OGS-403 (FIN Studio V4 · Tab 4 Chi phí & Thanh toán): đợt chi, duyệt khoản chi, budget theo Cost Center.
-- Bảng "fin_expense_payment", "fin_expense_approval_log", "fin_cost_center_budget" và cột "fin_expense"."approval_status" (mặc định
-- DA_DUYET → khoản chi cũ là Đã duyệt), "approved_by_id", "approved_at", "reject_reason" do `prisma db push` tạo từ prisma/schema.prisma —
-- chạy TRƯỚC file này. File này chỉ làm phần db push không làm:
--   1. CHECK ở DB: tiền đợt chi > 0; budget ≥ 0; kỳ budget dạng "YYYY-MM" (máy chủ đã kiểm trước khi lưu — src/lib/finance/finance-model.ts).
--   2. Tạo bù đợt chi: mỗi khoản chi đã liên kết giao dịch NH (liên kết cũ "bankTransactionId") mà CHƯA có đợt chi nào → thêm 1 đợt chi
--      = Tổng phải trả (trước VAT × (100 + VAT%) / 100, làm tròn đồng), ngày chi = ngày giao dịch NH, gắn BNK đó và dòng khớp "exp:<id>"
--      (OGS-250) nếu có. Khoản chi Tổng = 0 bỏ qua. Không sửa / xoá dòng cũ nào; Đã thanh toán của khoản chi cũ giữ đúng như trước.
-- Phát hành tự chạy file này đúng 1 lần (bảng ogs_sql_applied, sau db push). Chạy lại an toàn: CHECK thêm khi chưa có; tạo bù chỉ cho khoản
-- chi chưa có đợt chi, id cố định theo khoản chi (ON CONFLICT DO NOTHING). Không BEGIN / COMMIT.
-- Quay lui phần tạo bù (nếu cần, chạy tay): DELETE FROM "fin_expense_payment" WHERE "id" LIKE 'ogs403%';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_expense_payment_amount_check') THEN
    ALTER TABLE "fin_expense_payment" ADD CONSTRAINT "fin_expense_payment_amount_check" CHECK ("amount" > 0);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_cost_center_budget_amount_check') THEN
    ALTER TABLE "fin_cost_center_budget" ADD CONSTRAINT "fin_cost_center_budget_amount_check" CHECK ("amount" >= 0);
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_cost_center_budget_period_check') THEN
    ALTER TABLE "fin_cost_center_budget" ADD CONSTRAINT "fin_cost_center_budget_period_check"
      CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
  END IF;
END $$;

INSERT INTO "fin_expense_payment"
  ("id", "expense_id", "amount", "paid_date", "note", "bank_txn_id", "bank_match_id", "created_by_id", "created_at")
SELECT 'ogs403' || substr(md5(e."id"), 1, 24), e."id", round(e."amountExVat" * (100 + e."vatRate") / 100, 0), b."date",
       'Tạo bù từ liên kết ngân hàng cũ (OGS-403)', b."id",
       (SELECT m."id" FROM "fin_bank_match" m
         WHERE m."legacy_ref" = 'exp:' || e."id" AND m."bank_txn_id" = b."id"
           AND NOT EXISTS (SELECT 1 FROM "fin_expense_payment" q WHERE q."bank_match_id" = m."id")),
       e."createdById", CURRENT_TIMESTAMP
  FROM "fin_expense" e
  JOIN "fin_bank_txn" b ON b."id" = e."bankTransactionId"
 WHERE round(e."amountExVat" * (100 + e."vatRate") / 100, 0) > 0
   AND NOT EXISTS (SELECT 1 FROM "fin_expense_payment" p WHERE p."expense_id" = e."id")
ON CONFLICT DO NOTHING;
