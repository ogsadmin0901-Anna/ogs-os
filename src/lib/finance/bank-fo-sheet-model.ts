import {
  amountWithFeesOf,
  parseBankMoney,
  parseSignedMoney,
  planSheet05Import,
  textKey,
  type BankTxnPatch,
  type NewBankTxnPlan,
  type Sheet05FileRow,
  type Sheet05Lookups,
} from "@/lib/finance/bank-sheet05-model";
import {
  codeKey,
  formatSheet06,
  isDocType,
  MATCH_SOURCE,
  MONTH_INPUT_FIELD,
  parseSheetMonth,
  SHEET06B_INPUT_COLUMNS,
  SIGNED_MONTH_FIELDS,
  type DocType,
  type MonthInputField,
  type Sheet06AColumn,
  type Sheet06ARecord,
  type Sheet06BColumn,
  type Sheet06FileRow,
} from "@/lib/finance/bank-sheet06-model";
import { bankPaymentsOverAmount, PAY_TOLERANCE } from "@/lib/finance/expense-tab-model";

// OGS-395 — "Nhập từ Sheet" ở tab Giao dịch NH + tab Đối soát: đối chiếu file FO (sheet 05 + bảng A, bảng B của sheet 06) với OS.
// THUẦN (không DB, không giờ hệ thống). Test: bank-fo-sheet-model.test.ts. Đọc file: locateFoSheet05 (bank-sheet05-model.ts) +
// locateSheet06 (bank-sheet06-model.ts); ghi DB: src/actions/finance-bank-sheet.ts.
//  - Chỉ thêm dòng mới; khoá chống trùng: sheet 05 = Bank_Txn_ID (+ Key như Nhập sao kê), bảng A = Match_ID, bảng B = Tháng.
//  - OGS-446 (nhập lại 05/06 bị báo trùng): bộ đếm MAT trước đây chỉ đẩy theo dòng nhập được → OS tự cấp lại đúng số MAT của dòng FO bị bỏ
//    qua (chứng từ chưa có) cho dòng khớp khác (khớp tay, thêm đợt chi) → nhập lại thì dòng FO đụng mã, bị coi là "đã có". Nay: bảng A so
//    thêm theo NỘI DUNG (giao dịch NH + chứng từ + số tiền) — cùng nội dung = đã có; Match_ID đã có trên OS mà khác cả giao dịch lẫn chứng từ = trùng
//    mã → dòng Mới, OS cấp mã mới (renumber). Lúc lưu đẩy bộ đếm MAT tới số lớn nhất của MỌI dòng bảng A trong file (reserveMatchSeq).
//  - Dòng đã có mà ô nhập khác OS → danh sách lệch; chỉ ghi đè dòng người dùng chọn. Dòng lệch rơi vào tháng đã chốt (ngày trên OS hoặc
//    ngày trong file) → không cho chọn (lý do periodLocked). Dòng khớp "OS (cũ)" chỉ cập nhật được Ghi chú (lý do legacy).
//  - Lỗi: ô sai định dạng, khoá lặp trong file, bảng A trỏ tới Bank_Txn_ID chưa có (trên OS lẫn trong sheet 05 của chính file) hoặc chứng từ
//    INV / EXP chưa có trên OS, dòng mới rơi vào tháng đã chốt. OGS-432: dòng Lỗi bị BỎ QUA, các dòng khác vẫn lưu (trước: 1 dòng lỗi là cả
//    lần nhập không lưu). Nhập lại file sau khi sửa → dòng đó thành dòng Mới.
//  - OGS-432 — dòng EXP mới (bảng A) kiểm ngay ở bản xem trước, theo thứ tự dòng trong file (cộng dồn các dòng trước):
//    · vượt Còn phải trả của khoản chi quá 1 ₫ (Tổng phải trả đã gồm thuế TNCN khấu trừ + phí ngoại tệ) → Lỗi overOutstanding;
//    · tổng đợt chi gắn 1 BNK vượt số tiền giao dịch quá 1 ₫ → Lỗi bankOverAllocated (1 BNK trả được nhiều khoản chi — G1);
//    · khoản chi ngoại tệ (có phí ngoại tệ) trả KHÁC ngày ghi chi phí mà số VND lệch Còn phải trả quá 1 ₫ → Lỗi fxDiff "Có chênh lệch tỷ
//      giá X ₫. Chưa hỗ trợ ghi 635/515" (G5 — không ghi âm thầm; tách việc riêng).
//  - Cột (auto) của file không đọc (OS tự tính); tham số N–O của sheet 06 không đọc.

export const FO_TABLES = ["05", "06A", "06B"] as const;
export type FoTable = (typeof FO_TABLES)[number];

/** Mã lỗi ô — chữ: messages components.finance.bankSheet.issue.<code> ({col}, {value}). */
export type FoIssueCode =
  | "idTooLong"
  | "dateMissing"
  | "badDate"
  | "badMoney"
  | "bothInOut"
  | "periodLocked"
  | "textTooLong"
  | "duplicateIdInFile"
  | "duplicateKeyInFile"
  | "required"
  | "bankNotFound"
  | "docNotFound"
  | "expenseNotApproved"
  | "badDocType"
  | "amountPositive"
  | "badMonth"
  | "duplicateMonthInFile"
  | "overOutstanding"
  | "bankOverAllocated"
  | "fxDiff";

export interface FoIssue {
  code: FoIssueCode;
  col: string;
  value?: string;
}

export interface FoErrorRow {
  table: FoTable;
  line: number;
  key: string;
  issues: FoIssue[];
}

export interface FoDiff {
  col: string;
  os: string;
  file: string;
}

export type FoBlockReason = "periodLocked" | "legacy" | "invalid" | "expenseNotApproved";

/** 1 dòng lệch (khoá + các cột lệch). id = "<bảng>:<khoá>" — người dùng chọn theo id. */
export interface FoDiffRow {
  id: string;
  table: FoTable;
  key: string;
  line: number;
  diffs: FoDiff[];
  blocked: { reason: FoBlockReason; value?: string } | null;
}

export type FoCounts = Record<FoTable, { new: number; dup: number; error: number }>;

/** Dòng khớp sẽ tạo (giữ Match_ID của file; OGS-446: renumber → Match_ID của file đã bị dòng khớp KHÁC trên OS dùng, OS cấp mã mới lúc lưu). */
export interface NewMatchPlan {
  line: number;
  /** Match_ID của file (renumber = true: chỉ để hiện / báo, mã lưu do OS cấp). */
  code: string;
  renumber?: boolean;
  bankCode: string;
  docType: DocType;
  docCode: string;
  amount: number;
  source: string;
  note: string | null;
}

export interface MatchUpdatePlan {
  /** Match_ID trên OS. */
  code: string;
  /** Chỉ sửa Ghi chú (dòng "OS (cũ)" hoặc chỉ lệch Ghi chú). */
  noteOnly: boolean;
  bankCode: string;
  docType: DocType;
  docCode: string;
  amount: number;
  note: string | null;
}

export type MonthInputs = Record<MonthInputField, number | null>;

export interface NewMonthPlan {
  month: string;
  values: MonthInputs;
}

export interface MonthUpdatePlan {
  month: string;
  /** Chỉ các ô lệch. */
  patch: Partial<MonthInputs>;
}

export interface ExistingMatch {
  record: Sheet06ARecord;
  /** Dòng "OS (cũ)" (legacy_ref có giá trị). */
  legacy: boolean;
}

export interface FoLookups {
  sheet05: Sheet05Lookups;
  /** Giao dịch NH đã có: codeKey(Bank_Txn_ID) → Transaction Date. */
  bankDates: ReadonlyMap<string, string>;
  /** Dòng khớp đã có: codeKey(Match_ID) → 13 cột OS đang tính. */
  matches: ReadonlyMap<string, ExistingMatch>;
  /** codeKey của mã hóa đơn / khoản chi đã có. */
  invoiceCodes: ReadonlySet<string>;
  expenseCodes: ReadonlySet<string>;
  /** OGS-403: codeKey của khoản chi chưa Đã duyệt (Chờ duyệt / Từ chối) — chưa khớp NH được. */
  unapprovedExpenseCodes: ReadonlySet<string>;
  /**
   * OGS-432: khoản chi (codeKey) → Tổng phải trả (gồm VAT − thuế TNCN + phí ngoại tệ), Đã thanh toán (Σ đợt chi chưa xoá), ngày chi, có phí
   * ngoại tệ không. Thiếu khoản → không kiểm số (máy chủ vẫn kiểm lúc lưu).
   */
  expenseMoney?: ReadonlyMap<string, { payable: number; paid: number; date: string; fx: boolean }>;
  /** OGS-432: giao dịch NH đã có (codeKey) → trần đợt chi (OGS-451: Money Out + Phí + VAT phí) + Σ đợt chi đang gắn. */
  bankPayments?: ReadonlyMap<string, { amount: number; allocated: number }>;
  /** Tháng đã có dòng sao kê ở bảng B → 4 số đã nhập. */
  statements: ReadonlyMap<string, MonthInputs>;
  lockedMonths: ReadonlySet<string>;
}

export interface FoFile {
  sheet05: readonly Sheet05FileRow[];
  sheet06A: readonly Sheet06FileRow<Sheet06AColumn>[];
  sheet06B: readonly Sheet06FileRow<Sheet06BColumn>[];
}

/** Cập nhật đã sẵn sàng (theo id dòng lệch) — chỉ dòng không bị chặn. */
export type FoUpdate =
  | { table: "05"; code: string; osDate: string; patch: BankTxnPatch }
  | { table: "06A"; plan: MatchUpdatePlan; osBankDate: string | null; newBankDate: string | null }
  | { table: "06B"; plan: MonthUpdatePlan };

export interface FoPlan {
  counts: FoCounts;
  errors: FoErrorRow[];
  diffs: FoDiffRow[];
  creates: { bank: NewBankTxnPlan[]; matches: NewMatchPlan[]; months: NewMonthPlan[] };
  /** id dòng lệch → cập nhật (chỉ dòng không bị chặn). */
  updates: Map<string, FoUpdate>;
  /**
   * OGS-446: số MAT-NNNN lớn nhất trong bảng A của file (MỌI dòng, kể cả dòng Lỗi bị bỏ qua) — lúc lưu đẩy bộ đếm MAT lên tới số này để OS
   * không tự cấp trùng Match_ID của dòng FO sẽ nhập lại sau (nguyên nhân "báo trùng" khi nhập lại 05/06). 0 = không có.
   */
  reserveMatchSeq: number;
}

export const diffRowId = (table: FoTable, key: string) => `${table}:${key}`;
const monthOf = (ymd: string | null | undefined) => (ymd ? ymd.slice(0, 7) : null);

function lockedOf(months: readonly (string | null)[], locked: ReadonlySet<string>): string | null {
  return months.find((m): m is string => !!m && locked.has(m)) ?? null;
}

// ---------- Sheet 05 ----------

/**
 * Trả về bảng đổi mã: Bank_Txn_ID của FO → Bank_Txn_ID của OS, cho dòng sheet 05 trùng giao dịch OS theo Key nhưng khác mã (OS đã nhập
 * sao kê, tự cấp mã) — để Bảng A trỏ tới mã FO đó vẫn khớp đúng giao dịch OS.
 */
function planBank(rows: readonly Sheet05FileRow[], lk: FoLookups, out: FoPlan): Map<string, string> {
  const plan = planSheet05Import(rows, lk.sheet05);
  const alias = new Map<string, string>();
  for (const r of plan.rows) {
    const fo = codeKey(r.bankTxnId);
    if (r.label === "DUP" && r.dup?.by === "key" && fo && fo !== codeKey(r.dup.code)) alias.set(fo, r.dup.code);
  }
  out.creates.bank = plan.creates;
  out.counts["05"] = { new: plan.counts.NEW, dup: plan.counts.DUP, error: plan.counts.ERROR };
  for (const r of plan.rows) {
    if (r.label === "ERROR") out.errors.push({ table: "05", line: r.line, key: r.bankTxnId, issues: r.issues });
  }
  for (const u of plan.updates) {
    const id = diffRowId("05", u.code);
    const locked = lockedOf([monthOf(u.osDate), monthOf(u.fileDate)], lk.lockedMonths);
    const blocked = u.issues.length > 0 ? { reason: "invalid" as const } : locked ? { reason: "periodLocked" as const, value: locked } : null;
    out.diffs.push({ id, table: "05", key: u.code, line: u.line, diffs: u.diffs, blocked });
    if (!blocked) out.updates.set(id, { table: "05", code: u.code, osDate: u.osDate, patch: u.patch });
  }
  return alias;
}

// ---------- Sheet 06 bảng A ----------

const MATCH_ID_MAX = 20;
const DOC_ID_MAX = 60;
const NOTE_MAX = 4000;
const SOURCE_MAX = 20;

const textOf = (v: string | undefined) => (v ?? "").trim();
const orNull = (v: string) => (v ? v : null);

/** Số tiền chênh lệch dạng "1.234" (chữ trong câu báo lỗi). */
const vndText = (n: number) => Math.round(n).toLocaleString("vi-VN");

/** OGS-446: khoá nội dung của 1 dòng khớp — giao dịch NH + loại chứng từ + mã chứng từ (không phân biệt hoa thường) + số tiền khớp. */
const contentKey = (bankCode: string, docType: string, docCode: string, amount: number) =>
  `${codeKey(bankCode)}|${docType.trim().toUpperCase()}|${codeKey(docCode)}|${Math.round(amount)}`;
const sameBank = (m: ExistingMatch, bankCode: string) => codeKey(String(m.record.Bank_Txn_ID ?? "")) === codeKey(bankCode);
const sameDoc = (m: ExistingMatch, docType: string, docCode: string) =>
  String(m.record["Doc Type"] ?? "") === docType && codeKey(String(m.record.Doc_ID ?? "")) === codeKey(docCode);

function planMatches(
  rows: readonly Sheet06FileRow<Sheet06AColumn>[],
  lk: FoLookups,
  newBanks: ReadonlyMap<string, string>,
  bankAlias: ReadonlyMap<string, string>,
  out: FoPlan,
  newBankAmounts: ReadonlyMap<string, number> = new Map(),
): void {
  // OGS-432: cộng dồn theo thứ tự dòng — số đã trả của khoản chi, số đã gắn của BNK (chỉ dòng EXP mới hợp lệ).
  const expensePaid = new Map<string, number>();
  const bankAllocated = new Map<string, number>();
  const idCount = new Map<string, number>();
  for (const r of rows) {
    const k = codeKey(r.cells.Match_ID ?? "");
    idCount.set(k, (idCount.get(k) ?? 0) + 1);
  }
  // OGS-446: dòng khớp đã có theo nội dung (giao dịch NH + loại + mã chứng từ + số tiền) — cùng nội dung là cùng dòng khớp dù Match_ID khác (vd dòng
  // OS tự cấp mã khi khớp tay ở Đối soát / thêm đợt chi) → không tạo dòng thứ 2.
  const byContent = new Map<string, ExistingMatch>();
  for (const m of lk.matches.values()) {
    const k = contentKey(String(m.record.Bank_Txn_ID ?? ""), String(m.record["Doc Type"] ?? ""), String(m.record.Doc_ID ?? ""), Number(m.record["Amount matched"] ?? 0));
    if (!byContent.has(k)) byContent.set(k, m);
  }
  const counts = { new: 0, dup: 0, error: 0 };
  for (const r of rows) {
    const c = r.cells;
    const id = textOf(c.Match_ID);
    const key = codeKey(id);
    const fileBankCode = textOf(c.Bank_Txn_ID);
    // Mã FO khác mã OS của cùng giao dịch (trùng theo Key) → dùng mã OS.
    const bankCode = (fileBankCode && !lk.bankDates.has(codeKey(fileBankCode)) && bankAlias.get(codeKey(fileBankCode))) || fileBankCode;
    const docTypeRaw = textOf(c["Doc Type"]).toUpperCase();
    const docCode = textOf(c.Doc_ID);
    const note = textOf(c["Ghi chú"]);
    const source = textOf(c["Nguồn khớp"]);
    const issues: FoIssue[] = [];
    if (id.length > MATCH_ID_MAX) issues.push({ code: "idTooLong", col: "Match_ID", value: String(MATCH_ID_MAX) });
    if ((idCount.get(key) ?? 0) > 1) issues.push({ code: "duplicateIdInFile", col: "Match_ID", value: id });
    const bankDate = bankCode ? (lk.bankDates.get(codeKey(bankCode)) ?? newBanks.get(codeKey(bankCode)) ?? null) : null;
    if (!bankCode) issues.push({ code: "required", col: "Bank_Txn_ID" });
    else if (!bankDate) issues.push({ code: "bankNotFound", col: "Bank_Txn_ID", value: bankCode });
    const docType = isDocType(docTypeRaw) ? docTypeRaw : null;
    if (!docType) issues.push({ code: "badDocType", col: "Doc Type", value: textOf(c["Doc Type"]) });
    if (!docCode) issues.push({ code: "required", col: "Doc_ID" });
    else if (docCode.length > DOC_ID_MAX) issues.push({ code: "textTooLong", col: "Doc_ID", value: String(DOC_ID_MAX) });
    else if ((docType === "INV" && !lk.invoiceCodes.has(codeKey(docCode))) || (docType === "EXP" && !lk.expenseCodes.has(codeKey(docCode)))) {
      issues.push({ code: "docNotFound", col: "Doc_ID", value: docCode });
    }
    const money = parseBankMoney(c["Amount matched"] ?? "");
    let amount = 0;
    if (!money.ok) issues.push({ code: "badMoney", col: "Amount matched", value: c["Amount matched"] });
    else if (!money.value) issues.push({ code: "amountPositive", col: "Amount matched" });
    else amount = money.value;
    if (note.length > NOTE_MAX) issues.push({ code: "textTooLong", col: "Ghi chú", value: String(NOTE_MAX) });
    if (source.length > SOURCE_MAX) issues.push({ code: "textTooLong", col: "Nguồn khớp", value: String(SOURCE_MAX) });
    // OGS-446: Match_ID của file đã có trên OS nhưng trỏ tới giao dịch NH KHÁC và chứng từ KHÁC → trùng mã (OS tự cấp cùng số MAT cho dòng
    // khớp khác), không phải cùng dòng → tạo dòng mới với mã OS cấp (renumber). Khác 1 trong 2 → vẫn là cùng dòng đã sửa (danh sách lệch).
    const byCode = lk.matches.get(key);
    const sameContent = docType && bankCode && docCode && amount > 0 ? byContent.get(contentKey(bankCode, docType, docCode, amount)) : undefined;
    const codeClash = !!byCode && !sameContent && !!docType && !sameBank(byCode, bankCode) && !sameDoc(byCode, docType, docCode);
    const existing = sameContent ?? (codeClash ? undefined : byCode);
    const unapprovedExp = docType === "EXP" && !!docCode && lk.unapprovedExpenseCodes.has(codeKey(docCode));
    if (!existing && unapprovedExp) issues.push({ code: "expenseNotApproved", col: "Doc_ID", value: docCode });
    // OGS-432: số tiền của dòng EXP mới (sẽ tạo đợt chi) — kiểm ngay, báo đúng dòng thay vì chặn lúc lưu.
    let expUse: { exp: string; bank: string } | null = null;
    if (!existing && issues.length === 0 && docType === "EXP" && bankDate) {
      const exp = codeKey(docCode);
      const bank = codeKey(bankCode);
      const em = lk.expenseMoney?.get(exp);
      if (em) {
        const paid = expensePaid.get(exp) ?? em.paid;
        const after = paid + amount;
        // Trả thiếu = trả một phần (kể cả khoản ngoại tệ khác ngày) → cho qua, Còn phải trả hiện phần còn lại. Chỉ khi vượt Tổng phải trả
        // (+1 ₫): khoản ngoại tệ trả khác ngày ghi chi phí → Lỗi chênh lệch tỷ giá (G5, chưa ghi 635/515); còn lại → vượt Còn phải trả.
        if (after > em.payable + PAY_TOLERANCE) {
          if (em.fx && bankDate !== em.date) issues.push({ code: "fxDiff", col: "Amount matched", value: vndText(after - em.payable) });
          else issues.push({ code: "overOutstanding", col: "Amount matched", value: `${docCode} → ${vndText(Math.max(0, em.payable - paid))}` });
        }
      }
      const osBank = lk.bankPayments?.get(bank);
      const bankAmount = osBank?.amount ?? newBankAmounts.get(bank);
      if (bankAmount !== undefined) {
        const allocated = bankAllocated.get(bank) ?? osBank?.allocated ?? 0;
        if (bankPaymentsOverAmount({ amount: bankAmount, allocated }, amount)) issues.push({ code: "bankOverAllocated", col: "Bank_Txn_ID", value: bankCode });
      }
      if (issues.length === 0) expUse = { exp, bank };
    }
    if (issues.length > 0 || !docType) {
      counts.error++;
      out.errors.push({ table: "06A", line: r.line, key: id, issues });
      continue;
    }
    if (!existing) {
      if (expUse) {
        const em = lk.expenseMoney?.get(expUse.exp);
        if (em) expensePaid.set(expUse.exp, (expensePaid.get(expUse.exp) ?? em.paid) + amount);
        const osBank = lk.bankPayments?.get(expUse.bank);
        bankAllocated.set(expUse.bank, (bankAllocated.get(expUse.bank) ?? osBank?.allocated ?? 0) + amount);
      }
      counts.new++;
      out.creates.matches.push({
        line: r.line,
        code: id,
        ...(codeClash ? { renumber: true } : {}),
        bankCode,
        docType,
        docCode,
        amount,
        source: source || MATCH_SOURCE.MANUAL,
        note: orNull(note),
      });
      continue;
    }
    counts.dup++;
    const os = existing.record;
    const diffs: FoDiff[] = [];
    const diff = (col: Sheet06AColumn, same: boolean, file: string | number | null, kind: "money" | "text") => {
      if (col in c && !same) diffs.push({ col, os: formatSheet06(kind, os[col]), file: formatSheet06(kind, file) });
    };
    diff("Bank_Txn_ID", codeKey(String(os.Bank_Txn_ID ?? "")) === codeKey(bankCode), bankCode, "text");
    diff("Doc Type", String(os["Doc Type"] ?? "") === docType, docType, "text");
    diff("Doc_ID", codeKey(String(os.Doc_ID ?? "")) === codeKey(docCode), docCode, "text");
    diff("Amount matched", Number(os["Amount matched"] ?? 0) === amount, amount, "money");
    diff("Ghi chú", textKey(String(os["Ghi chú"] ?? "")) === textKey(note), note, "text");
    if (diffs.length === 0) continue;
    const osCode = String(os.Match_ID);
    const rowId = diffRowId("06A", osCode);
    const noteOnly = diffs.every((d) => d.col === "Ghi chú");
    const osBankDate = typeof os["Ngày NH (auto)"] === "string" ? os["Ngày NH (auto)"] : null;
    const locked = lockedOf([monthOf(osBankDate), noteOnly ? null : monthOf(bankDate)], lk.lockedMonths);
    // OGS-403: đổi chứng từ sang khoản chi chưa duyệt → sẽ tạo đợt chi cho khoản chưa duyệt → chặn.
    const docChanged = diffs.some((d) => d.col === "Doc_ID" || d.col === "Doc Type");
    const blocked =
      existing.legacy && !noteOnly
        ? { reason: "legacy" as const }
        : locked
          ? { reason: "periodLocked" as const, value: locked }
          : unapprovedExp && docChanged
            ? { reason: "expenseNotApproved" as const, value: docCode }
            : null;
    out.diffs.push({ id: rowId, table: "06A", key: osCode, line: r.line, diffs, blocked });
    if (!blocked) {
      out.updates.set(rowId, {
        table: "06A",
        plan: { code: osCode, noteOnly: noteOnly || existing.legacy, bankCode, docType, docCode, amount, note: orNull(note) },
        osBankDate,
        newBankDate: noteOnly ? null : bankDate,
      });
    }
  }
  out.counts["06A"] = counts;
}

// ---------- Sheet 06 bảng B ----------

function planMonths(rows: readonly Sheet06FileRow<Sheet06BColumn>[], lk: FoLookups, out: FoPlan): void {
  const parsedMonths = rows.map((r) => parseSheetMonth(r.cells["Tháng"] ?? ""));
  const monthCount = new Map<string, number>();
  for (const m of parsedMonths) if (m) monthCount.set(m, (monthCount.get(m) ?? 0) + 1);
  const counts = { new: 0, dup: 0, error: 0 };
  rows.forEach((r, i) => {
    const raw = textOf(r.cells["Tháng"]);
    const month = parsedMonths[i];
    const issues: FoIssue[] = [];
    if (!month) issues.push({ code: "badMonth", col: "Tháng", value: raw });
    else if ((monthCount.get(month) ?? 0) > 1) issues.push({ code: "duplicateMonthInFile", col: "Tháng", value: month });
    const values: MonthInputs = { opening: null, totalCredit: null, totalDebit: null, closing: null };
    const present: Sheet06BColumn[] = [];
    for (const col of SHEET06B_INPUT_COLUMNS) {
      if (!(col in r.cells)) continue;
      present.push(col);
      const field = MONTH_INPUT_FIELD[col];
      const p = SIGNED_MONTH_FIELDS.has(field) ? parseSignedMoney(r.cells[col] ?? "") : parseBankMoney(r.cells[col] ?? "");
      if (!p.ok) issues.push({ code: "badMoney", col, value: r.cells[col] });
      else values[field] = p.value;
    }
    const existing = month ? lk.statements.get(month) : undefined;
    // Chưa có số sao kê trên OS và 4 ô sao kê của dòng đều trống (vd file "Xuất Excel" có dòng Tháng cho tháng có giao dịch mà chưa nhập
    // sao kê) → không có gì để ghi: tính là đã có, không tạo, không báo lỗi tháng đã chốt.
    if (!existing && month && issues.length === 0 && Object.values(values).every((v) => v === null)) {
      counts.dup++;
      return;
    }
    if (!existing && month && issues.length === 0 && lk.lockedMonths.has(month)) issues.push({ code: "periodLocked", col: "Tháng", value: month });
    if (issues.length > 0 || !month) {
      counts.error++;
      out.errors.push({ table: "06B", line: r.line, key: raw, issues });
      return;
    }
    if (!existing) {
      counts.new++;
      out.creates.months.push({ month, values });
      return;
    }
    counts.dup++;
    const diffs: FoDiff[] = [];
    const patch: Partial<MonthInputs> = {};
    for (const col of present) {
      const field = MONTH_INPUT_FIELD[col as (typeof SHEET06B_INPUT_COLUMNS)[number]];
      if (existing[field] === values[field]) continue;
      diffs.push({ col, os: formatSheet06("money", existing[field]), file: formatSheet06("money", values[field]) });
      patch[field] = values[field];
    }
    if (diffs.length === 0) return;
    const rowId = diffRowId("06B", month);
    const blocked = lk.lockedMonths.has(month) ? { reason: "periodLocked" as const, value: month } : null;
    out.diffs.push({ id: rowId, table: "06B", key: month, line: r.line, diffs, blocked });
    if (!blocked) out.updates.set(rowId, { table: "06B", plan: { month, patch } });
  });
  out.counts["06B"] = counts;
}

/**
 * Đối chiếu cả file FO với OS. Bảng A được trỏ tới Bank_Txn_ID mới của sheet 05 trong CHÍNH file (lưu cùng lần) — dòng sheet 05 đó phải
 * là dòng Mới hợp lệ. OGS-432: dòng Lỗi bị bỏ qua khi lưu, các dòng Mới hợp lệ vẫn lưu.
 */
export function planFoImport(file: FoFile, lk: FoLookups): FoPlan {
  const out: FoPlan = {
    counts: { "05": { new: 0, dup: 0, error: 0 }, "06A": { new: 0, dup: 0, error: 0 }, "06B": { new: 0, dup: 0, error: 0 } },
    errors: [],
    diffs: [],
    creates: { bank: [], matches: [], months: [] },
    updates: new Map(),
    reserveMatchSeq: Math.max(0, ...file.sheet06A.map((r) => matSeqOf(r.cells.Match_ID ?? "") ?? 0).filter((n) => n < 1_000_000_000)),
  };
  const bankAlias = planBank(file.sheet05, lk, out);
  const newBanks = new Map(out.creates.bank.filter((b) => b.code).map((b) => [codeKey(b.code!), b.date]));
  const newBankAmounts = new Map(out.creates.bank.filter((b) => b.code && b.direction === "OUT").map((b) => [codeKey(b.code!), amountWithFeesOf(b)]));
  planMatches(file.sheet06A, lk, newBanks, bankAlias, out, newBankAmounts);
  planMonths(file.sheet06B, lk, out);
  return out;
}

export const foHasErrors = (plan: Pick<FoPlan, "counts">) => FO_TABLES.some((t) => plan.counts[t].error > 0);

/**
 * Chữ ký kế hoạch (so lúc xem trước ↔ lúc lưu): khoá các dòng Mới + id dòng lệch cập nhật được. Khác nhau → dữ liệu đã đổi, xem lại.
 */
export function foSignature(plan: Pick<FoPlan, "creates" | "updates">): string {
  return JSON.stringify({
    bank: plan.creates.bank.map((b) => b.key),
    matches: plan.creates.matches.map((m) => codeKey(m.code)),
    months: plan.creates.months.map((m) => m.month),
    updates: [...plan.updates.keys()].sort(),
  });
}

/** Số MAT-NNNN (để đẩy bộ đếm MAT lên, tránh cấp trùng mã đã nhập). Không đúng mẫu → null. */
export function matSeqOf(code: string): number | null {
  const m = /^MAT-(\d{1,9})$/i.exec(code.trim());
  return m ? Number(m[1]) : null;
}
