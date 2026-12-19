"use server";

import { requireAuth } from "@/lib/require-auth";
import { loadTaskTarget, type TaskTarget } from "@/lib/tasks/task-core-read";

// Dòng "Không gian · Khách · Nhãn · Dự án · Dịch vụ" ở chi tiết việc và việc con (OGS-171). Việc con gọi với id việc cha (chỉ đọc).
// Không xem được việc → lỗi "Mục này không tồn tại…" (loadVisibleWorkItem).
export async function getTaskTarget(workItemId: string): Promise<TaskTarget> {
  const session = await requireAuth();
  return loadTaskTarget(session, workItemId);
}
