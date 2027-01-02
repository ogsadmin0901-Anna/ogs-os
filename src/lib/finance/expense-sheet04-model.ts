import { withVat } from "@/lib/finance/finance-formulas";
import { INVESTMENT_ACCOUNT_CODE, INVESTMENT_SUB_CATEGORY_ID, PAYROLL_CATEGORY_ID } from "@/lib/finance/finance-catalog";
import { headerKey, parseSheetDate, parseSheetMoney, parseSheetVat } from "@/lib/finance/invoice-sheet03-model";
import { expensePayableOf, fxFeeAmountOf, FO_EXPENSE_COLUMNS, PAY_TOLERANCE, SHEET04_NAME, type FoExpenseColumn } from "@/lib/finance/expense-tab-model";

// OGS-432 — Nhập khoản chi từ sheet "04 Expense & Payment" của file FO (03. OGS_FIN_Operations_Master, tiêu đề hàng 4), tab Chi phí &
// Thanh toán. THUẦN (không DB, không giờ hệ thống). Đọc DB + ghi: src/actions/finance-expense-import.ts. Test: expense-sheet04-model.test.ts.
//  - Cột = ĐÚNG bộ 37 cột FO dùng cho Xuất Excel (expense-tab-model.ts FO_EXPENSE_COLUMNS) — một bộ tên cột cho cả xuất lẫn nhập.
//  - Giữ Transaction_ID (mã EXP) của FO; mã đã có trên Ogs OS → Bỏ qua (không thêm, không sửa) → nhập lại cùng file không tạo thêm dòng.
//  - Cost Center, Category, Sub-category, Account override, Project_ID không khớp danh mục Ogs OS → Lỗi (không đoán).
//  - Nhà cung cấp: Vendor_ID có trên Ogs OS → dùng; không thì theo tên (bỏ khoảng trắng thừa, không phân biệt hoa thường — G7) → dùng lại;
//    chưa có → Cảnh báo "sẽ tạo mới" (cùng tên trong file chỉ tạo 1 nhà cung cấp).
//  - Tiền: Tổng phải trả = gồm VAT − thuế TNCN + phí ngoại tệ (expensePayableOf). Thuế TNCN = cột PIT Amount (auto), trống thì tổng trước
//    VAT × PIT % (G6). Phí ngoại tệ = cột FX Fee Amount (auto), trống thì gồm VAT × FX Fee %. Total Payable (auto) của file lệch > 1 ₫ →
//    Cảnh báo (không chặn).
//  - Không đọc Paid Amount / Paid Date: đợt chi chỉ tạo khi nhập ngân hàng (sheet 05, 06) — tránh tính hai lần.
//  - Account override có giá trị hoặc FO ghi "Không ghi P&L" → excludeFromPnl (không vào P&L). OGS-448: trừ dòng Category Payroll (không
//    override / override 334, 3383) — lương lên P&L; tiền gửi 1281 và thuế 3335 / 3331 luôn không lên P&L (sheet04ExcludeFromPnl).
//  - OGS-446: tiền gửi / đầu tư (Mô tả chứa "chứng chỉ tiền gửi" / "tiền gửi có kỳ hạn", hoặc Account override 1281) → Sub-category
//    "Tiền gửi / Đầu tư" (TK 1281) + Cảnh báo, dù file ghi G&A / Others. Khoản chi đã có (mã EXP trùng) vẫn Bỏ qua — nhập lại không đưa dòng
//    cũ về G&A.
//  - Approval Status của FO chỉ lưu lại (foApprovalStatus) để CEO duyệt một lượt các khoản "Approved"; khoản nhập vào luôn Chờ duyệt.
//  - OGS-439: "Link hóa đơn" không phải link http(s) hợp lệ (vd tên file "Copy of C26TDH2.pdf") → Cảnh báo invoiceFileName, vẫn tạo: ô link để
//    trống, chữ gốc lưu vào "Tên file hóa đơn" (fin_expense.invoice_file_name — hiện ở chi tiết khoản chi, không vào Xuất Excel).

export { SHEET04_NAME };

/** Số tên cột tối thiểu một hàng phải khớp để là hàng tiêu đề (gồm Transaction_ID). */
export const SHEET04_MIN_HEADERS = 15;
const HEADER_SCAN_ROWS = 30;
/** Số dòng dữ liệu tối đa 1 lần nhập. */
export const SHEET04_MAX_ROWS = 3000;

/** Chữ Approval Status của FO được CEO duyệt một lượt. */
export const FO_APPROVED = "Approved";
/** Nguồn dữ liệu của khoản chi nhập từ file (cột fin_expense.data_source). */
export const EXPENSE_DATA_SOURCE_EXCEL = "Nhập Excel";
/**
 * Account override FO dùng (242 chi phí trả trước, 1281 tiền gửi có kỳ hạn) — cùng với Account_Code của mọi Sub-category là danh mục tài
 * khoản Ogs OS nhận. Tài khoản khác → Lỗi.
 */
export const EXTRA_OVERRIDE_ACCOUNTS: readonly string[] = ["242", "1281"];

export type Sheet04Table = readonly (readonly string[])[];

export interface Sheet04FileRow {
  /** Số hàng trong Excel (1 = hàng đầu). */
  line: number;
  cells: Partial<Record<FoExpenseColumn, string>>;
}

export type Sheet04Located = { ok: true; rows: Sheet04FileRow[] } | { ok: false; error: "badTemplate" | "tooManyRows" };

const HEADER_INDEX: ReadonlyMap<string, FoExpenseColumn> = (() => {
  const m = new Map<string, FoExpenseColumn>();
  for (const c of FO_EXPENSE_COLUMNS) m.set(headerKey(c), c);
  // Tên rút gọn (bỏ phần trong ngoặc) — chỉ khi không trùng tên cột khác.
  for (const c of FO_EXPENSE_COLUMNS) {
    const short = headerKey(c.replace(/\([^)]*\)/g, ""));
    if (short && !m.has(short)) m.set(short, c);
  }
  return m;
})();

/** Tìm hàng tiêu đề trong 1 sheet → các dòng dữ liệu (bỏ dòng trống hoàn toàn). null = không có hàng tiêu đề khớp. */
function rowsOfTable(table: Sheet04Table): Sheet04FileRow[] | null {
  for (let r = 0; r < Math.min(table.length, HEADER_SCAN_ROWS); r++) {
    const cols = new Map<number, FoExpenseColumn>();
    table[r].forEach((h, i) => {
      const c = HEADER_INDEX.get(headerKey(String(h ?? "")));
      if (c && ![...cols.values()].includes(c)) cols.set(i, c);
    });
    if (cols.size < SHEET04_MIN_HEADERS || ![...cols.values()].includes("Transaction_ID")) continue;
    const rows: Sheet04FileRow[] = [];
    for (let i = r + 1; i < table.length; i++) {
      const cells: Partial<Record<FoExpenseColumn, string>> = {};
      let any = false;
      for (const [idx, col] of cols) {
        const v = String(table[i][idx] ?? "").trim();
        cells[col] = v;
        if (v) any = true;
      }
      if (any) rows.push({ line: i + 1, cells });
    }
    return rows;
  }
  return null;
}

/**
 * Đọc file: ưu tiên sheet tên "04 Expense & Payment" (so không dấu, không hoa thường); không có thì sheet đầu tiên có hàng tiêu đề khớp.
 * Hàng tiêu đề = hàng đầu tiên (trong 30 hàng) khớp ≥ 15 tên cột, có Transaction_ID. Không thấy → badTemplate.
 */
export function locateSheet04(sheets: ReadonlyMap<string, Sheet04Table>): Sheet04Located {
  const want = headerKey(SHEET04_NAME);
  const named = [...sheets].find(([n]) => headerKey(n) === want)?.[1];
  let rows = named ? rowsOfTable(named) : null;
  if (!rows) {
    for (const table of sheets.values()) {
      rows = rowsOfTable(table);
      if (rows) break;
    }
  }
  if (!rows) return { ok: false, error: "badTemplate" };
  if (rows.length > SHEET04_MAX_ROWS) return { ok: false, error: "tooManyRows" };
  return { ok: true, rows };
}

// ---------- Khoá so khớp ----------

export const codeKey = (s: string) => s.trim().toUpperCase();
/** Tên (nhà cung cấp, danh mục): bỏ khoảng trắng thừa, không phân biệt hoa thường (G7). */
export const nameKey = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLocaleLowerCase("vi");
/** Chữ không dấu, chỉ chữ + số — dò cụm "Không ghi P&L". */
const foldKey = (s: string) => headerKey(s);

/** Cụm chữ FO dùng để đánh dấu dòng không ghi P&L (so không dấu, bỏ ký tự đặc biệt). */
const NO_PNL_KEYS = ["khongghipl", "khonglenpl", "khongtinhpl", "khongvaopl"];

/** FO ghi "Không ghi P&L" (cột P&L Line (auto) hoặc Ghi chú). */
export function foSaysNoPnl(...texts: readonly (string | undefined)[]): boolean {
  return texts.some((t) => {
    const k = foldKey(t ?? "");
    return !!k && NO_PNL_KEYS.some((x) => k.includes(x));
  });
}

/** OGS-446: cụm chữ nhận diện tiền gửi / đầu tư trong Mô tả (so không dấu, bỏ ký tự đặc biệt): "chứng chỉ tiền gửi", "tiền gửi có kỳ hạn". */
const DEPOSIT_KEYS = ["chungchitiengui", "tienguicokyhan"];

/** OGS-446: dòng sheet 04 là tiền gửi / đầu tư (không phải chi phí): Mô tả chứa cụm tiền gửi hoặc Account override = 1281. */
export function isDepositExpense(description: string | undefined, accountOverride: string | undefined): boolean {
  if (codeKey(accountOverride ?? "") === INVESTMENT_ACCOUNT_CODE) return true;
  const k = foldKey(description ?? "");
  return !!k && DEPOSIT_KEYS.some((x) => k.includes(x));
}

/** OGS-448: thuế nộp thay (PIT 3335, GTGT 3331) — không bao giờ lên P&L (lương đã tính trước thuế, không đếm 2 lần). */
export const WITHHOLDING_TAX_ACCOUNTS: readonly string[] = ["3335", "3331"];
/** OGS-448: Account override của dòng Payroll mà vẫn lên P&L — TK lương / freelancer 334, BHXH 3383. */
export const PAYROLL_PNL_OVERRIDE_ACCOUNTS: readonly string[] = ["334", "3383"];

/**
 * OGS-448: dòng sheet 04 có gắn cờ "không lên P&L" (excludeFromPnl) không — Anna chốt 02/01/2027: lương lên P&L lấy từ khoản chi Payroll.
 *  - Tiền gửi / đầu tư (TK 1281) → luôn gắn.
 *  - Thuế nộp thay 3335 / 3331 (TK của Sub-category hoặc Account override) → luôn gắn.
 *  - Category Payroll: KHÔNG gắn, dù FO ghi "Không ghi P&L" hay Account override 334 / 3383 (FO lấy lương sheet 08 từ file HR nên đánh dấu
 *    dòng lương sheet 04 là không ghi P&L). Override khác (vd 242 chi phí trả trước) → luật cũ.
 *  - Dòng khác: luật cũ — có Account override hoặc FO ghi "Không ghi P&L".
 */
export function sheet04ExcludeFromPnl(r: {
  categoryId: string;
  /** Account_Code của Sub-category (sau khi đã chuyển tiền gửi). */
  subAccountCode: string;
  accountOverride: string | null;
  deposit: boolean;
  foNoPnl: boolean;
}): boolean {
  const override = codeKey(r.accountOverride ?? "");
  if (r.deposit || override === INVESTMENT_ACCOUNT_CODE || codeKey(r.subAccountCode) === INVESTMENT_ACCOUNT_CODE) return true;
  if (WITHHOLDING_TAX_ACCOUNTS.includes(override) || WITHHOLDING_TAX_ACCOUNTS.includes(codeKey(r.subAccountCode))) return true;
  if (r.categoryId === PAYROLL_CATEGORY_ID && (!override || PAYROLL_PNL_OVERRIDE_ACCOUNTS.includes(override))) return false;
  return !!override || r.foNoPnl;
}

/** Approval Status của FO → "Approved" / null (trống) / chữ gốc (cắt 20 ký tự). */
export function foApprovalOf(raw: string | undefined): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  return nameKey(s) === "approved" ? FO_APPROVED : s.slice(0, 20);
}

/** Số thứ tự của mã EXP-YYYY-NNNN (đẩy bộ đếm EXP lên, tránh Nhập Chi sau này cấp trùng mã đã nhập). Không đúng mẫu → null. */
export function expenseSeqOf(code: string): number | null {
  const m = /^EXP-\d{4}-(\d{1,9})$/i.exec(code.trim());
  return m ? Number(m[1]) : null;
}

/** Số thứ tự của mã VEN### (nhà cung cấp mới giữ Vendor_ID của FO). Không đúng mẫu → null. */
export function vendorSeqOf(code: string): number | null {
  const m = /^VEN(\d{1,9})$/i.exec(code.trim());
  return m ? Number(m[1]) : null;
}

// ---------- Đối chiếu + kế hoạch tạo ----------

/** Nhãn dòng: Mới · Cảnh báo (vẫn tạo) · Bỏ qua (mã EXP đã có) · Lỗi. */
export const SHEET04_LABELS = ["NEW", "WARN", "SKIP", "ERROR"] as const;
export type Sheet04Label = (typeof SHEET04_LABELS)[number];
export const isSheet04Create = (l: Sheet04Label): boolean => l === "NEW" || l === "WARN";

/** Mã lý do Lỗi — chữ: messages components.finance.expenseImport.issue.<code> ({col}, {value}). */
export type Sheet04IssueCode =
  | "missingId"
  | "idTooLong"
  | "duplicateInFile"
  | "dateMissing"
  | "badDate"
  | "badMoney"
  | "badPercent"
  | "amountMissing"
  | "pitTooHigh"
  | "costCenterNotFound"
  | "categoryMissing"
  | "categoryNotFound"
  | "subCategoryMissing"
  | "subCategoryNotFound"
  | "accountNotFound"
  | "projectNotFound"
  | "projectAmbiguous"
  | "vendorNameMissing"
  | "periodLocked"
  | "textTooLong";

/** Mã lý do Cảnh báo (vẫn tạo) — chữ: messages components.finance.expenseImport.warn.<code>. */
export type Sheet04WarningCode =
  | "vendorNew"
  | "vendorCodeOtherName"
  | "costCenterBlank"
  | "totalPayableDiff"
  | "foApprovalOther"
  | "invoiceFileName"
  // OGS-446: dòng tiền gửi / đầu tư → Sub-category "Tiền gửi / Đầu tư" (không lên P&L); chưa có Sub-category đó → giữ danh mục file, không lên P&L.
  | "depositMoved"
  | "depositNoPnl";

export interface Sheet04Issue {
  code: Sheet04IssueCode;
  col: FoExpenseColumn;
  value?: string;
}

export interface Sheet04Warning {
  code: Sheet04WarningCode;
  col: FoExpenseColumn;
  value?: string;
}

export interface Sheet04PreviewRow {
  line: number;
  code: string;
  label: Sheet04Label;
  /** Approval Status bên FO ("Approved" / null = trống / chữ khác). */
  foApproval: string | null;
  /** Ngày chi "YYYY-MM-DD" (null khi lỗi). */
  date: string | null;
  /** Tổng phải trả Ogs OS sẽ tính (dòng Mới / Cảnh báo). */
  payable: number | null;
  issues: Sheet04Issue[];
  warnings: Sheet04Warning[];
}

/** Nhà cung cấp sẽ gắn: có sẵn (id) hoặc tạo mới (key = nameKey tên, trỏ tới NewVendorPlan). */
export type VendorRef = { kind: "existing"; id: string } | { kind: "new"; key: string };

export interface NewVendorPlan {
  key: string;
  name: string;
  /** Vendor_ID của FO khi đúng mẫu VEN### và chưa có trên Ogs OS; null → Ogs OS tự cấp mã. */
  code: string | null;
}

/** Khoản chi sẽ tạo (dòng Mới / Cảnh báo) — luôn Chờ duyệt, Nguồn dữ liệu "Nhập Excel", không có đợt chi. */
export interface NewExpensePlan {
  line: number;
  code: string;
  date: string;
  dueDate: string | null;
  description: string;
  vendor: VendorRef | null;
  costCenterId: string | null;
  categoryId: string;
  subCategoryId: string;
  projectId: string | null;
  amountExVat: number;
  vatRate: number;
  pitRate: number;
  pitAmount: number;
  pitWithheld: number | null;
  fxFeePct: number | null;
  fxFeeAmount: number | null;
  accountOverride: string | null;
  excludeFromPnl: boolean;
  foApprovalStatus: string | null;
  docUrl: string | null;
  /** OGS-439: chữ gốc của "Link hóa đơn" khi không phải link hợp lệ (docUrl khi đó = null). */
  invoiceFileName: string | null;
}

export interface Sheet04Lookups {
  /** codeKey của mã khoản chi đã có trên Ogs OS. */
  expenseCodes: ReadonlySet<string>;
  costCenters: readonly { id: string; code: string; name: string }[];
  categories: readonly { id: string; code: string; name: string }[];
  subCategories: readonly { id: string; categoryId: string; name: string; accountCode: string }[];
  /** Khoá = codeKey(mã dự án). Mảng > 1 phần tử = mã trùng. */
  projects: ReadonlyMap<string, readonly { id: string; code: string }[]>;
  vendors: readonly { id: string; code: string; name: string }[];
  /** Tháng "YYYY-MM" đã chốt. */
  lockedMonths: ReadonlySet<string>;
}

export interface Sheet04Plan {
  rows: Sheet04PreviewRow[];
  creates: NewExpensePlan[];
  vendors: NewVendorPlan[];
  /** foApproved / foOther: trong các dòng sẽ tạo, số dòng FO = Approved / trống hoặc chữ khác. */
  counts: Record<Sheet04Label, number> & { foApproved: number; foOther: number };
}

const CODE_MAX = 20;
const DESCRIPTION_MAX = 4000;
const DOC_URL_MAX = 1000;
/** OGS-439: độ dài tối đa "Tên file hóa đơn" (cột fin_expense.invoice_file_name). */
export const INVOICE_FILE_NAME_MAX = 1000;
const VENDOR_NAME_MAX = 200;
const ACCOUNT_MAX = 20;

const text = (v: string | undefined): string => (v ?? "").trim();

type Parsed<T> = { ok: true; value: T | null } | { ok: false };

/** Cost Center: mã (CC01) hoặc tên; cho phép "CC01 · Tên" / "CC01 - Tên" (chữ đầu = mã). */
function findCostCenter(raw: string, list: Sheet04Lookups["costCenters"]) {
  const code = codeKey(raw);
  const head = codeKey(raw.split(/[\s·\-–—:]+/)[0] ?? "");
  const name = nameKey(raw);
  return list.find((c) => codeKey(c.code) === code) ?? list.find((c) => nameKey(c.name) === name) ?? list.find((c) => codeKey(c.code) === head) ?? null;
}

/** OGS-439: "Link hóa đơn" lưu được vào ô link: http(s)://…, không khoảng trắng, ≤ 1000 ký tự (như form khoản chi). */
export function isInvoiceLink(link: string): boolean {
  return /^https?:\/\/\S+$/i.test(link) && link.length <= DOC_URL_MAX;
}

function findCategory(raw: string, list: Sheet04Lookups["categories"]) {
  const k = nameKey(raw);
  return list.find((c) => nameKey(c.name) === k) ?? list.find((c) => nameKey(c.code) === k) ?? null;
}

/**
 * Đối chiếu các dòng sheet 04 với Ogs OS → nhãn từng dòng + kế hoạch tạo. Dòng Lỗi / Bỏ qua không tạo. Thứ tự kiểm: mã EXP (thiếu / dài /
 * trùng trong file / đã có → Bỏ qua) → định dạng ô → danh mục → kỳ đã chốt.
 */
export function planSheet04Import(fileRows: readonly Sheet04FileRow[], lk: Sheet04Lookups): Sheet04Plan {
  const idCount = new Map<string, number>();
  for (const r of fileRows) {
    const id = codeKey(r.cells.Transaction_ID ?? "");
    if (id) idCount.set(id, (idCount.get(id) ?? 0) + 1);
  }
  const accounts = new Set([...EXTRA_OVERRIDE_ACCOUNTS, ...lk.subCategories.map((s) => s.accountCode.trim())].map(codeKey));
  const vendorByCode = new Map(lk.vendors.map((v) => [codeKey(v.code), v]));
  const vendorByName = new Map<string, (typeof lk.vendors)[number]>();
  for (const v of [...lk.vendors].sort((a, b) => a.code.localeCompare(b.code))) if (!vendorByName.has(nameKey(v.name))) vendorByName.set(nameKey(v.name), v);
  const newVendors = new Map<string, NewVendorPlan>();
  const usedNewCodes = new Set<string>();

  const rows: Sheet04PreviewRow[] = [];
  const creates: NewExpensePlan[] = [];
  for (const r of fileRows) {
    const c = r.cells;
    const code = text(c.Transaction_ID);
    const key = codeKey(code);
    const foApproval = foApprovalOf(c["Approval Status"]);
    const issues: Sheet04Issue[] = [];
    const warnings: Sheet04Warning[] = [];
    const base = { line: r.line, code, foApproval, date: null as string | null, payable: null as number | null };
    if (!code) issues.push({ code: "missingId", col: "Transaction_ID" });
    else if (code.length > CODE_MAX) issues.push({ code: "idTooLong", col: "Transaction_ID", value: String(CODE_MAX) });
    if (key && (idCount.get(key) ?? 0) > 1) issues.push({ code: "duplicateInFile", col: "Transaction_ID", value: code });
    if (issues.length === 0 && lk.expenseCodes.has(key)) {
      rows.push({ ...base, label: "SKIP", issues, warnings });
      continue;
    }

    // Định dạng ô.
    const date = parseSheetDate(c["Expense Date"] ?? "");
    if (!date.ok) issues.push({ code: "badDate", col: "Expense Date", value: c["Expense Date"] });
    else if (!date.value) issues.push({ code: "dateMissing", col: "Expense Date" });
    const due = parseSheetDate(c["Payment Due Date"] ?? "");
    if (!due.ok) issues.push({ code: "badDate", col: "Payment Due Date", value: c["Payment Due Date"] });
    const money = (col: FoExpenseColumn): Parsed<number> => {
      const p = parseSheetMoney(c[col] ?? "");
      if (!p.ok) issues.push({ code: "badMoney", col, value: c[col] });
      return p;
    };
    const percent = (col: FoExpenseColumn): Parsed<number> => {
      const p = parseSheetVat(c[col] ?? "");
      if (!p.ok) issues.push({ code: "badPercent", col, value: c[col] });
      return p;
    };
    const amount = money("Amount before VAT (gồm PIT)");
    if (amount.ok && amount.value === null) issues.push({ code: "amountMissing", col: "Amount before VAT (gồm PIT)" });
    const vat = percent("VAT %");
    const pitPct = percent("PIT %");
    const pitFile = money("PIT Amount (auto)");
    const fxPct = percent("FX Fee %");
    const fxFile = money("FX Fee Amount (auto)");
    const totalFile = money("Total Payable (auto)");
    if (pitPct.ok && (pitPct.value ?? 0) > 100) issues.push({ code: "pitTooHigh", col: "PIT %", value: c["PIT %"] });

    // Danh mục.
    const ccRaw = text(c["Cost Center"]);
    const cc = ccRaw ? findCostCenter(ccRaw, lk.costCenters) : null;
    if (ccRaw && !cc) issues.push({ code: "costCenterNotFound", col: "Cost Center", value: ccRaw });
    if (!ccRaw) warnings.push({ code: "costCenterBlank", col: "Cost Center" });
    const catRaw = text(c["Expense Category"]);
    const cat = catRaw ? findCategory(catRaw, lk.categories) : null;
    if (!catRaw) issues.push({ code: "categoryMissing", col: "Expense Category" });
    else if (!cat) issues.push({ code: "categoryNotFound", col: "Expense Category", value: catRaw });
    const subRaw = text(c["Sub-category"]);
    const sub = cat && subRaw ? (lk.subCategories.find((s) => s.categoryId === cat.id && nameKey(s.name) === nameKey(subRaw)) ?? null) : null;
    if (!subRaw) issues.push({ code: "subCategoryMissing", col: "Sub-category" });
    else if (cat && !sub) issues.push({ code: "subCategoryNotFound", col: "Sub-category", value: `${subRaw} · ${cat.name}` });
    const accountRaw = text(c["Account override"]);
    if (accountRaw && (accountRaw.length > ACCOUNT_MAX || !accounts.has(codeKey(accountRaw)))) issues.push({ code: "accountNotFound", col: "Account override", value: accountRaw });
    const projectRaw = text(c.Project_ID);
    const projectHits = projectRaw ? (lk.projects.get(codeKey(projectRaw)) ?? []) : [];
    if (projectRaw && projectHits.length === 0) issues.push({ code: "projectNotFound", col: "Project_ID", value: projectRaw });
    if (projectHits.length > 1) issues.push({ code: "projectAmbiguous", col: "Project_ID", value: projectRaw });

    // Nhà cung cấp.
    const vendorIdRaw = text(c.Vendor_ID);
    const vendorName = text(c["Vendor / Paid for"]).replace(/\s+/g, " ");
    let vendor: VendorRef | null = null;
    const byCode = vendorIdRaw ? vendorByCode.get(codeKey(vendorIdRaw)) : undefined;
    const byName = vendorName ? vendorByName.get(nameKey(vendorName)) : undefined;
    // G7: khớp theo tên trước (mã VEN của FO và Ogs OS đánh số riêng). Chỉ dùng mã khi file không ghi tên hoặc tên trùng tên trên Ogs OS;
    // mã có trên Ogs OS mà tên khác → không gắn vào nhà cung cấp đó, tạo mới theo tên (không lấy mã này) + Cảnh báo.
    const codeNameDiffers = !!byCode && !!vendorName && nameKey(byCode.name) !== nameKey(vendorName);
    if (byName) vendor = { kind: "existing", id: byName.id };
    else if (byCode && !codeNameDiffers) vendor = { kind: "existing", id: byCode.id };
    else if (vendorName) {
      if (vendorName.length > VENDOR_NAME_MAX) issues.push({ code: "textTooLong", col: "Vendor / Paid for", value: String(VENDOR_NAME_MAX) });
      else {
        vendor = { kind: "new", key: nameKey(vendorName) };
        warnings.push({ code: "vendorNew", col: "Vendor / Paid for", value: vendorName });
        if (codeNameDiffers) warnings.push({ code: "vendorCodeOtherName", col: "Vendor_ID", value: vendorIdRaw });
      }
    } else if (vendorIdRaw) issues.push({ code: "vendorNameMissing", col: "Vendor / Paid for", value: vendorIdRaw });

    // Chữ + link.
    const description = text(c["Mô tả"]);
    if (description.length > DESCRIPTION_MAX) issues.push({ code: "textTooLong", col: "Mô tả", value: String(DESCRIPTION_MAX) });
    const link = text(c["Link hóa đơn"]);
    // OGS-439: không phải link hợp lệ → Cảnh báo, giữ chữ gốc làm Tên file hóa đơn (trước: Lỗi badLink, không tạo khoản chi).
    const linkOk = isInvoiceLink(link);
    const invoiceFileName = link && !linkOk ? link : null;
    if (invoiceFileName && invoiceFileName.length > INVOICE_FILE_NAME_MAX) issues.push({ code: "textTooLong", col: "Link hóa đơn", value: String(INVOICE_FILE_NAME_MAX) });
    else if (invoiceFileName) warnings.push({ code: "invoiceFileName", col: "Link hóa đơn", value: invoiceFileName.slice(0, 120) });

    const ymd = date.ok ? date.value : null;
    if (ymd && lk.lockedMonths.has(ymd.slice(0, 7))) issues.push({ code: "periodLocked", col: "Expense Date", value: ymd.slice(0, 7) });
    if (foApproval && foApproval !== FO_APPROVED) warnings.push({ code: "foApprovalOther", col: "Approval Status", value: foApproval });

    if (issues.length > 0 || !ymd || !amount.ok || amount.value === null || !cat || !sub || !vat.ok || !pitPct.ok || !pitFile.ok || !fxPct.ok || !fxFile.ok || !totalFile.ok) {
      rows.push({ ...base, date: ymd, label: "ERROR", issues, warnings: [] });
      continue;
    }

    // Tiền (G6): thuế TNCN = cột PIT Amount, trống → trước VAT × PIT %; phí ngoại tệ = cột FX Fee Amount, trống → gồm VAT × FX Fee %.
    const amountExVat = amount.value;
    const vatRate = vat.value ?? 0;
    const pitRate = pitPct.value ?? 0;
    const pitAmount = pitFile.value ?? Math.round((amountExVat * pitRate) / 100);
    const gross = withVat(amountExVat, vatRate);
    const fxFeePct = fxPct.value ? fxPct.value : null;
    const fxFeeAmount = fxFeePct !== null ? (fxFile.value ?? fxFeeAmountOf(gross, fxFeePct)) : fxFile.value ? fxFile.value : null;
    const pitWithheld = pitAmount > 0 ? pitAmount : null;
    const payable = expensePayableOf({ amountExVat, vatRate, pitWithheld, fxFeeAmount });
    if (totalFile.value !== null && Math.abs(totalFile.value - payable) > PAY_TOLERANCE) {
      warnings.push({ code: "totalPayableDiff", col: "Total Payable (auto)", value: `${totalFile.value}|${payable}` });
    }
    if (vendor?.kind === "new" && !newVendors.has(vendor.key)) {
      const fo = vendorIdRaw && vendorSeqOf(vendorIdRaw) !== null && !usedNewCodes.has(codeKey(vendorIdRaw)) && !vendorByCode.has(codeKey(vendorIdRaw)) ? codeKey(vendorIdRaw) : null;
      if (fo) usedNewCodes.add(fo);
      newVendors.set(vendor.key, { key: vendor.key, name: vendorName, code: fo });
    }
    const accountOverride = accountRaw ? accountRaw : null;
    // OGS-446 (G2): tiền gửi / đầu tư (vd "Chứng chỉ tiền gửi Bảo Lộc" mà file ghi G&A / Others) → Sub-category "Tiền gửi / Đầu tư" (TK 1281,
    // Ghi P&L = Không) + Cảnh báo; không vào P&L, không vào Thực chi Ngân sách. Chưa có Sub-category đó → giữ danh mục file, đánh dấu không lên P&L.
    let categoryId = cat.id;
    let subCategoryId = sub.id;
    let subAccountCode = sub.accountCode;
    const deposit = isDepositExpense(description, accountRaw);
    if (deposit) {
      const inv =
        lk.subCategories.find((x) => x.id === INVESTMENT_SUB_CATEGORY_ID) ?? lk.subCategories.find((x) => codeKey(x.accountCode) === INVESTMENT_ACCOUNT_CODE) ?? null;
      if (inv) {
        if (inv.id !== sub.id) warnings.push({ code: "depositMoved", col: "Sub-category", value: `${cat.name} / ${sub.name} → ${inv.name}` });
        categoryId = inv.categoryId;
        subCategoryId = inv.id;
        subAccountCode = inv.accountCode;
      } else warnings.push({ code: "depositNoPnl", col: "Mô tả", value: description.slice(0, 120) });
    }
    creates.push({
      line: r.line,
      code,
      date: ymd,
      dueDate: due.ok ? due.value : null,
      description,
      vendor,
      costCenterId: cc?.id ?? null,
      categoryId,
      subCategoryId,
      projectId: projectHits[0]?.id ?? null,
      amountExVat,
      vatRate,
      pitRate: Math.round(pitRate),
      pitAmount,
      pitWithheld,
      fxFeePct,
      fxFeeAmount,
      accountOverride,
      excludeFromPnl: sheet04ExcludeFromPnl({ categoryId, subAccountCode, accountOverride, deposit, foNoPnl: foSaysNoPnl(c["P&L Line (auto)"], c["Ghi chú"]) }),
      foApprovalStatus: foApproval,
      docUrl: linkOk ? link : null,
      invoiceFileName,
    });
    rows.push({ ...base, date: ymd, payable, label: warnings.length > 0 ? "WARN" : "NEW", issues, warnings });
  }
  const counts = { NEW: 0, WARN: 0, SKIP: 0, ERROR: 0, foApproved: 0, foOther: 0 };
  for (const row of rows) {
    counts[row.label]++;
    if (isSheet04Create(row.label)) {
      if (row.foApproval === FO_APPROVED) counts.foApproved++;
      else counts.foOther++;
    }
  }
  return { rows, creates, vendors: [...newVendors.values()], counts };
}

// ---------- CEO duyệt một lượt khoản FO Approved ----------

export interface FoBatchCandidate {
  id: string;
  code: string;
  /** "YYYY-MM-DD". */
  date: string;
}

/** Tách khoản Chờ duyệt có FO = Approved: duyệt được / thuộc kỳ đã chốt (chặn, báo rõ mã + kỳ). Sắp theo mã. */
export function splitFoBatch(rows: readonly FoBatchCandidate[], lockedMonths: ReadonlySet<string>): { approvable: FoBatchCandidate[]; locked: FoBatchCandidate[] } {
  const sorted = [...rows].sort((a, b) => a.code.localeCompare(b.code));
  return {
    approvable: sorted.filter((r) => !lockedMonths.has(r.date.slice(0, 7))),
    locked: sorted.filter((r) => lockedMonths.has(r.date.slice(0, 7))),
  };
}
