// OGS-281 — tab Bảng trên điện thoại (≤ 768px): danh sách nhóm theo trạng thái (hoặc theo người khi bật "Chia theo người"), mỗi việc 1
// dòng gọn, không kéo thả. File này giữ luật thuần (nhóm, thu gọn mặc định, trạng thái chuyển được) — giao diện ở
// src/components/spaces/space-board-mobile.tsx.

/** Màn ≤ 768px dùng bản điện thoại (spec OGS-281 mục 2); rộng hơn là bảng kéo thả. */
export const BOARD_MOBILE_QUERY = "(max-width: 768px)";

/** Nhóm mặc định thu gọn: Hoàn thành / Xong và Hủy. */
export const BOARD_MOBILE_COLLAPSED_STATUSES: readonly string[] = ["DONE", "CANCELLED"];

/** Khoá nhóm "Chưa giao" khi chia theo người. */
export const UNASSIGNED_LANE = "unassigned";

export interface StatusGroup<T> {
  status: string;
  items: T[];
}

export interface PersonLane<T> {
  /** Id người làm, hoặc UNASSIGNED_LANE. */
  id: string;
  items: T[];
}

/** Nhóm theo trạng thái — đủ mọi trạng thái theo đúng thứ tự cột (nhóm rỗng vẫn có). Trạng thái lạ bị bỏ qua như bảng máy tính. */
export function groupByStatus<T extends { status: string }>(items: readonly T[], statuses: readonly string[]): StatusGroup<T>[] {
  const map = new Map<string, T[]>(statuses.map((s) => [s, []]));
  for (const item of items) map.get(item.status)?.push(item);
  return statuses.map((status) => ({ status, items: map.get(status) ?? [] }));
}

/**
 * Nhóm theo người làm (thứ tự người như bảng máy tính: theo việc gặp trước), "Chưa giao" luôn cuối. Trong mỗi người, việc xếp theo thứ
 * tự trạng thái (giữ thứ tự gốc trong cùng trạng thái).
 */
export function groupByPerson<T extends { status: string; assignee: { id: string } | null }>(
  items: readonly T[],
  statuses: readonly string[],
): PersonLane<T>[] {
  const rank = new Map(statuses.map((s, i) => [s, i]));
  const lanes = new Map<string, T[]>();
  for (const item of items) {
    if (!rank.has(item.status)) continue;
    const id = item.assignee?.id ?? UNASSIGNED_LANE;
    const lane = lanes.get(id);
    if (lane) lane.push(item);
    else lanes.set(id, [item]);
  }
  const result: PersonLane<T>[] = [];
  let unassigned: PersonLane<T> | null = null;
  for (const [id, list] of lanes) {
    const sorted = list
      .map((item, i) => ({ item, i }))
      .sort((a, b) => (rank.get(a.item.status) ?? 0) - (rank.get(b.item.status) ?? 0) || a.i - b.i)
      .map((x) => x.item);
    if (id === UNASSIGNED_LANE) unassigned = { id, items: sorted };
    else result.push({ id, items: sorted });
  }
  if (unassigned) result.push(unassigned);
  return result;
}

/** Khoá thu gọn của 1 nhóm (nhóm trạng thái và nhóm người không trùng nhau). */
export function statusGroupKey(status: string): string {
  return `status:${status}`;
}
export function personGroupKey(id: string): string {
  return `person:${id}`;
}

/** Nhóm trạng thái mặc định thu gọn: Hoàn thành, Hủy, hoặc nhóm không có việc. */
export function defaultStatusCollapsed(status: string, count: number): boolean {
  return count === 0 || BOARD_MOBILE_COLLAPSED_STATUSES.includes(status);
}

/** Đang thu gọn? Người dùng đã bấm thì theo lựa chọn đó, chưa bấm thì theo mặc định. */
export function isCollapsed(key: string, defaultCollapsed: boolean, overrides: Readonly<Record<string, boolean>>): boolean {
  return overrides[key] ?? defaultCollapsed;
}

/** Các trạng thái chuyển được từ menu ⋯ — mọi trạng thái trừ trạng thái hiện tại, giữ thứ tự cột. */
export function moveTargets(current: string, statuses: readonly string[]): string[] {
  return statuses.filter((s) => s !== current);
}
