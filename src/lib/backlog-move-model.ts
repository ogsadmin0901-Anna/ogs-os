/**
 * OGS-347: nút Lên / Xuống đổi thứ tự 1 việc trong danh sách việc của Space (Danh sách / Việc chưa xếp / mục theo giai đoạn).
 *
 * - "Liền trên / liền dưới" và "đầu / cuối nhóm" tính theo các việc ĐANG HIỆN trong nhóm đang hiện (đã qua bộ lọc).
 * - Lưu: chỉ việc được bấm đổi chỗ — chuyển nó ngay trước (Lên) / ngay sau (Xuống) việc liền kề, các việc khác (kể cả việc bị lọc
 *   ẩn) giữ nguyên thứ tự so với nhau. Nhờ vậy luật "chỉ sửa việc của mình" ở server (othersKeepOrder) vẫn qua khi việc được bấm là
 *   việc của mình.
 */

export type MoveDirection = "up" | "down";

/** Việc liền trên / liền dưới của việc ở vị trí `index` trong nhóm đang hiện (null = đầu / cuối nhóm). */
export function visibleNeighbors(group: readonly { id: string }[], index: number): { prevId: string | null; nextId: string | null } {
  return { prevId: group[index - 1]?.id ?? null, nextId: group[index + 1]?.id ?? null };
}

/**
 * Thứ tự mới của `order` sau khi đưa `id` lên ngay trước (up) / xuống ngay sau (down) `neighborId`. Các id khác giữ nguyên thứ tự.
 * Thiếu 1 trong 2 id, trùng id, hoặc thứ tự không đổi → null (không cần lưu).
 */
export function moveNextTo(order: readonly string[], id: string, neighborId: string, dir: MoveDirection): string[] | null {
  if (id === neighborId || !order.includes(id) || !order.includes(neighborId)) return null;
  const rest = order.filter((x) => x !== id);
  const at = rest.indexOf(neighborId) + (dir === "down" ? 1 : 0);
  const next = [...rest.slice(0, at), id, ...rest.slice(at)];
  return next.every((x, i) => x === order[i]) ? null : next;
}

/**
 * Danh sách id gửi lên server (ghi lại backlogOrder 0..n-1): mọi việc đã tải theo đúng thứ tự đang hiện (cùng thứ tự server trả về)
 * — thứ tự giữa các sprint / việc bị ẩn giữ nguyên. Quá giới hạn của server → chỉ các việc cùng sprint với 2 việc đổi chỗ.
 */
export function moveScope<T extends { id: string; sprintId: string | null }>(items: readonly T[], id: string, neighborId: string, max: number): string[] {
  if (items.length <= max) return items.map((s) => s.id);
  const sprints = new Set(items.filter((s) => s.id === id || s.id === neighborId).map((s) => s.sprintId));
  return items.filter((s) => sprints.has(s.sprintId)).map((s) => s.id);
}

/** Thứ tự mới cần lưu khi bấm Lên / Xuống — null = không đổi gì. */
export function backlogMoveOrder<T extends { id: string; sprintId: string | null }>(
  items: readonly T[], id: string, neighborId: string, dir: MoveDirection, max: number,
): string[] | null {
  return moveNextTo(moveScope(items, id, neighborId, max), id, neighborId, dir);
}
