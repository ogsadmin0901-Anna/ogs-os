// OGS-271 (bổ sung 26/12 của Anna) — CỘT của bảng "Working link" linh hoạt như Notion: thêm cột, đổi tên, ẩn / xoá, đổi thứ tự, chọn kiểu
// (Text, Number, Select, Multi-select, Date, URL, Checkbox, Person, Created time); cột Select / Multi-select có danh sách lựa chọn (thêm,
// đổi tên, đổi màu, xoá). Cấu hình cột DÙNG CHUNG cho mọi khách (bảng customer_working_link_column), dữ liệu riêng từng khách.
// THUẦN (server + client + test) — test: customer-working-link-column-model.test.ts.
//  - Mặc định 6 cột như Notion: Name, URL, Type, Source, Status, Created time (id cố định — prisma/sql/2026-12-26-ogs271-working-link-columns.sql
//    tạo sẵn; máy chủ tự tạo lại nếu DB trống).
//  - Cột "khoá" (key name / url / source / status): không xoá, không đổi kiểu (luật quyền xem dòng Internal và "mặc định ẩn Closed" dựa vào
//    chúng). Đổi tên được; ẩn được (trừ Name). Lựa chọn có key (Internal, Active, Closed) không xoá được (đổi tên / màu được).
//  - Type và Created time là cột mặc định thường: sửa / ẩn / xoá được. Cột Type (key "type") còn là Select / Multi-select thì bắt buộc ≥ 1 lựa chọn.

/** Kiểu cột người dùng CHỌN được ở hộp Thêm / Sửa cột (mọi bảng). */
export const WORKING_LINK_COLUMN_TYPES = ["TEXT", "NUMBER", "SELECT", "MULTI_SELECT", "DATE", "URL", "CHECKBOX", "PERSON", "CREATED_TIME"] as const;
/**
 * OGS-431 — kiểu "BRAND" (chọn 1 Brand có sẵn của OS — bảng customer_brand): CHỈ cột Brand hệ thống của Working File Tài chính (id cố định
 * wfc_fin_brand, tạo bằng file SQL / máy chủ). KHÔNG nằm trong WORKING_LINK_COLUMN_TYPES → không hiện trong hộp Thêm / Sửa cột của Client /
 * HR / FIN, máy chủ không nhận khi thêm cột hay đổi kiểu cột khác sang BRAND (parseColumnDraft); cột BRAND cũng không đổi sang kiểu khác.
 */
export const BRAND_COLUMN_TYPE = "BRAND" as const;
export type WorkingLinkColumnType = (typeof WORKING_LINK_COLUMN_TYPES)[number] | typeof BRAND_COLUMN_TYPE;
/** Kiểu cột chọn được (không gồm BRAND). */
export const isWorkingLinkColumnType = (v: unknown): v is (typeof WORKING_LINK_COLUMN_TYPES)[number] =>
  typeof v === "string" && (WORKING_LINK_COLUMN_TYPES as readonly string[]).includes(v);

/** Kiểu có danh sách lựa chọn. */
export const hasOptions = (type: WorkingLinkColumnType): boolean => type === "SELECT" || type === "MULTI_SELECT";

/** Màu lựa chọn như Notion. */
export const WORKING_LINK_OPTION_COLORS = ["default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"] as const;
export type WorkingLinkOptionColor = (typeof WORKING_LINK_OPTION_COLORS)[number];
export const isWorkingLinkOptionColor = (v: unknown): v is WorkingLinkOptionColor =>
  typeof v === "string" && (WORKING_LINK_OPTION_COLORS as readonly string[]).includes(v);

/**
 * Key cột hệ thống. "group" = cột Nhóm của Working File Tài chính / Nhân sự (OGS-302 — cột mặc định thường, sửa / xoá được). "brand" = cột
 * Brand của Working File Tài chính (OGS-431 — kiểu BRAND, không xoá / đổi kiểu).
 */
export type WorkingLinkColumnKey = "name" | "url" | "type" | "source" | "status" | "created_time" | "group" | "brand";
/** Cột khoá: không xoá, không đổi kiểu. */
export const LOCKED_COLUMN_KEYS: readonly string[] = ["name", "url", "source", "status"];
/** Key lựa chọn được bảo vệ (không xoá được). */
export type WorkingLinkOptionKey = "internal" | "active" | "closed";

export interface WorkingLinkOption {
  id: string;
  name: string;
  color: WorkingLinkOptionColor;
  key?: WorkingLinkOptionKey;
}

export interface WorkingLinkColumn {
  id: string;
  key: string | null;
  name: string;
  type: WorkingLinkColumnType;
  position: number;
  hidden: boolean;
  options: WorkingLinkOption[];
}

export const isLockedColumn = (c: Pick<WorkingLinkColumn, "key">): boolean => c.key !== null && LOCKED_COLUMN_KEYS.includes(c.key);
/** Ẩn được: mọi cột trừ Name. */
export const canHideColumn = (c: Pick<WorkingLinkColumn, "key">): boolean => c.key !== "name";

export const COLUMN_NAME_MAX = 100;
export const OPTION_NAME_MAX = 100;
export const COLUMN_MAX = 40;
export const OPTION_MAX = 100;

// ---------- 6 cột mặc định (id cố định, trùng file SQL) ----------

// i18n-ignore — tên cột / lựa chọn giữ đúng như Notion (dữ liệu lưu DB, người dùng đổi được).
export const DEFAULT_WORKING_LINK_COLUMNS: readonly WorkingLinkColumn[] = [
  { id: "wlc_name", key: "name", name: "Name", type: "TEXT", position: 0, hidden: false, options: [] },
  // OGS-359 ẩn URL + Created time; OGS-431 (Anna 31/12) hiện lại cả hai, đổi tên "Created time" → "Created date" (ô chỉ hiện ngày). DB đang
  // có: prisma/sql/2026-12-31-ogs431-2-working-link-brand-date.sql.
  { id: "wlc_url", key: "url", name: "URL", type: "URL", position: 1, hidden: false, options: [] },
  {
    id: "wlc_type",
    key: "type",
    name: "Type",
    type: "MULTI_SELECT",
    position: 2,
    hidden: false,
    options: [
      { id: "wlo_type_sales_plan", name: "Sales Plan P&L", color: "green" },
      { id: "wlo_type_contract", name: "Contract", color: "blue" },
      { id: "wlo_type_quotation", name: "Quotation", color: "orange" },
      { id: "wlo_type_market_research", name: "Market Research", color: "purple" },
      { id: "wlo_type_brief", name: "Brief", color: "yellow" },
      { id: "wlo_type_report", name: "Report", color: "pink" },
    ],
  },
  {
    id: "wlc_source",
    key: "source",
    name: "Source",
    type: "SELECT",
    position: 3,
    hidden: false,
    options: [
      { id: "wlo_src_internal", name: "Internal", color: "red", key: "internal" },
      { id: "wlo_src_ogs_pmax", name: "External OGS x Pmax", color: "blue" },
      { id: "wlo_src_ogs_pmax_client", name: "External OGS x Pmax x Client", color: "green" },
    ],
  },
  {
    id: "wlc_status",
    key: "status",
    name: "Status",
    type: "SELECT",
    position: 4,
    hidden: false,
    options: [
      { id: "wlo_st_active", name: "Active", color: "green", key: "active" },
      { id: "wlo_st_closed", name: "Closed", color: "gray", key: "closed" },
    ],
  },
  { id: "wlc_created", key: "created_time", name: "Created date", type: "CREATED_TIME", position: 5, hidden: false, options: [] },
];

// ---------- Đọc dữ liệu cột từ DB ----------

/** Id do người dùng / máy chủ sinh: chữ, số, _ và - (≤ 40 ký tự). */
export const isConfigId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v);

const OPTION_KEYS: readonly string[] = ["internal", "active", "closed"];

/** JSON lựa chọn trong DB → danh sách sạch (bỏ phần tử hỏng / trùng id). */
export function readOptions(raw: unknown): WorkingLinkOption[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: WorkingLinkOption[] = [];
  for (const o of raw) {
    if (typeof o !== "object" || o === null) continue;
    const r = o as Record<string, unknown>;
    if (!isConfigId(r.id) || seen.has(r.id) || typeof r.name !== "string") continue;
    seen.add(r.id);
    const opt: WorkingLinkOption = { id: r.id, name: r.name, color: isWorkingLinkOptionColor(r.color) ? r.color : "default" };
    if (typeof r.key === "string" && OPTION_KEYS.includes(r.key)) opt.key = r.key as WorkingLinkOptionKey;
    out.push(opt);
  }
  return out;
}

/** Thứ tự hiển thị: theo position, cùng position → theo id. */
export const compareColumns = (a: Pick<WorkingLinkColumn, "position" | "id">, b: Pick<WorkingLinkColumn, "position" | "id">): number =>
  a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export const columnByKey = (columns: readonly WorkingLinkColumn[], key: WorkingLinkColumnKey): WorkingLinkColumn | undefined =>
  columns.find((c) => c.key === key);

export const optionByKey = (column: WorkingLinkColumn | undefined, key: WorkingLinkOptionKey): WorkingLinkOption | undefined =>
  column?.options.find((o) => o.key === key);

// ---------- Sửa cấu hình cột ----------

export const WORKING_LINK_COLUMN_MSG = {
  configDenied: "Chỉ CEO hoặc Quản lý kinh doanh sửa được cột của bảng Working link",
  columnNotFound: "Không tìm thấy cột này — tải lại trang",
  columnNameRequired: "Cần nhập tên cột",
  columnNameTaken: "Đã có cột cùng tên — đặt tên khác",
  columnTypeInvalid: "Kiểu cột không hợp lệ",
  columnLocked: "Cột này là cột hệ thống — không xoá hay đổi kiểu được",
  columnCannotHide: "Không ẩn được cột Name",
  columnLimit: "Bảng đã đủ 40 cột",
  optionNameRequired: "Lựa chọn cần có tên",
  optionNameTaken: "Có 2 lựa chọn trùng tên trong cột",
  optionLimit: "Mỗi cột tối đa 100 lựa chọn",
  optionProtected: "Không xoá được lựa chọn Internal / Active / Closed (đổi tên, đổi màu thì được)",
  orderInvalid: "Thứ tự cột không khớp — tải lại trang",
} as const;

/** Người sửa được cấu hình cột: CEO, Commercial Manager (Anna 26/12: "tạm CEO và Manager"). */
export const canConfigureWorkingLinkColumns = (actor: { isCeo: boolean; isManager: boolean; isFinance: boolean }): boolean =>
  actor.isCeo || (actor.isManager && !actor.isFinance);

/** Dữ liệu form Sửa / Thêm cột. Lựa chọn mới: id do trình duyệt sinh (isConfigId). */
export interface WorkingLinkColumnDraft {
  name: string;
  type: string;
  options: { id: string; name: string; color: string }[];
}

const norm = (s: string) => s.trim().toLocaleLowerCase("vi");

/**
 * Kiểm + làm sạch form cột. `current` = cột đang sửa (null = thêm mới). `others` = các cột còn lại (kiểm trùng tên).
 * Lựa chọn có key của cột hiện tại luôn giữ lại (thiếu trong form → lỗi optionProtected) và giữ key.
 */
export function parseColumnDraft(
  raw: unknown,
  current: WorkingLinkColumn | null,
  others: readonly Pick<WorkingLinkColumn, "id" | "name">[],
): { value: { name: string; type: WorkingLinkColumnType; options: WorkingLinkOption[] } } | { error: string } {
  const d = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const name = typeof d.name === "string" ? d.name.trim().slice(0, COLUMN_NAME_MAX) : "";
  if (!name) return { error: WORKING_LINK_COLUMN_MSG.columnNameRequired };
  if (others.some((c) => c.id !== current?.id && norm(c.name) === norm(name))) return { error: WORKING_LINK_COLUMN_MSG.columnNameTaken };
  // OGS-431: cột BRAND chỉ giữ đúng kiểu BRAND (đổi tên được); cột khác / cột mới không chọn được BRAND.
  if (current?.type === BRAND_COLUMN_TYPE) {
    if (d.type !== BRAND_COLUMN_TYPE) return { error: WORKING_LINK_COLUMN_MSG.columnLocked };
    return { value: { name, type: BRAND_COLUMN_TYPE, options: [] } };
  }
  if (!isWorkingLinkColumnType(d.type)) return { error: WORKING_LINK_COLUMN_MSG.columnTypeInvalid };
  const type: WorkingLinkColumnType = d.type;
  if (current && isLockedColumn(current) && type !== current.type) return { error: WORKING_LINK_COLUMN_MSG.columnLocked };
  if (!hasOptions(type)) {
    return { value: { name, type, options: [] } };
  }
  const list = Array.isArray(d.options) ? d.options : [];
  if (list.length > OPTION_MAX) return { error: WORKING_LINK_COLUMN_MSG.optionLimit };
  const keyed = new Map((current?.options ?? []).filter((o) => o.key).map((o) => [o.id, o.key as WorkingLinkOptionKey]));
  const seenId = new Set<string>();
  const seenName = new Set<string>();
  const options: WorkingLinkOption[] = [];
  for (const item of list) {
    const o = (typeof item === "object" && item !== null ? item : {}) as Record<string, unknown>;
    if (!isConfigId(o.id) || seenId.has(o.id)) continue;
    const optName = typeof o.name === "string" ? o.name.trim().slice(0, OPTION_NAME_MAX) : "";
    if (!optName) return { error: WORKING_LINK_COLUMN_MSG.optionNameRequired };
    if (seenName.has(norm(optName))) return { error: WORKING_LINK_COLUMN_MSG.optionNameTaken };
    seenId.add(o.id);
    seenName.add(norm(optName));
    const opt: WorkingLinkOption = { id: o.id, name: optName, color: isWorkingLinkOptionColor(o.color) ? o.color : "default" };
    const key = keyed.get(o.id);
    if (key) opt.key = key;
    options.push(opt);
  }
  for (const id of keyed.keys()) if (!seenId.has(id)) return { error: WORKING_LINK_COLUMN_MSG.optionProtected };
  return { value: { name, type, options } };
}

/** Thứ tự mới hợp lệ: đúng bộ id hiện có, không trùng. */
export function isValidColumnOrder(ids: unknown, columns: readonly Pick<WorkingLinkColumn, "id">[]): ids is string[] {
  if (!Array.isArray(ids) || ids.length !== columns.length) return false;
  const want = new Set(columns.map((c) => c.id));
  const got = new Set(ids);
  return got.size === ids.length && ids.every((id) => typeof id === "string" && want.has(id));
}

/** Đổi chỗ cột `id` lên (-1) / xuống (+1) trong danh sách đã sắp. Trả danh sách id mới (không đổi nếu ở mép). */
export function moveColumn(ids: readonly string[], id: string, dir: -1 | 1): string[] {
  const i = ids.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return [...ids];
  const next = [...ids];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

// ---------- Đổi kiểu cột: chuyển giá trị cũ ----------

const COLOR_CYCLE: readonly WorkingLinkOptionColor[] = ["blue", "green", "orange", "purple", "pink", "yellow", "red", "brown", "gray"];

/** Giá trị ô → chữ (để chuyển sang Text / URL / tạo lựa chọn). */
function cellText(value: unknown, from: WorkingLinkColumnType, options: readonly WorkingLinkOption[]): string {
  if (value === null || value === undefined) return "";
  if (from === "SELECT") return options.find((o) => o.id === value)?.name ?? "";
  if (from === "MULTI_SELECT") {
    const ids = Array.isArray(value) ? value : [];
    return ids
      .map((id) => options.find((o) => o.id === id)?.name)
      .filter((n): n is string => !!n)
      .join(", ");
  }
  if (from === "CHECKBOX") return value === true ? "Yes" : ""; // i18n-ignore — giá trị dữ liệu
  if (from === "PERSON" || from === "CREATED_TIME") return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  return typeof value === "string" ? value : "";
}

/**
 * Chuyển giá trị các ô của 1 cột khi đổi kiểu (như Notion, ở mức hợp lý). Trả giá trị mới cho từng dòng (undefined = xoá ô) và danh sách
 * lựa chọn cuối (thêm lựa chọn mới tạo từ chữ cũ khi đổi sang Select / Multi-select).
 */
export function convertColumnValues(
  values: readonly unknown[],
  from: { type: WorkingLinkColumnType; options: readonly WorkingLinkOption[] },
  to: { type: WorkingLinkColumnType; options: readonly WorkingLinkOption[] },
  newOptionId: (i: number) => string,
): { values: unknown[]; options: WorkingLinkOption[] } {
  const options = [...to.options];
  if (from.type === to.type) return { values: values.map((v) => v), options };
  const findOrCreate = (label: string): string | null => {
    const name = label.trim().slice(0, OPTION_NAME_MAX);
    if (!name) return null;
    const hit = options.find((o) => norm(o.name) === norm(name));
    if (hit) return hit.id;
    if (options.length >= OPTION_MAX) return null;
    const opt: WorkingLinkOption = { id: newOptionId(options.length), name, color: COLOR_CYCLE[options.length % COLOR_CYCLE.length] };
    options.push(opt);
    return opt.id;
  };
  const known = new Set(options.map((o) => o.id));
  const out = values.map((v): unknown => {
    if (v === null || v === undefined) return undefined;
    const text = cellText(v, from.type, from.options).trim();
    switch (to.type) {
      case "TEXT":
      case "URL":
        return text || undefined;
      case "NUMBER": {
        if (from.type === "CHECKBOX") return v === true ? 1 : 0;
        const n = text === "" ? NaN : Number(text.replace(/,/g, ""));
        return Number.isFinite(n) ? n : undefined;
      }
      case "DATE":
        return /^\d{4}-\d{2}-\d{2}$/.test(text) && isValidDate(text) ? text : undefined;
      case "CHECKBOX":
        if (typeof v === "number") return v !== 0;
        return ["yes", "true", "1", "x", "✓", "có"].includes(text.toLowerCase());
      case "PERSON":
        return from.type === "PERSON" ? v : undefined;
      case "SELECT": {
        if (from.type === "MULTI_SELECT") {
          const first = (Array.isArray(v) ? v : []).find((id) => typeof id === "string" && known.has(id));
          return first ?? undefined;
        }
        if (from.type === "SELECT") return typeof v === "string" && known.has(v) ? v : undefined;
        return findOrCreate(text) ?? undefined;
      }
      case "MULTI_SELECT": {
        if (from.type === "SELECT") return typeof v === "string" && known.has(v) ? [v] : undefined;
        if (from.type === "MULTI_SELECT") return v;
        const ids = text
          .split(",")
          .map((part) => findOrCreate(part))
          .filter((id): id is string => !!id);
        const uniq = [...new Set(ids)];
        return uniq.length > 0 ? uniq : undefined;
      }
      default:
        return undefined;
    }
  });
  return { values: out, options };
}

/** "YYYY-MM-DD" có thật trên lịch. */
export function isValidDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
