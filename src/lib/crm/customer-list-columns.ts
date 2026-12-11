// Ẩn / hiện cột ở danh sách khách CRM (/spaces/<space>/customers) — EXC-1477.
// Logic thuần (không import server / React): danh sách cột, mặc định, quyền, đọc / ghi lựa chọn đã lưu trên trình duyệt.
// Lựa chọn lưu localStorage theo space + người dùng; chỉ ghi các cột người dùng đã đổi khác mặc định → cột mới thêm sau
// vẫn theo mặc định của nó.

export type CustomerColumnGroup = "info" | "custom";

export interface CustomerColumnDef {
  key: string;
  label: string;
  group: CustomerColumnGroup;
  /** Hiện khi người dùng chưa chọn gì. */
  defaultVisible: boolean;
  /** Luôn hiện, không bỏ tick được (cột "Khách hàng"). */
  locked?: boolean;
  /** Cần quyền xem bán hàng ("sales.view"): không có quyền → không có trong menu, không hiện trên bảng. */
  requiresSales?: boolean;
  /** Căn phải (số tiền / số lượng). */
  numeric?: boolean;
  /** Cần dùng được Stage khách hàng (thành viên space CRM — EXC-2191): không có → không có trong menu, không hiện. */
  requiresStage?: boolean;
}

/**
 * Cột có sẵn — đúng thứ tự hiện trên bảng. OGS-57 (CRM-01): mặc định hiện Tên + mã, Ngành, PIC, Nguồn, Trạng thái, Số deal
 * mở, Việc tới hạn, Tương tác gần nhất; các cột cũ (SĐT, Nhóm khách, Stage, Tags…) mặc định ẩn — bật lại trong menu Cột.
 * Cột "Dự án đang chạy" làm ở CRM-05.
 */
export const BUILTIN_CUSTOMER_COLUMNS = [
  { key: "name", label: "Khách hàng", group: "info", defaultVisible: true, locked: true },
  { key: "industry", label: "Ngành", group: "info", defaultVisible: true },
  { key: "owner", label: "PIC", group: "info", defaultVisible: true },
  { key: "source", label: "Nguồn", group: "info", defaultVisible: true },
  { key: "profileStatus", label: "Trạng thái", group: "info", defaultVisible: true },
  { key: "openDeals", label: "Deal mở", group: "info", defaultVisible: true, requiresSales: true, numeric: true },
  { key: "dueTasks", label: "Việc tới hạn", group: "info", defaultVisible: true, numeric: true },
  { key: "lastTouch", label: "Tương tác gần nhất", group: "info", defaultVisible: true },
  { key: "phone", label: "SĐT", group: "info", defaultVisible: false },
  // EXC-2191: xem / sửa ngay trên Sheet. Product line (nhiều tên, ô dài) — bật trong menu Cột.
  { key: "customerGroup", label: "Nhóm khách hàng", group: "info", defaultVisible: false },
  { key: "productLines", label: "Product line", group: "info", defaultVisible: false },
  { key: "stage", label: "Stage khách hàng", group: "info", defaultVisible: false, requiresStage: true },
  { key: "tags", label: "Tags", group: "info", defaultVisible: false },
  { key: "code", label: "Mã KH", group: "info", defaultVisible: false },
  // OGS-93: bỏ cột Mã cũ (dữ liệu DB còn giữ, không hiện). Bản lưu cột cũ có "legacyCode" → bị bỏ qua như cột không còn.
  { key: "email", label: "Email", group: "info", defaultVisible: false },
  { key: "company", label: "Công ty", group: "info", defaultVisible: false },
  { key: "address", label: "Địa chỉ", group: "info", defaultVisible: false },
  // EXC-2195: link người dán, sửa được trên Sheet — mặc định ẩn để không rối Sheet đang dùng (spec G4).
  { key: "facebookUrl", label: "Facebook", group: "info", defaultVisible: false },
  { key: "googleMapsUrl", label: "Google Maps", group: "info", defaultVisible: false },
  { key: "country", label: "Quốc gia", group: "info", defaultVisible: false },
  { key: "province", label: "Tỉnh thành", group: "info", defaultVisible: false },
  { key: "startDate", label: "Ngày bắt đầu", group: "info", defaultVisible: false },
  { key: "referrer", label: "Người giới thiệu", group: "info", defaultVisible: false },
  { key: "strengths", label: "Điểm mạnh", group: "info", defaultVisible: false },
  { key: "weaknesses", label: "Điểm yếu", group: "info", defaultVisible: false },
  { key: "notes", label: "Ghi chú", group: "info", defaultVisible: false },
  { key: "createdAt", label: "Ngày tạo", group: "info", defaultVisible: false },
] as const satisfies readonly CustomerColumnDef[];

export type BuiltinCustomerColumnKey = (typeof BUILTIN_CUSTOMER_COLUMNS)[number]["key"];

/** Tiền tố key cột trường tuỳ chỉnh: "cf:<id trường>". */
export const CUSTOM_FIELD_COLUMN_PREFIX = "cf:";
export const customFieldColumnKey = (fieldId: string) => `${CUSTOM_FIELD_COLUMN_PREFIX}${fieldId}`;
export const customFieldIdOfColumn = (key: string): string | null =>
  key.startsWith(CUSTOM_FIELD_COLUMN_PREFIX) ? key.slice(CUSTOM_FIELD_COLUMN_PREFIX.length) : null;

/** Cột người xem này được thấy (trong menu + bảng): bỏ cột bán hàng khi không có quyền; trường tuỳ chỉnh xếp sau, mặc định ẩn. */
export function availableCustomerColumns(opts: {
  showSales: boolean;
  customFields: readonly { id: string; name: string }[];
  /** Người xem dùng được Stage khách hàng (thành viên space CRM — có cột Stage). Mặc định false. */
  showStage?: boolean;
}): CustomerColumnDef[] {
  const builtin: CustomerColumnDef[] = BUILTIN_CUSTOMER_COLUMNS.filter(
    (c) => (opts.showSales || !("requiresSales" in c && c.requiresSales)) && (opts.showStage || !("requiresStage" in c && c.requiresStage)),
  );
  const custom: CustomerColumnDef[] = opts.customFields.map((f) => ({
    key: customFieldColumnKey(f.id),
    label: f.name,
    group: "custom",
    defaultVisible: false,
  }));
  return [...builtin, ...custom];
}

/** Lựa chọn đã lưu: key cột → true (hiện) / false (ẩn). Chỉ chứa cột người dùng đã đổi. */
export type CustomerColumnPrefs = Record<string, boolean>;

/** Khoá localStorage — tách theo space và người dùng. */
export const customerColumnsStorageKey = (spaceId: string, userId: string) => `crm.customers.columns:${spaceId}:${userId}`;

/** Đọc chuỗi đã lưu → lựa chọn hợp lệ (hỏng / sai kiểu → coi như chưa chọn gì). */
export function parseCustomerColumnPrefs(raw: string | null | undefined): CustomerColumnPrefs {
  if (!raw) return {};
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    const out: CustomerColumnPrefs = {};
    for (const [k, v] of Object.entries(data)) if (typeof v === "boolean") out[k] = v;
    return out;
  } catch {
    return {};
  }
}

/** Cột có đang hiện không — cột khoá luôn hiện, còn lại theo lựa chọn đã lưu hoặc mặc định. */
export function isCustomerColumnVisible(col: CustomerColumnDef, prefs: CustomerColumnPrefs): boolean {
  if (col.locked) return true;
  return prefs[col.key] ?? col.defaultVisible;
}

/** Các cột hiện trên bảng (giữ thứ tự cấu hình). Cột không có trong `available` (thiếu quyền) không bao giờ hiện. */
export function visibleCustomerColumns(available: readonly CustomerColumnDef[], prefs: CustomerColumnPrefs): CustomerColumnDef[] {
  return available.filter((c) => isCustomerColumnVisible(c, prefs));
}

/**
 * Bật / tắt 1 cột → lựa chọn mới. Về đúng mặc định thì xoá khỏi lựa chọn đã lưu (gọn, cột đổi mặc định sau vẫn theo).
 * Cột khoá / không có trong danh sách → giữ nguyên.
 */
export function setCustomerColumnVisible(
  available: readonly CustomerColumnDef[],
  prefs: CustomerColumnPrefs,
  key: string,
  visible: boolean,
): CustomerColumnPrefs {
  const col = available.find((c) => c.key === key);
  if (!col || col.locked) return prefs;
  const next = { ...prefs };
  if (visible === col.defaultVisible) delete next[key];
  else next[key] = visible;
  return next;
}

/** Có cột nào đang khác mặc định không (để bật nút "Về mặc định"). Chỉ xét cột người xem được thấy. */
export function customerColumnsChanged(available: readonly CustomerColumnDef[], prefs: CustomerColumnPrefs): boolean {
  return available.some((c) => isCustomerColumnVisible(c, prefs) !== (c.locked ? true : c.defaultVisible));
}

/**
 * Giá trị trường tuỳ chỉnh → chữ hiện trong ô ("" = trống, ô hiện "—").
 * CHECKBOX "true" → "Có"; MULTI_SELECT "a,b" → "a, b"; DATE "YYYY-MM-DD" → "dd/MM/yyyy"; USER: id thành viên → tên; chữ nhập tay (CRM lưu chữ tự do) → giữ nguyên.
 */
export function formatCustomFieldCell(type: string, value: string | null | undefined, userName?: (id: string) => string | undefined, yesText = "Có"): string {
  const v = (value ?? "").trim();
  if (!v) return "";
  switch (type) {
    case "CHECKBOX":
      return v === "true" ? yesText : "";
    case "MULTI_SELECT":
      return v.split(",").map((s) => s.trim()).filter(Boolean).join(", ");
    case "DATE": {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
      return m ? `${m[3]}/${m[2]}/${m[1]}` : v;
    }
    case "NUMBER": {
      const n = Number(v);
      return Number.isFinite(n) ? n.toLocaleString("vi-VN") : v;
    }
    case "USER":
      return userName?.(v) ?? v;
    default:
      return v;
  }
}
