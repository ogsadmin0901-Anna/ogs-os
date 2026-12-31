// OGS-271 — tab "Working link" của màn Khách hàng: link file làm việc (Drive, Sheet, Slides…) của từng khách, như bảng "Working link" ở
// Notion OGS | Clients. THUẦN (server + client + test) — test: customer-working-link-model.test.ts. Lớp DB: customer-working-link-server.ts.
// Thao tác ghi: src/actions/customer-working-links.ts (dòng) + customer-working-link-columns.ts (cột). Mọi luật quyền kiểm Ở MÁY CHỦ mỗi lượt.
//  - Cột linh hoạt như Notion (Anna bổ sung 26/12): cấu hình cột dùng chung mọi khách — customer-working-link-column-model.ts. Dữ liệu 1 dòng:
//    Name, URL ở cột thật (bắt buộc); các ô khác ở JSON `values` (id cột → giá trị); cờ `internal` = ô Source đang là lựa chọn Internal
//    (tính lại mỗi lần lưu — để lọc dòng Internal NGAY trong câu truy vấn).
//  - Quyền (spec mục 8, PO chốt 26/12) — luôn kèm điều kiện "xem được khách" (phạm vi vai customerViewWhere, kiểm ở máy chủ):
//      Xem dòng External: ai xem được khách. Xem dòng Internal: CEO, PIC của khách (ownerId), người thêm dòng — Finance / Manager / Admin
//      không phải 3 nhóm này thì không thấy.
//      Thêm: ai xem được khách, trừ Finance. Sửa / đổi trạng thái: người thêm, PIC, CEO, Manager. Xoá: người thêm, CEO, Admin (vai quản trị
//      hệ thống). Sửa / đổi trạng thái / xoá đều cần xem được dòng đó.
//  - Mặc định chỉ hiện dòng Status = Active; lọc theo mọi cột Select / Multi-select ở trình duyệt (máy chủ đã cắt dòng Internal).

import type { Prisma } from "@prisma/client";
import {
  columnByKey,
  hasOptions,
  isConfigId,
  isValidDate,
  optionByKey,
  type WorkingLinkColumn,
} from "@/lib/crm/customer-working-link-column-model";

export const WORKING_LINK_MSG = {
  notFound: "Không tìm thấy link này — tải lại trang",
  statusInvalid: "Status không hợp lệ",
  addDenied: "Tài chính chỉ xem Working link, không thêm được",
  editDenied: "Chỉ người thêm, PIC của khách, CEO hoặc Quản lý kinh doanh sửa được link này",
  deleteDenied: "Chỉ người thêm, CEO hoặc quản trị hệ thống xoá được link này",
  /** OGS-359: URL trùng trong cùng khách — không nêu tên dòng đã có (không lộ dòng Internal người thêm không được xem). */
  duplicate: "Link này đã có ở khách này",
} as const;

/** Lỗi 1 ô của form → câu lỗi máy chủ (có tên cột — bảng serverErrors dịch theo mẫu "{column}: …"). */
// "duplicate" (OGS-359): chỉ form gắn vào ô URL khi máy chủ báo WORKING_LINK_MSG.duplicate — máy chủ không trả mã này.
export type WorkingLinkCellError = "required" | "select" | "multi" | "url" | "number" | "date" | "duplicate";
export const workingLinkCellMessage = (code: WorkingLinkCellError, column: string): string => {
  switch (code) {
    case "required":
      return `${column}: cần nhập`;
    case "select":
      return `${column}: cần chọn 1 lựa chọn`;
    case "multi":
      return `${column}: cần chọn ít nhất 1 lựa chọn`;
    case "url":
      return `${column}: link phải bắt đầu bằng http:// hoặc https://`;
    case "number":
      return `${column}: phải là số`;
    case "date":
      return `${column}: ngày không hợp lệ`;
    case "duplicate":
      return `${column}: ${WORKING_LINK_MSG.duplicate.toLowerCase()}`;
  }
};

export const WORKING_LINK_NAME_MAX = 300;
export const WORKING_LINK_URL_MAX = 2048;
export const WORKING_LINK_TEXT_MAX = 2000;

// ---------- Quyền ----------

/** Người gọi (vai lấy mới mỗi lượt ở máy chủ). */
export interface WorkingLinkActor {
  userId: string;
  /** Có vai CEO (v63_ceo…) — Admin hệ thống không tự tính là CEO ở đây. */
  isCeo: boolean;
  /** Vai quản trị hệ thống (User.role ADMIN hoặc role isAdmin). */
  isAdmin: boolean;
  /** Commercial Manager (không tính Finance). */
  isManager: boolean;
  /** Finance (chỉ xem hồ sơ khách — isCustomerReadOnly). */
  isFinance: boolean;
}

export interface WorkingLinkFacts {
  /** Ô Source = Internal. */
  internal: boolean;
  createdById: string | null;
}

const isCreator = (actor: WorkingLinkActor, link: WorkingLinkFacts) => link.createdById !== null && link.createdById === actor.userId;
const isPic = (actor: WorkingLinkActor, customerOwnerId: string | null) => customerOwnerId !== null && customerOwnerId === actor.userId;

/**
 * Thấy mọi dòng Internal của khách này (CEO hoặc PIC). Người thêm chỉ thấy dòng Internal của chính mình. OGS-356 (bảng quyền Client Studio):
 * Tài chính không thấy dòng Internal, kể cả khi là PIC.
 */
export const seesAllInternal = (actor: WorkingLinkActor, customerOwnerId: string | null): boolean =>
  actor.isCeo || (!actor.isFinance && isPic(actor, customerOwnerId));

/** Xem được 1 dòng (người gọi đã xem được khách). */
export function canSeeWorkingLink(actor: WorkingLinkActor, customerOwnerId: string | null, link: WorkingLinkFacts): boolean {
  if (!link.internal) return true;
  if (actor.isFinance && !actor.isCeo) return false;
  return seesAllInternal(actor, customerOwnerId) || isCreator(actor, link);
}

/** Thêm dòng: ai xem được khách, trừ Finance. */
export const canAddWorkingLink = (actor: WorkingLinkActor): boolean => !actor.isFinance;

/**
 * Sửa / đổi trạng thái: người thêm, CEO, Manager — phải xem được dòng. OGS-356 (bảng quyền Client Studio, Anna chốt 28/12): Staff chỉ sửa link
 * mình thêm (bỏ quyền sửa của PIC — PIC là Manager vẫn sửa được nhờ vai Manager); Tài chính chỉ xem.
 */
export function canEditWorkingLink(actor: WorkingLinkActor, customerOwnerId: string | null, link: WorkingLinkFacts): boolean {
  if (actor.isFinance && !actor.isCeo) return false;
  if (!canSeeWorkingLink(actor, customerOwnerId, link)) return false;
  return isCreator(actor, link) || actor.isCeo || actor.isManager;
}

/** Xoá: người thêm, CEO, Admin — phải xem được dòng (dòng Internal: Admin chỉ xoá khi cũng là CEO / PIC / người thêm). */
export function canDeleteWorkingLink(actor: WorkingLinkActor, customerOwnerId: string | null, link: WorkingLinkFacts): boolean {
  if (!canSeeWorkingLink(actor, customerOwnerId, link)) return false;
  return isCreator(actor, link) || actor.isCeo || actor.isAdmin;
}

/**
 * Điều kiện Prisma cắt dòng Internal ngay khi lấy danh sách (cùng luật canSeeWorkingLink). {} = thấy hết. Luôn gộp AND với customerId.
 */
export function workingLinkVisibleWhere(actor: WorkingLinkActor, customerOwnerId: string | null): Prisma.CustomerWorkingLinkWhereInput {
  if (seesAllInternal(actor, customerOwnerId)) return {};
  return { OR: [{ internal: false }, { createdById: actor.userId }] };
}

/**
 * OGS-359 — điều kiện Prisma cắt dòng Internal khi lấy link của NHIỀU khách (chế độ Tất cả khách): cùng luật canSeeWorkingLink, tính theo
 * PIC của từng khách (customer.ownerId). CEO thấy hết; Tài chính không thấy dòng Internal; còn lại: dòng External, dòng mình thêm, dòng
 * của khách mình là PIC. Luôn gộp AND với customerId ∈ khách người xem thấy.
 */
export function workingLinkVisibleWhereAnyCustomer(actor: WorkingLinkActor): Prisma.CustomerWorkingLinkWhereInput {
  if (actor.isCeo) return {};
  if (actor.isFinance) return { internal: false };
  return { OR: [{ internal: false }, { createdById: actor.userId }, { customer: { ownerId: actor.userId } }] };
}

// ---------- Giá trị ô ----------

/** Giá trị 1 ô: chữ (Text / URL / Date "YYYY-MM-DD" / id lựa chọn Select), số, tick, danh sách id (Multi-select / Person). */
export type WorkingLinkCell = string | number | boolean | string[] | null;

/** Chỉ nhận link http(s) đầy đủ (có tên máy, không có khoảng trắng). Giữ nguyên link người dán (chỉ bỏ khoảng trắng 2 đầu). */
export function isHttpUrl(value: string): boolean {
  if (!/^https?:\/\/\S+$/i.test(value)) return false;
  try {
    const u = new URL(value);
    return (u.protocol === "http:" || u.protocol === "https:") && u.hostname.length > 0;
  } catch {
    return false;
  }
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/**
 * OGS-359 — dạng so trùng của URL (chỉ để so, link lưu giữ nguyên): bỏ khoảng trắng 2 đầu, chữ thường ở giao thức + tên miền (phần trước
 * dấu "/" đầu tiên của đường dẫn), bỏ dấu "/" ở cuối. Phần đường dẫn / tham số giữ nguyên hoa thường.
 *   "https://A.com/x" và " https://a.com/x/ " → "https://a.com/x".
 */
export function normalizeWorkingLinkUrl(url: string): string {
  const s = url.trim();
  const m = /^([a-z][a-z0-9+.-]*:\/\/)([^/?#]*)(.*)$/i.exec(s);
  const out = m ? `${m[1].toLowerCase()}${m[2].toLowerCase()}${m[3]}` : s;
  return out.replace(/\/+$/, "");
}

/** URL đã có trong danh sách URL (các dòng khác của cùng khách, tính cả Closed / Internal) theo dạng so trùng. */
export function hasDuplicateWorkingLinkUrl(url: string, others: readonly string[]): boolean {
  const key = normalizeWorkingLinkUrl(url);
  return others.some((o) => normalizeWorkingLinkUrl(o) === key);
}

/** Giá trị lưu trong JSON → giá trị sạch theo kiểu cột HIỆN TẠI (lựa chọn đã xoá / sai kiểu → trống). */
export function readCell(column: Pick<WorkingLinkColumn, "type" | "options">, raw: unknown): WorkingLinkCell {
  if (raw === null || raw === undefined) return null;
  switch (column.type) {
    case "TEXT":
    case "URL":
      return typeof raw === "string" && raw !== "" ? raw : null;
    case "NUMBER":
      return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
    case "DATE":
      return typeof raw === "string" && isValidDate(raw) ? raw : null;
    case "CHECKBOX":
      return raw === true;
    case "SELECT":
      return typeof raw === "string" && column.options.some((o) => o.id === raw) ? raw : null;
    case "MULTI_SELECT": {
      const ids = strings(raw).filter((id) => column.options.some((o) => o.id === id));
      return ids.length > 0 ? [...new Set(ids)] : null;
    }
    case "PERSON": {
      const ids = strings(raw);
      return ids.length > 0 ? [...new Set(ids)] : null;
    }
    // OGS-431: id Brand (customer_brand) — giữ cả Brand đã ẩn / không còn (giao diện hiện "—" nếu không có tên).
    case "BRAND":
      return isConfigId(raw) ? raw : null;
    default:
      return null;
  }
}

/** 1 dòng gửi ra giao diện (đã cắt dòng Internal không được xem; cờ quyền tính ở máy chủ). */
export interface WorkingLinkRow {
  id: string;
  name: string;
  url: string;
  /** Ô của các cột khác Name / URL / Created time (id cột → giá trị sạch). */
  cells: Record<string, WorkingLinkCell>;
  createdByName: string | null;
  /** ISO. */
  createdAt: string;
  canEdit: boolean;
  canDelete: boolean;
}

/**
 * Dữ liệu 1 bảng link (máy chủ → giao diện) — dùng chung cho Working link của khách và Working File của Tài chính / Nhân sự (OGS-302,
 * bảng src/components/working-links/working-link-board.tsx). Máy chủ đã lọc dòng + tính cờ quyền.
 */
export interface WorkingLinkBoardData {
  /** Mọi cột (kể cả cột ẩn), đúng thứ tự. */
  columns: WorkingLinkColumn[];
  rows: WorkingLinkRow[];
  /** Người chọn được ở cột Person + người đang được gắn ở các dòng. */
  people: { id: string; name: string }[];
  /** Người xem thêm được dòng. */
  canAdd: boolean;
  /** Sửa được cấu hình cột. */
  canConfigure: boolean;
  /** Có hơn 500 dòng — chỉ gửi 500 dòng mới nhất. */
  truncated: boolean;
}

/**
 * Dữ liệu tab cho 1 khách. people = thành viên space + người đang được gắn; canAdd = ai xem được khách, trừ Finance; canConfigure = CEO,
 * Manager.
 */
export interface CustomerWorkingLinks extends WorkingLinkBoardData {
  customer: { id: string; name: string; code: string | null };
}

/** Giá trị ô của 1 dòng theo cột (Name / URL / Created time lấy từ cột thật). */
export function rowCell(column: Pick<WorkingLinkColumn, "id" | "key" | "type">, row: Pick<WorkingLinkRow, "name" | "url" | "cells" | "createdAt">): WorkingLinkCell {
  if (column.key === "name") return row.name;
  if (column.key === "url") return row.url;
  if (column.type === "CREATED_TIME") return row.createdAt;
  return row.cells[column.id] ?? null;
}

// ---------- Dữ liệu form ----------

/** Form Thêm / Sửa: id cột → giá trị đang nhập (chữ thô cho Number / Date). Cột Created time không có ô. */
export type WorkingLinkDraft = Record<string, unknown>;

/** Cột có ô nhập trong form (mọi cột trừ Created time, kể cả cột đang ẩn). */
export const editableColumns = (columns: readonly WorkingLinkColumn[]): WorkingLinkColumn[] => columns.filter((c) => c.type !== "CREATED_TIME");

/** Form trống: Status = Active. */
export function emptyWorkingLinkDraft(columns: readonly WorkingLinkColumn[]): WorkingLinkDraft {
  const status = columnByKey(columns, "status");
  const active = optionByKey(status, "active");
  const d: WorkingLinkDraft = {};
  for (const c of editableColumns(columns)) {
    if (c.type === "CHECKBOX") d[c.id] = false;
    else if (c.type === "MULTI_SELECT" || c.type === "PERSON") d[c.id] = [];
    else d[c.id] = "";
  }
  if (status && active) d[status.id] = active.id;
  return d;
}

/** Form Sửa từ 1 dòng. */
export function draftFromRow(columns: readonly WorkingLinkColumn[], row: WorkingLinkRow): WorkingLinkDraft {
  const d = emptyWorkingLinkDraft(columns);
  for (const c of editableColumns(columns)) {
    const v = rowCell(c, row);
    if (v === null) {
      if (c.key === "status") d[c.id] = "";
      continue;
    }
    d[c.id] = typeof v === "number" ? String(v) : Array.isArray(v) ? [...v] : v;
  }
  return d;
}

/** Ô bắt buộc: Name, URL, Source; Type khi còn là Select / Multi-select có lựa chọn. */
export const isRequiredWorkingLinkColumn = (c: WorkingLinkColumn): boolean =>
  c.key === "name" || c.key === "url" || c.key === "source" || (c.key === "type" && hasOptions(c.type) && c.options.length > 0);

/** Lỗi từng ô (id cột → mã lỗi; rỗng = hợp lệ). */
export function workingLinkErrors(columns: readonly WorkingLinkColumn[], raw: unknown): Record<string, WorkingLinkCellError> {
  const d = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const errors: Record<string, WorkingLinkCellError> = {};
  for (const c of editableColumns(columns)) {
    const v = d[c.id];
    const required = isRequiredWorkingLinkColumn(c);
    const text = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
    switch (c.type) {
      case "TEXT":
        if (required && !text) errors[c.id] = "required";
        break;
      case "URL":
        if (!text) {
          if (required) errors[c.id] = "required";
        } else if (text.length > WORKING_LINK_URL_MAX || !isHttpUrl(text)) errors[c.id] = "url";
        break;
      case "NUMBER":
        if (text && !Number.isFinite(Number(text.replace(/,/g, "")))) errors[c.id] = "number";
        break;
      case "DATE":
        if (text && !isValidDate(text)) errors[c.id] = "date";
        break;
      case "SELECT":
        if (required && !(typeof v === "string" && c.options.some((o) => o.id === v))) errors[c.id] = "select";
        break;
      case "MULTI_SELECT":
        if (required && !strings(v).some((id) => c.options.some((o) => o.id === id))) errors[c.id] = "multi";
        break;
      case "BRAND":
        // Không bắt buộc; máy chủ kiểm thêm Brand có thật + chưa ẩn (src/actions/working-files.ts).
        if (text && !isConfigId(text)) errors[c.id] = "select";
        break;
      default:
        break;
    }
  }
  return errors;
}

export interface WorkingLinkInput {
  name: string;
  url: string;
  /** Ô các cột khác (id cột → giá trị lưu); ô trống không có khoá. */
  values: Record<string, Exclude<WorkingLinkCell, null>>;
  /** Ô Source = Internal. */
  internal: boolean;
}

/**
 * Dữ liệu form → giá trị lưu. `existing` = ô đang lưu của dòng (Sửa): cột không có trong form giữ nguyên giá trị cũ. Status trống / sai
 * → Active. Lỗi → câu lỗi của ô đầu tiên sai (theo thứ tự cột).
 */
export function parseWorkingLinkInput(
  columns: readonly WorkingLinkColumn[],
  raw: unknown,
  existing?: { name: string; url: string; values: Record<string, unknown> },
): { value: WorkingLinkInput } | { error: string } {
  const given = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const editable = editableColumns(columns);
  const merged: Record<string, unknown> = {};
  for (const c of editable) {
    if (Object.prototype.hasOwnProperty.call(given, c.id)) merged[c.id] = given[c.id];
    else if (existing) merged[c.id] = c.key === "name" ? existing.name : c.key === "url" ? existing.url : existing.values[c.id];
  }
  const status = columnByKey(columns, "status");
  const active = optionByKey(status, "active");
  if (status && active && !(typeof merged[status.id] === "string" && status.options.some((o) => o.id === merged[status.id]))) merged[status.id] = active.id;
  const errors = workingLinkErrors(columns, merged);
  const firstBad = editable.find((c) => errors[c.id]);
  if (firstBad) return { error: workingLinkCellMessage(errors[firstBad.id], firstBad.name) };

  let name = "";
  let url = "";
  const values: WorkingLinkInput["values"] = {};
  for (const c of editable) {
    const v = merged[c.id];
    const text = typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "";
    if (c.key === "name") {
      name = text.slice(0, WORKING_LINK_NAME_MAX);
      continue;
    }
    if (c.key === "url") {
      url = text;
      continue;
    }
    switch (c.type) {
      case "TEXT":
        if (text) values[c.id] = text.slice(0, WORKING_LINK_TEXT_MAX);
        break;
      case "URL":
        if (text) values[c.id] = text;
        break;
      case "NUMBER":
        if (text) values[c.id] = Number(text.replace(/,/g, ""));
        break;
      case "DATE":
        if (text) values[c.id] = text;
        break;
      case "CHECKBOX":
        if (v === true) values[c.id] = true;
        break;
      case "SELECT":
        if (typeof v === "string" && c.options.some((o) => o.id === v)) values[c.id] = v;
        break;
      case "MULTI_SELECT": {
        const picked = new Set(strings(v));
        const ids = c.options.filter((o) => picked.has(o.id)).map((o) => o.id);
        if (ids.length > 0) values[c.id] = ids;
        break;
      }
      case "PERSON": {
        const ids = [...new Set(strings(v).filter((id) => id.length > 0 && id.length <= 40))].slice(0, 50);
        if (ids.length > 0) values[c.id] = ids;
        break;
      }
      case "BRAND":
        if (text) values[c.id] = text;
        break;
      default:
        break;
    }
  }
  const source = columnByKey(columns, "source");
  const internalOpt = optionByKey(source, "internal");
  const internal = !!source && !!internalOpt && values[source.id] === internalOpt.id;
  return { value: { name, url, values, internal } };
}

// ---------- Bảng + lọc ----------

/** Lọc: id cột Select / Multi-select → id lựa chọn ("" / không có = mọi giá trị). */
export type WorkingLinkFilter = Record<string, string>;

/** Cột có ô lọc: Select / Multi-select đang hiện, và luôn có Status (mặc định ẩn Closed). */
export const filterColumns = (columns: readonly WorkingLinkColumn[]): WorkingLinkColumn[] =>
  columns.filter((c) => hasOptions(c.type) && (!c.hidden || c.key === "status"));

/** Mặc định: Status = Active (ẩn Closed). */
export function defaultWorkingLinkFilter(columns: readonly WorkingLinkColumn[]): WorkingLinkFilter {
  const status = columnByKey(columns, "status");
  const active = optionByKey(status, "active");
  return status && active ? { [status.id]: active.id } : {};
}

export function filterWorkingLinks<T extends Pick<WorkingLinkRow, "cells">>(rows: readonly T[], columns: readonly WorkingLinkColumn[], f: WorkingLinkFilter): T[] {
  const active = columns.filter((c) => hasOptions(c.type) && f[c.id]);
  return rows.filter((r) =>
    active.every((c) => {
      const v = r.cells[c.id];
      return Array.isArray(v) ? v.includes(f[c.id]) : v === f[c.id];
    }),
  );
}

/** Đang lọc khác mặc định (để hiện nút Xoá bộ lọc). */
export function isWorkingLinkFiltered(f: WorkingLinkFilter, columns: readonly WorkingLinkColumn[]): boolean {
  const def = defaultWorkingLinkFilter(columns);
  const keys = new Set([...Object.keys(f), ...Object.keys(def)]);
  return [...keys].some((k) => (f[k] ?? "") !== (def[k] ?? ""));
}

/** Thứ tự dòng: mới thêm trước; cùng lúc → theo tên. */
export function compareWorkingLinks(a: Pick<WorkingLinkRow, "createdAt" | "name">, b: Pick<WorkingLinkRow, "createdAt" | "name">): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return a.name.localeCompare(b.name, "vi");
}

/**
 * Cột hiện chip ở dòng gọn điện thoại (OGS-285): cột Type; bảng không có Type (Working File — OGS-302) thì cột Nhóm (key "group"). Chỉ cột
 * lựa chọn đang hiện.
 */
export function mobileChipColumn(columns: readonly WorkingLinkColumn[]): WorkingLinkColumn | null {
  for (const key of ["type", "group"]) {
    const c = columns.find((x) => x.key === key && !x.hidden && hasOptions(x.type));
    if (c) return c;
  }
  return null;
}

/** Dòng đang Closed. */
export function isClosedRow(row: Pick<WorkingLinkRow, "cells">, columns: readonly WorkingLinkColumn[]): boolean {
  const status = columnByKey(columns, "status");
  const closed = optionByKey(status, "closed");
  return !!status && !!closed && row.cells[status.id] === closed.id;
}

/** Trạng thái kế tiếp khi bấm "Đổi trạng thái": Closed → Active, còn lại → Closed. */
export const nextWorkingLinkStatus = (row: Pick<WorkingLinkRow, "cells">, columns: readonly WorkingLinkColumn[]): "active" | "closed" =>
  isClosedRow(row, columns) ? "active" : "closed";

export const isStatusKey = (v: unknown): v is "active" | "closed" => v === "active" || v === "closed";
