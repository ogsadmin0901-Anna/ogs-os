import { ActionError } from "@/lib/action-error";

/** Khớp cột `title VARCHAR(200)` của WorkItem / Subtask. */
export const WORK_ITEM_TITLE_MAX = 200;

/** Chuẩn hoá tiêu đề work item / epic / subtask ở biên server: trim, 1–200 ký tự, ngược lại ActionError. */
export function normalizeWorkItemTitle(value: unknown): string {
  const title = typeof value === "string" ? value.trim() : "";
  if (!title || title.length > WORK_ITEM_TITLE_MAX) {
    throw new ActionError(`Tiêu đề phải từ 1–${WORK_ITEM_TITLE_MAX} ký tự`);
  }
  return title;
}
