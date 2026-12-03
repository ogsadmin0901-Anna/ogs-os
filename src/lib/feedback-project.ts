// Gắn feedback (bảng Feedback của space) với dự án của cùng space — EXC-1563. Logic thuần, dùng chung server + client.

/** Câu báo lỗi khi dự án chọn không có / thuộc space khác (không lộ dự án space khác có tồn tại hay không). */
export const FEEDBACK_PROJECT_NOT_IN_SPACE = "Dự án không tồn tại trong space này";

/**
 * Lý do không gắn được dự án vào feedback của space `spaceId`; null = gắn được. `project` = dự án tìm theo id (null = không có).
 */
export function feedbackProjectDenial(project: { spaceId: string } | null, spaceId: string): string | null {
  if (!project || project.spaceId !== spaceId) return FEEDBACK_PROJECT_NOT_IN_SPACE;
  return null;
}

/**
 * Bảng Feedback nhúng ở tab Discovery của 1 dự án: chỉ giữ feedback đang gắn dự án đó (đổi dự án ngay trong tab → mục biến khỏi
 * tab liền, không đợi server). projectId null = bảng của space → giữ nguyên.
 */
export function feedbacksInProject<T extends { project: { id: string } | null }>(items: T[], projectId: string | null): T[] {
  if (!projectId) return items;
  return items.filter((item) => item.project?.id === projectId);
}
