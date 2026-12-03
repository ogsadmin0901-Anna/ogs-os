// PATCH /api/agent/v1/tasks/<mã subtask>: subtask chỉ đổi được người làm, repo, trạng thái (TODO / IN_PROGRESS / DONE) — không có
// loại / việc cha / sprint / nhãn / chỉ tiêu riêng (docs/superpowers/specs/2026-11-17-subtask-agent-task-design.md). THUẦN — có test.

import { parseTaskFields, TaskInputError, type TaskStatus } from "@/lib/agent/task-write-model";

export const SUBTASK_PATCH_FIELDS = ["assignee", "manager", "repos", "status"] as const;

export interface SubtaskPatch {
  /** Username người làm mới; null = bỏ người làm. */
  assignee?: string | null;
  /** Username Người phụ trách (người thật); null = bỏ trống (dùng của việc cha). */
  manager?: string | null;
  /** Key repo (thay cả bộ); [] = bỏ hết → dùng repo của việc cha. */
  repos?: string[];
  status?: TaskStatus;
}

const ALLOWED: ReadonlySet<string> = new Set(SUBTASK_PATCH_FIELDS);

/** Body PATCH của subtask. Trường ngoài SUBTASK_PATCH_FIELDS → lỗi nêu đúng trường (bot không tưởng đã ghi mà thật ra bị bỏ qua). */
export function parseSubtaskPatch(body: unknown): SubtaskPatch {
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new TaskInputError("Body phải là object JSON");
  const denied = Object.keys(body).filter((k) => !ALLOWED.has(k));
  if (denied.length > 0) throw new TaskInputError(`Subtask không đổi được ${denied.join(", ")}`);
  // Kiểm dạng giá trị dùng chung với PATCH task (assignee chữ / null, status đúng giá trị, repos đúng dạng key).
  const { assignee, manager, repos, status } = parseTaskFields(body);
  const patch: SubtaskPatch = {
    ...(assignee !== undefined && { assignee }),
    ...(manager !== undefined && { manager }),
    ...(repos !== undefined && { repos }),
    ...(status !== undefined && { status }),
  };
  if (Object.keys(patch).length === 0) throw new TaskInputError("Không có trường nào để sửa");
  return patch;
}
