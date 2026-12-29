// OGS-359 — tab Working link của Client Studio V3 (mockup Tab 3 Anna gửi 28/12): bảng link của 1 khách HOẶC Tất cả khách người xem thấy,
// ô tìm không dấu + lọc Type / Source / Status (mặc định Active), nạp theo trang bằng nút "Tải thêm" (không âm thầm cắt dòng).
// THUẦN (server + client + test) — test: customer-working-link-studio-model.test.ts. Lớp DB: loadWorkingLinkStudio
// (customer-working-link-server.ts); action đọc trang: listCustomerWorkingLinks (src/actions/customer-working-links.ts).
//  - Tìm / lọc / phân trang chạy Ở MÁY CHỦ trên các dòng người xem được thấy (dòng Internal đã cắt trong câu truy vấn).
//  - Ô tìm: tên link, tên Type, tên khách — không tìm URL (placeholder "Tìm tên file, loại, khách..."). Không phân biệt dấu / hoa thường.
//  - Source: Internal = cờ internal (ô Source là lựa chọn Internal); External = mọi lựa chọn còn lại.
//  - Thứ tự: mới thêm trước; cùng lúc → theo id. Con trỏ trang = (ngày thêm, id) của dòng cuối đã nạp → thêm dòng mới giữa chừng không làm
//    lặp / mất dòng ở trang sau.

import { foldSearch } from "@/lib/crm/clients-screen-model";
import { columnByKey, hasOptions, isConfigId, optionByKey, type WorkingLinkColumn, type WorkingLinkOption } from "@/lib/crm/customer-working-link-column-model";
import type { WorkingLinkBoardData, WorkingLinkCell, WorkingLinkRow } from "@/lib/crm/customer-working-link-model";

/** Giá trị "mọi …" của 3 ô lọc. */
export const STUDIO_ALL = "all";

export type StudioSourceFilter = typeof STUDIO_ALL | "internal" | "external";
export type StudioStatusFilter = typeof STUDIO_ALL | "active" | "closed";

export interface WorkingLinkStudioQuery {
  /** Chữ trong ô tìm (đã cắt 2 đầu). */
  q: string;
  /** Id lựa chọn của cột Type, hoặc "all". */
  type: string;
  source: StudioSourceFilter;
  status: StudioStatusFilter;
}

/** Mặc định: Status = Active (AC2). */
export const DEFAULT_STUDIO_QUERY: WorkingLinkStudioQuery = { q: "", type: STUDIO_ALL, source: STUDIO_ALL, status: "active" };

export const STUDIO_SEARCH_MAX = 200;
/** Số dòng mỗi trang ("Tải thêm" nạp tiếp). */
export const STUDIO_PAGE_SIZE = 100;
/** Nạp lại sau khi sửa: tối đa bằng số dòng đang hiện, chặn trên để 1 lượt không quá nặng (phần còn lại vẫn "Tải thêm" được). */
export const STUDIO_RELOAD_MAX = 1000;

/** Dữ liệu ô lọc / tìm từ trình duyệt → giá trị sạch (sai → mặc định của ô đó). */
export function parseStudioQuery(raw: unknown): WorkingLinkStudioQuery {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const q = typeof o.q === "string" ? o.q.trim().slice(0, STUDIO_SEARCH_MAX) : "";
  const type = typeof o.type === "string" && (o.type === STUDIO_ALL || isConfigId(o.type)) ? o.type : STUDIO_ALL;
  const source: StudioSourceFilter = o.source === "internal" || o.source === "external" ? o.source : STUDIO_ALL;
  const status: StudioStatusFilter = o.status === "active" || o.status === "closed" || o.status === STUDIO_ALL ? o.status : DEFAULT_STUDIO_QUERY.status;
  return { q, type, source, status };
}

/** Đang lọc / tìm khác mặc định (hiện nút Xoá bộ lọc). */
export const isStudioFiltered = (q: WorkingLinkStudioQuery): boolean =>
  q.q !== "" || q.type !== STUDIO_ALL || q.source !== STUDIO_ALL || q.status !== DEFAULT_STUDIO_QUERY.status;

/** 1 dòng của bảng Client Studio: dòng Working link + khách của dòng (cột Khách hiện ở cả 2 chế độ). */
export interface WorkingLinkStudioRow extends WorkingLinkRow {
  customerId: string;
  customerName: string;
  /** Ô Source = Internal. */
  internal: boolean;
}

/** Ô lựa chọn đang chọn (Select: 1 id; Multi-select: nhiều id). */
const optionIds = (v: WorkingLinkCell | undefined): string[] => (Array.isArray(v) ? v : typeof v === "string" ? [v] : []);

/** Cột Type dùng để lọc (còn là Select / Multi-select). */
export function studioTypeColumn(columns: readonly WorkingLinkColumn[]): WorkingLinkColumn | null {
  const c = columnByKey(columns, "type");
  return c && hasOptions(c.type) ? c : null;
}

/** Lựa chọn Type đang có trong dữ liệu (theo thứ tự lựa chọn của cột) — ô lọc "Mọi type" + các Type này. */
export function studioTypeOptions(rows: readonly Pick<WorkingLinkRow, "cells">[], columns: readonly WorkingLinkColumn[]): WorkingLinkOption[] {
  const col = studioTypeColumn(columns);
  if (!col) return [];
  const used = new Set<string>();
  for (const r of rows) for (const id of optionIds(r.cells[col.id])) used.add(id);
  return col.options.filter((o) => used.has(o.id));
}

/** Dòng khớp ô tìm + 3 ô lọc. */
export function matchesStudioQuery(
  row: Pick<WorkingLinkStudioRow, "name" | "cells" | "internal" | "customerName">,
  query: WorkingLinkStudioQuery,
  columns: readonly WorkingLinkColumn[],
): boolean {
  const statusCol = columnByKey(columns, "status");
  const typeCol = studioTypeColumn(columns);
  if (query.status !== STUDIO_ALL) {
    const opt = optionByKey(statusCol, query.status);
    if (!statusCol || !opt || row.cells[statusCol.id] !== opt.id) return false;
  }
  if (query.source === "internal" && !row.internal) return false;
  if (query.source === "external" && row.internal) return false;
  const typeIds = typeCol ? optionIds(row.cells[typeCol.id]) : [];
  if (query.type !== STUDIO_ALL && !typeIds.includes(query.type)) return false;
  const needle = foldSearch(query.q);
  if (!needle) return true;
  const typeNames = typeCol ? typeCol.options.filter((o) => typeIds.includes(o.id)).map((o) => o.name) : [];
  return [row.name, row.customerName, ...typeNames].some((text) => foldSearch(text).includes(needle));
}

/** Thứ tự dòng: mới thêm trước; cùng lúc → theo id (ổn định cho con trỏ trang). */
export function compareStudioRows(a: Pick<WorkingLinkRow, "createdAt" | "id">, b: Pick<WorkingLinkRow, "createdAt" | "id">): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Con trỏ trang = "<ngày thêm ISO>|<id>" của dòng cuối đã nạp. */
export const studioCursorOf = (row: Pick<WorkingLinkRow, "createdAt" | "id">): string => `${row.createdAt}|${row.id}`;

export function parseStudioCursor(raw: unknown): { createdAt: string; id: string } | null {
  if (typeof raw !== "string" || raw.length > 100) return null;
  const i = raw.lastIndexOf("|");
  if (i <= 0) return null;
  const createdAt = raw.slice(0, i);
  const id = raw.slice(i + 1);
  if (!id || Number.isNaN(Date.parse(createdAt))) return null;
  return { createdAt, id };
}

/** Số dòng 1 lượt nạp (sai → 1 trang; chặn [1, STUDIO_RELOAD_MAX]). */
export function clampStudioTake(raw: unknown): number {
  const n = typeof raw === "number" && Number.isFinite(raw) ? Math.floor(raw) : STUDIO_PAGE_SIZE;
  return Math.min(Math.max(n, 1), STUDIO_RELOAD_MAX);
}

/** Trang kế tiếp sau con trỏ (dòng đã sắp theo compareStudioRows). nextCursor = null khi đã hết dòng. */
export function studioPage<T extends Pick<WorkingLinkRow, "createdAt" | "id">>(
  sorted: readonly T[],
  cursor: string | null,
  take: number,
): { rows: T[]; nextCursor: string | null } {
  const c = parseStudioCursor(cursor);
  const start = c ? sorted.findIndex((r) => compareStudioRows(r, { createdAt: c.createdAt, id: c.id }) > 0) : 0;
  if (start < 0) return { rows: [], nextCursor: null };
  const rows = sorted.slice(start, start + take);
  const more = start + take < sorted.length;
  return { rows, nextCursor: more && rows.length > 0 ? studioCursorOf(rows[rows.length - 1]) : null };
}

/** Gộp trang mới nạp vào các dòng đang hiện (bỏ dòng trùng id — phòng bấm "Tải thêm" 2 lần). */
export function appendStudioRows<T extends { id: string }>(current: readonly T[], more: readonly T[]): T[] {
  const seen = new Set(current.map((r) => r.id));
  return [...current, ...more.filter((r) => !seen.has(r.id))];
}

/** 1 trang dữ liệu (máy chủ → giao diện). Máy chủ đã lọc theo quyền + tìm / lọc. */
export interface WorkingLinkStudioPage extends WorkingLinkBoardData {
  rows: WorkingLinkStudioRow[];
  /** Y — tổng số dòng người xem được thấy trong phạm vi (1 khách / Tất cả khách), mọi trạng thái. */
  total: number;
  /** X — số dòng khớp ô tìm + 3 ô lọc (kể cả dòng chưa nạp). */
  matched: number;
  /** Còn trang sau → con trỏ cho "Tải thêm"; null = đã nạp hết. */
  nextCursor: string | null;
  /** Ô lọc Type: các Type đang có trong dữ liệu người xem thấy. */
  typeOptions: WorkingLinkOption[];
}

/** Dữ liệu tab lúc mở (trang đầu theo bộ lọc mặc định) + khách của hộp Thêm link. */
export interface WorkingLinkStudioData extends WorkingLinkStudioPage {
  /** Khách đang chọn ở ô Phạm vi; null = Tất cả khách. */
  scope: { id: string; name: string } | null;
  /** Khách được thêm link (ô Khách hàng của hộp Thêm ở Tất cả khách) — rỗng khi không thêm được. */
  customers: { id: string; name: string; code: string | null }[];
}

/** Cột đang hiện của bảng Client Studio, đúng thứ tự (cột Khách + Thao tác do giao diện chèn). */
export const studioVisibleColumns = (columns: readonly WorkingLinkColumn[]): WorkingLinkColumn[] => columns.filter((c) => !c.hidden);
