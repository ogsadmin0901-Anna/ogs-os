// Import deal từ file Sale Funnel (export Jira CRM — mỗi dòng 1 Epic = 1 deal) hoặc file mẫu của QMS. THUẦN (server +
// client + test). Client đọc .xlsx thành bảng chuỗi; server kiểm lại, ghép giá trị (Trạng thái → stage, Lead Product →
// Product line, Nguồn → nguồn lead, Người thực hiện → thành viên) rồi mới ghi.

import { normalizeHeader, normalizePhone, parseDateCell } from "@/lib/crm/customer-excel";
import { parseContactTypeCell, type ContactType } from "@/lib/crm/customer-profile";

export const DEAL_IMPORT_MAX_ROWS = 5000;

export type DealColumnKey =
  | "key" | "title" | "customer" | "product" | "revenue" | "gp" | "source" | "leadDate" | "depositDate" | "setupDate"
  | "probability" | "status" | "owner" | "phone" | "address" | "province" | "contactType" | "nextActions" | "description"
  | "referrer";

/** Tên cột chấp nhận (Jira export + tên tiếng Việt của QMS). So khớp bỏ dấu, không phân biệt hoa thường. */
export const DEAL_COLUMN_ALIASES: Record<DealColumnKey, readonly string[]> = {
  key: ["Khóa issue", "Issue key", "Mã deal", "Mã Jira"],
  title: ["Tóm tắt", "Summary", "Tên deal"],
  customer: ["Customer Name", "Khách hàng", "Tên khách hàng"],
  product: ["Lead Product", "Sản phẩm"],
  revenue: ["Doanh thu", "Doanh thu dự kiến", "Doanh thu dự kiến (New Deal)"],
  gp: ["Gross Profit", "Gross Profit (Dự kiến)", "GP dự kiến"],
  source: ["Nguồn khách (Kênh)", "Nguồn lead", "Nguồn khách"],
  leadDate: ["Ngày bắt đầu", "Ngày nhận lead", "Start date"],
  depositDate: ["Deposit Date", "Ngày cọc"],
  setupDate: ["Setup Date", "Ngày lắp đặt"],
  probability: ["% Win", "% Tỉ lệ Win Deal", "Win %"],
  status: ["Trạng thái", "Status", "Stage"],
  owner: ["Người thực hiện", "Assignee", "Người phụ trách"],
  phone: ["Phone number", "Số điện thoại", "SĐT"],
  address: ["Address", "Địa chỉ"],
  province: ["Province", "Tỉnh/Thành", "Tỉnh thành"],
  contactType: ["ContactType", "Contact Type", "Loại liên hệ"],
  nextActions: ["Next Actions", "Việc tiếp theo"],
  description: ["Mô tả", "Description"],
  referrer: ["B2B Name", "Tên CTV / đối tác"],
};

/** Cột chuẩn của file mẫu QMS (thứ tự). */
export const DEAL_TEMPLATE_HEADERS = [
  "Mã deal", "Tên deal", "Khách hàng", "Số điện thoại", "Địa chỉ", "Sản phẩm", "Doanh thu dự kiến", "GP dự kiến",
  "Nguồn lead", "Ngày nhận lead", "Ngày cọc", "Stage", "Người phụ trách", "Win %", "Tên CTV / đối tác", "Việc tiếp theo", "Mô tả",
] as const;

export interface DealImportRow {
  rowNumber: number;
  key: string | null;
  title: string;
  customer: string | null;
  phone: string | null;
  address: string | null;
  product: string | null;
  revenue: number | null;
  gp: number | null;
  source: string | null;
  leadDate: string | null;
  depositDate: string | null;
  setupDate: string | null;
  probability: number | null;
  status: string | null;
  owner: string | null;
  referrer: string | null;
  /** Cột "Loại liên hệ" đọc được (Khách hàng / B2B — EXC-2178) — chỉ dùng khi tạo khách MỚI từ file; chữ lạ / trống → null. */
  contactType: ContactType | null;
  /** Ghép từ Next Actions, Mô tả, Province, ContactType… */
  description: string | null;
  errors: string[];
  /** Lý do bỏ qua (dòng đã gộp…), không phải lỗi. */
  skip: string | null;
}

export interface ParsedDealImport {
  fileError: string | null;
  rows: DealImportRow[];
  ignoredHeaders: string[];
  /** Giá trị khác nhau cần ghép (đã chuẩn hoá khoảng trắng). */
  distinct: { statuses: string[]; products: string[]; sources: string[]; owners: string[] };
}

const clean = (v: string | undefined) => (v ?? "").replace(/\s+/g, " ").trim();
/** "⬤  Purchase Completed" → "Purchase Completed". */
export const cleanStatus = (v: string) => clean(v.replace(/^[^\p{L}\p{N}]+/u, ""));

/** "26.000.000" · "26,000,000" · "26000000" · "2.6e7" → số; trống / không đọc được → null. */
export function parseMoneyCell(raw: string): number | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(v)) return Number(v);
  const digits = v.replace(/[.,\s₫đ]/gi, "");
  return /^-?\d+$/.test(digits) ? Number(digits) : null;
}

/** % Win: 0–1 (Jira lưu 0.3) → ×100; 0–100 giữ nguyên; ngoài khoảng → null. */
export function parseProbability(raw: string): number | null {
  const n = parseMoneyCell(raw.replace("%", ""));
  if (n == null || !Number.isFinite(n) || n < 0) return null;
  const pct = n <= 1 && !raw.includes("%") ? n * 100 : n;
  return pct > 100 ? null : Math.round(pct);
}

/** Ngày: "yyyy-mm-dd", "dd/mm/yyyy", hoặc ISO có giờ ("2026-10-14T16:59:30.000Z" → ngày giờ VN). */
export function parseDealDate(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}T/.test(v)) {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : new Date(t + 7 * 3_600_000).toISOString().slice(0, 10);
  }
  return parseDateCell(v);
}

const MERGED_RE = /\[\s*đã gộp/i;

export function parseDealImport(table: string[][]): ParsedDealImport {
  const empty = (fileError: string): ParsedDealImport => ({ fileError, rows: [], ignoredHeaders: [], distinct: { statuses: [], products: [], sources: [], owners: [] } });
  if (table.length === 0) return empty("File trống");
  if (table.length - 1 > DEAL_IMPORT_MAX_ROWS) return empty(`File có ${table.length - 1} dòng — tối đa ${DEAL_IMPORT_MAX_ROWS} dòng mỗi lần`);
  const header = table[0].map((h) => String(h ?? ""));
  const aliasToKey = new Map<string, DealColumnKey>();
  for (const [key, aliases] of Object.entries(DEAL_COLUMN_ALIASES) as [DealColumnKey, readonly string[]][]) {
    for (const a of aliases) aliasToKey.set(normalizeHeader(a), key);
  }
  const colOf = new Map<DealColumnKey, number>();
  const ignoredHeaders: string[] = [];
  header.forEach((h, i) => {
    const k = aliasToKey.get(normalizeHeader(h));
    if (k && !colOf.has(k)) colOf.set(k, i);
    else if (h.trim()) ignoredHeaders.push(h.trim());
  });
  if (!colOf.has("title")) return empty('Thiếu cột "Tóm tắt" (hoặc "Tên deal") — hãy dùng file export Jira hoặc file mẫu');

  const statuses = new Set<string>();
  const products = new Set<string>();
  const sources = new Set<string>();
  const owners = new Set<string>();
  const seenKeys = new Map<string, number>();
  const rows: DealImportRow[] = [];

  for (let i = 1; i < table.length; i++) {
    const cells = table[i] ?? [];
    if (cells.every((c) => !String(c ?? "").trim())) continue;
    const get = (k: DealColumnKey) => (colOf.has(k) ? String(cells[colOf.get(k)!] ?? "") : "");
    const errors: string[] = [];
    const title = clean(get("title"));
    const key = clean(get("key")) || null;
    let skip: string | null = null;
    if (!title) errors.push("Thiếu tên deal (Tóm tắt)");
    else if (title.length > 200) errors.push("Tên deal tối đa 200 ký tự");
    if (MERGED_RE.test(title)) skip = "Dòng đã gộp vào deal khác ([ĐÃ GỘP]) — bỏ qua";
    if (key && !skip) {
      if (key.length > 60) errors.push("Mã deal tối đa 60 ký tự");
      const first = seenKeys.get(key.toLowerCase());
      if (first !== undefined) errors.push(`Trùng mã ${key} với dòng ${first}`);
      else seenKeys.set(key.toLowerCase(), i + 1);
    }

    const money = (k: DealColumnKey, label: string) => {
      const raw = get(k);
      if (!raw.trim()) return null;
      const n = parseMoneyCell(raw);
      if (n == null || !Number.isFinite(n) || Math.abs(n) > 1e15) { errors.push(`${label} "${raw.slice(0, 30)}" không phải số`); return null; }
      return n;
    };
    const date = (k: DealColumnKey, label: string) => {
      const raw = get(k);
      if (!raw.trim()) return null;
      const d = parseDealDate(raw);
      if (!d) errors.push(`${label} "${raw.slice(0, 30)}" không phải ngày`);
      return d;
    };
    const revenue = money("revenue", "Doanh thu");
    if (revenue != null && revenue < 0) errors.push("Doanh thu không được âm");
    const gp = money("gp", "Gross Profit");
    const probRaw = get("probability");
    const probability = probRaw.trim() ? parseProbability(probRaw) : null;
    if (probRaw.trim() && probability == null) errors.push(`% Win "${probRaw.slice(0, 20)}" không hợp lệ`);

    const status = cleanStatus(get("status")) || null;
    const product = clean(get("product")) || null;
    const source = clean(get("source")) || null;
    const owner = clean(get("owner")) || null;
    if (status) statuses.add(status);
    if (product) products.add(product);
    if (source) sources.add(source);
    if (owner && owner.toLowerCase() !== "unassigned") owners.add(owner);

    const phoneRaw = clean(get("phone"));
    const phone = phoneRaw ? normalizePhone(phoneRaw) ?? phoneRaw.slice(0, 50) : null;
    const extra = [
      clean(get("nextActions")) && `Việc tiếp theo: ${clean(get("nextActions"))}`,
      clean(get("province")) && `Tỉnh/Thành: ${clean(get("province"))}`,
      clean(get("contactType")) && `Loại liên hệ: ${clean(get("contactType"))}`,
      clean(get("setupDate")) && `Ngày lắp đặt: ${parseDealDate(get("setupDate")) ?? clean(get("setupDate"))}`,
      key && `Mã Jira: ${key}`,
    ].filter(Boolean) as string[];
    const desc = String(get("description") ?? "").trim();
    const description = [desc, extra.join("\n")].filter(Boolean).join("\n\n").slice(0, 20_000) || null;

    // Dòng bị bỏ qua (đã gộp) thì không báo lỗi dữ liệu.
    if (skip) errors.length = 0;
    rows.push({
      rowNumber: i + 1,
      key,
      title: title.slice(0, 200),
      customer: clean(get("customer")).slice(0, 200) || null,
      phone,
      address: clean(get("address")).slice(0, 2000) || null,
      product,
      revenue,
      gp,
      source,
      leadDate: date("leadDate", "Ngày bắt đầu"),
      depositDate: date("depositDate", "Deposit Date"),
      setupDate: date("setupDate", "Setup Date"),
      probability,
      status,
      owner: owner && owner.toLowerCase() !== "unassigned" ? owner : null,
      referrer: clean(get("referrer")).slice(0, 200) || null,
      contactType: parseContactTypeCell(get("contactType")) ?? null,
      description,
      errors,
      skip,
    });
  }
  if (rows.length === 0) return empty("File không có dòng dữ liệu nào");
  const sort = (s: Set<string>) => [...s].sort((a, b) => a.localeCompare(b, "vi"));
  return { fileError: null, rows, ignoredHeaders, distinct: { statuses: sort(statuses), products: sort(products), sources: sort(sources), owners: sort(owners) } };
}

/** Tên stage tương đương (Jira → QMS) để gợi ý ghép tự động. */
const STAGE_ALIASES: Record<string, string[]> = {
  advisory: ["advocacy/loyalty", "advocacy", "loyalty"],
  "closed lost": ["lost", "closed - lost"],
  "to do": ["todo", "open", "new"],
};

/** Gợi ý ghép 1 giá trị với danh sách (khớp tên bỏ dấu, rồi bí danh). */
export function suggestMatch<T extends { id: string; name: string }>(value: string, options: T[], aliases: Record<string, string[]> = {}): string {
  const v = normalizeHeader(value);
  const exact = options.find((o) => normalizeHeader(o.name) === v);
  if (exact) return exact.id;
  for (const o of options) {
    const names = aliases[normalizeHeader(o.name)] ?? [];
    if (names.some((n) => normalizeHeader(n) === v)) return o.id;
  }
  return "";
}

/** Trạng thái Jira CRM → phase (khi space không có stage cùng tên). */
const STATUS_PHASE: Record<string, "LEAD" | "QUALIFIED" | "WON" | "LOST"> = {
  "to do": "LEAD",
  "in progress": "QUALIFIED",
  "follow up / demo / quotation": "QUALIFIED",
  deposit: "WON",
  "delivery & installment": "WON",
  collection: "WON",
  "purchase completed": "WON",
  "advocacy/loyalty": "WON",
  done: "WON",
  "closed lost": "LOST",
};

/** Gợi ý stage: cùng tên → bí danh → stage ĐẦU TIÊN có cùng phase với trạng thái Jira. */
export function suggestStage<T extends { id: string; name: string; phase?: string }>(value: string, stages: T[]): string {
  const hit = suggestMatch(value, stages, STAGE_ALIASES);
  if (hit) return hit;
  const phase = STATUS_PHASE[normalizeHeader(value)];
  return phase ? stages.find((s) => s.phase === phase)?.id ?? "" : "";
}

/** Gợi ý Product line: cùng tên / mã → nếu là tên nhóm (category) thì mục đầu tiên của nhóm. */
export function suggestProduct<T extends { id: string; name: string; code?: string; category?: string | null }>(value: string, skus: T[]): string {
  const v = normalizeHeader(value);
  const exact = skus.find((s) => normalizeHeader(s.name) === v || (s.code && normalizeHeader(s.code) === v));
  if (exact) return exact.id;
  return skus.find((s) => s.category && normalizeHeader(s.category) === v)?.id ?? "";
}

/** Ghép đã chọn (giá trị trong file → id; "" = để trống). */
export interface DealImportMapping {
  statuses: Record<string, string>;
  products: Record<string, string>;
  sources: Record<string, string>;
  owners: Record<string, string>;
}

/** Mốc lead theo phase của stage khi import dữ liệu lịch sử (dùng ngày trong file, không dùng "bây giờ"). */
export function importMilestones(phase: "LEAD" | "QUALIFIED" | "WON" | "LOST" | null, r: Pick<DealImportRow, "leadDate" | "depositDate" | "setupDate">) {
  const at = (ymd: string | null) => (ymd ? new Date(`${ymd}T12:00:00+07:00`) : null);
  const start = at(r.leadDate);
  const won = at(r.depositDate) ?? at(r.setupDate) ?? start;
  return {
    qualifiedAt: phase === "QUALIFIED" || phase === "WON" ? start ?? won : null,
    wonAt: phase === "WON" ? won : null,
    lostAt: phase === "LOST" ? at(r.setupDate) ?? start : null,
  };
}
