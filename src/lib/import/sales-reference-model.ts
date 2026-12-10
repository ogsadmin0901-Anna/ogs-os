// Nhập khách CRM từ SALES Sheet, tab "Customer & Deal Reference" (OGS-91 DATA-03) — THUẦN (test: sales-reference-model.test.ts).
// Mỗi dòng Sheet = 1 dự án; gom theo Customer_ID → 1 khách. Customer_ID thành Mã KH chính thức (không ghi vào "Mã cũ").
// Mỗi khách nguồn có 1 trong 3 kết quả: Tạo mới · Đã có, bỏ qua (OS có khách cùng mã + cùng tên) · Xung đột (không nhập,
// không sửa hồ sơ OS). Giá trị không khớp danh mục (Phụ trách / Ngành / Nguồn) → vẫn nhập, để trống ô đó, ghi cảnh báo.

import { normalizeCustomerName } from "@/lib/crm/customer-name";
import { LEGACY_PMAX_SOURCE_NAME } from "@/lib/crm/lead-sources";
import { valueKey } from "@/lib/import/import-model";
import { findMember } from "@/lib/import/sales";
import { findSheet, type Table } from "@/lib/import/table-reader";
import {
  REFERENCE_SHEET_NAME,
  totalsOf,
  type ReferenceEntry,
  type ReferenceTotals,
} from "@/lib/import/sales-reference-view";

// ---------- File nguồn ----------

export type ReferenceField = "code" | "name" | "industry" | "owner" | "contact" | "source";

/** Cột đọc (các cột dự án bị bỏ qua). Cột hai thứ tiếng "Việt / Anh" khớp cả tên đầy đủ lẫn từng nửa. */
export const REFERENCE_COLUMNS: readonly { field: ReferenceField; header: string; required?: boolean }[] = [
  { field: "code", header: "Customer_ID", required: true },
  { field: "name", header: "Tên khách hàng", required: true },
  { field: "industry", header: "Ngành / Industry" },
  { field: "owner", header: "Phụ trách / Account Owner" },
  { field: "contact", header: "Đầu mối KH / Client contact" },
  { field: "source", header: "Nguồn deal / Deal Source" },
];

/** Số dòng dữ liệu tối đa mỗi file. */
export const REFERENCE_MAX_ROWS = 5000;

/** Customer_ID hợp lệ: CUS + số (tối đa 9 chữ số — bộ đếm là số nguyên 32 bit). */
export const REFERENCE_CODE_RE = /^CUS\d{1,9}$/;

/** Tên khách tối đa (cột crm_customer.name). */
const NAME_MAX = 200;

/** Khoá so tên cột: bỏ dấu, thường, "_" / "-" = khoảng trắng, gộp khoảng trắng, bỏ khoảng trắng quanh "/". */
export function headerKey(raw: string): string {
  return valueKey(raw.replace(/[_-]+/g, " ")).replace(/\s+/g, " ").trim();
}

/** Tên cột đầy đủ + từng nửa (cột "Ngành / Industry" → "nganh/industry", "nganh", "industry"). */
function headerVariants(raw: string): { full: string; parts: string[] } {
  const full = headerKey(raw);
  const parts = full.includes("/") ? full.split("/").map((p) => p.trim()).filter(Boolean) : [];
  return { full, parts };
}

/** Dòng tiêu đề → vị trí từng cột (khớp tên đầy đủ trước, rồi tới từng nửa); thiếu cột bắt buộc → `missing`. */
export function matchReferenceColumns(header: readonly string[]): { colOf: Map<ReferenceField, number>; missing: string[] } {
  const cells = header.map((h) => headerVariants(String(h ?? "")));
  const colOf = new Map<ReferenceField, number>();
  const missing: string[] = [];
  const used = new Set<number>();
  for (const col of REFERENCE_COLUMNS) {
    const spec = headerVariants(col.header);
    const names = new Set([spec.full, ...spec.parts]);
    let idx = cells.findIndex((c, i) => !used.has(i) && c.full !== "" && names.has(c.full));
    if (idx < 0) idx = cells.findIndex((c, i) => !used.has(i) && c.parts.some((p) => names.has(p)));
    if (idx >= 0) { colOf.set(col.field, idx); used.add(idx); }
    else if (col.required) missing.push(col.header);
  }
  return { colOf, missing };
}

export interface ReferenceRow {
  /** Số dòng trên Sheet (dòng 1 = dòng đầu của tab). */
  rowNumber: number;
  code: string;
  name: string;
  industry: string;
  owner: string;
  contact: string;
  source: string;
}

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

/** Đọc tab "Customer & Deal Reference" của file. Lỗi file (thiếu tab / thiếu cột / quá nhiều dòng) → `error`. */
export function readReferenceSheet(sheets: ReadonlyMap<string, Table>): { rows: ReferenceRow[]; error: null } | { rows: null; error: string } {
  const table = findSheet(sheets, REFERENCE_SHEET_NAME);
  if (!table) {
    const names = [...sheets.keys()].map((n) => `“${n}”`).join(", ");
    return { rows: null, error: `Không thấy tab “${REFERENCE_SHEET_NAME}” trong file${names ? ` (file có các tab: ${names})` : ""}` };
  }
  // Dòng tiêu đề: dòng đầu tiên (trong 10 dòng đầu) có đủ cột bắt buộc — Sheet có thể có dòng tiêu đề lớn phía trên.
  let headerIdx = -1;
  let cols = matchReferenceColumns(table[0] ?? []);
  for (let i = 0; i < Math.min(10, table.length); i++) {
    const m = matchReferenceColumns(table[i] ?? []);
    if (m.missing.length === 0) { headerIdx = i; cols = m; break; }
  }
  if (headerIdx < 0) {
    return { rows: null, error: `Tab “${REFERENCE_SHEET_NAME}” thiếu cột bắt buộc: ${cols.missing.map((c) => `“${c}”`).join(", ")}` };
  }
  const rows: ReferenceRow[] = [];
  for (let i = headerIdx + 1; i < table.length; i++) {
    const cells = table[i] ?? [];
    if (cells.every((c) => !clean(c))) continue;
    const get = (f: ReferenceField) => (cols.colOf.has(f) ? clean(cells[cols.colOf.get(f)!]) : "");
    rows.push({ rowNumber: i + 1, code: get("code"), name: get("name"), industry: get("industry"), owner: get("owner"), contact: get("contact"), source: get("source") });
  }
  if (rows.length > REFERENCE_MAX_ROWS) return { rows: null, error: `Tab “${REFERENCE_SHEET_NAME}” có ${rows.length} dòng — tối đa ${REFERENCE_MAX_ROWS} dòng mỗi lần` };
  return { rows, error: null };
}

// ---------- Gom theo Customer_ID ----------

export interface ReferenceGroup {
  /** Customer_ID như trên Sheet ("" = dòng trống mã). */
  code: string;
  rows: ReferenceRow[];
}

/** Gom dòng theo Customer_ID (giữ thứ tự xuất hiện). Dòng trống mã → mỗi dòng 1 nhóm riêng. */
export function groupReferenceRows(rows: readonly ReferenceRow[]): ReferenceGroup[] {
  const groups: ReferenceGroup[] = [];
  const byCode = new Map<string, ReferenceGroup>();
  for (const r of rows) {
    if (!r.code) { groups.push({ code: "", rows: [r] }); continue; }
    let g = byCode.get(r.code);
    if (!g) { g = { code: r.code, rows: [] }; byCode.set(r.code, g); groups.push(g); }
    g.rows.push(r);
  }
  return groups;
}

// ---------- Phân loại ----------

export interface ReferenceContext {
  /** Mọi khách của space CRM (nhập ở lô nào hay tạo tay đều tính). */
  customers: { id: string; code: string | null; name: string }[];
  /** Người dùng OS (người thật, chưa khoá); isMember = thành viên space CRM. */
  users: { id: string; username: string; name: string; isMember: boolean }[];
  industries: { id: string; name: string; active: boolean }[];
  leadSources: { id: string; name: string; active: boolean }[];
}

/** Nguồn được thêm vào danh mục Nguồn lead của space lúc xác nhận nếu chưa có (spec mục 6). */
export const AUTO_LEAD_SOURCES = ["Giới thiệu", "Chủ động tiếp cận"] as const;

/** Nguồn mặc định (AUTO_LEAD_SOURCES) chưa có trong danh mục của space (so tên bỏ dấu / hoa thường). */
export function missingAutoSources(leadSources: ReferenceContext["leadSources"]): string[] {
  return AUTO_LEAD_SOURCES.filter((s) => !leadSources.some((x) => valueKey(x.name) === valueKey(s)));
}

/** Giá trị Nguồn trên Sheet → tên nguồn OS (khác tên). */
export const SOURCE_VALUE_MAP: Readonly<Record<string, string>> = { "Đối tác PMAX": "PMAX" };

export interface NewCustomerData {
  code: string;
  name: string;
  industryId: string | null;
  ownerId: string | null;
  leadSourceId: string | null;
  /** Nguồn chưa có trong danh mục, sẽ thêm lúc xác nhận (chỉ ở bước xem trước). */
  leadSourceToAdd: string | null;
  contactName: string | null;
}

export interface PlannedEntry extends ReferenceEntry {
  /** Chỉ khi status = NEW. */
  data: NewCustomerData | null;
}

export interface ReferencePlan {
  entries: PlannedEntry[];
  totals: ReferenceTotals;
  /** Nguồn mặc định chưa có trong danh mục — thêm lúc xác nhận. */
  sourcesToAdd: string[];
}

const quoteRows = (items: readonly { rowNumber: number; value: string }[]) => items.map((i) => `dòng ${i.rowNumber} “${i.value}”`).join(", ");
const osLabel = (c: { code: string | null; name: string }) => `${c.code ?? "(chưa có mã)"} – ${c.name}`;

/** Giá trị khác nhau (so không phân biệt hoa thường / khoảng trắng / dấu) của 1 cột trong nhóm, bỏ ô trống — mỗi giá trị kèm dòng đầu. */
function distinctValues(rows: readonly ReferenceRow[], field: Exclude<ReferenceField, "code">, keyOf: (v: string) => string = valueKey) {
  const seen = new Map<string, { rowNumber: number; value: string }>();
  for (const r of rows) {
    const v = r[field];
    if (!v) continue;
    const k = keyOf(v);
    if (!seen.has(k)) seen.set(k, { rowNumber: r.rowNumber, value: v });
  }
  return [...seen.values()];
}

const FIELD_LABEL: Record<"industry" | "owner" | "contact", string> = { industry: "Ngành", owner: "Phụ trách", contact: "Đầu mối KH" };

function findByName<T extends { name: string; active: boolean }>(list: readonly T[], name: string): T | undefined {
  const k = valueKey(name);
  const hits = list.filter((x) => valueKey(x.name) === k);
  return hits.find((x) => x.active) ?? hits[0];
}

/**
 * Phân loại từng khách nguồn. `ctx` đọc từ OS (bước xem trước: chỉ đọc; bước xác nhận: đọc lại trong transaction, sau khi đã
 * thêm nguồn mặc định còn thiếu).
 */
export function planReference(rows: readonly ReferenceRow[], ctx: ReferenceContext): ReferencePlan {
  const groups = groupReferenceRows(rows);
  const osByCode = new Map<string, ReferenceContext["customers"][number]>();
  for (const c of ctx.customers) if (c.code && !osByCode.has(c.code)) osByCode.set(c.code, c);
  const osByName = new Map<string, ReferenceContext["customers"]>();
  for (const c of ctx.customers) {
    const k = normalizeCustomerName(c.name);
    if (k) osByName.set(k, [...(osByName.get(k) ?? []), c]);
  }

  // Cùng tên khác mã trong file: tên chuẩn hoá → các mã (khác rỗng) dùng tên đó.
  const codesByName = new Map<string, Set<string>>();
  for (const g of groups) {
    if (!g.code) continue;
    for (const r of g.rows) {
      const k = normalizeCustomerName(r.name);
      if (!k) continue;
      const set = codesByName.get(k) ?? new Set<string>();
      set.add(g.code);
      codesByName.set(k, set);
    }
  }
  const firstRowOf = new Map(groups.map((g) => [g.code, g.rows[0].rowNumber]));

  const sourcesToAdd = new Set<string>();
  const entries = groups.map((g): PlannedEntry => {
    const names = distinctValues(g.rows, "name", normalizeCustomerName);
    const name = names[0]?.value ?? "";
    const entry: PlannedEntry = {
      sourceCode: g.code,
      osCode: null,
      name,
      rowNumbers: g.rows.map((r) => r.rowNumber),
      status: "CONFLICT",
      reasons: [],
      warnings: [],
      data: null,
    };
    const reasons = entry.reasons;

    // Mã
    if (!REFERENCE_CODE_RE.test(g.code)) reasons.push(`Mã không hợp lệ (${g.code ? `“${g.code}”` : "trống"}) — cần dạng CUS + số, vd CUS001`);
    // Tên
    if (!name) reasons.push("Thiếu tên khách");
    else if (names.some((n) => n.value.length > NAME_MAX)) reasons.push(`Tên khách dài quá ${NAME_MAX} ký tự`);
    // Trong file: cùng mã khác tên; cùng mã nhưng các dòng lệch Ngành / Phụ trách / Đầu mối.
    if (names.length > 1) reasons.push(`Cùng mã nhưng khác tên trong file: ${quoteRows(names)}`);
    for (const f of ["industry", "owner", "contact"] as const) {
      const vals = distinctValues(g.rows, f);
      if (vals.length > 1) reasons.push(`Các dòng cùng mã lệch ${FIELD_LABEL[f]}: ${quoteRows(vals)}`);
    }
    // Trong file: cùng tên khác mã.
    if (g.code) {
      const others = new Set<string>();
      for (const n of names) for (const c of codesByName.get(normalizeCustomerName(n.value)) ?? []) if (c !== g.code) others.add(c);
      if (others.size) reasons.push(`Cùng tên với mã khác trong file: ${[...others].map((c) => `${c} (dòng ${firstRowOf.get(c)})`).join(", ")}`);
    }

    // So với OS
    const nameKey = normalizeCustomerName(name);
    const osSame = g.code ? osByCode.get(g.code) : undefined;
    let already = false;
    if (osSame) {
      const osKey = normalizeCustomerName(osSame.name);
      if (names.length === 1 && osKey === nameKey) already = true;
      else if (!names.some((n) => normalizeCustomerName(n.value) === osKey)) reasons.push(`Mã ${g.code} đã có trên OS với tên khác: ${osLabel(osSame)}`);
    } else if (nameKey) {
      const sameName = (osByName.get(nameKey) ?? []).filter((c) => c.code !== g.code);
      if (sameName.length) reasons.push(`Tên đã có trên OS với mã khác: ${sameName.map(osLabel).join("; ")}`);
    }

    if (reasons.length) return entry;
    if (already) return { ...entry, status: "ALREADY", osCode: osSame!.code, reasons: [`Đã có trên OS: ${osLabel(osSame!)}`] };

    // Tạo mới: ghép danh mục — không khớp → để trống + cảnh báo.
    const warnings = entry.warnings;
    const pick = (f: "industry" | "owner" | "contact" | "source") => distinctValues(g.rows, f)[0]?.value ?? "";

    const industryRaw = pick("industry");
    const industry = industryRaw ? findByName(ctx.industries, industryRaw) : undefined;
    if (industryRaw && !industry) warnings.push(`Ngành “${industryRaw}” không có trong danh mục Ngành — để trống`);

    const ownerRaw = pick("owner");
    let ownerId: string | null = null;
    if (ownerRaw) {
      const uid = findMember(ownerRaw, ctx.users.map((u) => ({ ...u, email: null })));
      const user = uid ? ctx.users.find((u) => u.id === uid) : undefined;
      if (!user) warnings.push(`Phụ trách “${ownerRaw}” không khớp người dùng OS nào — để trống`);
      else if (!user.isMember) warnings.push(`Phụ trách “${ownerRaw}” (${user.username}) chưa là thành viên space CRM — để trống`);
      else ownerId = user.id;
    }

    const sources = distinctValues(g.rows, "source");
    const sourceRaw = sources[0]?.value ?? "";
    if (sources.length > 1) warnings.push(`Các dòng ghi Nguồn khác nhau (${sources.map((s) => `“${s.value}”`).join(", ")}) — lấy nguồn dòng đầu`);
    let leadSourceId: string | null = null;
    let leadSourceToAdd: string | null = null;
    if (sourceRaw) {
      const mapped = Object.entries(SOURCE_VALUE_MAP).find(([from]) => valueKey(from) === valueKey(sourceRaw))?.[1] ?? sourceRaw;
      const auto = AUTO_LEAD_SOURCES.find((s) => valueKey(s) === valueKey(mapped));
      // "PMAX" chưa đổi tên (space chưa chạy OGS-90) → nhận tên cũ "Đối tác PMAX".
      const found = findByName(ctx.leadSources, mapped) ?? (mapped === "PMAX" ? findByName(ctx.leadSources, LEGACY_PMAX_SOURCE_NAME) : undefined);
      if (found) leadSourceId = found.id;
      else if (auto) { leadSourceToAdd = auto; sourcesToAdd.add(auto); }
      else warnings.push(`Nguồn “${sourceRaw}” không có trong danh mục Nguồn lead — để trống`);
    }

    const contactName = pick("contact").slice(0, 200) || null;
    return {
      ...entry,
      status: "NEW",
      osCode: g.code,
      data: { code: g.code, name, industryId: industry?.id ?? null, ownerId, leadSourceId, leadSourceToAdd, contactName },
    };
  });

  return { entries, totals: totalsOf(rows.length, entries), sourcesToAdd: AUTO_LEAD_SOURCES.filter((s) => sourcesToAdd.has(s)) };
}

/** Bỏ dữ liệu ghi (id danh mục) — phần gửi cho trình duyệt / lưu vào lô. */
export function entryView(e: PlannedEntry | ReferenceEntry): ReferenceEntry {
  return { sourceCode: e.sourceCode, osCode: e.osCode, name: e.name, rowNumbers: e.rowNumbers, status: e.status, reasons: e.reasons, warnings: e.warnings };
}

/** Số lớn nhất trong các mã CUS đã nhập (0 = không có). */
export function maxCustomerNumber(codes: readonly string[]): number {
  let max = 0;
  for (const c of codes) if (REFERENCE_CODE_RE.test(c)) max = Math.max(max, Number(c.slice(3)));
  return max;
}
