// OGS-299 (Anna chốt 26/12 18:56) — hộp "Xuất Excel" của tab Khách hàng > Danh sách: người dùng tick cột muốn xuất và trạng thái khách
// muốn xuất. THUẦN (server + client + test: customer-export-model.test.ts).
//  - Danh mục cột = cột của bảng (Mã KH, Tên, Trạng thái, Người phụ trách, Ngành, Số nhãn, Số dự án đang chạy) + các cột file xuất cũ
//    (liên hệ, trường tuỳ chỉnh, Ngày tạo, Số deal mở, tiền theo quyền). File xuất theo đúng thứ tự danh mục, chỉ các cột được tick.
//  - Mặc định tick: các cột bảng đang hiện ở bề rộng màn hiện tại (điện thoại 3 cột; từ 768px thêm Số nhãn / Dự án đang chạy; từ 1280px
//    thêm Ngành). Cột "Khách" của bảng hiện cả tên lẫn mã CUS → tick cả Mã KH và Tên khách hàng.
//  - Trạng thái mặc định: khách còn theo dõi (Đang chào dịch vụ, Đang hoạt động, Tạm hoãn); bỏ tick Ngưng hoạt động / Đã hủy — người dùng
//    tick lại được.
//  - Gọi xuất không kèm danh sách cột (trang khách hàng cũ) → bố cục file cũ, không đổi.

import { CLIENT_STATUSES, type ClientStatusValue } from "@/lib/crm/client-status-model";
import { isTrackedClientStatus } from "@/lib/crm/clients-screen-model";
import { CUSTOMER_COLUMNS, EXPORT_EXTRA_HEADERS, type ExportMoneyColumn } from "@/lib/crm/customer-excel";

export interface ExportColumnOption {
  key: string;
  header: string;
}

/** Khoá cột trường tuỳ chỉnh. */
export const customFieldExportKey = (id: string) => `cf:${id}`;

const LIST_KEYS = ["status", "owner", "industry", "brands", "projects"] as const;
const header = (key: string): string =>
  CUSTOMER_COLUMNS.find((c) => c.key === key)?.header ?? EXPORT_EXTRA_HEADERS[key as keyof typeof EXPORT_EXTRA_HEADERS];

/** Mọi cột người xuất chọn được, đúng thứ tự trong file. */
export function exportColumnCatalog(input: {
  customFields: readonly { id: string; name: string }[];
  moneyColumns: readonly ExportMoneyColumn[];
}): ExportColumnOption[] {
  const keys = [
    "code",
    "name",
    ...LIST_KEYS,
    ...CUSTOMER_COLUMNS.map((c) => c.key).filter((k) => k !== "code" && k !== "name" && k !== "owner"),
  ];
  return [
    ...keys.map((key) => ({ key, header: header(key) })),
    ...input.customFields.map((f) => ({ key: customFieldExportKey(f.id), header: f.name })),
    { key: "createdAt", header: EXPORT_EXTRA_HEADERS.createdAt },
    { key: "openDeals", header: EXPORT_EXTRA_HEADERS.openDeals },
    ...input.moneyColumns.map((k) => ({ key: k, header: EXPORT_EXTRA_HEADERS[k] })),
  ];
}

/** Bố cục file cũ (gọi xuất không kèm danh sách cột): cột chuẩn → trường tuỳ chỉnh → Ngày tạo → Số deal mở → tiền. */
function legacyColumns(catalog: readonly ExportColumnOption[]): ExportColumnOption[] {
  const byKey = new Map(catalog.map((c) => [c.key, c]));
  return [
    ...CUSTOMER_COLUMNS.map((c) => byKey.get(c.key)!),
    ...catalog.filter((c) => c.key.startsWith("cf:") || c.key === "createdAt" || c.key === "openDeals" || isMoneyKey(c.key)),
  ];
}

const isMoneyKey = (k: string) => k === "contractValue" || k === "received" || k === "outstanding" || k === "budget";

/** Cột sẽ có trong file: `requested` null → bố cục cũ; có → các cột được chọn theo thứ tự danh mục (khoá lạ / không có quyền bỏ qua). */
export function pickExportColumns(catalog: readonly ExportColumnOption[], requested: readonly string[] | null): ExportColumnOption[] {
  if (requested === null) return legacyColumns(catalog);
  const want = new Set(requested);
  return catalog.filter((c) => want.has(c.key));
}

/** Breakpoint của bảng tab Danh sách (Tailwind md / xl). */
export const LIST_TABLE_MD = 768;
export const LIST_TABLE_XL = 1280;

/** Cột tick sẵn = cột bảng đang hiện ở bề rộng `width` px. */
export function defaultExportColumnKeys(width: number): string[] {
  return [
    "code",
    "name",
    "status",
    "owner",
    ...(width >= LIST_TABLE_XL ? ["industry"] : []),
    ...(width >= LIST_TABLE_MD ? ["brands", "projects"] : []),
  ];
}

/** Trạng thái tick sẵn: khách còn theo dõi (bỏ Ngưng hoạt động / Đã hủy). */
export const DEFAULT_EXPORT_STATUSES: readonly ClientStatusValue[] = CLIENT_STATUSES.filter(isTrackedClientStatus);

/** Cần đọc thêm Ngành / Số nhãn / Số dự án đang chạy (truy vấn gộp) không. */
export const needsListStats = (columns: readonly ExportColumnOption[]) =>
  columns.some((c) => c.key === "industry" || c.key === "brands" || c.key === "projects");

/** Bật / tắt 1 giá trị trong lựa chọn (giữ thứ tự gốc `all`). */
export function toggleIn<T>(all: readonly T[], selected: readonly T[], value: T, on: boolean): T[] {
  const set = new Set(selected);
  if (on) set.add(value);
  else set.delete(value);
  return all.filter((v) => set.has(v));
}
