// OGS-357 — Client Studio V3 · US1: tab Danh sách theo mockup Tab 1 (4 thẻ số bấm để lọc, ô Tìm không dấu theo tên / mã CUS / Nhãn / PIC, lọc
// Trạng thái + PIC, bảng List 6 cột, khối "Tổng quan danh mục" chỉ CEO / Tài chính). THUẦN (server + client + test) — test:
// clients-list-model.test.ts. Kanban: clients-status-board-model.ts. Giao diện: components/clients/clients-list-tab.tsx.
//  - Thẻ số đếm MỌI khách người xem thấy trong Phạm vi đang chọn (kể cả Ngưng hoạt động / Đã hủy ở thẻ Tổng) — ô Tìm / ô lọc không làm đổi số.
//  - Chữ trạng thái trong tab này theo mockup (messages components.clients.list.status.<mã>: Đang chào dịch vụ, Đã kết thúc…); màn khác giữ chữ
//    hệ thống (common.clientStatus).

import { CLIENT_STATUSES, isClientStatus, type ClientStatusValue } from "@/lib/crm/client-status-model";
import { matchesClientSearch, sortClientRows, type ClientListRow, type ClientsViewer } from "@/lib/crm/clients-screen-model";

/** Câu lỗi (đã đăng ký ở src/i18n/server-error-sources.ts). */
export const CLIENT_LIST_MSG = {
  statusDenied: "Chỉ CEO và Quản lý kinh doanh đổi được trạng thái khách",
} as const;

/** 4 thẻ số theo thứ tự mockup: Tổng (bỏ lọc trạng thái) · Đang hoạt động · Đang chào dịch vụ · Đàm phán hợp đồng. */
export const CLIENT_STAT_CARDS = [
  { key: "all", status: null },
  { key: "active", status: "ACTIVE" },
  { key: "pitching", status: "PITCHING" },
  { key: "negotiating", status: "NEGOTIATING" },
] as const satisfies readonly { key: string; status: ClientStatusValue | null }[];

export type ClientStatCardKey = (typeof CLIENT_STAT_CARDS)[number]["key"];

/** Số trên 4 thẻ: all = mọi khách trong phạm vi; còn lại = số khách đúng trạng thái đó. */
export function clientStatCounts(rows: readonly { status: string }[]): Record<ClientStatCardKey, number> {
  const out = { all: rows.length, active: 0, pitching: 0, negotiating: 0 } as Record<ClientStatCardKey, number>;
  for (const card of CLIENT_STAT_CARDS) {
    if (card.status) out[card.key] = rows.filter((r) => r.status === card.status).length;
  }
  return out;
}

/** Thẻ đang sáng (class active) theo ô lọc Trạng thái: "" → Tổng; trạng thái có thẻ → thẻ đó; trạng thái khác (Tạm hoãn…) → không thẻ nào. */
export function activeStatCard(status: ClientStatusValue | ""): ClientStatCardKey | null {
  if (status === "") return "all";
  return CLIENT_STAT_CARDS.find((c) => c.status === status)?.key ?? null;
}

/** Bộ lọc tab Danh sách V3: ô Tìm + ô Trạng thái ("" = Mọi tình trạng) + ô PIC ("" = Mọi PIC). */
export interface ClientListV3Filter {
  query: string;
  status: ClientStatusValue | "";
  picId: string;
}

export const EMPTY_CLIENT_LIST_FILTER: ClientListV3Filter = { query: "", status: "", picId: "" };

/** Giá trị ô Trạng thái (chuỗi lạ → Mọi tình trạng). */
export const parseListStatus = (v: string): ClientStatusValue | "" => (isClientStatus(v) ? v : "");

/** Thứ tự các trạng thái trong ô lọc = thứ tự hệ thống (Đang chào dịch vụ → … → Đã hủy). */
export const LIST_STATUS_OPTIONS: readonly ClientStatusValue[] = CLIENT_STATUSES;

type FilterableRow = Pick<ClientListRow, "name" | "code" | "status" | "pic" | "brandNames">;

/** Khách khớp cả ô Tìm (tên / mã CUS / PIC / Nhãn, không dấu), ô Trạng thái và ô PIC; xếp như bảng cũ (còn theo dõi trước, rồi mã CUS). */
export function filterListRows<T extends FilterableRow>(rows: readonly T[], f: ClientListV3Filter): T[] {
  const shown = rows.filter(
    (r) =>
      (f.status === "" || r.status === f.status) &&
      (f.picId === "" || r.pic?.id === f.picId) &&
      matchesClientSearch({ name: r.name, code: r.code, picName: r.pic?.name ?? null, brandNames: r.brandNames }, f.query),
  );
  return sortClientRows(shown, null);
}

/** Đang tìm / lọc gì không (Xuất Excel vẫn theo ô Tìm như cũ; dùng cho nút Xoá bộ lọc). */
export const isListV3Filtered = (f: ClientListV3Filter): boolean => f.query.trim() !== "" || f.status !== "" || f.picId !== "";

/** Ô "Mọi PIC": các PIC đang phụ trách khách trong phạm vi, không trùng, theo tên. */
export function listPicOptions(rows: readonly { pic: { id: string; name: string } | null }[]): { id: string; name: string }[] {
  const byId = new Map<string, string>();
  for (const r of rows) if (r.pic && !byId.has(r.pic.id)) byId.set(r.pic.id, r.pic.name);
  return [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "vi") || a.id.localeCompare(b.id));
}

/** Chữ cái đầu của tên khách (ô .initial). Tên rỗng → "?". */
export function clientInitial(name: string): string {
  const ch = Array.from(name.trim())[0];
  return ch ? ch.toLocaleUpperCase("vi") : "?";
}

/**
 * Khối "Tổng quan danh mục" (Giá trị HĐ / Đã thu / Còn phải thu): chỉ CEO / Admin và Tài chính (bảng quyền mục 8), và phải có quyền xem tiền
 * money.collected.view. Quản lý kinh doanh / Staff: máy chủ KHÔNG tính, không gửi xuống trình duyệt.
 */
export function canSeePortfolioMoney(viewer: Pick<ClientsViewer, "kind" | "canSeeMoney">): boolean {
  return (viewer.kind === "ceo" || viewer.kind === "finance") && viewer.canSeeMoney;
}

/**
 * Mỗi PRJ chỉ tính 1 lần dù gắn nhiều khách (hoặc nhiều nhãn) trong phạm vi: PRJ → khách gắn đầu tiên (theo thứ tự `links`). Cùng cách
 * loadClientsOverview của Client 360.
 */
export function uniqueProjectOwners(links: readonly { customerId: string; projectId: string }[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const l of links) if (!out.has(l.projectId)) out.set(l.projectId, l.customerId);
  return out;
}
