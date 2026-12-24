// Mục CHỈ XEM TRƯỚC của OGS-250 (chuyển liên kết cũ chặng thu / khoản chi → giao dịch NH sang bảng khớp fin_bank_match, Nguồn khớp
// "OS (cũ)") cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng + câu SQL cố định). File prisma/sql/2026-12-24-ogs250-bank-sheet05-06.sql
// tự chạy khi phát hành và THÊM dòng fin_bank_match — KHÔNG sửa file đó. Câu SELECT dưới đây liệt kê ĐÚNG các dòng câu INSERT sẽ thêm
// (cùng nguồn, cùng thứ tự đánh số MAT-NNNN) để Anna duyệt trước khi gộp. Liên kết cũ GIỮ NGUYÊN (Đã thu / Đã trả không đổi).
// File đã chạy rồi → 0 dòng. DB chưa có bảng fin_bank_match (chưa db push) → câu "trước db push" (không lọc dòng đã chuyển).
// Hoàn tác: prisma/sql/manual/2026-12-24-ogs250-bank-match-rollback.sql. Test: data-fix-conversions.test.ts so nguồn với file SQL.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS250_SQL_FILE = "prisma/sql/2026-12-24-ogs250-bank-sheet05-06.sql";

/**
 * Nguồn dòng khớp cũ — GIỐNG HỆT CTE "src" của câu INSERT trong file SQL (test so khớp). Amount matched: chặng thu = số tiền chặng; khoản
 * chi = tiền gồm VAT (withVat — src/lib/finance/finance-formulas.ts), như src/lib/finance/bank-match-sync.ts.
 */
export const OGS250_LEGACY_SOURCE = `SELECT 'leg:' || l."id" AS "legacy_ref", l."bankTransactionId" AS "bank_txn_id", 'INV' AS "doc_type",
         i."code" AS "doc_code", i."id" AS "invoice_id", NULL::varchar AS "expense_id", l."amount" AS "amount",
         1 AS "kind", l."date" AS "doc_date", l."createdAt" AS "doc_created_at"
    FROM "fin_invoice_leg" l JOIN "fin_invoice" i ON i."id" = l."invoiceId"
   WHERE l."bankTransactionId" IS NOT NULL
  UNION ALL
  SELECT 'exp:' || e."id", e."bankTransactionId", 'EXP',
         e."code", NULL::varchar, e."id", round(e."amountExVat" * (100 + e."vatRate") / 100, 0),
         2, e."date", e."createdAt"
    FROM "fin_expense" e
   WHERE e."bankTransactionId" IS NOT NULL`;

/** Thứ tự đánh số MAT-NNNN — giống hệt file SQL. */
export const OGS250_LEGACY_ORDER = `ORDER BY b."date", b."code", s."kind", s."doc_date", s."doc_created_at", s."legacy_ref"`;

/** Mã MAT từ số thứ tự (đệm 4 chữ số, dài hơn thì in đủ — như formatFinanceCode). */
export const OGS250_MAT_CODE = `CASE WHEN length(n."seq"::text) < 4 THEN 'MAT-' || lpad(n."seq"::text, 4, '0') ELSE 'MAT-' || n."seq"::text END`;

/** Định dạng tiền 1.234.567 ₫. */
const vnd = (expr: string) => `replace(to_char(${expr}, 'FM999,999,999,999,999,990'), ',', '.') || ' ₫'`;

function proposal(skipMigrated: boolean): string {
  const notMigrated = skipMigrated
    ? `WHERE NOT EXISTS (SELECT 1 FROM "fin_bank_match" m WHERE m."legacy_ref" = s."legacy_ref")`
    : "";
  return `
      SELECT n."legacy_ref"::text AS "id",
             n."bank_code"::text AS "code",
             NULL::text AS "old",
             (${OGS250_MAT_CODE}) || ' · ' || n."doc_type" || ' ' || n."doc_code" || ' · ' || ${vnd(`n."amount"`)} AS "new",
             concat_ws(' · ',
               'Giao dịch ' || n."bank_code" || ' ngày ' || to_char(n."bank_date", 'YYYY-MM-DD'),
               CASE WHEN n."doc_type" = 'INV' THEN 'Chặng thu ngày ' ELSE 'Khoản chi ngày ' END || to_char(n."doc_date", 'YYYY-MM-DD'),
               'Nguồn khớp OS (cũ)'
             ) AS "note"
        FROM (
          SELECT s.*, b."code" AS "bank_code", b."date" AS "bank_date",
                 COALESCE((SELECT c."value" FROM "fin_code_counter" c WHERE c."key" = 'MAT'), 0)
                   + row_number() OVER (${OGS250_LEGACY_ORDER}) AS "seq"
            FROM (
  ${OGS250_LEGACY_SOURCE}
            ) s JOIN "fin_bank_txn" b ON b."id" = s."bank_txn_id"
           ${notMigrated}
        ) n
       ORDER BY n."seq" ASC`;
}

export const OGS250_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs250-bank-match-legacy",
    ticket: "OGS-250",
    title:
      "Chuyển liên kết cũ chặng thu / khoản chi → giao dịch NH sang bảng Đối soát (dòng MAT, Nguồn khớp OS (cũ)) — liên kết cũ giữ nguyên (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS250_SQL_FILE,
    field: {
      table: "fin_bank_match",
      column: "legacy_ref",
      label: "Đối soát · Dòng khớp OS (cũ)",
      pgType: "text",
      codeColumn: "code",
      allowed: null,
      nullable: true,
    },
    proposalSql: proposal(true),
    proposalSqlBeforePush: proposal(false),
  },
];
