// Import / Export Excel khách hàng (docs/specs/CRM-lead-dashboard.md 6.8) — THUẦN (server + client + test).
// Client đọc file .xlsx thành bảng chuỗi (string[][]); server kiểm từng dòng bằng parseCustomerImport rồi mới ghi.

import { canonicalProvince } from "@/lib/crm/customer-profile";
import { findDuplicateName, nameKeyChanged, normalizeCustomerName } from "@/lib/crm/customer-name";

export const IMPORT_MAX_ROWS = 5000;
export const EXPORT_MAX_ROWS = 20_000;
export const IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const IMPORT_MAX_COLS = 80;
export const IMPORT_CELL_MAX = 10_000;

export type CustomerColumnKey =
  | "code" | "name" | "phone" | "email" | "company" | "address" | "province" | "source" | "owner" | "tags" | "notes";

/** Cột chuẩn theo thứ tự file mẫu / file xuất. `importable: false` = chỉ có khi xuất. */
export const CUSTOMER_COLUMNS: readonly { key: CustomerColumnKey; header: string; importable: boolean; hint?: string }[] = [
  { key: "code", header: "Mã KH", importable: true, hint: "Để trống = khách mới, mã CUS tự cấp; mã có sẵn trong space = cập nhật khách đó; mã chưa có = tạo khách mới mã CUS tự cấp (mã trong file bỏ qua)" },
  { key: "name", header: "Tên khách hàng", importable: true, hint: "Bắt buộc khi tạo khách mới (cột bắt buộc duy nhất)" },
  { key: "phone", header: "Số điện thoại", importable: true, hint: "Được để trống, không kiểm định dạng — nhập gì giữ nguyên nấy (tối đa 50 ký tự). Các cột còn lại: hợp lệ thì thêm, sai thì bỏ qua" },
  { key: "email", header: "Email", importable: true },
  { key: "company", header: "Công ty", importable: true },
  { key: "address", header: "Địa chỉ", importable: true },
  { key: "province", header: "Tỉnh thành", importable: true, hint: "Tên tỉnh / thành (VD Hà Nội, Cần Thơ); không phân biệt dấu" },
  { key: "source", header: "Nguồn lead", importable: true, hint: "Tên nguồn trong Settings → Nguồn lead" },
  { key: "owner", header: "Người phụ trách", importable: true, hint: "Username hoặc tên thành viên space" },
  { key: "tags", header: "Tags", importable: true, hint: "Ngăn cách bằng dấu phẩy" },
  { key: "notes", header: "Ghi chú", importable: true },
];

/** Cột chỉ đọc thêm khi xuất. */
export const EXPORT_EXTRA_HEADERS = {
  createdAt: "Ngày tạo",
  openDeals: "Số deal mở",
  // OGS-170: số tiền của khách (dự án gắn khách) — file nhập lại thì các cột này bị bỏ qua lặng lẽ.
  contractValue: "Giá trị HĐ",
  received: "Đã thu",
  outstanding: "Còn phải thu",
  budget: "Ngân sách",
  // OGS-299: cột của bảng tab Danh sách (chỉ có khi người xuất tick trong hộp Xuất Excel) — file nhập lại thì bỏ qua lặng lẽ.
  status: "Trạng thái",
  industry: "Ngành",
  brands: "Số nhãn",
  projects: "Số dự án đang chạy",
} as const;

export type ExportMoneyColumn = "contractValue" | "received" | "outstanding" | "budget";

/**
 * OGS-170: cột tiền của file xuất khách — Giá trị HĐ luôn có; Đã thu, Còn phải thu, Ngân sách chỉ khi người xuất có quyền
 * money.collected.view (cùng bộ cột ẩn như màn hình Overview).
 */
export function exportMoneyColumns(canSeeMoney: boolean): ExportMoneyColumn[] {
  return canSeeMoney ? ["contractValue", "received", "outstanding", "budget"] : ["contractValue"];
}

/**
 * Cột đã bỏ — file cũ còn cột này vẫn nhập được, cột bị bỏ qua lặng lẽ (không báo "cột không nhận ra").
 * OGS-16: "Loại liên hệ" (Khách hàng / B2B) — không đổi loại liên hệ đang lưu của khách.
 * OGS-93: "Mã cũ" — không còn ghi vào Mã cũ (dữ liệu cũ trong DB giữ nguyên).
 */
export const RETIRED_IMPORT_HEADERS: readonly string[] = ["Loại liên hệ", "Mã cũ"];

export const IMPORT_ERROR_HEADER = "Lỗi";

const LIMITS: Partial<Record<CustomerColumnKey, number>> = {
  name: 200, phone: 50, email: 200, company: 200, address: 2000, province: 100, tags: 500, notes: 10_000, code: 20,
};

/** So khớp tiêu đề: bỏ dấu, không phân biệt hoa thường, gộp khoảng trắng. */
export function normalizeHeader(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * SĐT chuẩn hoá để so trùng: bỏ khoảng trắng / . / - / ( ); +84 / 84 đầu → 0; số 9 chữ số không có 0 đầu (Excel làm
 * mất số 0) → thêm 0. Trả null nếu không phải 9–11 chữ số sau chuẩn hoá.
 */
export function normalizePhone(raw: string): string | null {
  let digits = raw.replace(/[\s.\-()]/g, "");
  if (digits.startsWith("+84")) digits = `0${digits.slice(3)}`;
  else if (/^84\d{9,10}$/.test(digits)) digits = `0${digits.slice(2)}`;
  if (!/^\d+$/.test(digits)) return null;
  if (digits.length === 9 && !digits.startsWith("0")) digits = `0${digits}`;
  return digits.length >= 9 && digits.length <= 11 ? digits : null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "dd/mm/yyyy" | "yyyy-mm-dd" → "yyyy-mm-dd" (null nếu sai). */
export function parseDateCell(raw: string): string | null {
  const v = raw.trim();
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  const vn = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (vn) [d, m, y] = [Number(vn[1]), Number(vn[2]), Number(vn[3])];
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export interface ImportCustomField {
  id: string;
  name: string;
  type: string;
  /** JSON mảng lựa chọn (SELECT / MULTI_SELECT). */
  options: string | null;
  required: boolean;
}

function fieldOptions(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/** Ô Excel → giá trị lưu của custom field (cùng định dạng setCustomerFieldValue). Ném Error kèm lý do. */
export function customFieldCell(field: ImportCustomField, raw: string): string {
  const v = raw.trim();
  if (!v) return "";
  switch (field.type) {
    case "NUMBER": {
      const n = Number(v.replace(/,/g, ""));
      if (!Number.isFinite(n)) throw new Error("phải là số");
      return String(n);
    }
    case "DATE": {
      const d = parseDateCell(v);
      if (!d) throw new Error("ngày không hợp lệ (dd/mm/yyyy)");
      return d;
    }
    case "CHECKBOX": {
      const k = normalizeHeader(v);
      if (["co", "x", "true", "1", "yes"].includes(k)) return "true";
      if (["khong", "false", "0", "no"].includes(k)) return "false";
      throw new Error("chỉ nhận Có / Không");
    }
    case "URL":
      if (!/^https?:\/\/\S+$/i.test(v)) throw new Error("đường dẫn cần bắt đầu bằng http(s)://");
      return v;
    case "SELECT": {
      const hit = fieldOptions(field.options).find((o) => normalizeHeader(o) === normalizeHeader(v));
      if (!hit) throw new Error(`"${v.slice(0, 60)}" không có trong danh sách chọn`);
      return hit;
    }
    case "MULTI_SELECT": {
      const options = fieldOptions(field.options);
      const picked = v.split(/[,;]/).map((x) => x.trim()).filter(Boolean).map((x) => {
        const hit = options.find((o) => normalizeHeader(o) === normalizeHeader(x));
        if (!hit) throw new Error(`"${x.slice(0, 60)}" không có trong danh sách chọn`);
        return hit;
      });
      return [...new Set(picked)].join(",");
    }
    default:
      if (v.length > (field.type === "TEXTAREA" ? 5000 : 1000)) throw new Error("quá dài");
      return v;
  }
}

export interface ImportContext {
  sources: { id: string; name: string; active: boolean }[];
  members: { id: string; username: string; name: string }[];
  customFields: ImportCustomField[];
  /**
   * Khách đang có trong space (để bắt trùng). `ownerId` = người phụ trách (luật "của mình" khi cập nhật). `name` (OGS-57):
   * chặn tạo khách trùng tên / đổi tên trùng khách khác.
   */
  existing: { id: string; code: string | null; name: string; phone: string | null; email: string | null; ownerId?: string | null }[];
}

export interface ImportRowData {
  name?: string;
  phone?: string | null;
  email?: string | null;
  company?: string | null;
  address?: string | null;
  province?: string | null;
  tags?: string | null;
  notes?: string | null;
  leadSourceId?: string | null;
  ownerId?: string | null;
  /** customFieldId → giá trị đã chuẩn hoá ("" không gửi — ô trống không ghi đè). */
  custom: Record<string, string>;
}

export type ImportMatch =
  | { kind: "new" }
  /** `blocked` = lý do người import KHÔNG được cập nhật khách này (khách của người khác / đổi người phụ trách). */
  | { kind: "existing"; customerId: string; by: "code" | "phone" | "email"; blocked?: string }
  | { kind: "dupInFile"; firstRow: number };

export interface ImportRow {
  /** Số dòng trong file (dòng tiêu đề = 1). */
  rowNumber: number;
  data: ImportRowData;
  /** Lỗi chặn dòng: thiếu Tên (bắt buộc khi tạo mới) hoặc Tên quá dài. SĐT không bao giờ gây lỗi. */
  errors: string[];
  /** Cột phụ không hợp lệ (nguồn, người phụ trách, email…) — bị bỏ qua, dòng vẫn được xử lý. */
  warnings?: string[];
  match: ImportMatch;
}

export interface ParsedImport {
  /** Lỗi cả file (thiếu cột bắt buộc, quá nhiều dòng…) — có thì không xử lý dòng nào. */
  fileError: string | null;
  rows: ImportRow[];
  /** Tiêu đề không nhận ra (bỏ qua). */
  ignoredHeaders: string[];
}

const text = (v: string | undefined) => (v ?? "").trim();

function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/**
 * Thành viên có tên GẦN ĐÚNG nhất với `raw` (bỏ dấu, theo từng từ: "Nguyen Vu" → "Tuấn Nguyễn" vì chung từ "nguyen"; "Lân Phi" →
 * "Lan Trần"). Điểm = số từ trùng (từ gần giống ≥ 80% cũng tính) / số từ dài hơn; không có từ nào trùng thì xét độ giống cả chuỗi
 * (≥ 70%). Có nhiều người điểm ngang nhau → null (không đoán bừa).
 */
export function closestMember<T extends { name: string; username: string }>(raw: string, members: readonly T[]): T | null {
  const q = normalizeHeader(raw).split(" ").filter(Boolean);
  if (q.length === 0) return null;
  const similar = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 3 && 1 - editDistance(a, b) / Math.max(a.length, b.length) >= 0.8);
  const scored = members.map((m) => {
    const t = normalizeHeader(m.name).split(" ").filter(Boolean);
    const shared = q.filter((w) => t.some((x) => similar(w, x))).length;
    const whole = 1 - editDistance(q.join(" "), t.join(" ")) / Math.max(q.join(" ").length, t.join(" ").length, 1);
    const score = shared > 0 ? shared / Math.max(q.length, t.length) : whole >= 0.7 ? whole * 0.5 : 0;
    return { m, score };
  });
  const best = Math.max(0, ...scored.map((x) => x.score));
  if (best <= 0) return null;
  const top = scored.filter((x) => x.score === best);
  return top.length === 1 ? top[0].m : null;
}

/** Bảng chuỗi (dòng 0 = tiêu đề) → các dòng đã kiểm + trạng thái trùng. Dòng trống bị bỏ qua. */
export function parseCustomerImport(table: string[][], ctx: ImportContext): ParsedImport {
  const empty = (fileError: string): ParsedImport => ({ fileError, rows: [], ignoredHeaders: [] });
  if (table.length === 0) return empty("File trống");
  const header = table[0].map((h) => String(h ?? ""));
  if (table.length - 1 > IMPORT_MAX_ROWS) return empty(`File có ${table.length - 1} dòng — tối đa ${IMPORT_MAX_ROWS} dòng mỗi lần`);

  const byHeader = new Map(CUSTOMER_COLUMNS.filter((c) => c.importable).map((c) => [normalizeHeader(c.header), c.key]));
  const fieldByHeader = new Map(ctx.customFields.map((f) => [normalizeHeader(f.name), f]));
  const colOf = new Map<CustomerColumnKey, number>();
  const fieldCols: { field: ImportCustomField; index: number }[] = [];
  const ignoredHeaders: string[] = [];
  header.forEach((h, index) => {
    const key = normalizeHeader(h);
    if (!key) return;
    const std = byHeader.get(key);
    if (std && !colOf.has(std)) { colOf.set(std, index); return; }
    const field = fieldByHeader.get(key);
    if (field && !fieldCols.some((c) => c.field.id === field.id)) { fieldCols.push({ field, index }); return; }
    const known = [...Object.values(EXPORT_EXTRA_HEADERS), ...RETIRED_IMPORT_HEADERS, IMPORT_ERROR_HEADER];
    if (!known.some((x) => normalizeHeader(x) === key)) {
      ignoredHeaders.push(h.trim());
    }
  });
  if (!colOf.has("name")) return empty('Thiếu cột "Tên khách hàng" — hãy dùng file mẫu');

  const sourceByName = new Map(ctx.sources.map((s) => [normalizeHeader(s.name), s]));
  const memberByUsername = new Map(ctx.members.map((m) => [m.username.toLowerCase(), m.id]));
  const membersByName = new Map<string, string[]>();
  for (const m of ctx.members) {
    const k = normalizeHeader(m.name);
    membersByName.set(k, [...(membersByName.get(k) ?? []), m.id]);
  }
  const existingByCode = new Map(ctx.existing.filter((c) => c.code).map((c) => [c.code!.toLowerCase(), c.id]));
  const existingByPhone = new Map<string, string>();
  const existingByEmail = new Map<string, string>();
  for (const c of ctx.existing) {
    const p = c.phone ? normalizePhone(c.phone) : null;
    if (p && !existingByPhone.has(p)) existingByPhone.set(p, c.id);
    const e = c.email?.trim().toLowerCase();
    if (e && !existingByEmail.has(e)) existingByEmail.set(e, c.id);
  }
  const seen = new Map<string, number>(); // khoá trùng trong file → dòng đầu
  const seenNames = new Map<string, number>(); // tên chuẩn hoá của dòng tạo mới → dòng đầu (OGS-57)
  const existingById = new Map(ctx.existing.map((c) => [c.id, c]));

  const rows: ImportRow[] = [];
  for (let i = 1; i < table.length; i++) {
    const cells = table[i] ?? [];
    if (cells.every((c) => !String(c ?? "").trim())) continue;
    const rowNumber = i + 1;
    const get = (k: CustomerColumnKey) => (colOf.has(k) ? text(String(cells[colOf.get(k)!] ?? "")) : undefined);
    const errors: string[] = [];
    const warnings: string[] = [];
    const data: ImportRowData = { custom: {} };

    for (const k of ["name", "phone", "email", "company", "address", "province", "tags", "notes"] as const) {
      const v = get(k);
      if (v === undefined) continue;
      const label = CUSTOMER_COLUMNS.find((c) => c.key === k)!.header;
      if (v.length > (LIMITS[k] ?? 1000)) {
        // Tên quá dài chặn dòng; cột phụ quá dài thì bỏ qua. SĐT không bao giờ chặn dòng: cột DB chỉ chứa 50 ký tự
        // nên chuỗi dài hơn bị cắt (kèm cảnh báo).
        if (k === "name") errors.push(`${label} tối đa ${LIMITS[k]} ký tự`);
        else if (k === "phone") {
          data.phone = v.slice(0, LIMITS.phone);
          warnings.push(`${label} dài quá ${LIMITS.phone} ký tự — đã cắt bớt`);
        } else warnings.push(`${label} quá dài (tối đa ${LIMITS[k]} ký tự) — bỏ qua`);
        continue;
      }
      if (v) data[k] = k === "province" ? canonicalProvince(v) : v;
    }
    // Mã KH có trong space → cập nhật khách đó. Mã lạ (vd "KH000123" / "CRM-2384" từ hệ thống khác) → xét tiếp SĐT / Email;
    // không khớp khách nào thì tạo khách mới mã CUS tự cấp (OGS-57 — không ai đặt mã tay); OGS-93: mã lạ chỉ báo cảnh báo,
    // không còn lưu vào Mã cũ. Không có mã → mã CUS tự cấp.
    const codeRaw = get("code");
    const codeId = codeRaw ? existingByCode.get(codeRaw.toLowerCase()) : undefined;
    const code = codeId ? codeRaw : undefined;
    const strayCode = codeRaw && !codeId ? codeRaw.slice(0, 20) : null;

    // SĐT KHÔNG kiểm định dạng và giữ nguyên chuỗi nhập (đã trim). Chỉ khi nó đọc được thành SĐT 9–11 chữ số mới dùng làm
    // khoá so trùng; SĐT lạ (chữ, ký tự đặc biệt…) không có khoá → không bao giờ gộp / báo trùng.
    const phoneKey: string | null = data.phone ? normalizePhone(data.phone) : null;
    if (data.email) {
      data.email = data.email.toLowerCase();
      if (!EMAIL_RE.test(data.email)) {
        warnings.push(`Email "${data.email.slice(0, 60)}" không hợp lệ — bỏ qua`);
        delete data.email;
      }
    }
    const sourceRaw = get("source");
    if (sourceRaw) {
      const s = sourceByName.get(normalizeHeader(sourceRaw));
      if (s?.active) data.leadSourceId = s.id;
      else warnings.push(`Nguồn "${sourceRaw.slice(0, 60)}" không tồn tại${s ? " (đã ngừng dùng)" : ""} — bỏ qua`);
    }
    const ownerRaw = get("owner");
    if (ownerRaw) {
      const byName = membersByName.get(normalizeHeader(ownerRaw)) ?? [];
      const id = memberByUsername.get(ownerRaw.toLowerCase()) ?? (byName.length === 1 ? byName[0] : undefined);
      if (id) data.ownerId = id;
      else if (byName.length > 1) warnings.push(`Có nhiều thành viên tên "${ownerRaw.slice(0, 60)}" — bỏ qua Người phụ trách`);
      else {
        // Không khớp đúng → lấy thành viên có tên gần đúng nhất.
        const near = closestMember(ownerRaw, ctx.members);
        if (near) {
          data.ownerId = near.id;
          warnings.push(`Người phụ trách "${ownerRaw.slice(0, 60)}" → "${near.name}" (gần đúng nhất)`);
        } else warnings.push(`Người phụ trách "${ownerRaw.slice(0, 60)}" không giống thành viên nào — bỏ qua`);
      }
    }
    for (const { field, index } of fieldCols) {
      const raw = text(String(cells[index] ?? ""));
      try {
        const v = customFieldCell(field, raw);
        if (v) data.custom[field.id] = v;
      } catch (err) {
        warnings.push(`${field.name}: ${(err as Error).message} — bỏ qua`);
      }
    }

    // Trùng: Mã KH → SĐT → Email; trùng trong file → chỉ dòng đầu được xử lý.
    let match: ImportMatch = { kind: "new" };
    if (code && codeId) {
      match = { kind: "existing", customerId: codeId, by: "code" };
    } else if (phoneKey && existingByPhone.has(phoneKey)) {
      match = { kind: "existing", customerId: existingByPhone.get(phoneKey)!, by: "phone" };
    } else if (!phoneKey && data.email && existingByEmail.has(data.email)) {
      match = { kind: "existing", customerId: existingByEmail.get(data.email)!, by: "email" };
    }
    // Tạo khách mới chỉ bắt buộc Tên; SĐT được để trống / nhập gì cũng nhận; các cột khác để trống (có hợp lệ thì thêm, không thì bỏ qua).
    // Dòng không Mã / SĐT / Email không có khoá trùng → luôn là khách mới (không gộp các dòng trống SĐT với nhau).
    if (match.kind === "new" && !data.name) errors.push("Thiếu Tên khách hàng");
    const fileKey = codeRaw ? `code:${codeRaw.toLowerCase()}` : phoneKey ? `phone:${phoneKey}` : data.email ? `email:${data.email}` : null;
    if (fileKey && errors.length === 0) {
      const first = seen.get(fileKey);
      if (first !== undefined) match = { kind: "dupInFile", firstRow: first };
      else seen.set(fileKey, rowNumber);
    }
    // Trùng tên (OGS-57, tên chuẩn hoá): dòng tạo mới trùng khách đã có / dòng trước trong file → bỏ qua dòng, báo lỗi.
    // Dòng cập nhật đổi tên thành tên của khách khác → không được cập nhật (chế độ Cập nhật báo lỗi dòng).
    if (match.kind === "new" && data.name && errors.length === 0) {
      const dup = findDuplicateName(data.name, ctx.existing);
      const firstRow = seenNames.get(normalizeCustomerName(data.name));
      if (dup) errors.push(duplicateRowName(dup));
      else if (firstRow !== undefined) errors.push(`Trùng tên với dòng ${firstRow}`);
      else seenNames.set(normalizeCustomerName(data.name), rowNumber);
    } else if (match.kind === "existing" && data.name) {
      const self = existingById.get(match.customerId);
      const dup = self && nameKeyChanged(self.name, data.name) ? findDuplicateName(data.name, ctx.existing, self.id) : null;
      if (dup) match = { ...match, blocked: `đổi tên trùng khách đã có ${dup.code ? `${dup.code} – ` : ""}${dup.name}` };
    }
    if (match.kind === "new" && strayCode) warnings.push(`Mã KH "${strayCode}" chưa có trong space — bỏ qua, khách mới nhận mã CUS tự cấp`);
    rows.push({ rowNumber, data, errors: [...new Set(errors)], warnings: [...new Set(warnings)], match });
  }
  if (rows.length === 0) return { fileError: "File không có dòng dữ liệu nào", rows: [], ignoredHeaders };
  return { fileError: null, rows, ignoredHeaders };
}

/** Lỗi dòng tạo mới trùng tên khách đã có (OGS-57). */
export const duplicateRowName = (c: { code: string | null; name: string }) => `Trùng tên khách đã có: ${c.code ? `${c.code} – ` : ""}${c.name.trim()}`;

export type ImportStatus = "create" | "update" | "skip" | "error";

/** Trạng thái xử lý 1 dòng theo lựa chọn khi trùng ("skip" mặc định / "update"). */
export function importStatus(row: ImportRow, mode: "skip" | "update"): { status: ImportStatus; message: string | null } {
  if (row.errors.length > 0) return { status: "error", message: row.errors.join("; ") };
  if (row.match.kind === "dupInFile") return { status: "error", message: `Trùng dòng ${row.match.firstRow}` };
  if (row.match.kind === "existing") {
    const by = { code: "Mã KH", phone: "SĐT", email: "Email" }[row.match.by];
    if (mode === "skip") return { status: "skip", message: `Bỏ qua — trùng ${by} khách có sẵn` };
    if (row.match.blocked) return { status: "error", message: `Trùng ${by} — ${row.match.blocked}` };
    return { status: "update", message: `Cập nhật (trùng ${by})${row.warnings?.length ? ` · ${row.warnings.join("; ")}` : ""}` };
  }
  return { status: "create", message: warnNote(row) };
}

const warnNote = (row: ImportRow) => (row.warnings?.length ? `Tạo mới · ${row.warnings.join("; ")}` : null);

/**
 * Gắn lý do "không được cập nhật" (`guard` trả câu báo, null = được) vào các dòng trùng khách có sẵn — chế độ Cập nhật
 * thì importStatus báo lỗi dòng thay vì ghi; chế độ Bỏ qua không đổi. Trả mảng mới (không sửa `rows`).
 */
export function guardExistingRows(rows: readonly ImportRow[], guard: (customerId: string, row: ImportRow) => string | null): ImportRow[] {
  return rows.map((row) => {
    if (row.match.kind !== "existing") return row;
    const blocked = guard(row.match.customerId, row);
    return blocked ? { ...row, match: { ...row.match, blocked } } : row;
  });
}
