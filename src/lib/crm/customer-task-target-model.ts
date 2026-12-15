// Luật chọn nơi lưu task của khách (OGS-150) — THUẦN, test: customer-task-target-model.test.ts.
// Task tạo từ hồ sơ khách (tab "Dự án & Việc", nút Tạo nhanh, task follow up của tương tác) LUÔN lưu vào space CRM của khách ("Clients"),
// loại cố định là Task; không có ô chọn Space / Loại. Dự án (tuỳ chọn) chỉ là dự án của khách nằm trong Clients.
// Máy chủ (src/lib/crm/customer-task-server.ts) chặn mọi nơi lưu khác — kể cả khi gọi thẳng API.

import { quickCreateTypes } from "@/lib/quick-create/quick-create-model";

// Câu lỗi máy chủ (dịch qua src/i18n/server-error-sources.ts — bản vi không dùng chữ "space" / "Clients").
export const CLIENTS_NOT_FOUND = "Không tìm thấy space Clients của khách — nhờ quản trị kiểm tra lại";
export const CLIENTS_NO_TASK_TYPE = "Space Clients chưa có loại Task — nhờ quản trị bổ sung rồi tạo lại";
export const CLIENTS_NO_PERMISSION = "Bạn chưa có quyền tạo việc ở space Clients — nhờ Owner space Clients cấp quyền";
export const TARGET_NOT_CLIENTS = "Task của khách chỉ lưu vào space Clients — không lưu sang space khác";
export const PROJECT_NOT_IN_CLIENTS = "Dự án không nằm trong space Clients — chọn dự án khác hoặc để trống";
export const TYPE_NOT_TASK = "Task của khách chỉ tạo được loại Task";

/** Id loại Task của space (theo tên, như hộp Tạo nhanh) — không có → null. */
export function clientsTaskTypeId(types: readonly { id: string; name: string }[]): string | null {
  return quickCreateTypes(types).find((t) => t.kind === "task")?.id ?? null;
}

/** Space Clients có dùng được để lưu task của khách không — lỗi đầu tiên gặp, hoặc null. */
export function clientsTargetProblem(t: { exists: boolean; isCrm: boolean; taskTypeId: string | null; canCreate: boolean }): string | null {
  if (!t.exists || !t.isCrm) return CLIENTS_NOT_FOUND;
  if (!t.taskTypeId) return CLIENTS_NO_TASK_TYPE;
  if (!t.canCreate) return CLIENTS_NO_PERMISSION;
  return null;
}

/**
 * Nơi lưu gửi lên có hợp lệ không: space gửi kèm (nếu có) phải là Clients; dự án (nếu có) phải nằm trong Clients; loại (nếu có) phải là
 * loại Task của Clients. Hợp lệ → null.
 */
export function customerTaskPlacementProblem(p: {
  clientsSpaceId: string;
  taskTypeId: string;
  targetSpaceId?: string | null;
  projectSpaceId?: string | null;
  typeId?: string | null;
}): string | null {
  if (p.targetSpaceId && p.targetSpaceId !== p.clientsSpaceId) return TARGET_NOT_CLIENTS;
  if (p.projectSpaceId !== undefined && p.projectSpaceId !== null && p.projectSpaceId !== p.clientsSpaceId) return PROJECT_NOT_IN_CLIENTS;
  if (p.typeId && p.typeId !== p.taskTypeId) return TYPE_NOT_TASK;
  return null;
}

/** Dự án của khách hiện ở ô "Dự án": chỉ dự án nằm trong Clients (dự án gắn khách ở space khác bị ẩn). */
export function clientsProjects<T extends { spaceId: string }>(projects: readonly T[], clientsSpaceId: string): T[] {
  return projects.filter((p) => p.spaceId === clientsSpaceId);
}

/**
 * Dự án chọn sẵn khi mở form: khách có đúng 1 dự án trong Clients → dự án đó (task vào Epic chung của dự án — OGS-163); 0 hoặc nhiều →
 * "" (lưu thẳng vào Clients).
 */
export function defaultCustomerTaskProjectId(projects: readonly { id: string }[]): string {
  return projects.length === 1 ? projects[0].id : "";
}
