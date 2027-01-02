// Mục CHỈ XEM TRƯỚC của OGS-448 (lương Payroll lên P&L) cho lệnh `npm run data:v63` (OGS-182) — THUẦN (chỉ hằng + câu SQL cố định).
// File prisma/sql/2027-01-02-ogs448-payroll-len-pnl.sql tự chạy khi phát hành — KHÔNG sửa file đó sau khi đã chạy.
//
// Nguyên nhân (OGS-446 đã bật "Ghi P&L = Có" cho Sub-category Payroll mà P&L vẫn 0 đồng lương): bộ nhập sheet 04 (OGS-432) gắn cờ "không
// lên P&L" (fin_expense.exclude_from_pnl) cho mọi dòng có Account override (dòng lương FO ghi 334 / 3383) hoặc FO ghi "Không ghi P&L" (FO lấy
// lương sheet 08 từ file HR). Luật P&L chung (finance-scope.ts PNL_EXPENSE_WHERE) loại mọi khoản mang cờ này → cả CC01 lẫn CC02–CC04 đều mất.
//
//   1. Mục áp ĐÚNG câu UPDATE của file: khoản chi Category Payroll đang mang cờ → bỏ cờ. Giữ cờ cho thuế nộp thay 3335 / 3331 và tiền gửi 1281
//      (TK của Sub-category hoặc Account override, hoặc Mô tả là chứng chỉ tiền gửi); override khác 334 / 3383 (vd 242) giữ nguyên.
//   2. Bảng Payroll 2026 theo tháng × Cost Center (CC01–CC04, thiếu CC) — số P&L đang có → sau khi sửa, số khoản, chưa duyệt, từ chối; để
//      trống cột "FO sheet 08" / "Chênh lệch" cho Thiên An / Anna điền (AC3). Payroll CC01 → Chi phí trực tiếp, còn lại → Chi phí nhân sự.
//      Sheet 04 FO chỉ có Payroll CC03 → CC01 / CC04 bên OS nhiều khả năng 0, còn FO sheet 08 có (lấy từ file HR) — ghi rõ trên từng dòng.
//   3. Khoản chi 2026 VẪN không lên P&L sau khi sửa, gộp theo Category / Sub-category / Account override — để thấy lương nằm sai Category (G5).
//   4. EXP-2026-0125 «Chứng chỉ tiền gửi Bảo Lộc» 03/11/2026 (đang G&A / Others / 6428) → «Tiền gửi / Đầu tư» 1281 — file SQL thứ 2
//      (OGS448_DEPOSIT_SQL_FILE), như 2 dòng tháng 12 ở OGS-446.
//   5. PHÂN BỔ CHI PHÍ TRẢ TRƯỚC (Anna chốt 18:48, nhắc 19:53): EXP-2026-0103 Replus thuê văn phòng 20.280.000 (TK 242) → lịch phân bổ 36
//      tháng từ 10/2026 — file SQL thứ 3 (OGS448_PREPAID_SQL_FILE). P&L chia đều vào Chi phí G&A (prepaid-model.ts).
//   6. Dò nguồn phần 139.444 ₫/tháng từ T1/2026 của dòng «Phân bổ chi phí trả trước» sheet 08 FO: khoản chi TK 242 / không lên P&L có
//      chữ phần mềm / MISA + EXP-2026-0003, 0004, 0007 — số chia 12 / 24 / 36 tháng để người đối chiếu công thức FO. KHÔNG tự gắn lịch.
// File SQL đã chạy → mục 1, 4, 5 ra 0 dòng; mục 2, 3, 6 vẫn ra bảng (chỉ đọc).

import type { DataFixConversion, FieldSpec } from "@/lib/import/data-fix-conversions";

export const OGS448_SQL_FILE = "prisma/sql/2027-01-02-ogs448-payroll-len-pnl.sql";

/** File SQL thứ 2 (Thiên An bổ sung 18:29): EXP-2026-0125 chứng chỉ tiền gửi tháng 11 → Sub-category «Tiền gửi / Đầu tư». */
export const OGS448_DEPOSIT_SQL_FILE = "prisma/sql/2027-01-02-ogs448-tien-gui-bao-loc-thang11.sql";

/** Sub-category đích «Tiền gửi / Đầu tư» (G&A, TK 1281) — cùng câu OGS-446. `t` = fin_expense_sub_category. */
export const OGS448_DEPOSIT_TARGET = `SELECT t."id", t."category_id" FROM "fin_expense_sub_category" t WHERE t."category_id" = 'fincat_ga' AND t."name" = 'Tiền gửi / Đầu tư' AND btrim(t."account_code") = '1281' ORDER BY (t."id" = 'finsub_ga_10') DESC, t."id" LIMIT 1`;

/** Khoản chi cần chuyển: EXP-2026-0125 «Chứng chỉ tiền gửi Bảo Lộc» 03/11/2026. `e` = fin_expense. */
export const OGS448_DEPOSIT_WHERE = `e."code" = 'EXP-2026-0125' AND lower(e."description") LIKE '%tiền gửi%'`;

/**
 * File SQL thứ 3 (Anna chốt 18:48, nhắc 19:53 — PHÂN BỔ CHI PHÍ TRẢ TRƯỚC): EXP-2026-0103 Replus thuê văn phòng 20.280.000 (TK 242, HĐ 36
 * tháng từ 12/10/2026) → lịch phân bổ 36 tháng từ 10/2026 (563.333,33 ₫/tháng vào Chi phí G&A).
 */
export const OGS448_PREPAID_SQL_FILE = "prisma/sql/2027-01-02-ogs448-phan-bo-tra-truoc-replus.sql";
/** Khoản chi Replus (không đọc cột mới — dùng được cả trước db push). `e` = fin_expense. */
export const OGS448_PREPAID_WHERE = `e."code" = 'EXP-2026-0103' AND e."amountExVat" = 20280000`;
export const OGS448_PREPAID_MONTHS = 36;
export const OGS448_PREPAID_START = "2026-10";
/** Phần «Phân bổ chi phí trả trước» của sheet 08 FO chưa rõ nguồn (139.444 ₫/tháng từ T1/2026) — số để dò khoản khớp. */
export const OGS448_UNKNOWN_MONTHLY = 139444;

/** Ghi chú cho bảng đối chiếu FO (Thiên An 18:29): sheet 04 FO chỉ có Payroll CC03; CC01 / CC04 của FO sheet 08 lấy từ file HR. */
export const OGS448_SOURCE_NOTE =
  "Sheet 04 FO chỉ có Payroll CC03 (không có CC01, CC02, CC04); lương CC01 (delivery) và CC04 (Ban điều hành) trong FO sheet 08 lấy từ file HR, không có trong sheet 04";

/**
 * Câu UPDATE của file: khoản chi Category Payroll đang mang cờ "không lên P&L", override trống / 334 / 3383, không phải thuế 3335 / 3331 hay
 * tiền gửi 1281 (theo TK Sub-category), Mô tả không phải tiền gửi. `e` = fin_expense. Cùng luật bộ nhập (expense-sheet04-model.ts
 * sheet04ExcludeFromPnl).
 */
export const OGS448_WHERE = `e."category_id" = 'fincat_payroll' AND e."exclude_from_pnl" = true AND (e."account_override" IS NULL OR btrim(e."account_override") IN ('', '334', '3383')) AND NOT EXISTS (SELECT 1 FROM "fin_expense_sub_category" s WHERE s."id" = e."sub_category_id" AND btrim(s."account_code") IN ('3335', '3331', '1281')) AND lower(e."description") NOT LIKE '%chứng chỉ tiền gửi%' AND lower(e."description") NOT LIKE '%tiền gửi có kỳ hạn%'`;

/** Khoảng ngày của bảng tổng hợp (P&L 2026). */
export const OGS448_YEAR_FROM = "2026-01-01";
export const OGS448_YEAR_TO = "2027-01-01";

const vnd = (expr: string) => `replace(to_char(${expr}, 'FM999,999,999,999,999,990'), ',', '.') || ' ₫'`;

/** Số P&L của 1 khoản chi = trước VAT + phí ngoại tệ (pnl-model.ts pnlExpenseAmountOf). */
const AMOUNT = `(e."amountExVat" + coalesce(e."fx_fee_amount", 0))`;

/**
 * Phần còn lại của luật P&L (PNL_EXPENSE_WHERE) ngoài cờ: Sub-category trống hoặc Ghi P&L, không phải tiền gửi 1281. `sc` = Sub-category
 * của khoản chi (LEFT JOIN).
 */
const PNL_REST = `(sc."id" IS NULL OR (sc."in_pnl" AND sc."account_code" <> '1281')) AND (e."account_override" IS NULL OR e."account_override" <> '1281')`;

/** Dòng P&L của khoản chi Payroll theo Cost Center (pnl-model.ts pnlLineOfExpense). */
const PNL_LINE = `CASE WHEN upper(btrim(coalesce(cc."code", ''))) = 'CC01' THEN 'Chi phí trực tiếp' ELSE 'Chi phí nhân sự' END`;

/**
 * Khoản chi Payroll năm 2026 (1 dòng / khoản): tháng, mã CC (trống = thiếu CC), số P&L, trạng thái duyệt, đang lên P&L / sau khi sửa / sẽ bỏ cờ.
 */
const PAYROLL_2026 = `
  SELECT to_char(e."date", 'YYYY-MM') AS "month",
         upper(btrim(coalesce(cc."code", ''))) AS "cc",
         ${AMOUNT} AS "amount",
         e."approval_status"::text AS "st",
         (e."exclude_from_pnl" = false AND ${PNL_REST}) AS "now_in",
         ((e."exclude_from_pnl" = false OR (${OGS448_WHERE})) AND ${PNL_REST}) AS "after_in",
         (${OGS448_WHERE}) AS "fix"
    FROM "fin_expense" e
    LEFT JOIN "fin_cost_center" cc ON cc."id" = e."costCenterId"
    LEFT JOIN "fin_expense_sub_category" sc ON sc."id" = e."sub_category_id"
   WHERE e."category_id" = 'fincat_payroll' AND e."date" >= DATE '${OGS448_YEAR_FROM}' AND e."date" < DATE '${OGS448_YEAR_TO}'`;

/** 12 tháng 2026 + dòng Cả năm (sort = 9999). */
const MONTHS = `
  SELECT to_char(mm, 'YYYY-MM') AS "month", to_char(mm, 'YYYY-MM') AS "sort" FROM generate_series(DATE '${OGS448_YEAR_FROM}', DATE '2026-12-01', INTERVAL '1 month') mm
  UNION ALL SELECT 'Cả năm 2026', '9999'`;

/** Dòng xem trước khoản Replus: đang không lên P&L → phân bổ 36 tháng, số mỗi tháng, phần rơi vào 2026. */
const PREPAID_SELECT = `
      SELECT e."id"::text AS "id",
             e."code"::text AS "code",
             'Chưa phân bổ (không lên P&L)'::text AS "old",
             ('${OGS448_PREPAID_MONTHS} tháng từ ${OGS448_PREPAID_START}')::text AS "new",
             concat_ws(' · ',
               to_char(e."date", 'YYYY-MM-DD'),
               ${vnd(AMOUNT)} || ' (trước VAT + phí ngoại tệ)',
               'Mỗi tháng vào Chi phí G&A: ' || ${vnd(`round(${AMOUNT} / ${OGS448_PREPAID_MONTHS}.0)`)},
               'Phần 2026 (10–12/2026): ' || ${vnd(`round(${AMOUNT} * 3 / ${OGS448_PREPAID_MONTHS}.0)`)},
               'Override ' || nullif(btrim(e."account_override"), ''),
               coalesce(sc."name" || ' (' || btrim(sc."account_code") || ')', 'Chưa có Sub-category'),
               CASE e."approval_status"::text WHEN 'DA_DUYET' THEN 'Đã duyệt' WHEN 'CHO_DUYET' THEN 'CHƯA DUYỆT' ELSE 'TỪ CHỐI' END,
               left(btrim(e."description"), 160)
             ) AS "note"
        FROM "fin_expense" e
        LEFT JOIN "fin_expense_sub_category" sc ON sc."id" = e."sub_category_id"`;

/** Khoản chi ứng viên cho phần 139.444 ₫/tháng (không đọc cột mới). */
const PREPAID_CANDIDATE_WHERE = `(
        e."code" IN ('EXP-2026-0003', 'EXP-2026-0004', 'EXP-2026-0007')
        OR btrim(coalesce(e."account_override", '')) = '242'
        OR btrim(coalesce(sc."account_code", '')) = '242'
        OR ((e."exclude_from_pnl" OR NOT coalesce(sc."in_pnl", true)) AND (lower(e."description") LIKE '%misa%' OR lower(e."description") LIKE '%phần mềm%' OR lower(e."description") LIKE '%software%' OR lower(e."description") LIKE '%license%'))
      ) AND e."date" < DATE '${OGS448_YEAR_TO}' AND NOT (${OGS448_PREPAID_WHERE})`;

/** Chia 12 / 24 / 36 tháng; đánh dấu khi ra đúng 139.444 ₫/tháng. */
const splitNote = (amount: string) => `concat_ws(' · ',
               '÷12 = ' || ${vnd(`round(${amount} / 12.0)`)},
               '÷24 = ' || ${vnd(`round(${amount} / 24.0)`)},
               '÷36 = ' || ${vnd(`round(${amount} / 36.0)`)},
               CASE WHEN round(${amount} / 12.0) = ${OGS448_UNKNOWN_MONTHLY} THEN 'KHỚP ${OGS448_UNKNOWN_MONTHLY}/tháng nếu chia 12 tháng' END,
               CASE WHEN round(${amount} / 24.0) = ${OGS448_UNKNOWN_MONTHLY} THEN 'KHỚP ${OGS448_UNKNOWN_MONTHLY}/tháng nếu chia 24 tháng' END,
               CASE WHEN round(${amount} / 36.0) = ${OGS448_UNKNOWN_MONTHLY} THEN 'KHỚP ${OGS448_UNKNOWN_MONTHLY}/tháng nếu chia 36 tháng' END)`;

const PREPAID_CANDIDATES = `
      SELECT x."id", x."code", x."old", 'Chờ đối chiếu công thức sheet 08'::text AS "new", x."note"
        FROM (
          SELECT e."id"::text AS "id",
                 e."code"::text AS "code",
                 CASE WHEN e."exclude_from_pnl" OR NOT coalesce(sc."in_pnl", true) THEN 'Không lên P&L' ELSE 'Đang lên P&L (cả số tháng chi)' END::text AS "old",
                 concat_ws(' · ',
                   to_char(e."date", 'YYYY-MM-DD'),
                   ${vnd(AMOUNT)} || ' (trước VAT + phí ngoại tệ)',
                   ${splitNote(AMOUNT)},
                   coalesce(c."name", 'Chưa phân loại') || ' / ' || coalesce(sc."name" || ' (' || btrim(sc."account_code") || ')', '—'),
                   'Override ' || nullif(btrim(e."account_override"), ''),
                   left(btrim(e."description"), 160)
                 ) AS "note",
                 to_char(e."date", 'YYYY-MM-DD') || e."code" AS "sort"
            FROM "fin_expense" e
            LEFT JOIN "fin_expense_category" c ON c."id" = e."category_id"
            LEFT JOIN "fin_expense_sub_category" sc ON sc."id" = e."sub_category_id"
           WHERE ${PREPAID_CANDIDATE_WHERE}
          UNION ALL
          SELECT 'tong-misa'::text, 'Tổng EXP-2026-0003 + 0004 + 0007'::text, (count(*)::text || ' khoản')::text,
                 ${vnd(`sum(${AMOUNT})`)} || ' · ' || ${splitNote(`sum(${AMOUNT})`)},
                 'ZZZZ'
            FROM "fin_expense" e
           WHERE e."code" IN ('EXP-2026-0003', 'EXP-2026-0004', 'EXP-2026-0007')
          HAVING count(*) > 0
        ) x
       ORDER BY x."sort"`;

const FIELD: FieldSpec = {
  table: "fin_expense",
  column: "exclude_from_pnl",
  label: "Khoản chi · Không lên P&L",
  pgType: "boolean",
  codeColumn: "code",
  allowed: null,
  nullable: false,
};

export const OGS448_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "ogs448-payroll-bo-co",
    ticket: "OGS-448",
    title:
      "Khoản chi Payroll (lương, BHXH, freelancer) nhập từ sheet 04 đang bị đánh dấu «không lên P&L» → bỏ đánh dấu, để lương vào P&L (CC01 → Chi phí trực tiếp, CC02–CC04 / thiếu CC → Chi phí nhân sự). Thuế 3335 / 3331, tiền gửi 1281 giữ nguyên (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS448_SQL_FILE,
    field: FIELD,
    proposalSql: `
      SELECT e."id"::text AS "id",
             e."code"::text AS "code",
             'Không lên P&L'::text AS "old",
             'Lên P&L'::text AS "new",
             concat_ws(' · ',
               to_char(e."date", 'YYYY-MM-DD'),
               coalesce(cc."code", 'THIẾU CC'),
               '→ ' || ${PNL_LINE},
               coalesce(sc."name" || ' (' || btrim(sc."account_code") || ')', 'Chưa có Sub-category'),
               'Override ' || nullif(btrim(e."account_override"), ''),
               ${vnd(AMOUNT)} || ' (trước VAT + phí ngoại tệ)',
               CASE e."approval_status"::text WHEN 'DA_DUYET' THEN 'Đã duyệt' WHEN 'CHO_DUYET' THEN 'CHƯA DUYỆT' ELSE 'TỪ CHỐI' END,
               CASE WHEN NOT (${PNL_REST}) THEN 'CHÚ Ý: Sub-category đang Không ghi P&L — bỏ đánh dấu vẫn chưa lên P&L' END,
               nullif(left(btrim(e."description"), 120), '')
             ) AS "note"
        FROM "fin_expense" e
        LEFT JOIN "fin_cost_center" cc ON cc."id" = e."costCenterId"
        LEFT JOIN "fin_expense_sub_category" sc ON sc."id" = e."sub_category_id"
       WHERE ${OGS448_WHERE}
       ORDER BY e."date", e."code"`,
  },
  {
    key: "ogs448-payroll-thang-cc",
    ticket: "OGS-448",
    title:
      "Bảng Payroll 2026 trên Ogs OS theo tháng × Cost Center (CC01–CC04, thiếu CC): số đang lên P&L → sau khi sửa, số khoản, khoản chưa duyệt / từ chối; cột «FO sheet 08» và «Chênh lệch» để trống cho người đối chiếu điền. Lưu ý: sheet 04 FO chỉ có Payroll CC03 — lương CC01 / CC04 của FO sheet 08 lấy từ file HR (chỉ xem trước — không đổi gì)",
    previewOnly: true,
    sqlFile: OGS448_SQL_FILE,
    field: FIELD,
    proposalSql: `
      SELECT (g."month" || '|' || coalesce(nullif(g."cc", ''), 'THIEU-CC'))::text AS "id",
             (g."month" || ' · ' || coalesce(nullif(g."cc", ''), 'Thiếu CC'))::text AS "code",
             ('Đang lên P&L: ' || ${vnd(`g."now_sum"`)})::text AS "old",
             ('Sau khi sửa: ' || ${vnd(`g."after_sum"`)})::text AS "new",
             concat_ws(' · ',
               CASE WHEN g."cc" = 'CC01' THEN 'Dòng Chi phí trực tiếp' ELSE 'Dòng Chi phí nhân sự' END,
               g."n"::text || ' khoản Payroll (' || g."n_fix"::text || ' khoản sẽ bỏ đánh dấu)',
               'Chưa duyệt: ' || g."n_pending"::text || ' khoản / ' || ${vnd(`g."pending_sum"`)},
               CASE WHEN g."n_rejected" > 0 THEN 'Từ chối (P&L vẫn tính): ' || g."n_rejected"::text || ' khoản' END,
               CASE WHEN g."n_out" > 0 THEN 'Vẫn ngoài P&L (thuế / tiền gửi / Sub-category Không ghi P&L / override khác): ' || g."n_out"::text || ' khoản' END,
               CASE WHEN g."cc" = '' THEN 'Cần FO gắn Cost Center' END,
               CASE WHEN g."cc" IN ('CC01', 'CC04') THEN 'Nguồn khác: ${OGS448_SOURCE_NOTE}' END,
               'FO sheet 08: ____',
               'Chênh lệch: ____'
             ) AS "note"
        FROM (
          SELECT m."month", m."sort", c."cc",
                 count(p."month") AS "n",
                 count(p."month") FILTER (WHERE p."fix") AS "n_fix",
                 coalesce(sum(p."amount") FILTER (WHERE p."now_in"), 0) AS "now_sum",
                 coalesce(sum(p."amount") FILTER (WHERE p."after_in"), 0) AS "after_sum",
                 count(p."month") FILTER (WHERE p."after_in" AND p."st" = 'CHO_DUYET') AS "n_pending",
                 coalesce(sum(p."amount") FILTER (WHERE p."after_in" AND p."st" = 'CHO_DUYET'), 0) AS "pending_sum",
                 count(p."month") FILTER (WHERE p."after_in" AND p."st" = 'TU_CHOI') AS "n_rejected",
                 count(p."month") FILTER (WHERE NOT p."after_in") AS "n_out"
            FROM (${MONTHS}) m
           CROSS JOIN (SELECT x."cc" FROM (VALUES ('CC01'), ('CC02'), ('CC03'), ('CC04')) x("cc") UNION SELECT DISTINCT q."cc" FROM (${PAYROLL_2026}) q) c
            LEFT JOIN (${PAYROLL_2026}) p ON p."cc" = c."cc" AND (m."sort" = '9999' OR p."month" = m."month")
           GROUP BY m."month", m."sort", c."cc"
        ) g
       WHERE g."cc" IN ('CC01', 'CC02', 'CC03', 'CC04') OR g."n" > 0
       ORDER BY g."sort", CASE WHEN g."cc" = '' THEN 'ZZZZ' ELSE g."cc" END`,
  },
  {
    key: "ogs448-con-ngoai-pnl",
    ticket: "OGS-448",
    title:
      "Khoản chi 2026 VẪN bị đánh dấu «không lên P&L» sau khi sửa, gộp theo Category / Sub-category / Account override — kiểm lương có nằm sai Category không (chỉ xem trước — không đổi gì)",
    previewOnly: true,
    sqlFile: OGS448_SQL_FILE,
    field: FIELD,
    proposalSql: `
      SELECT (coalesce(e."category_id", '-') || '|' || coalesce(e."sub_category_id", '-') || '|' || coalesce(nullif(btrim(e."account_override"), ''), '-'))::text AS "id",
             concat_ws(' / ', coalesce(c."name", 'Chưa phân loại'), coalesce(sc."name" || ' (' || btrim(sc."account_code") || ')', '—'))::text AS "code",
             'Không lên P&L'::text AS "old",
             'Giữ nguyên'::text AS "new",
             concat_ws(' · ',
               'Override ' || coalesce(nullif(btrim(e."account_override"), ''), 'trống'),
               count(*)::text || ' khoản',
               ${vnd(`sum(${AMOUNT})`)} || ' (trước VAT + phí ngoại tệ)',
               'Ví dụ: ' || left(string_agg(DISTINCT left(btrim(e."description"), 60), ' | '), 240)
             ) AS "note"
        FROM "fin_expense" e
        LEFT JOIN "fin_expense_category" c ON c."id" = e."category_id"
        LEFT JOIN "fin_expense_sub_category" sc ON sc."id" = e."sub_category_id"
       WHERE e."exclude_from_pnl" = true AND NOT (${OGS448_WHERE})
         AND e."date" >= DATE '${OGS448_YEAR_FROM}' AND e."date" < DATE '${OGS448_YEAR_TO}'
       GROUP BY e."category_id", e."sub_category_id", nullif(btrim(e."account_override"), ''), c."name", sc."name", sc."account_code"
       ORDER BY 1`,
  },
  {
    key: "ogs448-tien-gui-thang11",
    ticket: "OGS-448",
    title:
      "EXP-2026-0125 «Chứng chỉ tiền gửi Bảo Lộc» 03/11/2026 (đang G&A / Others / 6428) → Sub-category «Tiền gửi / Đầu tư» (TK 1281, không lên P&L, không vào Thực chi Ngân sách), như 2 dòng tháng 12 (chỉ xem trước — file SQL tự chạy khi phát hành)",
    previewOnly: true,
    sqlFile: OGS448_DEPOSIT_SQL_FILE,
    field: { table: "fin_expense", column: "sub_category_id", label: "Khoản chi · Sub-category", pgType: "varchar", codeColumn: "code", allowed: null, nullable: true },
    proposalSql: `
      SELECT e."id"::text AS "id",
             e."code"::text AS "code",
             concat_ws(' / ', coalesce(c."name", 'Chưa phân loại'), s."name" || ' (' || btrim(s."account_code") || ')')::text AS "old",
             'G&A / Tiền gửi / Đầu tư (1281)'::text AS "new",
             concat_ws(' · ',
               to_char(e."date", 'YYYY-MM-DD'),
               ${vnd(`e."amountExVat"`)} || ' trước VAT',
               'Override ' || nullif(btrim(e."account_override"), ''),
               CASE WHEN NOT EXISTS (${OGS448_DEPOSIT_TARGET}) THEN 'CHẶN: chưa có Sub-category «Tiền gửi / Đầu tư» (OGS-446) — file sẽ không đổi gì' END,
               left(btrim(e."description"), 200)
             ) AS "note"
        FROM "fin_expense" e
        LEFT JOIN "fin_expense_category" c ON c."id" = e."category_id"
        LEFT JOIN "fin_expense_sub_category" s ON s."id" = e."sub_category_id"
       WHERE ${OGS448_DEPOSIT_WHERE}
         AND e."sub_category_id" IS DISTINCT FROM coalesce((SELECT x."id" FROM (${OGS448_DEPOSIT_TARGET}) x), 'finsub_ga_10')
       ORDER BY e."date", e."code"`,
  },
  {
    key: "ogs448-tra-truoc-replus",
    ticket: "OGS-448",
    title: `EXP-2026-0103 Replus thuê văn phòng 20.280.000 trước VAT (TK 242, HĐ 36 tháng từ 12/10/2026) → phân bổ ${OGS448_PREPAID_MONTHS} tháng từ 10/2026: P&L đưa 563.333 ₫/tháng vào Chi phí G&A (2026: 3 tháng = 1.690.000 ₫) thay vì không lên P&L (chỉ xem trước — file SQL tự chạy khi phát hành)`,
    previewOnly: true,
    sqlFile: OGS448_PREPAID_SQL_FILE,
    field: { table: "fin_expense", column: "prepaid_months", label: "Khoản chi · Số tháng phân bổ", pgType: "smallint", codeColumn: "code", allowed: null, nullable: true },
    proposalSql: `${PREPAID_SELECT}
       WHERE ${OGS448_PREPAID_WHERE} AND e."prepaid_months" IS NULL
       ORDER BY e."code"`,
    // Chưa db push (chưa có cột) → mọi khoản đều chưa có lịch phân bổ.
    proposalSqlBeforePush: `${PREPAID_SELECT}
       WHERE ${OGS448_PREPAID_WHERE}
       ORDER BY e."code"`,
  },
  {
    key: "ogs448-tra-truoc-do-nguon",
    ticket: "OGS-448",
    title: `Dò nguồn phần ${OGS448_UNKNOWN_MONTHLY.toLocaleString("vi-VN")} ₫/tháng từ T1/2026 của dòng «Phân bổ chi phí trả trước» sheet 08 FO: khoản chi TK 242 / không lên P&L có chữ phần mềm / MISA, EXP-2026-0003 / 0004 / 0007 và tổng 3 khoản này — số chia 12 / 24 / 36 tháng. Người đối chiếu công thức sheet 08 chọn khoản đúng rồi nhập Số tháng phân bổ trên khoản chi (chỉ xem trước — không đổi gì)`,
    previewOnly: true,
    sqlFile: OGS448_PREPAID_SQL_FILE,
    field: { table: "fin_expense", column: "prepaid_start_month", label: "Khoản chi · Phân bổ từ tháng", pgType: "varchar", codeColumn: "code", allowed: null, nullable: true },
    proposalSql: PREPAID_CANDIDATES,
    proposalSqlBeforePush: PREPAID_CANDIDATES,
  },
];
