import { compareClientRows } from "@/lib/crm/clients-screen-model";

// OGS-292 — tab "Tình trạng" của màn Khách hàng: bảng KHÁCH xếp theo Trạng thái hồ sơ (danh mục crm_profile_status: Pitching, Dealing
// contract, Sign off, Active, Inactive/ Closed, Pending, Cancel…), không theo thương vụ. Chỉ xem: không kéo thả, không nút Tạo.
// Trang /pipeline (Phễu bán hàng) vẫn là bảng thương vụ (pipeline-section.tsx) — không dùng file này.
// THUẦN. Test: clients-status-board-model.test.ts.

/** Khoá cột "Chưa có trạng thái" (khách chưa có Trạng thái hồ sơ). */
export const NO_PROFILE_STATUS_KEY = "__none";

export interface StatusBoardStatus {
  id: string;
  name: string;
  color: string | null;
  order: number;
  /** false = ngừng dùng: chỉ hiện cột khi còn khách giữ trạng thái này (để tổng các cột = số khách). */
  active: boolean;
}

export interface StatusBoardCustomer {
  id: string;
  name: string;
  code: string | null;
  profileStatusId: string | null;
  picName: string | null;
}

export interface StatusBoardColumn {
  /** id trạng thái, hoặc NO_PROFILE_STATUS_KEY. */
  key: string;
  /** Tên trạng thái đã lưu (hiển thị qua useProfileStatusText); null = cột "Chưa có trạng thái". */
  name: string | null;
  color: string | null;
  customers: StatusBoardCustomer[];
}

export interface StatusBoard {
  columns: StatusBoardColumn[];
  /** Số khách người xem thấy = ô "Khách hàng" = tổng số ở đầu các cột. */
  total: number;
}

/**
 * Xếp khách vào cột theo Trạng thái hồ sơ. Cột theo thứ tự danh mục (order, rồi tên). Trạng thái đang dùng luôn có cột (trống → "Chưa có
 * khách"); trạng thái ngừng dùng chỉ hiện khi còn khách. Khách không có trạng thái (hoặc trạng thái không còn trong danh mục) → cột
 * "Chưa có trạng thái" ở cuối, chỉ hiện khi có khách. Trong cột: mã CUS tăng dần như tab Danh sách.
 */
export function buildStatusBoard(statuses: readonly StatusBoardStatus[], customers: readonly StatusBoardCustomer[]): StatusBoard {
  const sorted = [...statuses].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "vi"));
  const byStatus = new Map<string, StatusBoardCustomer[]>(sorted.map((s) => [s.id, []]));
  const none: StatusBoardCustomer[] = [];
  for (const c of customers) {
    const bucket = c.profileStatusId ? byStatus.get(c.profileStatusId) : undefined;
    (bucket ?? none).push(c);
  }
  const columns: StatusBoardColumn[] = [];
  for (const s of sorted) {
    const list = byStatus.get(s.id) ?? [];
    if (!s.active && list.length === 0) continue;
    columns.push({ key: s.id, name: s.name, color: s.color, customers: list.sort(compareClientRows) });
  }
  if (none.length) columns.push({ key: NO_PROFILE_STATUS_KEY, name: null, color: null, customers: none.sort(compareClientRows) });
  return { columns, total: customers.length };
}

/** Cột đang chọn trên điện thoại: cột người xem đã bấm (nếu còn), không thì cột đầu tiên có khách, không có thì cột đầu. */
export function pickStatusColumn(columns: readonly StatusBoardColumn[], picked: string | null): string | null {
  if (picked && columns.some((c) => c.key === picked)) return picked;
  return (columns.find((c) => c.customers.length > 0) ?? columns[0])?.key ?? null;
}
