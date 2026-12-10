// Màn "Nhập khách" (Cài đặt CRM, chỉ Admin — OGS-92 DATA-04) — THUẦN (test: customer-import-model.test.ts).
// DÙNG LẠI bộ đọc tab "Customer & Deal Reference" của OGS-91 (sales-reference-model.ts: ghép cột, gom dòng theo Customer_ID, mã CUS,
// "Đối tác PMAX" → PMAX); file này chỉ thêm luật riêng của màn Nhập khách. Mỗi dòng Sheet = 1 dự án; gom theo Customer_ID → 1 khách.
// Chế độ CHỈ KHÁCH: không tạo deal / project. Mỗi khách nguồn có 1 trong 3 hành động:
// - Lỗi (chặn cả lô): mã sai dạng / trống, thiếu tên, các dòng cùng mã khác Tên / Đầu mối / Phụ trách / Nguồn, cùng tên khác mã trong
//   file, Phụ trách không ghép được (hoặc ghép ra hơn 1 người, chưa là thành viên space CRM), Nguồn không có trong danh mục.
// - Bỏ qua: mã hoặc tên đã có trên OS ("trùng mã" / "cùng tên khác mã") — không sửa, không gộp, không xoá hồ sơ cũ.
// - Tạo: mã OS = Customer_ID.
// Khác OGS-91 (màn Khách hàng → "Nhập từ SALES Sheet"): nhận cả .csv, giới hạn 2 MB / 500 dòng, Phụ trách / Nguồn không ghép được thì
// chặn (OGS-91 để trống + cảnh báo), trùng OS thì Bỏ qua (OGS-91 báo Xung đột).
// Lý do / cảnh báo là mã + tham số (Issue) — màn hình và báo cáo dịch theo ngôn ngữ người xem (customer-import-i18n.ts).

import { normalizeCustomerName } from "@/lib/crm/customer-name";
import { LEGACY_PMAX_SOURCE_NAME } from "@/lib/crm/lead-sources";
import { valueKey } from "@/lib/import/import-model";
import { findSheet, parseCsv, readXlsx, type Table } from "@/lib/import/table-reader";
import {
  groupReferenceRows,
  matchReferenceColumns,
  REFERENCE_CODE_RE,
  SOURCE_VALUE_MAP,
  type ReferenceContext,
  type ReferenceField,
  type ReferenceRow,
} from "@/lib/import/sales-reference-model";
import { REFERENCE_SHEET_NAME } from "@/lib/import/sales-reference-view";
import { totalsOf, type Issue, type ReferenceEntry, type ReferenceTotals } from "@/lib/import/customer-import-view";

export {
  groupReferenceRows,
  maxCustomerNumber,
  REFERENCE_CODE_RE,
  type ReferenceContext,
  type ReferenceRow,
} from "@/lib/import/sales-reference-model";

// ---------- File nguồn ----------

/** Giới hạn file (spec mục 4 / 7): 2 MB, 500 dòng dữ liệu. Kiểm ở máy chủ, không chỉ ở trình duyệt. */
export const CUSTOMER_IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const CUSTOMER_IMPORT_MAX_ROWS = 500;

/** Tên khách tối đa (cột crm_customer.name). */
const NAME_MAX = 200;

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

export type ReadResult = { rows: ReferenceRow[]; error: null } | { rows: null; error: Issue };

/** Bảng của tab (dòng tiêu đề có thể không phải dòng 1) → dòng dữ liệu. Thiếu cột / quá số dòng → `error`. */
export function readReferenceTable(table: Table): ReadResult {
  // Dòng tiêu đề: dòng đầu tiên (trong 10 dòng đầu) có đủ cột bắt buộc — Sheet có thể có dòng tiêu đề lớn phía trên.
  let headerIdx = -1;
  let cols = matchReferenceColumns(table[0] ?? []);
  for (let i = 0; i < Math.min(10, table.length); i++) {
    const m = matchReferenceColumns(table[i] ?? []);
    if (m.missing.length === 0) { headerIdx = i; cols = m; break; }
  }
  if (headerIdx < 0) return { rows: null, error: { key: "file.missingColumns", vars: { tab: REFERENCE_SHEET_NAME, columns: cols.missing.map((c) => `“${c}”`).join(", ") } } };
  const rows: ReferenceRow[] = [];
  for (let i = headerIdx + 1; i < table.length; i++) {
    const cells = table[i] ?? [];
    if (cells.every((c) => !clean(c))) continue;
    const get = (f: ReferenceField) => (cols.colOf.has(f) ? clean(cells[cols.colOf.get(f)!]) : "");
    rows.push({ rowNumber: i + 1, code: get("code"), name: get("name"), industry: get("industry"), owner: get("owner"), contact: get("contact"), source: get("source") });
  }
  if (rows.length > CUSTOMER_IMPORT_MAX_ROWS) return { rows: null, error: { key: "file.tooManyRows", vars: { max: CUSTOMER_IMPORT_MAX_ROWS, count: rows.length } } };
  return { rows, error: null };
}

/** Đọc tab "Customer & Deal Reference" của file xlsx (đã đọc ra các tab). */
export function readReferenceSheet(sheets: ReadonlyMap<string, Table>): ReadResult {
  const table = findSheet(sheets, REFERENCE_SHEET_NAME);
  if (!table) {
    const names = [...sheets.keys()].map((n) => `“${n}”`).join(", ");
    return { rows: null, error: { key: "file.missingTab", vars: { tab: REFERENCE_SHEET_NAME, tabs: names || "—" } } };
  }
  return readReferenceTable(table);
}

/**
 * File tải lên → dòng của tab. .xlsx: tìm đúng tab; .csv (Google Sheets tải 1 tab): cả file là tab đó. Kiểm đuôi file, 2 MB, đọc được,
 * tab, cột, 500 dòng. Không ném lỗi — trả Issue để màn hình báo đúng lý do.
 */
export function parseReferenceFile(fileName: string, buf: Uint8Array): ReadResult {
  const lower = fileName.toLowerCase();
  const kind = lower.endsWith(".xlsx") ? "xlsx" : lower.endsWith(".csv") ? "csv" : null;
  if (!kind) return { rows: null, error: { key: "file.type" } };
  if (buf.byteLength > CUSTOMER_IMPORT_MAX_BYTES) return { rows: null, error: { key: "file.tooBig", vars: { max: 2 } } };
  if (buf.byteLength === 0) return { rows: null, error: { key: "file.empty" } };
  try {
    if (kind === "csv") return readReferenceTable(parseCsv(new TextDecoder("utf-8").decode(buf)));
    // .xlsx là file zip ("PK") — SheetJS đọc cả chữ thường như 1 bảng, nên chặn trước để báo "không đọc được" cho đúng.
    if (buf[0] !== 0x50 || buf[1] !== 0x4b) return { rows: null, error: { key: "file.unreadable" } };
    return readReferenceSheet(readXlsx(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength)));
  } catch {
    return { rows: null, error: { key: "file.unreadable" } };
  }
}

// ---------- Ghép danh mục ----------

type User = ReferenceContext["users"][number];

export type OwnerMatch =
  | { kind: "ok"; user: User }
  | { kind: "notFound" }
  | { kind: "ambiguous"; users: User[] }
  | { kind: "notMember"; user: User };

/**
 * Ghép "Phụ trách": username → tên đầy đủ → tên gọi ở cuối họ tên ("Thu Trang" khớp "Nguyễn Thu Trang"). Mỗi bước: đúng 1 người →
 * nhận; hơn 1 người → "ghép ra hơn 1 người" (Lỗi). Người không phải thành viên space CRM → Lỗi (không gán được phụ trách).
 */
export function matchOwner(raw: string, users: readonly User[]): OwnerMatch {
  const k = raw.trim().toLowerCase();
  const pick = (hits: User[]): OwnerMatch | null => {
    if (hits.length === 0) return null;
    if (hits.length > 1) return { kind: "ambiguous", users: hits };
    return hits[0].isMember ? { kind: "ok", user: hits[0] } : { kind: "notMember", user: hits[0] };
  };
  const nameKey = valueKey(raw);
  return (
    pick(users.filter((u) => u.username.toLowerCase() === k)) ??
    pick(users.filter((u) => valueKey(u.name) === nameKey)) ??
    (nameKey ? pick(users.filter((u) => valueKey(u.name).endsWith(` ${nameKey}`))) : null) ??
    { kind: "notFound" }
  );
}

function findByName<T extends { name: string; active: boolean }>(list: readonly T[], name: string): T | undefined {
  const k = valueKey(name);
  const hits = list.filter((x) => valueKey(x.name) === k);
  return hits.find((x) => x.active) ?? hits[0];
}

/** Nguồn trên Sheet → nguồn lead của space ("Đối tác PMAX" → PMAX; space chưa đổi tên theo OGS-90 thì nhận tên cũ). */
export function matchLeadSource(raw: string, sources: ReferenceContext["leadSources"]): ReferenceContext["leadSources"][number] | undefined {
  const mapped = Object.entries(SOURCE_VALUE_MAP).find(([from]) => valueKey(from) === valueKey(raw))?.[1] ?? raw;
  return findByName(sources, mapped) ?? (valueKey(mapped) === valueKey("PMAX") ? findByName(sources, LEGACY_PMAX_SOURCE_NAME) : undefined);
}

// ---------- Phân loại ----------

export interface NewCustomerData {
  code: string;
  name: string;
  industryId: string | null;
  ownerId: string | null;
  leadSourceId: string | null;
  /** Đầu mối chính (chỉ tên) — nhập đúng như file. */
  contactName: string | null;
}

export interface PlannedEntry extends ReferenceEntry {
  /** Chỉ khi action = CREATE. */
  data: NewCustomerData | null;
}

export interface ReferencePlan {
  entries: PlannedEntry[];
  totals: ReferenceTotals;
}

const osLabel = (c: { code: string | null; name: string }) => `${c.code ?? "—"} – ${c.name}`;

/** Giá trị khác nhau (so bỏ dấu / hoa thường / khoảng trắng) của 1 cột trong nhóm, bỏ ô trống — mỗi giá trị kèm dòng đầu. */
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

/** "3 “A”, 5 “B”" — màn hình ghép thêm chữ "dòng" / "rows". */
const rowsText = (items: readonly { rowNumber: number; value: string }[]) => items.map((i) => `${i.rowNumber} “${i.value}”`).join(", ");

/** Các cột mà các dòng cùng mã phải giống nhau (spec mục 9) → mã lý do. */
const CONFLICT_FIELDS = [
  ["contact", "conflict.contact"],
  ["owner", "conflict.owner"],
  ["source", "conflict.source"],
] as const;

/**
 * Phân loại từng khách nguồn. `ctx` đọc từ OS (bước xem trước: chỉ đọc; bước xác nhận: đọc lại trong transaction, có khoá).
 * Cùng đầu vào → cùng kết quả (để so "kết quả đã thay đổi" giữa xem trước và lúc bấm Nhập).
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

  const entries = groups.map((g): PlannedEntry => {
    const names = distinctValues(g.rows, "name", normalizeCustomerName);
    const name = names[0]?.value ?? "";
    const pick = (f: "industry" | "owner" | "contact" | "source") => distinctValues(g.rows, f)[0]?.value ?? "";
    const ownerRaw = pick("owner");
    const sourceRaw = pick("source");
    const contact = pick("contact").slice(0, 200);
    const entry: PlannedEntry = {
      sourceCode: g.code,
      osCode: null,
      name,
      rowNumbers: g.rows.map((r) => r.rowNumber),
      action: "ERROR",
      reasons: [],
      warnings: [],
      duplicate: null,
      owner: { raw: ownerRaw, matched: null },
      leadSource: { raw: sourceRaw, matched: null },
      contact: contact || null,
      data: null,
    };
    const reasons = entry.reasons;

    // 1. Lỗi trong file (chặn cả lô).
    if (!REFERENCE_CODE_RE.test(g.code)) reasons.push(g.code ? { key: "code.invalid", vars: { code: g.code } } : { key: "code.empty" });
    if (!name) reasons.push({ key: "name.empty" });
    else if (names.some((n) => n.value.length > NAME_MAX)) reasons.push({ key: "name.tooLong", vars: { max: NAME_MAX } });
    if (names.length > 1) reasons.push({ key: "conflict.name", vars: { rows: rowsText(names) } });
    for (const [field, key] of CONFLICT_FIELDS) {
      const vals = distinctValues(g.rows, field);
      if (vals.length > 1) reasons.push({ key, vars: { rows: rowsText(vals) } });
    }
    if (g.code) {
      const others = new Set<string>();
      for (const n of names) for (const c of codesByName.get(normalizeCustomerName(n.value)) ?? []) if (c !== g.code) others.add(c);
      if (others.size) reasons.push({ key: "name.sameInFile", vars: { codes: [...others].map((c) => `${c} (${firstRowOf.get(c)})`).join(", ") } });
    }
    if (reasons.length) return entry;

    // 2. Trùng hồ sơ đã có trên OS → Bỏ qua (không sửa / gộp / xoá hồ sơ cũ).
    const osSame = osByCode.get(g.code);
    if (osSame) {
      return { ...entry, action: "SKIP", osCode: osSame.code, duplicate: osLabel(osSame), reasons: [{ key: "skip.code", vars: { os: osLabel(osSame) } }] };
    }
    const sameName = (osByName.get(normalizeCustomerName(name)) ?? []).filter((c) => c.code !== g.code);
    if (sameName.length) {
      const os = sameName.map(osLabel).join("; ");
      return { ...entry, action: "SKIP", duplicate: os, reasons: [{ key: "skip.name", vars: { os } }] };
    }

    // 3. Ghép danh mục: Phụ trách / Nguồn không ghép được → Lỗi (không nhập với ô trống — spec mục 12).
    let ownerId: string | null = null;
    if (ownerRaw) {
      const m = matchOwner(ownerRaw, ctx.users);
      if (m.kind === "ok") { ownerId = m.user.id; entry.owner = { raw: ownerRaw, matched: m.user.name }; }
      else if (m.kind === "notFound") reasons.push({ key: "owner.notFound", vars: { owner: ownerRaw } });
      else if (m.kind === "ambiguous") reasons.push({ key: "owner.ambiguous", vars: { owner: ownerRaw, users: m.users.map((u) => `${u.name} (${u.username})`).join(", ") } });
      else reasons.push({ key: "owner.notMember", vars: { owner: ownerRaw, user: `${m.user.name} (${m.user.username})` } });
    }
    let leadSourceId: string | null = null;
    if (sourceRaw) {
      const s = matchLeadSource(sourceRaw, ctx.leadSources);
      if (s) { leadSourceId = s.id; entry.leadSource = { raw: sourceRaw, matched: s.name }; }
      else reasons.push({ key: "source.notFound", vars: { source: sourceRaw } });
    }
    if (reasons.length) return entry;

    // Ngành: không thuộc luật chặn của spec — khớp danh mục thì gán, không khớp / các dòng khác nhau thì cảnh báo.
    const industries = distinctValues(g.rows, "industry");
    const industryRaw = industries[0]?.value ?? "";
    if (industries.length > 1) entry.warnings.push({ key: "warn.industryDiffers", vars: { rows: rowsText(industries), value: industryRaw } });
    const industry = industryRaw ? findByName(ctx.industries, industryRaw) : undefined;
    if (industryRaw && !industry) entry.warnings.push({ key: "warn.industryNotFound", vars: { industry: industryRaw } });

    return {
      ...entry,
      action: "CREATE",
      osCode: g.code,
      data: { code: g.code, name, industryId: industry?.id ?? null, ownerId, leadSourceId, contactName: contact || null },
    };
  });

  return { entries, totals: totalsOf(rows.length, entries) };
}

/** Bỏ dữ liệu ghi (id danh mục) — phần gửi cho trình duyệt / lưu vào lô. */
export function entryView(e: PlannedEntry | ReferenceEntry): ReferenceEntry {
  return {
    sourceCode: e.sourceCode, osCode: e.osCode, name: e.name, rowNumbers: e.rowNumbers, action: e.action, reasons: e.reasons,
    warnings: e.warnings, duplicate: e.duplicate, owner: e.owner, leadSource: e.leadSource, contact: e.contact,
  };
}

/** Chuỗi đại diện kết quả xem trước (băm ra mã so sánh) — cùng file + cùng dữ liệu OS → cùng chuỗi. */
export function planSignature(plan: ReferencePlan): string {
  return JSON.stringify({ totals: plan.totals, entries: plan.entries.map(entryView) });
}

