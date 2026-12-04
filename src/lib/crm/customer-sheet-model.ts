// Sheet khách hàng (EXC-2027, spec mục 6–9) — luật THUẦN dùng chung cho lưới trên trình duyệt và action lưu theo lô:
// cột nào sửa được + kiểu ô, giá trị đang lưu của 1 ô, chữ hiện trên ô, đọc chữ người dùng gõ / dán, quyền từng ô,
// nhớ chế độ Danh sách / Sheet. Test: customer-sheet-model.test.ts.
import { customFieldColumnKey, customFieldIdOfColumn, formatCustomFieldCell, type CustomerColumnDef } from "@/lib/crm/customer-list-columns";
import { normalizePhone, parseDateCell } from "@/lib/crm/customer-excel";
import type { CustomerCan } from "@/lib/crm/customer-permissions";
import { parseSheetNumber } from "@/lib/sheet/sheet-number";
import { groupSelectOptions, sortNamesVi, uniqueIds, type GroupRef } from "@/lib/crm/customer-group-model";
import { isCustomerLinkField, normalizeCustomerLink } from "@/lib/crm/customer-links";
import { CONTACT_TYPES, contactTypeLabel, customerListTabOf, parseContactTypeCell } from "@/lib/crm/customer-profile";

/**
 * text = ô chữ · select = chọn 1 · multi = chọn nhiều · readonly = chỉ xem (cột tính ra / sửa ở trang khách) ·
 * location = vị trí trên bản đồ (EXC-2219): không gõ / dán / kéo điền, bấm ô mở hộp chọn vị trí, lưu như trang khách.
 */
export type SheetCellKind = "text" | "select" | "multi" | "readonly" | "location";

/** Cột sửa được trên Sheet → trường của khách (server action nhận đúng các key này + "cf:<id>"). */
export const SHEET_BASIC_COLUMNS = {
  name: "name",
  phone: "phone",
  email: "email",
  company: "company",
  address: "address",
  notes: "notes",
  tags: "tags",
  owner: "ownerId",
  leadSource: "leadSourceId",
} as const;
/** Hồ sơ khách dạng chữ (spec mục 6) — ghi qua cùng luật với updateCustomerProfile. */
export const SHEET_PROFILE_COLUMNS = { country: 100, province: 100, strengths: 5000, weaknesses: 5000 } as const;

/**
 * Cột CRM sửa được trên Sheet (EXC-2191) — cùng luật với panel Kanban: Nhóm khách (chọn 1), Product line (chọn nhiều — giá
 * trị = id sản phẩm nối bằng dấu phẩy), Stage khách hàng (chọn 1, không để trống — như moveCustomerStage).
 * EXC-2194: Loại liên hệ (chọn 1 trong CONTACT_TYPES, không để trống — cột NOT NULL, tab Khách hàng / B2B lọc theo nó).
 */
export const SHEET_CRM_COLUMNS = ["customerGroup", "productLines", "stage", "contactType"] as const;
export type SheetCrmColumn = (typeof SHEET_CRM_COLUMNS)[number];

export type SheetBasicColumn = keyof typeof SHEET_BASIC_COLUMNS;
export type SheetProfileColumn = keyof typeof SHEET_PROFILE_COLUMNS;

export const isBasicColumn = (key: string): key is SheetBasicColumn => Object.hasOwn(SHEET_BASIC_COLUMNS, key);
export const isProfileColumn = (key: string): key is SheetProfileColumn => Object.hasOwn(SHEET_PROFILE_COLUMNS, key);
export const isCrmColumn = (key: string): key is SheetCrmColumn => (SHEET_CRM_COLUMNS as readonly string[]).includes(key);
/** Cột ghi được trên Sheet (server kiểm lại cột lạ). Link Facebook / Google Maps (EXC-2195): ô chữ, luật ở customer-links.ts. */
export const isWritableSheetColumn = (key: string): boolean =>
  isBasicColumn(key) ||
  isProfileColumn(key) ||
  isCrmColumn(key) ||
  isCustomerLinkField(key) ||
  customFieldIdOfColumn(key) !== null;
/** Cột không được để trống (Tên, Stage, Loại liên hệ): xoá vùng bỏ qua cột này thay vì báo lỗi từng ô. */
export const isRequiredColumn = (key: string): boolean => key === "name" || key === "stage" || key === "contactType";

/** Danh sách id Product line → giá trị ô: bỏ trùng, sắp theo id (so 2 giá trị không phụ thuộc thứ tự tick); rỗng → null. */
export function productLineValue(ids: readonly string[]): string | null {
  const list = uniqueIds(ids.map((x) => x.trim()).filter(Boolean)).sort();
  return list.length ? list.join(",") : null;
}

/** Giá trị ô Product line → danh sách id. */
export function productLineIds(value: string | null | undefined): string[] {
  return (value ?? "").split(",").map((x) => x.trim()).filter(Boolean);
}

/** Cột hệ thống tự tính (số deal mở, tương tác gần nhất, mã, ngày tạo). */
const COMPUTED_COLUMNS = new Set(["openDeals", "lastTouch", "code", "createdAt"]);

export interface SheetField {
  id: string;
  name: string;
  type: string;
  options?: string | null;
}

export interface SheetColumn {
  key: string;
  label: string;
  kind: SheetCellKind;
  numeric?: boolean;
  /** Bề rộng cột (px). */
  width: number;
  /** Trường tuỳ chỉnh của cột "cf:<id>". */
  field?: SheetField;
  /** Ô chữ dài (ghi chú, địa chỉ…) — ô sửa cho xuống dòng bằng Alt+Enter. */
  long?: boolean;
}

const WIDTH: Record<string, number> = {
  name: 220, phone: 130, owner: 160, leadSource: 150, tags: 180, email: 200, company: 180, address: 220,
  notes: 240, strengths: 200, weaknesses: 200, lastTouch: 140, createdAt: 120, code: 110,
  customerGroup: 160, productLines: 220, stage: 160, contactType: 140, facebookUrl: 220, googleMapsUrl: 220, location: 220,
};
const CRM_KIND: Record<SheetCrmColumn, SheetCellKind> = { customerGroup: "select", productLines: "multi", stage: "select", contactType: "select" };
const LONG_TEXT = new Set(["address", "notes", "strengths", "weaknesses"]);

function fieldKind(type: string): SheetCellKind {
  if (type === "SELECT" || type === "CHECKBOX" || type === "USER") return "select";
  if (type === "MULTI_SELECT") return "multi";
  return "text";
}

/**
 * Cột của Sheet theo cột đang hiện ở Danh sách (giữ thứ tự, ẩn / hiện chung): cột "Nguồn" là ô chọn nguồn lead; cột tuỳ
 * chỉnh theo đúng kiểu trường; còn lại chỉ xem.
 */
export function buildSheetColumns(shown: readonly CustomerColumnDef[], fields: readonly SheetField[]): SheetColumn[] {
  const byId = new Map(fields.map((f) => [f.id, f]));
  const out: SheetColumn[] = [];
  for (const col of shown) {
    const fieldId = customFieldIdOfColumn(col.key);
    if (fieldId) {
      const field = byId.get(fieldId);
      if (field) out.push({ key: customFieldColumnKey(field.id), label: col.label, kind: fieldKind(field.type), width: 170, field, long: field.type === "TEXTAREA", numeric: field.type === "NUMBER" });
      continue;
    }
    if (col.key === "source") {
      out.push({ key: "leadSource", label: "Nguồn lead", kind: "select", width: WIDTH.leadSource });
      continue;
    }
    const kind: SheetCellKind = col.key === "location"
      ? "location"
      : isCrmColumn(col.key)
      ? CRM_KIND[col.key]
      : col.key === "owner" ? "select" : col.key === "tags" ? "multi"
      : isBasicColumn(col.key) || isProfileColumn(col.key) || isCustomerLinkField(col.key) ? "text" : "readonly";
    out.push({ key: col.key, label: col.label, kind, numeric: col.numeric, width: WIDTH[col.key] ?? (col.numeric ? 130 : 150), long: LONG_TEXT.has(col.key) });
  }
  return out;
}

// ---------- Giá trị của ô ----------

/** Phần dữ liệu khách Sheet đọc (khớp CustomerListItem). */
export interface SheetCustomer {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  company: string | null;
  address?: string | null;
  notes?: string | null;
  tags: string | null;
  owner: { id: string; name: string } | null;
  leadSource?: { id: string; name: string } | null;
  country?: string | null;
  province?: string | null;
  strengths?: string | null;
  weaknesses?: string | null;
  /** EXC-2191 — Nhóm khách, Stage (trang đã đổi khách chưa có stage → stage đầu), Product line đã dùng. */
  customerGroupId?: string | null;
  customerStageId?: string | null;
  productLines?: readonly { productId: string; product?: { name: string } | null }[];
  /** EXC-2195 — Link Facebook / Link Google Maps. */
  facebookUrl?: string | null;
  googleMapsUrl?: string | null;
  /** EXC-2194 — CUSTOMER / B2B. */
  contactType?: string | null;
  /** EXC-2219 — ghim trên bản đồ (null = chưa đặt). */
  latitude?: number | null;
  longitude?: number | null;
}

/** Danh mục để đổi id ↔ chữ của ô chọn. */
export interface SheetLookups {
  /** Người chọn làm PIC / trường Người dùng (thành viên space, không bot / admin). */
  members: readonly { id: string; name: string }[];
  sources: readonly { id: string; name: string; active: boolean }[];
  /** Nhóm khách của space (cả nhóm ngừng dùng — chỉ hiện khi đang là giá trị của ô). */
  groups?: readonly GroupRef[];
  /** Danh mục Product line; không có → ô chỉ có tên đang lưu. */
  productLines?: readonly { id: string; name: string }[];
  /** Stage theo thứ tự cột Kanban; không có → người xem không dùng được Kanban (không có cột Stage). */
  stages?: readonly { id: string; name: string }[];
}

/** Giá trị đang lưu của 1 ô ghi được (id với ô chọn; null = trống). Cột chỉ xem → null. */
export function storedValue(c: SheetCustomer, key: string, fieldValues: Readonly<Record<string, Record<string, string>>>): string | null {
  const fieldId = customFieldIdOfColumn(key);
  const v = fieldId
    ? fieldValues[c.id]?.[fieldId]
    : key === "owner"
      ? c.owner?.id
      : key === "leadSource"
        ? c.leadSource?.id
          : key === "customerGroup"
            ? c.customerGroupId
            : key === "stage"
              ? c.customerStageId
              : key === "productLines"
                ? productLineValue((c.productLines ?? []).map((p) => p.productId))
                : key === "contactType"
                  ? c.contactType
                  : isBasicColumn(key) || isProfileColumn(key) || isCustomerLinkField(key)
            ? (c as unknown as Record<string, string | null | undefined>)[key]
            : null;
  return v == null || v === "" ? null : v;
}

/** Hai giá trị ô như nhau (null / "" là trống). */
export const sameValue = (a: string | null | undefined, b: string | null | undefined) => (a || null) === (b || null);

/** Tag "a, b,,a" → ["a", "b"] (bỏ trống, bỏ trùng không phân biệt hoa thường). */
export function splitTags(raw: string | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of (raw ?? "").split(/[,\n]/)) {
    const t = part.trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

/** Chữ hiện trên ô (cũng là chữ khi Ctrl+C / kéo điền). `current` = khách của dòng (tên PIC đã rời space). */
export function displayValue(col: SheetColumn, value: string | null, lookups: SheetLookups, current?: SheetCustomer): string {
  if (!value) return "";
  if (col.field) {
    if (col.field.type === "USER") return lookups.members.find((m) => m.id === value)?.name ?? value;
    return formatCustomFieldCell(col.field.type, value);
  }
  switch (col.key) {
    case "owner":
      return lookups.members.find((m) => m.id === value)?.name ?? (current?.owner?.id === value ? current.owner.name : "");
    case "leadSource":
      return lookups.sources.find((s) => s.id === value)?.name ?? (current?.leadSource?.id === value ? current.leadSource.name : "");
    case "tags":
      return splitTags(value).join(", ");
    case "customerGroup":
      return lookups.groups?.find((g) => g.id === value)?.name ?? "";
    case "stage":
      return lookups.stages?.find((st) => st.id === value)?.name ?? "";
    case "productLines":
      return productLineNames(value, lookups, current).join(", ");
    case "contactType":
      return contactTypeLabel(value) || value;
    default:
      return value;
  }
}

/** Tên Product line của ô (ABC tiếng Việt như thẻ Kanban); id không có trong danh mục → tên đang lưu của khách. */
export function productLineNames(value: string | null, lookups: SheetLookups, current?: SheetCustomer): string[] {
  const names: string[] = [];
  for (const id of productLineIds(value)) {
    const name = lookups.productLines?.find((p) => p.id === id)?.name ?? current?.productLines?.find((p) => p.productId === id)?.product?.name;
    if (name) names.push(name);
  }
  return sortNamesVi(names);
}

/** Chữ ban đầu khi sửa ô chữ (F2 / nhấp đúp): ngày dd/mm/yyyy, số giữ nguyên. */
export function editText(col: SheetColumn, value: string | null): string {
  if (!value) return "";
  if (col.field?.type === "DATE") return formatCustomFieldCell("DATE", value);
  return value;
}

// ---------- Lựa chọn của ô chọn ----------

export interface SheetOption {
  value: string;
  label: string;
}

const EMPTY_LABEL: Record<string, string> = { owner: "Chưa gán", leadSource: "Chưa gán" };

function fieldOptions(field: SheetField): string[] {
  if (!field.options) return [];
  try {
    const parsed: unknown = JSON.parse(field.options);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * Lựa chọn trong ô chọn / chọn nhiều (lựa chọn đầu = để trống với ô chọn 1). Nguồn lead ngừng dùng chỉ hiện
 * khi đang là giá trị của ô (như panel khách).
 */
export function cellOptions(col: SheetColumn, lookups: SheetLookups, current: string | null): SheetOption[] {
  const empty = { value: "", label: EMPTY_LABEL[col.key] ?? "Trống" };
  if (col.field) {
    switch (col.field.type) {
      case "CHECKBOX":
        return [empty, { value: "true", label: "Có" }, { value: "false", label: "Không" }];
      case "USER":
        return [empty, ...lookups.members.map((m) => ({ value: m.id, label: m.name }))];
      case "MULTI_SELECT":
        return fieldOptions(col.field).map((o) => ({ value: o, label: o }));
      default:
        return [empty, ...fieldOptions(col.field).map((o) => ({ value: o, label: o }))];
    }
  }
  switch (col.key) {
    case "owner":
      return [empty, ...lookups.members.map((m) => ({ value: m.id, label: m.name }))];
    case "leadSource":
      return [empty, ...lookups.sources.filter((s) => s.active || s.id === current).map((s) => ({ value: s.id, label: s.name }))];
    case "customerGroup":
      return groupSelectOptions(lookups.groups ?? [], current);
    case "stage":
      // Không có lựa chọn trống: khách luôn ở 1 stage (chưa xếp = stage đầu).
      return (lookups.stages ?? []).map((st) => ({ value: st.id, label: st.name }));
    case "productLines":
      return (lookups.productLines ?? []).map((p) => ({ value: p.id, label: p.name }));
    case "contactType":
      // Không có lựa chọn trống (như Stage).
      return CONTACT_TYPES.map((t) => ({ value: t.value, label: t.label }));
    default:
      return [];
  }
}

// ---------- Đọc chữ người dùng gõ / dán ----------

/** `warning` = phần bị bỏ qua nhưng vẫn lưu phần còn lại (vd tên Product line không có trong danh mục). */
export type ParsedCell = { ok: true; value: string | null; warning?: string } | { ok: false; error: string };

export const STAGE_REQUIRED = "Stage khách hàng không được để trống — chọn một stage";
/** Câu báo khi lưu Stage lỗi (spec EXC-2191 mục 7). */
export const stageSaveFailed = (customerName: string) => `Chưa đổi được stage của ${customerName}, thử lại`;

export const CONTACT_TYPE_REQUIRED = "Loại liên hệ không được để trống — chọn Khách hàng hoặc B2B";
export const CONTACT_TYPE_INVALID = "Loại liên hệ chỉ nhận Khách hàng hoặc B2B";

/**
 * Câu báo khi ô Loại liên hệ đổi làm khách sang tab kia (EXC-2194 mục 2, AC3) — dòng vẫn ở chỗ cũ tới khi tải lại /
 * chuyển tab. Không đổi tab → null.
 */
export function contactTypeMoveNotice(oldType: string | null | undefined, newType: string | null | undefined, count = 1): string | null {
  if (!newType || customerListTabOf(oldType) === customerListTabOf(newType)) return null;
  const tab = customerListTabOf(newType) === "b2b" ? "B2B" : "Khách hàng";
  return count > 1 ? `Đã chuyển ${count} khách sang tab ${tab}` : `Đã chuyển sang tab ${tab}`;
}

export const NO_SUCH_OPTION = "Không có lựa chọn này";
const norm = (s: string) => s.normalize("NFC").trim().toLowerCase().replace(/\s+/g, " ");

/** Khớp chữ với nhãn lựa chọn (không phân biệt hoa thường, spec mục 6). */
function matchOption(options: readonly SheetOption[], text: string): SheetOption | undefined {
  const needle = norm(text);
  return options.find((o) => norm(o.label) === needle) ?? options.find((o) => o.value !== "" && norm(o.value) === needle);
}

const CHECKBOX_TRUE = new Set(["có", "co", "x", "true", "1", "yes", "đúng"]);
const CHECKBOX_FALSE = new Set(["không", "khong", "false", "0", "no", "sai"]);

/**
 * Chữ gõ / dán vào ô → giá trị để lưu (id với ô chọn). Ô trống = xoá giá trị (trừ Tên). Luật độ dài, SĐT trùng, quyền:
 * server kiểm (báo lỗi từng ô).
 */
export function parseCellText(col: SheetColumn, raw: string, lookups: SheetLookups, current: string | null = null): ParsedCell {
  const text = raw.trim();
  if (col.kind === "readonly") return { ok: false, error: "Cột này không sửa được" };
  if (col.kind === "location") return { ok: false, error: SHEET_LOCATION_HINT };
  if (col.key === "name") return text ? { ok: true, value: text } : { ok: false, error: "Tên khách hàng không được để trống" };
  if (col.key === "stage" && !text) return { ok: false, error: STAGE_REQUIRED };
  if (col.key === "contactType") {
    // Spec EXC-2194 AC2: xoá ô thì giữ giá trị cũ; nhận nhãn hoặc mã như ô Excel (không phân biệt dấu / hoa thường).
    if (!text) return current ? { ok: true, value: current } : { ok: false, error: CONTACT_TYPE_REQUIRED };
    const type = parseContactTypeCell(text);
    return type ? { ok: true, value: type } : { ok: false, error: CONTACT_TYPE_INVALID };
  }
  if (!text) return { ok: true, value: null };
  if (isCustomerLinkField(col.key)) return normalizeCustomerLink(text);
  if (col.key === "productLines") return parseProductLines(text, cellOptions(col, lookups, current));
  const field = col.field;
  if (field) {
    switch (field.type) {
      case "NUMBER": {
        const n = parseSheetNumber(text);
        if (!n.ok) return { ok: false, error: n.error };
        return { ok: true, value: n.value === null ? null : String(n.value) };
      }
      case "DATE": {
        const ymd = parseDateCell(text);
        return ymd ? { ok: true, value: ymd } : { ok: false, error: "Ngày không hợp lệ — nhập dạng dd/mm/yyyy" };
      }
      case "CHECKBOX": {
        const t = norm(text);
        if (CHECKBOX_TRUE.has(t)) return { ok: true, value: "true" };
        if (CHECKBOX_FALSE.has(t)) return { ok: true, value: "false" };
        return { ok: false, error: NO_SUCH_OPTION };
      }
      case "MULTI_SELECT": {
        const options = cellOptions(col, lookups, current);
        const picked: string[] = [];
        for (const part of text.split(",")) {
          if (!part.trim()) continue;
          const hit = matchOption(options, part);
          if (!hit) return { ok: false, error: `${NO_SUCH_OPTION}: "${part.trim().slice(0, 60)}"` };
          if (!picked.includes(hit.value)) picked.push(hit.value);
        }
        return { ok: true, value: picked.length ? picked.join(",") : null };
      }
      default:
        if (col.kind === "select") {
          const hit = matchOption(cellOptions(col, lookups, current), text);
          return hit ? { ok: true, value: hit.value || null } : { ok: false, error: NO_SUCH_OPTION };
        }
        return { ok: true, value: text };
    }
  }
  if (col.kind === "select") {
    const hit = matchOption(cellOptions(col, lookups, current), text);
    return hit ? { ok: true, value: hit.value || null } : { ok: false, error: NO_SUCH_OPTION };
  }
  if (col.key === "tags") {
    const tags = splitTags(text);
    return { ok: true, value: tags.length ? tags.join(", ") : null };
  }
  return { ok: true, value: text };
}

/**
 * Chữ dán vào ô Product line: nhiều tên ngăn bằng dấu phẩy / xuống dòng (spec EXC-2191 mục 7, AC5). Tên khớp → lưu; tên
 * không có trong danh mục → bỏ qua và báo; không tên nào khớp → ô lỗi như ô chọn khác.
 */
function parseProductLines(text: string, options: readonly SheetOption[]): ParsedCell {
  const picked: string[] = [];
  const missing: string[] = [];
  for (const part of text.split(/[,\n]/)) {
    const name = part.trim();
    if (!name) continue;
    const hit = matchOption(options, name);
    if (hit) picked.push(hit.value);
    else if (!missing.some((m) => norm(m) === norm(name))) missing.push(name.slice(0, 60));
  }
  const list = missing.map((m) => `"${m}"`).join(", ");
  if (picked.length === 0) {
    return missing.length ? { ok: false, error: `Không có Product line ${list}` } : { ok: true, value: null };
  }
  const value = productLineValue(picked);
  return missing.length ? { ok: true, value, warning: `Không có Product line ${list} — đã bỏ qua` } : { ok: true, value };
}

// ---------- Quyền từng ô ----------

export const SHEET_NO_EDIT = "Bạn chưa có quyền sửa khách này — nhờ Quản lý space";
export const SHEET_NO_REASSIGN = "Đổi PIC cần quyền “Sửa khách hàng của người khác” — nhờ Quản lý space";
export const SHEET_COMPUTED = "Cột này hệ thống tự tính — không sửa được";
export const SHEET_PANEL_ONLY = "Cột này sửa trong trang chi tiết khách";
/** Ô Vị trí không nhận chữ gõ / dán (spec EXC-2219 mục 7). */
export const SHEET_LOCATION_HINT = "Bấm vào ô Vị trí để chọn trên bản đồ";

/** Ô chỉ đổi qua hộp thoại (Vị trí — EXC-2219) — dán / kéo điền / xoá vùng / gõ chữ bỏ qua ô này. */
export const isPickerOnlyColumn = (col: Pick<SheetColumn, "kind">): boolean => col.kind === "location";

/** Lý do ô chỉ xem (null = sửa được). */
export function cellLockReason(col: SheetColumn, can: CustomerCan): string | null {
  if (col.kind === "readonly") return COMPUTED_COLUMNS.has(col.key) ? SHEET_COMPUTED : SHEET_PANEL_ONLY;
  if (!can.edit) return SHEET_NO_EDIT;
  if (col.key === "owner" && !can.reassign) return SHEET_NO_REASSIGN;
  return null;
}

// ---------- Lưu theo lô ----------

/** Số ô tối đa của 1 lần gọi lưu (spec mục 11) — nhiều hơn thì chia nhiều lần. */
export const SHEET_SAVE_MAX = 500;

export function chunkCells<T>(cells: readonly T[], size = SHEET_SAVE_MAX): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < cells.length; i += size) out.push(cells.slice(i, i + size));
  return out;
}

/** Câu báo sau khi dán / kéo điền nhiều ô (spec mục 7). */
export function saveSummary(saved: number, failed: number): string {
  if (failed === 0) return `Đã lưu ${saved} ô`;
  return `Đã lưu ${saved} ô, ${failed} ô lỗi — xem ô tô đỏ`;
}

export const SHEET_RETRY = "Chưa lưu được — thử lại";

/**
 * SĐT trùng khách khác trong space: chỉ xét SĐT đọc được (9–11 chữ số, như import Excel); SĐT lạ không so.
 * `taken` = SĐT chuẩn hoá → khách đang dùng. `currentPhone` = SĐT đang lưu của chính khách: ghi lại đúng số đó
 * (vd Ctrl+Z trả SĐT cũ, dữ liệu cũ vốn đã trùng) không tính là trùng. Trả tên khách trùng hoặc null.
 */
export function phoneConflict(
  phone: string | null,
  customerId: string,
  taken: ReadonlyMap<string, { id: string; name: string }>,
  currentPhone?: string | null,
): string | null {
  const key = phone ? normalizePhone(phone) : null;
  if (!key) return null;
  if (currentPhone && normalizePhone(currentPhone) === key) return null;
  const other = taken.get(key);
  return other && other.id !== customerId ? other.name : null;
}

// ---------- Nhớ chế độ Danh sách / Sheet ----------

export type CustomerView = "list" | "sheet";

/** localStorage — tách theo space và người dùng (spec mục 6, G3). */
export const customerViewStorageKey = (spaceId: string, userId: string) => `crm.customers.view:${spaceId}:${userId}`;
export const parseCustomerView = (raw: string | null | undefined): CustomerView => (raw === "sheet" ? "sheet" : "list");
