// Ghi biên bản họp (OGS-165) — biên bản vào thư mục nào của Bộ nhớ. THUẦN, test: memory-target-model.test.ts.
// Sự kiện gắn việc có dự án (việc → Epic → dự án) → thư mục dự án; không thì thư mục space ở "Theo space". Trong thư mục đó, file nằm
// ở thư mục con "Họp" (như biên bản cũ). Ai xem được: theo quyền thư mục (corp-memory/visibility.ts) — dự án / space.

import { routeMemoryTarget } from "@/lib/corp-memory/visibility";
import type { MemoryFolderRow } from "@/lib/corp-memory/model";

/** Thư mục con chứa biên bản họp trong thư mục dự án / space. */
export const MEETING_FOLDER_NAME = "Họp";
/** Khoá file tự nạp (memory_file.source = "meeting", sourceRef) — ghi lại 1 lần ghi → cập nhật đúng file đó. */
export const meetingSourceRef = (recordingId: string): string => `meeting-recording:${recordingId}`;

export type MeetingFolderPlan = { level: "project"; folderId: string } | { level: "space"; spaceId: string };

/**
 * `projectId` của lần ghi + thư mục Bộ nhớ hiện có → thư mục dự án (đã tạo bởi ensureMemoryFolders) hoặc thư mục space.
 * Dự án chưa có thư mục (dự án vừa xoá…) → về thư mục space.
 */
export function planMeetingFolder(
  ctx: { projectId: string | null; spaceId: string },
  folders: readonly Pick<MemoryFolderRow, "id" | "kind" | "projectId">[],
): MeetingFolderPlan {
  const target = routeMemoryTarget(ctx);
  if (target?.level === "project") {
    const folder = folders.find((f) => f.kind === "project" && f.projectId === target.id) ?? folders.find((f) => f.projectId === target.id);
    if (folder) return { level: "project", folderId: folder.id };
  }
  return { level: "space", spaceId: ctx.spaceId };
}

/** Link mở file biên bản trong Bộ nhớ (Users → Agent AI → Bộ nhớ, ?folder=&file=). */
export function memoryFileHref(file: { id: string; folderId: string }): string {
  return `/users/agents/memory?folder=${encodeURIComponent(file.folderId)}&file=${encodeURIComponent(file.id)}`;
}
