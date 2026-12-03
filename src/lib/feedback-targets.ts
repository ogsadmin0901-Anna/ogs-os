// Feedback ở tab Discovery của dự án gắn chỉ tiêu của chính dự án đó (EXC-2088). Luật THUẦN — dùng chung server action, bảng Feedback
// (src/components/feedback/feedback-view.ts) và test. Luật "chỉ tiêu thuộc dự án hiện tại" giống Story / Task (EXC-1791).

export const FEEDBACK_TARGETS_LABEL = "Chỉ tiêu";
export const FEEDBACK_NO_TARGET_LABEL = "Chưa gắn chỉ tiêu";
export const FEEDBACK_PROJECT_HAS_NO_TARGETS = "Dự án chưa có chỉ tiêu";
export const FEEDBACK_TARGETS_SAVE_FAILED = "Chưa lưu được chỉ tiêu — thử lại";
export const FEEDBACK_TARGETS_NEED_PROJECT = "Gắn feedback vào dự án trước rồi mới chọn chỉ tiêu";
export const FEEDBACK_TARGETS_OUTSIDE_PROJECT =
  "Có chỉ tiêu không thuộc dự án của feedback này hoặc vừa bị xoá — tải lại trang rồi chọn lại";

export interface FeedbackTargetRef {
  id: string;
  name: string;
}

/** 1 dòng nối feedback ↔ chỉ tiêu đọc từ DB (kèm dự án + thứ tự của chỉ tiêu). */
export interface LinkedFeedbackTarget extends FeedbackTargetRef {
  projectId: string;
  sortOrder: number;
  createdAt: Date | string;
}

/** Đổi dự án của feedback (kể cả bỏ trống) → bỏ hết chỉ tiêu cũ; giữ nguyên dự án → giữ (spec mục 9). */
export function feedbackTargetsDropOnProjectChange(currentProjectId: string | null, nextProjectId: string | null): boolean {
  return (currentProjectId ?? null) !== (nextProjectId ?? null);
}

/** Thứ tự chỉ tiêu như trang dự án: sortOrder rồi ngày tạo. */
export function compareProjectTargets(
  a: { sortOrder: number; createdAt: Date | string },
  b: { sortOrder: number; createdAt: Date | string },
): number {
  return a.sortOrder - b.sortOrder || new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
}

/**
 * Chỉ tiêu hiện trên 1 feedback: chỉ những chỉ tiêu thuộc dự án hiện tại của feedback (dòng cũ của dự án khác nếu còn sót thì bỏ),
 * theo thứ tự chỉ tiêu của dự án. Không có dự án → không có chỉ tiêu.
 */
export function visibleFeedbackTargets(linked: readonly LinkedFeedbackTarget[], projectId: string | null): FeedbackTargetRef[] {
  if (!projectId) return [];
  return linked
    .filter((t) => t.projectId === projectId)
    .sort(compareProjectTargets)
    .map((t) => ({ id: t.id, name: t.name }));
}

/** Chữ trên ô "Chỉ tiêu": tên các chỉ tiêu đã gắn, cách nhau dấu phẩy. */
export function feedbackTargetsText(targets: readonly FeedbackTargetRef[]): string {
  return targets.map((t) => t.name).join(", ");
}

export interface FeedbackTargetGroup<T> {
  key: string;
  label: string;
  items: T[];
}

/**
 * Group by "Chỉ tiêu": mỗi chỉ tiêu 1 nhóm, theo thứ tự chỉ tiêu của dự án (`order`); 1 feedback gắn nhiều chỉ tiêu nằm ở mọi nhóm đó
 * (PO 2026-11-30: tổng số đếm các nhóm có thể lớn hơn số feedback — chủ ý). Feedback chưa gắn → nhóm cuối "Chưa gắn chỉ tiêu"
 * (khoá `noneKey`). Chỉ có nhóm khi có feedback; giữ thứ tự dòng trong mỗi nhóm.
 */
export function groupFeedbackByTargets<T extends { targets: readonly FeedbackTargetRef[] }>(
  rows: readonly T[],
  order: readonly FeedbackTargetRef[],
  noneKey: string,
): FeedbackTargetGroup<T>[] {
  const map = new Map<string, FeedbackTargetGroup<T>>();
  const none: T[] = [];
  for (const row of rows) {
    if (row.targets.length === 0) {
      none.push(row);
      continue;
    }
    for (const t of row.targets) {
      const group = map.get(t.id) ?? { key: t.id, label: t.name, items: [] };
      if (!group.items.includes(row)) group.items.push(row);
      map.set(t.id, group);
    }
  }
  const rank = new Map(order.map((t, i) => [t.id, i] as const));
  // Chỉ tiêu không có trong danh sách của dự án (vừa đổi / chưa tải lại) → sau các nhóm đã biết, theo lần gặp đầu.
  const groups = [...map.values()].sort((a, b) => (rank.get(a.key) ?? order.length) - (rank.get(b.key) ?? order.length));
  if (none.length > 0) groups.push({ key: noneKey, label: FEEDBACK_NO_TARGET_LABEL, items: none });
  return groups;
}
