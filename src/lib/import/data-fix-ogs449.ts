// Mục CHỈ XEM TRƯỚC của OGS-449 (sổ Tiền gửi & CCTG) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng + câu SQL cố định).
// File prisma/sql/2027-01-02-ogs449-tien-gui-cctg.sql tự chạy khi phát hành (sau db push tạo bảng fin_deposit) — KHÔNG sửa file đó sau khi
// đã chạy. File CHỈ THÊM dòng vào bảng mới fin_deposit (không sửa / xoá giao dịch NH hay dữ liệu nào đang có). Cùng luật với bộ nhập sheet 05
// (src/lib/finance/deposit-model.ts planDepositSync) — test data-fix-conversions.test.ts so chuỗi điều kiện với file SQL:
//   1. Mỗi giao dịch NH "Gửi tiền có kỳ hạn" (chiều Ra) chưa gắn khoản → 1 khoản Đang giữ (gốc / giá mua = số tiền, ngày mở = ngày giao dịch).
//      Loại: BNK-2026-0164 / 0185 / 0195 (CCTG Bảo Lộc theo spec) hoặc nội dung có "CCTG" / "chứng chỉ" / "chuyển nhượng" → CCTG;
//      còn lại Tiết kiệm. Số sổ: dãy 10–20 chữ số đầu tiên trong nội dung (khác số tài khoản); BNK-2026-0166 / 0167 không đọc được thì theo
//      spec (30.000.000 → 14901134446005; 10.000.000 → 14901134447001). Mệnh giá CCTG để trống (Anna tự nhập).
//   2. Mỗi giao dịch "Tất toán tiền gửi" (chiều Vào) chưa gắn khoản: số sổ của đúng 1 khoản Đang giữ nằm trong nội dung / TK đối ứng → khoản
//      đó Đã tất toán, lãi = tiền tất toán − gốc.
//   3. Còn lại mà đọc được số sổ mới → khoản Đã tất toán, ngày mở / giao dịch mở trống (sổ mở trước 2026), gốc = tiền tất toán − lãi sheet 03
//      (hóa đơn Thu nhập tài chính khớp giao dịch, hoặc cùng ngày khi ngày đó chỉ có 1 giao dịch tất toán); không tìm được lãi → gốc trống.
//   4. Không thấy số sổ → không tạo, giao dịch hiện "Chưa ghép" ở tab để người dùng chọn khoản.
// Bản xem trước là 1 mục, mỗi giao dịch tiền gửi 1 dòng: khoản sẽ tạo (hoặc "Chưa ghép") + ghi chú phần thiếu để Anna duyệt.

import type { DataFixConversion } from "@/lib/import/data-fix-conversions";

export const OGS449_SQL_FILE = "prisma/sql/2027-01-02-ogs449-tien-gui-cctg.sql";

/** Chữ có dấu tiếng Việt (thường + hoa) → chữ không dấu — translate() của Postgres (không cần extension unaccent). */
const VI_GROUPS: readonly [string, string][] = [
  ["àáạảãâầấậẩẫăằắặẳẵ", "a"],
  ["èéẹẻẽêềếệểễ", "e"],
  ["ìíịỉĩ", "i"],
  ["òóọỏõôồốộổỗơờớợởỡ", "o"],
  ["ùúụủũưừứựửữ", "u"],
  ["ỳýỵỷỹ", "y"],
  ["đ", "d"],
];
export const OGS449_FOLD_FROM = VI_GROUPS.map(([s]) => s).join("") + VI_GROUPS.map(([s]) => s.toUpperCase()).join("");
export const OGS449_FOLD_TO = VI_GROUPS.map(([s, d]) => d.repeat([...s].length)).join("").repeat(2);

/** Bản SQL của headerKey (invoice-sheet03-model.ts): bỏ dấu, chữ thường, chỉ giữ a-z0-9. */
export const ogs449Fold = (expr: string) =>
  `regexp_replace(lower(translate(normalize(coalesce(${expr}, ''), NFC), '${OGS449_FOLD_FROM}', '${OGS449_FOLD_TO}')), '[^a-z0-9]', '', 'g')`;

/** Giao dịch mở tiền gửi (depositFlowOfTxn = "OPEN"). `t` = fin_bank_txn. */
export const OGS449_OPEN_WHERE = `t."direction" = 'OUT' AND ${ogs449Fold(`t."cashflow_category"`)} LIKE '%guitiencokyhan%' AND ${ogs449Fold(`t."cashflow_category"`)} NOT LIKE '%tattoantiengui%'`;
/** Giao dịch tất toán tiền gửi (depositFlowOfTxn = "CLOSE"). `t` = fin_bank_txn. */
export const OGS449_CLOSE_WHERE = `t."direction" = 'IN' AND ${ogs449Fold(`t."cashflow_category"`)} LIKE '%tattoantiengui%'`;
/** Giao dịch chưa gắn khoản nào. */
export const OGS449_UNLINKED = `NOT EXISTS (SELECT 1 FROM "fin_deposit" d0 WHERE d0."open_txn_id" = t."id" OR d0."close_txn_id" = t."id")`;

/** Mã BNK của 3 CCTG Bảo Lộc (spec OGS-449). */
export const OGS449_CD_CODES = ["BNK-2026-0164", "BNK-2026-0185", "BNK-2026-0195"] as const;
/** Loại khoản (depositKindOf + 3 mã CCTG của spec). `t` = fin_bank_txn. */
export const OGS449_KIND = `CASE WHEN t."code" IN (${OGS449_CD_CODES.map((c) => `'${c}'`).join(", ")}) OR ${ogs449Fold(`t."content"`)} ~ '(cctg|chungchi|chuyennhuong)' OR ${ogs449Fold(`t."counterparty"`)} ~ '(cctg|chungchi|chuyennhuong)' THEN 'CD' ELSE 'SAVINGS' END`;

const digits = (expr: string) => `regexp_replace(coalesce(${expr}, ''), '\\D', '', 'g')`;
/** Số sổ đọc từ nội dung (depositNumberOf): dãy 10–20 chữ số đầu tiên, khác số tài khoản / TK đối ứng. `t` = fin_bank_txn. */
export const OGS449_NUMBER_OF = `(SELECT m.r[1] FROM regexp_matches(coalesce(t."content", ''), '\\d+', 'g') WITH ORDINALITY AS m(r, i) WHERE length(m.r[1]) BETWEEN 10 AND 20 AND m.r[1] <> ${digits(`t."account"`)} AND m.r[1] <> ${digits(`t."counter_account"`)} ORDER BY m.i LIMIT 1)`;
/** Số sổ của 2 sổ tiết kiệm online theo spec (khi nội dung không có số). */
export const OGS449_NUMBER_FALLBACK = `CASE WHEN t."code" IN ('BNK-2026-0166', 'BNK-2026-0167') AND t."amount" = 30000000 THEN '14901134446005' WHEN t."code" IN ('BNK-2026-0166', 'BNK-2026-0167') AND t."amount" = 10000000 THEN '14901134447001' END`;

/** Lãi sheet 03 của giao dịch tất toán (closeInterestLookup). `t` = fin_bank_txn. */
export const OGS449_INTEREST = `coalesce(
  (SELECT sum(bm."amount") FROM "fin_bank_match" bm JOIN "fin_invoice" fi ON fi."id" = bm."invoice_id" WHERE bm."bank_txn_id" = t."id" AND bm."doc_type" = 'INV' AND fi."revenue_type" = 'FINANCIAL_INCOME'),
  CASE WHEN (SELECT count(*) FROM "fin_bank_txn" t2 WHERE t2."date" = t."date" AND t2."direction" = 'IN' AND ${ogs449Fold(`t2."cashflow_category"`)} LIKE '%tattoantiengui%') = 1
       THEN (SELECT sum(fi2."amountExVat") FROM "fin_invoice" fi2 WHERE fi2."revenue_type" = 'FINANCIAL_INCOME' AND fi2."issueDate" = t."date") END)`;

/** Khoản Đang giữ mà giao dịch tất toán `t` trỏ tới theo số sổ (closeMatchOf). `d` = fin_deposit. */
export const OGS449_CLOSE_MATCH = `d."status" = 'HOLDING' AND d."close_txn_id" IS NULL AND length(${digits(`d."number"`)}) >= 6
       AND (${digits(`d."number"`)} IN (SELECT x.r[1] FROM regexp_matches(coalesce(t."content", ''), '\\d+', 'g') AS x(r)) OR ${digits(`d."number"`)} = ${digits(`t."counter_account"`)})
       AND (d."open_date" IS NULL OR d."open_date" <= t."date")`;

const vnd = (expr: string) => `replace(to_char(${expr}, 'FM999,999,999,999,999,990'), ',', '.') || ' ₫'`;
const kindVi = (expr: string) => `CASE WHEN ${expr} = 'CD' THEN 'CCTG' ELSE 'Tiết kiệm' END`;

/**
 * 1 dòng / giao dịch tiền gửi (mở + tất toán). Mở: khoản sẽ tạo + giao dịch tất toán sẽ ghép (nếu thấy). Tất toán không ghép được vào giao
 * dịch mở: khoản Đã tất toán mới (sổ mở trước 2026) hoặc "Chưa ghép". `unlinked` = chỉ giao dịch chưa gắn khoản (DB đã có bảng fin_deposit).
 */
function proposal(unlinked: boolean): string {
  const only = unlinked ? ` AND ${OGS449_UNLINKED}` : "";
  // Số sổ (đã tính fallback) của giao dịch mở — dùng lại để tìm giao dịch tất toán ghép được.
  const openNum = `coalesce(${OGS449_NUMBER_OF}, ${OGS449_NUMBER_FALLBACK})`;
  const tc = (alias: string) => OGS449_CLOSE_WHERE.replaceAll("t.", `${alias}.`);
  const closeOf = (numExpr: string) =>
    `(SELECT c."code" || ' ngày ' || to_char(c."date", 'DD/MM/YYYY') || ' · ' || ${vnd(`c."amount"`)} FROM "fin_bank_txn" c WHERE ${tc("c")} AND c."date" >= t."date" AND length(${numExpr}) >= 6 AND (${numExpr} IN (SELECT x.r[1] FROM regexp_matches(coalesce(c."content", ''), '\\d+', 'g') AS x(r)) OR ${numExpr} = ${digits(`c."counter_account"`)}) ORDER BY c."date", c."code" LIMIT 1)`;
  // Giao dịch tất toán có giao dịch mở (cùng số sổ) → đã nằm ở dòng của giao dịch mở.
  const hasOpen = `EXISTS (SELECT 1 FROM "fin_bank_txn" o WHERE ${OGS449_OPEN_WHERE.replaceAll("t.", "o.")} AND o."date" <= t."date" AND length(coalesce(${OGS449_NUMBER_OF.replaceAll("t.", "o.")}, ${OGS449_NUMBER_FALLBACK.replaceAll("t.", "o.")}, '')) >= 6 AND (coalesce(${OGS449_NUMBER_OF.replaceAll("t.", "o.")}, ${OGS449_NUMBER_FALLBACK.replaceAll("t.", "o.")}) IN (SELECT x.r[1] FROM regexp_matches(coalesce(t."content", ''), '\\d+', 'g') AS x(r)) OR coalesce(${OGS449_NUMBER_OF.replaceAll("t.", "o.")}, ${OGS449_NUMBER_FALLBACK.replaceAll("t.", "o.")}) = ${digits(`t."counter_account"`)}))`;
  return `
      SELECT * FROM (
        SELECT t."id"::text AS "id",
               t."code"::text AS "code",
               '(chưa có khoản)'::text AS "old",
               concat_ws(' · ', ${kindVi(OGS449_KIND)}, 'Số sổ ' || coalesce(${openNum}, '(trống)'), 'Gốc / giá mua ' || ${vnd(`t."amount"`)},
                 CASE WHEN ${closeOf(openNum)} IS NULL THEN 'Đang giữ' ELSE 'Đã tất toán' END)::text AS "new",
               concat_ws(' · ', 'Mở ' || to_char(t."date", 'DD/MM/YYYY'), nullif(left(btrim(t."content"), 160), ''),
                 CASE WHEN ${openNum} IS NULL THEN 'Thiếu số sổ — giao dịch tất toán (nếu có) phải ghép tay' END,
                 CASE WHEN ${OGS449_KIND} = 'CD' THEN 'Mệnh giá để trống — Anna nhập trên form (ô CCTG tạm lấy giá mua)' END,
                 'Tất toán: ' || ${closeOf(openNum)}) AS "note",
               t."date" AS "d"
          FROM "fin_bank_txn" t
         WHERE ${OGS449_OPEN_WHERE}${only}
        UNION ALL
        SELECT t."id"::text, t."code"::text, '(chưa có khoản)'::text,
               CASE WHEN ${OGS449_NUMBER_OF} IS NULL THEN 'Chưa ghép — người dùng chọn khoản trên tab'
                    ELSE concat_ws(' · ', ${kindVi(OGS449_KIND)}, 'Số sổ ' || ${OGS449_NUMBER_OF}, 'Đã tất toán',
                      CASE WHEN ${OGS449_INTEREST} IS NULL THEN 'Gốc (trống)' ELSE 'Gốc ' || ${vnd(`t."amount" - greatest(${OGS449_INTEREST}, 0)`)} END) END::text,
               concat_ws(' · ', 'Tất toán ' || to_char(t."date", 'DD/MM/YYYY') || ' · ' || ${vnd(`t."amount"`)}, nullif(left(btrim(t."content"), 160), ''),
                 CASE WHEN ${OGS449_NUMBER_OF} IS NULL THEN 'Không thấy số sổ trong nội dung'
                      ELSE 'Sổ mở trước 2026 — ngày mở / giao dịch mở để trống' END,
                 CASE WHEN ${OGS449_NUMBER_OF} IS NOT NULL AND ${OGS449_INTEREST} IS NULL THEN 'Không tìm được lãi ở sheet 03 — gốc để trống, Anna sửa tay' END,
                 CASE WHEN ${OGS449_INTEREST} IS NOT NULL THEN 'Lãi sheet 03 ' || ${vnd(OGS449_INTEREST)} END),
               t."date"
          FROM "fin_bank_txn" t
         WHERE ${OGS449_CLOSE_WHERE}${only} AND NOT ${hasOpen}
      ) p
      ORDER BY p."d", p."code"`;
}

/** Cột chọn ra (bỏ cột sắp xếp "d"). */
const select = (sql: string) => `SELECT q."id", q."code", q."old", q."new", q."note" FROM (${sql}) q`;

export const OGS449_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs449-tien-gui-cctg",
    ticket: "OGS-449",
    title:
      "Sổ Tiền gửi & CCTG: tạo khoản từ giao dịch NH «Gửi tiền có kỳ hạn» / «Tất toán tiền gửi» (chỉ thêm dòng vào bảng mới, không sửa giao dịch NH) — mỗi giao dịch 1 dòng, ghi rõ phần thiếu (số sổ, ngày mở, gốc, mệnh giá) (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS449_SQL_FILE,
    field: { table: "fin_deposit", column: "status", label: "Tiền gửi & CCTG · Khoản", pgType: "varchar", codeColumn: null, allowed: null, nullable: false },
    proposalSql: select(proposal(true)),
    proposalSqlBeforePush: select(proposal(false)),
  },
];
