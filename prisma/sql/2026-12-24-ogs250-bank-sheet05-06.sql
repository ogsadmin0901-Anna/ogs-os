-- Ogs OS — OGS-250: Giao dịch ngân hàng theo đúng 25 cột sheet "05 Bank Transactions" + Đối soát theo sheet "06 Bank Reconciliation"
-- (file 03. OGS_FIN_Operations_Master). Đúng prisma/schema.prisma (FinBankTransaction, FinBankMatch, FinBankMonthStatement).
--   1. Thêm 11 cột cho giao dịch NH (trống được — giao dịch cũ để trống).
--   2. Tạo bảng fin_bank_match (bảng A — dòng khớp MAT-NNNN) và fin_bank_month_statement (bảng B — 4 số sao kê theo tháng).
--   3. Chuyển liên kết cũ chặng thu / khoản chi → giao dịch NH sang fin_bank_match (Nguồn khớp "OS (cũ)", legacy_ref "leg:<id>" /
--      "exp:<id>"). Liên kết cũ GIỮ NGUYÊN (Đã thu / Đã trả của tab Hóa đơn, Khoản chi không đổi). Chỉ THÊM dòng, không sửa / xoá.
--      Xem trước trước khi gộp: `npm run data:v63 -- preview --only OGS-250` (src/lib/import/data-fix-ogs250.ts — cùng nguồn, cùng thứ tự).
--      Hoàn tác: prisma/sql/manual/2026-12-24-ogs250-bank-match-rollback.sql.
--   4. Đẩy bộ đếm mã MAT lên mã lớn nhất đã có (mã tạo sau không trùng).
-- `prisma db push` cũng tạo cột / bảng; ở đây IF NOT EXISTS nên chạy trước hay sau db push đều không lệch.
-- Phát hành tự chạy file này 1 lần (sau db push). Chạy lại an toàn (dòng đã chuyển bỏ qua theo legacy_ref). Không BEGIN / COMMIT.

-- 1. Cột mới của giao dịch NH.
ALTER TABLE "fin_bank_txn" ADD COLUMN IF NOT EXISTS "txn_time" VARCHAR(20);
ALTER TABLE "fin_bank_txn" ADD COLUMN IF NOT EXISTS "counter_bank" VARCHAR(200);
ALTER TABLE "fin_bank_txn" ADD COLUMN IF NOT EXISTS "counter_account" VARCHAR(60);
ALTER TABLE "fin_bank_txn" ADD COLUMN IF NOT EXISTS "fee" DECIMAL(18,0);
ALTER TABLE "fin_bank_txn" ADD COLUMN IF NOT EXISTS "fee_vat" DECIMAL(18,0);
ALTER TABLE "fin_bank_txn" ADD COLUMN IF NOT EXISTS "statement_balance" DECIMAL(18,0);
ALTER TABLE "fin_bank_txn" ADD COLUMN IF NOT EXISTS "cashflow_category" VARCHAR(120);
ALTER TABLE "fin_bank_txn" ADD COLUMN IF NOT EXISTS "review_flag" VARCHAR(120);
ALTER TABLE "fin_bank_txn" ADD COLUMN IF NOT EXISTS "note" TEXT;
ALTER TABLE "fin_bank_txn" ADD COLUMN IF NOT EXISTS "source_file" VARCHAR(255);

-- 2a. Bảng A — dòng khớp.
CREATE TABLE IF NOT EXISTS "fin_bank_match" (
    "id" VARCHAR(30) NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "bank_txn_id" VARCHAR(30) NOT NULL,
    "doc_type" VARCHAR(3) NOT NULL,
    "doc_code" VARCHAR(60) NOT NULL,
    "invoice_id" VARCHAR(30),
    "expense_id" VARCHAR(30),
    "amount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "source" VARCHAR(20) NOT NULL,
    "legacy_ref" VARCHAR(40),
    "note" TEXT,
    "created_by_id" VARCHAR(30),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fin_bank_match_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "fin_bank_match_code_key" ON "fin_bank_match"("code");
CREATE UNIQUE INDEX IF NOT EXISTS "fin_bank_match_legacy_ref_key" ON "fin_bank_match"("legacy_ref");
CREATE INDEX IF NOT EXISTS "fin_bank_match_bank_txn_id_idx" ON "fin_bank_match"("bank_txn_id");
CREATE INDEX IF NOT EXISTS "fin_bank_match_invoice_id_idx" ON "fin_bank_match"("invoice_id");
CREATE INDEX IF NOT EXISTS "fin_bank_match_expense_id_idx" ON "fin_bank_match"("expense_id");
CREATE INDEX IF NOT EXISTS "fin_bank_match_created_by_id_idx" ON "fin_bank_match"("created_by_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_bank_match_bank_txn_id_fkey') THEN
    ALTER TABLE "fin_bank_match" ADD CONSTRAINT "fin_bank_match_bank_txn_id_fkey"
      FOREIGN KEY ("bank_txn_id") REFERENCES "fin_bank_txn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_bank_match_invoice_id_fkey') THEN
    ALTER TABLE "fin_bank_match" ADD CONSTRAINT "fin_bank_match_invoice_id_fkey"
      FOREIGN KEY ("invoice_id") REFERENCES "fin_invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_bank_match_expense_id_fkey') THEN
    ALTER TABLE "fin_bank_match" ADD CONSTRAINT "fin_bank_match_expense_id_fkey"
      FOREIGN KEY ("expense_id") REFERENCES "fin_expense"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_bank_match_created_by_id_fkey') THEN
    ALTER TABLE "fin_bank_match" ADD CONSTRAINT "fin_bank_match_created_by_id_fkey"
      FOREIGN KEY ("created_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 2b. Bảng B — 4 số sao kê theo tháng "YYYY-MM".
CREATE TABLE IF NOT EXISTS "fin_bank_month_statement" (
    "id" VARCHAR(30) NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "opening" DECIMAL(18,0),
    "total_credit" DECIMAL(18,0),
    "total_debit" DECIMAL(18,0),
    "closing" DECIMAL(18,0),
    "updated_by_id" VARCHAR(30),
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "fin_bank_month_statement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "fin_bank_month_statement_month_key" ON "fin_bank_month_statement"("month");
CREATE INDEX IF NOT EXISTS "fin_bank_month_statement_updated_by_id_idx" ON "fin_bank_month_statement"("updated_by_id");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fin_bank_month_statement_updated_by_id_fkey') THEN
    ALTER TABLE "fin_bank_month_statement" ADD CONSTRAINT "fin_bank_month_statement_updated_by_id_fkey"
      FOREIGN KEY ("updated_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 3. Liên kết cũ → dòng khớp "OS (cũ)". Amount matched: chặng thu = số tiền chặng; khoản chi = tiền gồm VAT (như bank-match-sync.ts).
--    Mã MAT-NNNN tiếp theo bộ đếm, đánh theo ngày giao dịch NH → mã BNK → chặng thu trước khoản chi → ngày chứng từ.
INSERT INTO "fin_bank_match"
  ("id", "code", "bank_txn_id", "doc_type", "doc_code", "invoice_id", "expense_id", "amount", "source", "legacy_ref", "created_at", "updated_at")
WITH src AS (
  SELECT 'leg:' || l."id" AS "legacy_ref", l."bankTransactionId" AS "bank_txn_id", 'INV' AS "doc_type",
         i."code" AS "doc_code", i."id" AS "invoice_id", NULL::varchar AS "expense_id", l."amount" AS "amount",
         1 AS "kind", l."date" AS "doc_date", l."createdAt" AS "doc_created_at"
    FROM "fin_invoice_leg" l JOIN "fin_invoice" i ON i."id" = l."invoiceId"
   WHERE l."bankTransactionId" IS NOT NULL
  UNION ALL
  SELECT 'exp:' || e."id", e."bankTransactionId", 'EXP',
         e."code", NULL::varchar, e."id", round(e."amountExVat" * (100 + e."vatRate") / 100, 0),
         2, e."date", e."createdAt"
    FROM "fin_expense" e
   WHERE e."bankTransactionId" IS NOT NULL
),
numbered AS (
  SELECT s.*,
         COALESCE((SELECT c."value" FROM "fin_code_counter" c WHERE c."key" = 'MAT'), 0)
           + row_number() OVER (ORDER BY b."date", b."code", s."kind", s."doc_date", s."doc_created_at", s."legacy_ref") AS "seq"
    FROM src s JOIN "fin_bank_txn" b ON b."id" = s."bank_txn_id"
   WHERE NOT EXISTS (SELECT 1 FROM "fin_bank_match" m WHERE m."legacy_ref" = s."legacy_ref")
)
SELECT 'ogs250' || substr(md5(n."legacy_ref"), 1, 24),
       CASE WHEN length(n."seq"::text) < 4 THEN 'MAT-' || lpad(n."seq"::text, 4, '0') ELSE 'MAT-' || n."seq"::text END,
       n."bank_txn_id", n."doc_type", n."doc_code", n."invoice_id", n."expense_id", n."amount",
       'OS (cũ)', n."legacy_ref", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM numbered n
 ORDER BY n."seq"
ON CONFLICT DO NOTHING;

-- 4. Bộ đếm MAT ≥ số lớn nhất đã có (không kéo lùi).
INSERT INTO "fin_code_counter" ("key", "value", "updatedAt")
SELECT 'MAT', max(substring(m."code" from '^MAT-([0-9]+)$')::int), now()
  FROM "fin_bank_match" m
 WHERE m."code" ~ '^MAT-[0-9]+$'
HAVING count(*) > 0
ON CONFLICT ("key") DO UPDATE SET "value" = GREATEST("fin_code_counter"."value", EXCLUDED."value"), "updatedAt" = now();
