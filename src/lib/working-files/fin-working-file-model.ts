// OGS-396 — FIN Studio V4 · tab "Working File" của trang Tài chính (/finance?tab=files), bố cục như tab Working link của Client Studio V3
// (OGS-359). THUẦN (máy chủ + trình duyệt + test: fin-working-file-model.test.ts). Lớp DB: working-file-server.ts (loadFinWorkingFiles);
// ghi: src/actions/working-files.ts (dòng, giữ nguyên) + fin-working-files.ts (cột theo người); xuất CSV: /api/finance/working-files/export.
// Trang Nhân sự (/hr/files) KHÔNG dùng file này — giữ bảng chung OGS-302.
//  - Cột Type (spec mục 6): cột lựa chọn key "type" của khu Tài chính, id cố định FIN_TYPE_COLUMN_ID, 8 lựa chọn id cố định (trùng
//    prisma/sql/2026-12-30-ogs396-fin-working-file-type.sql). Bắt buộc với link mới (isRequiredWorkingLinkColumn), form chọn sẵn Other. Link cũ:
//    file SQL gán Type theo Nhóm (Thuế→Tax, Hợp đồng→Contract, Hóa đơn→Invoice, Ngân hàng→Bank, trống / khác→Other). Cột Nhóm giữ trong DB,
//    KHÔNG hiện (không có trong bảng, form, Sửa cột) — ô Nhóm cũ giữ nguyên khi sửa link (parseWorkingLinkInput giữ ô không có trong form).
//  - 6 cột mặc định đúng thứ tự: Name · URL · Type · Source · Status · Created time (FIN_DEFAULT_COLUMN_IDS). Bật / tắt cột lưu THEO TỪNG
//    NGƯỜI (bảng office_working_file_column_pref — chỉ danh sách id cột đang bật); chưa lưu / Khôi phục mặc định = 6 cột. Cột CEO tự thêm
//    mặc định tắt. Thêm / đổi tên / xoá cột: chỉ CEO, áp dụng cả khu (không xoá được Name, URL, Status, Type).
//  - Lọc Type / Source / Status (mặc định Active) + ô tìm (tên link, tên Type) — chạy ở trình duyệt trên mọi link đã tải; "Đang hiện X/Y
//    link" (X = khớp lọc, Y = mọi link). Xuất CSV dùng CÙNG luật lọc ở máy chủ (sau khi kiểm quyền).

import { foldSearch } from "@/lib/crm/clients-screen-model";
import { columnByKey, hasOptions, isConfigId, optionByKey, type WorkingLinkColumn, type WorkingLinkOption } from "@/lib/crm/customer-working-link-column-model";
import { hasDuplicateWorkingLinkUrl, isHttpUrl, type WorkingLinkCell, type WorkingLinkRow } from "@/lib/crm/customer-working-link-model";
import { workingLinkKind, type WorkingLinkKind } from "@/lib/crm/customer-working-link-kind-model";

// ---------- Cột Type ----------

export const FIN_TYPE_COLUMN_ID = "wfc_fin_type";

/** Mã ngắn của từng Type (lớp màu badge `type-<slug>`) → id lựa chọn cố định. */
export const FIN_TYPE_SLUGS = ["planning", "sop", "contract", "tax", "report", "invoice", "bank", "other"] as const;
export type FinTypeSlug = (typeof FIN_TYPE_SLUGS)[number];
export const finTypeOptionId = (slug: FinTypeSlug): string => `wfo_fin_type_${slug}`;
export const FIN_TYPE_OTHER_ID = finTypeOptionId("other");

// i18n-ignore — tên lựa chọn là dữ liệu lưu DB (CEO đổi tên được ở Sửa cột), giữ đúng chữ spec.
const FIN_TYPE_NAMES: Readonly<Record<FinTypeSlug, { name: string; color: WorkingLinkOption["color"] }>> = {
  planning: { name: "Financial Planning", color: "blue" },
  sop: { name: "Finance SOP", color: "purple" },
  contract: { name: "Contract", color: "default" },
  tax: { name: "Tax", color: "red" },
  report: { name: "Report", color: "yellow" },
  invoice: { name: "Invoice", color: "orange" },
  bank: { name: "Bank", color: "green" },
  other: { name: "Other", color: "gray" },
};

/** Cột Type mặc định của khu Tài chính (vị trí 2 — ngay sau URL; cột Nhóm cũ cùng vị trí nhưng không hiện ở bản FIN). */
export function finTypeColumn(): WorkingLinkColumn {
  return {
    id: FIN_TYPE_COLUMN_ID,
    key: "type",
    name: "Type",
    type: "SELECT",
    position: 2,
    hidden: false,
    options: FIN_TYPE_SLUGS.map((slug) => ({ id: finTypeOptionId(slug), name: FIN_TYPE_NAMES[slug].name, color: FIN_TYPE_NAMES[slug].color })),
  };
}

/** Nhóm cũ (id lựa chọn cố định của cột Nhóm — OGS-302) → Type. Nhóm trống / lựa chọn tự thêm → Other. */
export const FIN_TYPE_BY_GROUP: Readonly<Record<string, string>> = {
  wfo_fin_grp_tax: finTypeOptionId("tax"),
  wfo_fin_grp_contract: finTypeOptionId("contract"),
  wfo_fin_grp_invoice: finTypeOptionId("invoice"),
  wfo_fin_grp_bank: finTypeOptionId("bank"),
};
export const FIN_GROUP_COLUMN_ID = "wfc_fin_group";

/** Type gán cho 1 link cũ theo ô Nhóm (cùng luật câu UPDATE của file SQL). */
export const finTypeOfGroup = (groupOptionId: unknown): string =>
  (typeof groupOptionId === "string" && FIN_TYPE_BY_GROUP[groupOptionId]) || FIN_TYPE_OTHER_ID;

/** Lớp màu badge của 1 lựa chọn Type (lựa chọn CEO tự thêm → màu xám chung). */
export function finTypeTone(optionId: string): string {
  const slug = FIN_TYPE_SLUGS.find((s) => finTypeOptionId(s) === optionId);
  return slug && slug !== "other" ? `type-${slug}` : "";
}

// ---------- Cột của bảng FIN ----------

export const FIN_SOURCE_COLUMN_ID = "wfc_fin_source";
export const FIN_INTERNAL_OPTION_ID = "wfo_fin_src_internal";

/** 6 cột mặc định đúng thứ tự spec (id cố định của khu Tài chính). */
export const FIN_DEFAULT_COLUMN_IDS: readonly string[] = ["wfc_fin_name", "wfc_fin_url", FIN_TYPE_COLUMN_ID, FIN_SOURCE_COLUMN_ID, "wfc_fin_status", "wfc_fin_created"];

/** Cột của bản FIN: mọi cột trừ Nhóm (giữ trong DB, không hiện) — đúng thứ tự cột của khu. */
export const finColumns = (columns: readonly WorkingLinkColumn[]): WorkingLinkColumn[] => columns.filter((c) => c.key !== "group");

/** Thứ tự hiện: 6 cột mặc định theo đúng thứ tự spec, sau đó các cột khác theo thứ tự của khu. */
export function finOrderedColumns(columns: readonly WorkingLinkColumn[]): WorkingLinkColumn[] {
  const list = finColumns(columns);
  const rank = (c: WorkingLinkColumn) => {
    const i = FIN_DEFAULT_COLUMN_IDS.indexOf(c.id);
    return i < 0 ? FIN_DEFAULT_COLUMN_IDS.length : i;
  };
  return list.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map((x) => x.c);
}

/** Danh sách id cột đã lưu (JSON) → mảng id sạch; sai dạng → null (= mặc định). */
export function parseFinColumnPref(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const ids = raw.filter((x): x is string => isConfigId(x));
  return [...new Set(ids)];
}

/** Cột Name luôn hiện (không tắt được). */
export const isFinAlwaysVisible = (c: Pick<WorkingLinkColumn, "key">): boolean => c.key === "name";

/** Cột đang bật của 1 người: `pref` null = 6 cột mặc định; có lưu = đúng các cột đã bật (cột mới thêm sau không tự bật). Name luôn bật. */
export function finVisibleColumns(columns: readonly WorkingLinkColumn[], pref: readonly string[] | null): WorkingLinkColumn[] {
  const on = new Set(pref ?? FIN_DEFAULT_COLUMN_IDS);
  return finOrderedColumns(columns).filter((c) => isFinAlwaysVisible(c) || on.has(c.id));
}

/** Lựa chọn cột gửi lên để lưu → id hợp lệ (thuộc bản FIN, bỏ trùng); id lạ → null (từ chối). */
export function cleanFinColumnPref(ids: unknown, columns: readonly WorkingLinkColumn[]): string[] | null {
  if (!Array.isArray(ids) || ids.length > 100) return null;
  const known = new Set(finColumns(columns).map((c) => c.id));
  if (!ids.every((id) => typeof id === "string" && known.has(id))) return null;
  return [...new Set(ids as string[])];
}

// ---------- Ô của 1 dòng ----------

export const finTypeColumnOf = (columns: readonly WorkingLinkColumn[]): WorkingLinkColumn | null => {
  const c = columnByKey(columns, "type");
  return c && hasOptions(c.type) ? c : null;
};

/** Cột Source của khu Tài chính (cột chọn thường — key null): id cố định, CEO đổi tên thì vẫn nhận theo id. */
export const finSourceColumnOf = (columns: readonly WorkingLinkColumn[]): WorkingLinkColumn | null =>
  columns.find((c) => c.id === FIN_SOURCE_COLUMN_ID && c.type === "SELECT") ?? null;

const optionIds = (v: WorkingLinkCell | undefined): string[] => (Array.isArray(v) ? v : typeof v === "string" ? [v] : []);

/** Lựa chọn Type của dòng (theo thứ tự lựa chọn của cột). */
export function finRowTypes(row: Pick<WorkingLinkRow, "cells">, columns: readonly WorkingLinkColumn[]): WorkingLinkOption[] {
  const col = finTypeColumnOf(columns);
  if (!col) return [];
  const ids = optionIds(row.cells[col.id]);
  return col.options.filter((o) => ids.includes(o.id));
}

/** Source của dòng: Internal = lựa chọn Internal; External = lựa chọn khác; trống → null. */
export function finRowSource(row: Pick<WorkingLinkRow, "cells">, columns: readonly WorkingLinkColumn[]): { kind: "internal" | "external"; name: string } | null {
  const col = finSourceColumnOf(columns);
  if (!col) return null;
  const opt = col.options.find((o) => o.id === row.cells[col.id]);
  if (!opt) return null;
  return { kind: opt.id === FIN_INTERNAL_OPTION_ID || opt.key === "internal" ? "internal" : "external", name: opt.name };
}

/** Status của dòng (Active / Closed theo key lựa chọn); trống → null. */
export function finRowStatus(row: Pick<WorkingLinkRow, "cells">, columns: readonly WorkingLinkColumn[]): { kind: "active" | "closed" | "other"; name: string } | null {
  const col = columnByKey(columns, "status");
  const opt = col?.options.find((o) => o.id === row.cells[col.id]);
  if (!opt) return null;
  return { kind: opt.key === "active" ? "active" : opt.key === "closed" ? "closed" : "other", name: opt.name };
}

export type FinLinkLabel = "Drive" | "Sheet" | "Doc" | "Slides" | "Link";

/** Nhãn ngắn của URL (spec mục 7): Drive / Sheet / Doc / Slides; mọi link khác (PDF, tên miền, link lỗi) → Link. */
export function finLinkLabel(url: string): { kind: WorkingLinkKind; label: FinLinkLabel } {
  const k = workingLinkKind(url);
  const label: FinLinkLabel = k.kind === "drive" ? "Drive" : k.kind === "sheet" ? "Sheet" : k.kind === "docs" ? "Doc" : k.kind === "slides" ? "Slides" : "Link";
  return { kind: k.kind, label };
}

/** URL mở được ở tab mới (http/https đầy đủ). */
export const finCanOpen = (url: string): boolean => isHttpUrl(url);

// ---------- Lọc ----------

export const FIN_FILE_ALL = "all";
export type FinFileSourceFilter = typeof FIN_FILE_ALL | "internal" | "external";
export type FinFileStatusFilter = typeof FIN_FILE_ALL | "active" | "closed";

export interface FinFileQuery {
  q: string;
  /** Id lựa chọn Type hoặc "all". */
  type: string;
  source: FinFileSourceFilter;
  status: FinFileStatusFilter;
}

/** Mặc định: Status = Active (Closed ẩn, không xoá). */
export const DEFAULT_FIN_FILE_QUERY: FinFileQuery = { q: "", type: FIN_FILE_ALL, source: FIN_FILE_ALL, status: "active" };

export const FIN_FILE_SEARCH_MAX = 200;

/** Ô lọc từ trình duyệt / query string → giá trị sạch (sai → mặc định của ô đó). */
export function parseFinFileQuery(raw: unknown): FinFileQuery {
  const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const q = typeof o.q === "string" ? o.q.trim().slice(0, FIN_FILE_SEARCH_MAX) : "";
  const type = typeof o.type === "string" && (o.type === FIN_FILE_ALL || isConfigId(o.type)) ? o.type : FIN_FILE_ALL;
  const source: FinFileSourceFilter = o.source === "internal" || o.source === "external" ? o.source : FIN_FILE_ALL;
  const status: FinFileStatusFilter = o.status === "active" || o.status === "closed" || o.status === FIN_FILE_ALL ? o.status : DEFAULT_FIN_FILE_QUERY.status;
  return { q, type, source, status };
}

export const isFinFileFiltered = (q: FinFileQuery): boolean =>
  q.q.trim() !== "" || q.type !== FIN_FILE_ALL || q.source !== FIN_FILE_ALL || q.status !== DEFAULT_FIN_FILE_QUERY.status;

/** Dòng khớp ô tìm (tên link, tên Type — không dấu) + 3 ô lọc. */
export function matchesFinFileQuery(row: Pick<WorkingLinkRow, "name" | "cells">, query: FinFileQuery, columns: readonly WorkingLinkColumn[]): boolean {
  if (query.status !== FIN_FILE_ALL) {
    const statusCol = columnByKey(columns, "status");
    const opt = optionByKey(statusCol, query.status);
    if (!statusCol || !opt || row.cells[statusCol.id] !== opt.id) return false;
  }
  if (query.source !== FIN_FILE_ALL && finRowSource(row, columns)?.kind !== query.source) return false;
  const types = finRowTypes(row, columns);
  if (query.type !== FIN_FILE_ALL && !types.some((o) => o.id === query.type)) return false;
  const needle = foldSearch(query.q);
  if (!needle) return true;
  return [row.name, ...types.map((o) => o.name)].some((text) => foldSearch(text).includes(needle));
}

export const filterFinFiles = <T extends Pick<WorkingLinkRow, "name" | "cells">>(rows: readonly T[], query: FinFileQuery, columns: readonly WorkingLinkColumn[]): T[] =>
  rows.filter((r) => matchesFinFileQuery(r, query, columns));

/** Ô lọc Type: mọi lựa chọn của cột Type (đúng thứ tự cột). */
export const finTypeFilterOptions = (columns: readonly WorkingLinkColumn[]): WorkingLinkOption[] => finTypeColumnOf(columns)?.options ?? [];

// ---------- Trùng URL (cảnh báo, không chặn) ----------

/** Tên các link khác (cùng khu, mọi trạng thái) có cùng URL — rỗng = không trùng. */
export function finDuplicateNames(url: string, rows: readonly Pick<WorkingLinkRow, "id" | "name" | "url">[], exceptId: string | null): string[] {
  const s = url.trim();
  if (!s || !isHttpUrl(s)) return [];
  return rows.filter((r) => r.id !== exceptId && hasDuplicateWorkingLinkUrl(s, [r.url])).map((r) => r.name);
}

// ---------- Xuất CSV ----------

const VN_DATE = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const VN_TIME = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Ho_Chi_Minh" });

/** "dd/mm/yyyy" (giờ VN) của ngày tạo ISO; lỗi → chuỗi gốc. */
export function finCreatedDay(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : VN_DATE.format(d);
}

/** Tiêu đề cột file CSV (tên cột dữ liệu như bảng — giữ tiếng Anh theo spec). */
// i18n-ignore — tên cột file dữ liệu
export const FIN_CSV_HEADER = ["Name", "URL", "Type", "Source", "Status", "Created time", "Created by"] as const;

/** Bảng dữ liệu CSV: 6 cột mặc định (URL đầy đủ) + người thêm. Dòng đã lọc theo quyền + bộ lọc ở máy chủ. */
export function finFilesCsvMatrix(rows: readonly WorkingLinkRow[], columns: readonly WorkingLinkColumn[]): string[][] {
  const out: string[][] = [[...FIN_CSV_HEADER]];
  for (const r of rows) {
    const d = new Date(r.createdAt);
    out.push([
      r.name,
      r.url,
      finRowTypes(r, columns)
        .map((o) => o.name)
        .join(", "),
      finRowSource(r, columns)?.name ?? "",
      finRowStatus(r, columns)?.name ?? "",
      Number.isNaN(d.getTime()) ? r.createdAt : `${VN_DATE.format(d)} ${VN_TIME.format(d)}`,
      r.createdByName ?? "",
    ]);
  }
  return out;
}

/** Tên file: "working-file-tai-chinh_2026-12-30.csv". */
export const finFilesCsvName = (today: string): string => `working-file-tai-chinh_${today}.csv`;
