// Luật chung của công cụ import một lần (OGS-70) — THUẦN (test: import-model.test.ts): ghép cột theo tên, đổi giá trị cũ,
// mã lô, chặn chạy trên DB thật, số liệu đối soát.

import { normalizeHeader } from "@/lib/crm/customer-excel";
import { dbNameOf, describeDb, PROD_DB_NAME } from "../../../prisma/db-guard";
import { IMPORT_SOURCES, type SheetSpec } from "@/lib/import/mapping";
import type { MoneyMonth, ReportRow, RowIssue, RowOutcome, SheetStats, SourceKey } from "@/lib/import/types";

// ---------- Chặn chạy nhầm DB thật ----------

export const CONFIRM_FAKE_DB_FLAG = "--confirm-fake-db";

/**
 * Lý do TỪ CHỐI chạy lệnh import / hoàn tác (null = được chạy). Spec mục 9: thiếu cờ --confirm-fake-db hoặc
 * NODE_ENV=production → từ chối. Thêm: DATABASE_URL trống hoặc trỏ DB production "ogs_os" (prisma/db-guard.ts) → từ chối.
 */
export function importRefusal(args: readonly string[], env: Readonly<Record<string, string | undefined>>): string | null {
  if (!args.includes(CONFIRM_FAKE_DB_FLAG)) {
    return `thiếu cờ ${CONFIRM_FAKE_DB_FLAG} — lệnh này chỉ chạy trên DB dữ liệu giả, thêm cờ để xác nhận`;
  }
  if ((env.NODE_ENV ?? "").trim().toLowerCase() === "production") return "NODE_ENV=production — không chạy trên môi trường thật";
  const url = env.DATABASE_URL;
  if (!url) return "DATABASE_URL trống";
  if (dbNameOf(url) === PROD_DB_NAME) return `DATABASE_URL trỏ DB production (${describeDb(url)}) — không chạy`;
  return null;
}

// ---------- Đọc tham số lệnh ----------

/** "--dir x --sources sales,hr --flag" → { dir: "x", sources: "sales,hr", flag: "true" }. */
export function parseArgs(args: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith("--")) continue;
    const eq = a.indexOf("=");
    if (eq > 0) { out[a.slice(2, eq)] = a.slice(eq + 1); continue; }
    const next = args[i + 1];
    if (next !== undefined && !next.startsWith("--")) { out[a.slice(2)] = next; i++; }
    else out[a.slice(2)] = "true";
  }
  return out;
}

/** "sales,hr" → ["SALES", "HR"] theo thứ tự chạy; nguồn lạ → lỗi. */
export function parseSources(raw: string | undefined): { sources: SourceKey[]; error: string | null } {
  const known = Object.keys(IMPORT_SOURCES) as SourceKey[];
  const wanted = (raw ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
  if (wanted.length === 0) return { sources: [], error: `thiếu --sources (vd --sources ${known.map((k) => k.toLowerCase()).join(",")})` };
  const bad = wanted.filter((w) => !known.includes(w as SourceKey));
  if (bad.length) return { sources: [], error: `nguồn không có: ${bad.join(", ")} — chọn trong ${known.map((k) => k.toLowerCase()).join(", ")}` };
  return { sources: known.filter((k) => wanted.includes(k)), error: null };
}

// ---------- Mã lô ----------

/** Ngày VN "20261209" của một thời điểm. */
export function vnYmdCompact(at: Date): string {
  return new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(0, 10).replace(/-/g, "");
}

export const batchCodePrefix = (at: Date) => `IMP-${vnYmdCompact(at)}-`;

/** Mã lô thứ `seq` trong ngày: IMP-20261209-001. */
export function formatBatchCode(at: Date, seq: number): string {
  return `${batchCodePrefix(at)}${String(seq).padStart(3, "0")}`;
}

/** Số thứ tự kế tiếp từ các mã lô đã có cùng ngày (lấy số lớn nhất + 1). */
export function nextBatchSeq(existing: readonly string[], at: Date): number {
  const prefix = batchCodePrefix(at);
  let max = 0;
  for (const c of existing) {
    if (!c.startsWith(prefix)) continue;
    const n = Number(c.slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return max + 1;
}

// ---------- Ghép cột theo tên ----------

/** Khoá so giá trị / tên cột: bỏ dấu, thường, gộp khoảng trắng, bỏ khoảng trắng quanh "/" ("Pending /Cancel" = "pending/cancel"). */
export function valueKey(raw: string): string {
  return normalizeHeader(raw).replace(/\s*\/\s*/g, "/");
}

/** Tra bảng đổi giá trị cũ (khoá so bằng valueKey). Không có → undefined. */
export function lookupValue<T>(map: Readonly<Record<string, T>>, raw: string): T | undefined {
  const k = valueKey(raw);
  if (!k) return undefined;
  for (const [from, to] of Object.entries(map)) if (valueKey(from) === k) return to;
  return undefined;
}

export interface SheetColumns<F extends string> {
  colOf: Map<F, number>;
  /** Tên cột bắt buộc không thấy trên Sheet. */
  missing: string[];
}

/** Dòng tiêu đề → vị trí từng trường; cột bắt buộc thiếu → `missing`. Cột trùng tên: lấy cột đầu. */
export function matchColumns<F extends string>(spec: SheetSpec<F>, header: readonly string[]): SheetColumns<F> {
  const keys = header.map((h) => valueKey(String(h ?? "")));
  const colOf = new Map<F, number>();
  const missing: string[] = [];
  for (const col of spec.columns) {
    const names = [col.header, ...(col.aliases ?? [])].map(valueKey);
    const idx = keys.findIndex((k) => k !== "" && names.includes(k));
    if (idx >= 0) colOf.set(col.field, idx);
    else if (col.required) missing.push(col.header);
  }
  return { colOf, missing };
}

export interface SheetRow<F extends string> {
  /** Số dòng trên Sheet (tiêu đề = 1). */
  rowNumber: number;
  /** Ô đã cắt khoảng trắng đầu / cuối, gộp khoảng trắng. Cột không có → "". */
  get: (field: F) => string;
}

/** Đầu vào bộ nhập 1 nguồn: lô đang chạy + các sheet đã đọc (tên sheet theo mapping.ts → dòng dữ liệu). */
export interface SourceRunInput {
  batchId: string;
  batchCode: string;
  tables: ReadonlyMap<string, SheetRow<string>[]>;
}

const cleanCell = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

/** Bảng (dòng 1 = tiêu đề) → các dòng dữ liệu, bỏ dòng trống hẳn (không tính vào "số dòng đọc"). */
export function sheetRows<F extends string>(table: readonly (readonly string[])[], cols: SheetColumns<F>): SheetRow<F>[] {
  const rows: SheetRow<F>[] = [];
  for (let i = 1; i < table.length; i++) {
    const cells = table[i] ?? [];
    if (cells.every((c) => !cleanCell(c))) continue;
    rows.push({ rowNumber: i + 1, get: (f) => (cols.colOf.has(f) ? cleanCell(cells[cols.colOf.get(f)!]) : "") });
  }
  return rows;
}

// ---------- Trùng mã / tên trong file ----------

/** Khoá → các số dòng có khoá đó, chỉ giữ khoá xuất hiện ≥ 2 lần. */
export function duplicatesIn<T>(items: readonly T[], keyOf: (x: T) => string, rowOf: (x: T) => number): Map<string, number[]> {
  const all = new Map<string, number[]>();
  for (const x of items) {
    const k = keyOf(x);
    if (!k) continue;
    const list = all.get(k);
    if (list) list.push(rowOf(x));
    else all.set(k, [rowOf(x)]);
  }
  for (const [k, list] of all) if (list.length < 2) all.delete(k);
  return all;
}

/** "dòng 3, 7" — trừ dòng đang xét. */
export function otherRows(rows: readonly number[], self: number): string {
  return rows.filter((r) => r !== self).map((r) => `dòng ${r}`).join(", ");
}

// ---------- Kết quả dòng → số liệu đối soát ----------

export interface PlannedRow<D> {
  rowNumber: number;
  code: string | null;
  name: string | null;
  outcome: Exclude<RowOutcome, "IMPORTED"> | "IMPORT";
  issues: RowIssue[];
  /** Dữ liệu sẽ ghi (chỉ khi outcome = IMPORT). */
  data: D | null;
}

/** Số liệu 1 sheet sau khi ghi: dòng IMPORT đều đã ghi (cả nguồn chung 1 transaction). */
export function sheetStats(source: SourceKey, sheet: string, rows: readonly PlannedRow<unknown>[]): SheetStats {
  const s: SheetStats = { source, sheet, read: rows.length, imported: 0, already: 0, rejected: 0, pending: 0 };
  for (const r of rows) {
    if (r.outcome === "IMPORT") s.imported++;
    else if (r.outcome === "ALREADY") s.already++;
    else if (r.outcome === "REJECTED") s.rejected++;
    else s.pending++;
  }
  return s;
}

/** Dòng không nhập / chờ duyệt → dòng báo cáo. */
export function reportRows(source: SourceKey, sheet: string, rows: readonly PlannedRow<unknown>[]): ReportRow[] {
  return rows
    .filter((r) => r.outcome === "REJECTED" || r.outcome === "PENDING")
    .map((r) => ({ source, sheet, rowNumber: r.rowNumber, code: r.code, name: r.name, outcome: r.outcome as "REJECTED" | "PENDING", issues: r.issues }));
}

export const UNKNOWN_MONTH = "(không rõ tháng)";

/** Tháng "YYYY-MM" của ngày "YYYY-MM-DD"; null → UNKNOWN_MONTH. */
export const monthOf = (ymd: string | null | undefined) => (ymd && /^\d{4}-\d{2}/.test(ymd) ? ymd.slice(0, 7) : UNKNOWN_MONTH);

/** Làm tròn tới đồng (tránh trôi số lẻ khi cộng). */
const money = (n: number) => Math.round(n);

/**
 * Tổng tiền theo tháng: `sheetRows` = mọi dòng đọc được số tiền (giá trị + tháng + kết quả dòng); `importedRows` = ĐỌC LẠI từ OS
 * (deal lô vừa tạo). diff = Sheet − đã nhập − đã có từ lô trước − bị loại − chờ duyệt (= 0 là khớp).
 */
export function moneyByMonth(
  sheetRowsIn: readonly { month: string; value: number; outcome: PlannedRow<unknown>["outcome"] }[],
  importedRows: readonly { month: string; value: number }[],
): MoneyMonth[] {
  const by = new Map<string, MoneyMonth>();
  const get = (month: string) => {
    let m = by.get(month);
    if (!m) { m = { month, sheet: 0, imported: 0, already: 0, rejected: 0, pending: 0, diff: 0 }; by.set(month, m); }
    return m;
  };
  for (const r of sheetRowsIn) {
    const m = get(r.month);
    m.sheet = money(m.sheet + r.value);
    if (r.outcome === "ALREADY") m.already = money(m.already + r.value);
    else if (r.outcome === "REJECTED") m.rejected = money(m.rejected + r.value);
    else if (r.outcome === "PENDING") m.pending = money(m.pending + r.value);
  }
  for (const r of importedRows) {
    const m = get(r.month);
    m.imported = money(m.imported + r.value);
  }
  for (const m of by.values()) m.diff = money(m.sheet - m.imported - m.already - m.rejected - m.pending);
  return [...by.values()].sort((a, b) => (a.month === UNKNOWN_MONTH ? 1 : b.month === UNKNOWN_MONTH ? -1 : a.month.localeCompare(b.month)));
}
