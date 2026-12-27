// Xoá nhiều phản hồi cùng lúc trên bảng Phản hồi (OGS-269). Logic thuần — dùng chung cho server action (deleteFeedbacks)
// và bảng (feedback-board.tsx).

/** Số phản hồi tối đa trong 1 lần xoá nhiều. */
export const FEEDBACK_BULK_DELETE_MAX = 500;

/** Kết quả xoá nhiều: id đã xoá, số mục bị từ chối vì thiếu quyền, số mục không còn (đã bị xoá / không xem được). */
export interface FeedbackBulkDeleteResult {
  deletedIds: string[];
  denied: number;
  missing: number;
}

/** Kiểu báo sau khi xoá nhiều: success = xoá hết; warning = xoá được một phần (có mục bỏ qua); error = không xoá được mục nào. */
export function feedbackBulkDeleteTone(result: FeedbackBulkDeleteResult): "success" | "warning" | "error" {
  if (result.denied === 0 && result.missing === 0) return "success";
  return result.deletedIds.length > 0 ? "warning" : "error";
}

/**
 * Id các dòng "Chọn tất cả" sẽ chọn: dòng đang thấy (đúng bộ lọc — `groups` đã lọc; bỏ nhóm đang thu gọn) mà người xem xoá được.
 * Gom theo Chỉ tiêu thì 1 phản hồi có thể nằm ở nhiều nhóm → bỏ trùng, giữ thứ tự xuất hiện đầu.
 */
export function selectableVisibleIds<T extends { id: string }>(
  groups: readonly { key: string; items: readonly T[] }[],
  collapsed: readonly string[],
  canSelect: (item: T) => boolean,
): string[] {
  const ids = new Set<string>();
  for (const group of groups) {
    if (collapsed.includes(group.key)) continue;
    for (const item of group.items) if (canSelect(item)) ids.add(item.id);
  }
  return [...ids];
}

/** Trạng thái ô "Chọn tất cả": all = mọi dòng chọn được đã chọn; some = chọn một phần; none = chưa chọn dòng nào đang thấy. */
export function selectAllState(selected: readonly string[], visibleIds: readonly string[]): "all" | "some" | "none" {
  if (visibleIds.length === 0) return "none";
  const chosen = new Set(selected);
  const count = visibleIds.filter((id) => chosen.has(id)).length;
  if (count === 0) return "none";
  return count === visibleIds.length ? "all" : "some";
}

/** Bấm "Chọn tất cả": đã chọn hết dòng đang thấy → bỏ chọn các dòng đó; chưa → thêm hết (giữ các mục đã chọn khác). */
export function toggleSelectAll(selected: readonly string[], visibleIds: readonly string[]): string[] {
  if (selectAllState(selected, visibleIds) === "all") {
    const visible = new Set(visibleIds);
    return selected.filter((id) => !visible.has(id));
  }
  return [...new Set([...selected, ...visibleIds])];
}

/** Tick / bỏ tick 1 dòng. */
export function toggleSelected(selected: readonly string[], id: string): string[] {
  return selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
}
