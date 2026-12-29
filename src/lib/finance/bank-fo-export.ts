import { Workbook, type CellValue, type Worksheet } from "exceljs";
import { safeText } from "@/lib/finance/finance-export-model";
import { SHEET05_COLUMNS, SHEET05_NAME, sheet05Kind, type Sheet05Column, type Sheet05Record } from "@/lib/finance/bank-sheet05-model";
import {
  MATCH_STATUS,
  RECON_AMOUNT_TOLERANCE,
  RECON_DATE_TOLERANCE_DAYS,
  SHEET06A_COLUMNS,
  SHEET06B_COLUMNS,
  SHEET06B_TITLE,
  SHEET06_NAME,
  sheet06AKind,
  sheet06BKind,
  type Sheet06AColumn,
  type Sheet06ARecord,
  type Sheet06BColumn,
  type Sheet06BRecord,
} from "@/lib/finance/bank-sheet06-model";

// OGS-395 — "Xuất Excel (FO)" ở tab Giao dịch NH + tab Đối soát: file .xlsx 2 sheet ĐÚNG tên + vị trí như file FO
// "03. OGS_FIN_Operations_Master" để dán thẳng vào FO:
//  - "05 Bank Transactions": tiêu đề hàng 4 (A–Y, 25 cột), dữ liệu từ hàng 5.
//  - "06 Bank Reconciliation": bảng A hàng 4 cột A–M (13 cột), tham số N–O (Sai số tiền cho phép VND = 1, Sai lệch ngày cho phép = 7) ở
//    hàng 4–5, bảng B "Đối chiếu số dư theo sao kê tháng" cột Q–Z (tên bảng ở Q3, tiêu đề hàng 4).
// Cột (auto) + bảng B (6 cột tính) xuất CÔNG THỨC theo đúng cách OS đang tính (bank-sheet05-model / bank-sheet06-model); công thức chỉ
// tham chiếu trong 2 sheet 05 / 06 của file. Cột lấy số từ sheet 03 / 04 (Ngày chứng từ, Số chứng từ cần khớp) + cột OS lưu sẵn (Bank
// Account, Nguồn file) xuất GIÁ TRỊ. Ô công thức kèm số OS đã tính (hiện ngay khi mở) và file bật tính lại khi mở (fullCalcOnLoad).
// Công thức chỉ dùng hàm chạy được trên cả Excel lẫn Google Sheets, không phụ thuộc ngôn ngữ máy (không TEXT định dạng ngày); riêng
// "Chứng từ khớp (auto)" dùng TEXTJOIN / UNIQUE / FILTER (Excel 365 / 2021+, Google Sheets).
// Lọc tháng: sheet 05 + bảng A theo ngày giao dịch NH trong tháng, bảng B đúng tháng; dòng đầu Running Balance (tính lại) bắt đầu từ số dư
// cuối tháng trước (OS đã tính). THUẦN (không DB). Test: bank-fo-export.test.ts.

export const FO_HEADER_ROW = 4;
export const FO_FIRST_ROW = 5;
/** Cột bảng B trên sheet 06: Q (17) → Z (26). */
export const FO_06B_FIRST_COL = 17;
/** Cột tham số trên sheet 06: N, O. */
export const FO_PARAM_HEADERS = ["Sai số tiền cho phép VND", "Sai lệch ngày cho phép"] as const;
/** Dòng cuối của vùng FILTER (Chứng từ khớp) — đủ rộng để dán vào FO nhiều dòng hơn file xuất. */
const FILTER_MIN_LAST_ROW = 5000;

const S05 = `'${SHEET05_NAME}'`;
const S06 = `'${SHEET06_NAME}'`;

/** 1-based → chữ cột Excel (1 → A, 26 → Z, 27 → AA). */
export function colLetter(n: number): string {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

const c05 = (col: Sheet05Column) => colLetter(SHEET05_COLUMNS.indexOf(col) + 1);
const c06A = (col: Sheet06AColumn) => colLetter(SHEET06A_COLUMNS.indexOf(col) + 1);
const c06B = (col: Sheet06BColumn) => colLetter(FO_06B_FIRST_COL + SHEET06B_COLUMNS.indexOf(col));
/** Ô tham số (hàng 5): N5 = sai số tiền, O5 = sai lệch ngày. */
const PARAM_AMOUNT = "$N$5";
const PARAM_DAYS = "$O$5";

/** Ô của file: giá trị, hoặc công thức (không có "=") + số OS đã tính; `array` = công thức mảng 1 ô. */
export type FoCell = { v: string | number | null; date?: boolean } | { f: string; result: string | number | null; date?: boolean; array?: boolean };

const val = (v: string | number | null, date = false): FoCell => ({ v, date });
const fx = (f: string, result: string | number | null, extra: { date?: boolean; array?: boolean } = {}): FoCell => ({ f, result, ...extra });

// ---------- Công thức sheet 05 ----------

/**
 * 25 ô của 1 dòng sheet 05 ở hàng `n`. Running Balance (tính lại) = ô trên + Money In − Money Out − Phí − VAT phí; dòng đầu (n = 5) bắt
 * đầu từ `opening`. `lastMatchRow` = dòng cuối bảng A của sheet 06 (vùng FILTER của Chứng từ khớp).
 */
export function sheet05Cells(r: Sheet05Record, n: number, opening: number, lastMatchRow: number): FoCell[] {
  const J = `${c05("Money In")}${n}`;
  const K = `${c05("Money Out")}${n}`;
  const L = `${c05("Phí")}${n}`;
  const M = `${c05("VAT phí")}${n}`;
  const N = `${c05("Running Balance (sao kê)")}${n}`;
  const O = `${c05("Running Balance (tính lại, auto)")}${n}`;
  const C = `${c05("Transaction Date")}${n}`;
  const A = `${c05("Bank_Txn_ID")}${n}`;
  const E = `${c05("Reference Number")}${n}`;
  const S = `${c05("Số đã khớp (auto)")}${n}`;
  const start = n === FO_FIRST_ROW ? String(opening) : `${c05("Running Balance (tính lại, auto)")}${n - 1}`;
  const ymdOf = (cell: string) => `YEAR(${cell})&"-"&TEXT(MONTH(${cell}),"00")`;
  const last = Math.max(FILTER_MIN_LAST_ROW, lastMatchRow);
  const docRange = `${S06}!$${c06A("Doc_ID")}$${FO_FIRST_ROW}:$${c06A("Doc_ID")}$${last}`;
  const bankRange = `${S06}!$${c06A("Bank_Txn_ID")}$${FO_FIRST_ROW}:$${c06A("Bank_Txn_ID")}$${last}`;
  const formulas: Partial<Record<Sheet05Column, string>> = {
    "Running Balance (tính lại, auto)": `${start}+${J}-${K}-${L}-${M}`,
    "Lệch số dư (auto)": `IF(${N}="","",${N}-${O})`,
    "Period (auto)": ymdOf(C),
    "Số đã khớp (auto)": `SUMIFS(${S06}!$${c06A("Amount matched")}:$${c06A("Amount matched")},${S06}!$${c06A("Bank_Txn_ID")}:$${c06A("Bank_Txn_ID")},${A})`,
    "Matching Status (auto)": `IF(ABS(${S}-(${J}+${K}))<=${S06}!${PARAM_AMOUNT},"${MATCH_STATUS.MATCHED}","${MATCH_STATUS.UNMATCHED}")`,
    "Chứng từ khớp (auto)": `_xlfn.TEXTJOIN(", ",TRUE,_xlfn.UNIQUE(_xlfn._xlws.FILTER(${docRange},${bankRange}=${A},"")))`,
    "Key (auto)": `${ymdOf(C)}&"-"&TEXT(DAY(${C}),"00")&"|"&TRIM(${E})&"|"&${J}&"|"&${K}`,
  };
  return SHEET05_COLUMNS.map((col) => {
    const f = formulas[col];
    const v = r[col];
    if (f) return fx(f, v, { array: col === "Chứng từ khớp (auto)", date: false });
    return val(v, sheet05Kind(col) === "date");
  });
}

// ---------- Công thức sheet 06 ----------

/** 13 ô bảng A ở hàng `n` (A–M). Ngày chứng từ / Số chứng từ cần khớp lấy từ sheet 03 / 04 → giá trị. */
export function sheet06ACells(r: Sheet06ARecord, n: number): FoCell[] {
  const B = `${c06A("Bank_Txn_ID")}${n}`;
  const C = `${c06A("Doc Type")}${n}`;
  const D = `${c06A("Doc_ID")}${n}`;
  const F = `${c06A("Ngày NH (auto)")}${n}`;
  const G = `${c06A("Ngày chứng từ (auto)")}${n}`;
  const H = `${c06A("Số chứng từ cần khớp (auto)")}${n}`;
  const I = `${c06A("Tổng đã khớp cho chứng từ (auto)")}${n}`;
  const E = c06A("Amount matched");
  const ok = MATCH_STATUS.MATCHED;
  const no = MATCH_STATUS.UNMATCHED;
  const formulas: Partial<Record<Sheet06AColumn, string>> = {
    "Ngày NH (auto)": `IFERROR(INDEX(${S05}!$${c05("Transaction Date")}:$${c05("Transaction Date")},MATCH(${B},${S05}!$${c05("Bank_Txn_ID")}:$${c05("Bank_Txn_ID")},0)),"")`,
    "Tổng đã khớp cho chứng từ (auto)": `SUMIFS($${E}:$${E},$${c06A("Doc Type")}:$${c06A("Doc Type")},${C},$${c06A("Doc_ID")}:$${c06A("Doc_ID")},${D})`,
    "Line Status (auto)": `IFERROR(IF(OR(${H}="",${G}=""),"${no}",IF(AND(ABS(${I}-${H})<=${PARAM_AMOUNT},ABS(${F}-${G})<=${PARAM_DAYS}),"${ok}","${no}")),"${no}")`,
    "Key (auto)": `${B}&"|"&${D}`,
  };
  return SHEET06A_COLUMNS.map((col) => {
    const f = formulas[col];
    const date = sheet06AKind(col) === "date";
    return f ? fx(f, r[col], { date }) : val(r[col], date);
  });
}

/** 10 ô bảng B ở hàng `n` (Q–Z). Tiền vào / ra / phí cộng sheet 05 theo Transaction Date trong tháng (Tháng dạng "YYYY-MM" hoặc ngày). */
export function sheet06BCells(r: Sheet06BRecord, n: number): FoCell[] {
  const Q = `${c06B("Tháng")}${n}`;
  const R = `${c06B("Opening (sao kê)")}${n}`;
  const U = `${c06B("Closing (sao kê)")}${n}`;
  const V = `${c06B("Tiền vào (sheet 05)")}${n}`;
  const W = `${c06B("Tiền ra (sheet 05)")}${n}`;
  const X = `${c06B("Phí + VAT (sheet 05)")}${n}`;
  const Y = `${c06B("Closing tính lại")}${n}`;
  const dateCol = `${S05}!$${c05("Transaction Date")}:$${c05("Transaction Date")}`;
  // Ô Tháng là chữ "YYYY-MM" (file xuất) hoặc ngày (Excel / Google Sheets tự đổi khi dán) — đều ra ngày đầu tháng.
  const monthStart = (plus: string) => `IF(ISNUMBER(${Q}),DATE(YEAR(${Q}),MONTH(${Q})${plus},1),DATE(LEFT(${Q},4),RIGHT(${Q},2)${plus},1))`;
  const from = monthStart("");
  const to = monthStart("+1");
  const sumOf = (col: Sheet05Column) => `SUMIFS(${S05}!$${c05(col)}:$${c05(col)},${dateCol},">="&${from},${dateCol},"<"&${to})`;
  const formulas: Partial<Record<Sheet06BColumn, string>> = {
    "Tiền vào (sheet 05)": sumOf("Money In"),
    "Tiền ra (sheet 05)": sumOf("Money Out"),
    "Phí + VAT (sheet 05)": `${sumOf("Phí")}+${sumOf("VAT phí")}`,
    "Closing tính lại": `IF(${R}="","",${R}+${V}-${W}-${X})`,
    "Chênh lệch": `IF(OR(${U}="",${Y}=""),"",${U}-${Y})`,
  };
  return SHEET06B_COLUMNS.map((col) => {
    const f = formulas[col];
    return f ? fx(f, r[col]) : val(r[col]);
  });
}

// ---------- Lọc tháng ----------

export interface FoExportData {
  /** "YYYY-MM" hoặc null = toàn bộ. */
  month: string | null;
  /** 25 cột MỌI giao dịch, theo thứ tự tính số dư (loadBankRows). */
  bank: readonly Sheet05Record[];
  /** Bảng A (mã MAT tăng dần). */
  matches: readonly Sheet06ARecord[];
  /** Bảng B (tháng cũ trước). */
  months: readonly Sheet06BRecord[];
}

export interface FoExportRows {
  bank: Sheet05Record[];
  /** Số dư trước dòng đầu (Running Balance tính lại của dòng trước nó; chưa có dòng trước → Opening 2026-01 / 0). */
  opening: number;
  matches: Sheet06ARecord[];
  months: Sheet06BRecord[];
}

const numOf = (v: string | number | null | undefined) => (typeof v === "number" ? v : 0);

/** Dòng của file theo tháng (sheet 05 + bảng A theo ngày giao dịch NH, bảng B đúng tháng); null = toàn bộ. */
export function foExportRows(d: FoExportData): FoExportRows {
  const inMonth = (ymd: string | number | null) => !d.month || (typeof ymd === "string" && ymd.slice(0, 7) === d.month);
  const bank = d.bank.filter((r) => inMonth(r["Transaction Date"]));
  const first = bank[0];
  // Số dư trước dòng đầu = Running Balance (tính lại) của chính dòng đó trừ phần dòng đó cộng vào (cùng cách tính của OS).
  const opening = first
    ? numOf(first["Running Balance (tính lại, auto)"]) - (numOf(first["Money In"]) - numOf(first["Money Out"]) - numOf(first.Phí) - numOf(first["VAT phí"]))
    : 0;
  return {
    bank,
    opening,
    matches: d.matches.filter((r) => inMonth(r["Ngày NH (auto)"])),
    months: d.months.filter((r) => !d.month || r.Tháng === d.month),
  };
}

/** Tên file: OGS_FIN_05-06_<YYYY-MM | ToanBo>.xlsx. */
export function foExportFileName(month: string | null): string {
  return `OGS_FIN_05-06_${month ?? "ToanBo"}.xlsx`;
}

// ---------- Ghi file ----------

const MONEY_FMT = "#,##0";
const DATE_FMT = "dd/mm/yyyy";
const YMD = /^\d{4}-\d{2}-\d{2}$/;

const toDate = (v: string) => new Date(`${v}T00:00:00.000Z`);

function cellValue(c: FoCell, ref: string): CellValue {
  if ("f" in c) {
    const result = c.result === null ? undefined : c.date && typeof c.result === "string" && YMD.test(c.result) ? toDate(c.result) : c.result;
    // Công thức mảng 1 ô (exceljs ghi <f t="array">; kiểu của exceljs chưa khai shareType "array").
    return c.array ? ({ formula: c.f, result, shareType: "array", ref } as unknown as CellValue) : { formula: c.f, result };
  }
  if (c.v === null || c.v === "") return null;
  if (c.date && typeof c.v === "string" && YMD.test(c.v)) return toDate(c.v);
  return typeof c.v === "string" ? safeText(c.v) : c.v;
}

/** Ghi 1 dòng ô bắt đầu từ cột `firstCol` (1-based) ở hàng `n`; định dạng tiền / ngày theo kiểu cột. */
function writeRow(ws: Worksheet, n: number, firstCol: number, cells: readonly FoCell[], kinds: readonly string[]): void {
  cells.forEach((c, i) => {
    const cell = ws.getCell(n, firstCol + i);
    cell.value = cellValue(c, `${colLetter(firstCol + i)}${n}`) as CellValue;
    if (kinds[i] === "money") cell.numFmt = MONEY_FMT;
    else if (kinds[i] === "date") cell.numFmt = DATE_FMT;
  });
}

function writeHeader(ws: Worksheet, firstCol: number, headers: readonly string[]): void {
  headers.forEach((h, i) => {
    const cell = ws.getCell(FO_HEADER_ROW, firstCol + i);
    cell.value = h;
    cell.font = { bold: true };
  });
}

const WIDTH_05: Partial<Record<Sheet05Column, number>> = { Bank_Txn_ID: 16, "Tên đối ứng": 28, Description: 40, "Chứng từ khớp (auto)": 28, "Ghi chú": 30, "Nguồn file (auto)": 24, "Key (auto)": 40 };

/** File .xlsx 2 sheet. `periodLabel` = dòng 2 (vd "Ogs OS · Kỳ 2026-01"). */
export async function foExportWorkbook(d: FoExportData, periodLabel: string): Promise<Uint8Array<ArrayBuffer>> {
  const rows = foExportRows(d);
  const book = new Workbook();
  book.calcProperties.fullCalcOnLoad = true;

  const ws5 = book.addWorksheet(SHEET05_NAME, { views: [{ state: "frozen", ySplit: FO_HEADER_ROW }] });
  ws5.getCell("A1").value = SHEET05_NAME;
  ws5.getCell("A1").font = { bold: true, size: 13 };
  ws5.getCell("A2").value = periodLabel;
  writeHeader(ws5, 1, SHEET05_COLUMNS);
  SHEET05_COLUMNS.forEach((c, i) => {
    const kind = sheet05Kind(c);
    ws5.getColumn(i + 1).width = WIDTH_05[c] ?? (kind === "money" ? 18 : kind === "date" ? 12 : 20);
  });
  const lastMatchRow = FO_FIRST_ROW + rows.matches.length - 1;
  const kinds05 = SHEET05_COLUMNS.map(sheet05Kind);
  rows.bank.forEach((r, i) => writeRow(ws5, FO_FIRST_ROW + i, 1, sheet05Cells(r, FO_FIRST_ROW + i, rows.opening, lastMatchRow), kinds05));

  const ws6 = book.addWorksheet(SHEET06_NAME, { views: [{ state: "frozen", ySplit: FO_HEADER_ROW }] });
  ws6.getCell("A1").value = SHEET06_NAME;
  ws6.getCell("A1").font = { bold: true, size: 13 };
  ws6.getCell("A2").value = periodLabel;
  writeHeader(ws6, 1, SHEET06A_COLUMNS);
  // Tham số đối soát (N–O): giữ 1 ₫ / 7 ngày như OS (spec mục 6) — công thức Line Status / Matching Status đọc 2 ô này.
  writeHeader(ws6, SHEET06A_COLUMNS.length + 1, FO_PARAM_HEADERS);
  ws6.getCell(FO_FIRST_ROW, SHEET06A_COLUMNS.length + 1).value = RECON_AMOUNT_TOLERANCE;
  ws6.getCell(FO_FIRST_ROW, SHEET06A_COLUMNS.length + 2).value = RECON_DATE_TOLERANCE_DAYS;
  ws6.getCell(FO_HEADER_ROW - 1, FO_06B_FIRST_COL).value = SHEET06B_TITLE;
  ws6.getCell(FO_HEADER_ROW - 1, FO_06B_FIRST_COL).font = { bold: true };
  writeHeader(ws6, FO_06B_FIRST_COL, SHEET06B_COLUMNS);
  SHEET06A_COLUMNS.forEach((c, i) => {
    ws6.getColumn(i + 1).width = c === "Ghi chú" ? 30 : c === "Key (auto)" ? 34 : sheet06AKind(c) === "money" ? 18 : 16;
  });
  ws6.getColumn(SHEET06A_COLUMNS.length + 1).width = 14;
  ws6.getColumn(SHEET06A_COLUMNS.length + 2).width = 14;
  SHEET06B_COLUMNS.forEach((c, i) => {
    ws6.getColumn(FO_06B_FIRST_COL + i).width = c === "Tháng" ? 10 : 20;
  });
  const kindsA = SHEET06A_COLUMNS.map(sheet06AKind);
  rows.matches.forEach((r, i) => writeRow(ws6, FO_FIRST_ROW + i, 1, sheet06ACells(r, FO_FIRST_ROW + i), kindsA));
  const kindsB = SHEET06B_COLUMNS.map(sheet06BKind);
  rows.months.forEach((r, i) => writeRow(ws6, FO_FIRST_ROW + i, FO_06B_FIRST_COL, sheet06BCells(r, FO_FIRST_ROW + i), kindsB));

  const buf = await book.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}
