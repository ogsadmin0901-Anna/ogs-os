import { updateWorkItem } from "@/actions/work-items";
import { updateWorkItemRepos } from "@/actions/work-item-repos";
import type { Ymd } from "@/lib/calendar-time";
import { formatYmd } from "@/lib/projects/format";
import type { ProjectPerson } from "@/lib/projects/types";
import { taskStatusLabel, type TaskStatus } from "@/components/projects/project-ui";

// Sửa 1 việc ngay trên dòng việc của dự án (qua updateWorkItem / updateWorkItemRepos — tự kiểm quyền như mọi nơi): lệnh lưu + câu báo
// thành công / lỗi.

export interface TaskEdit {
  run: () => Promise<unknown>;
  ok?: string;
  fail: string;
}

export const assignEdit = (taskId: string, person: ProjectPerson | null): TaskEdit => ({
  run: () => updateWorkItem(taskId, { assigneeId: person?.id ?? null }),
  ok: person ? `Đã giao việc cho ${person.name}` : "Đã bỏ người làm",
  fail: "Không giao được việc",
});

export const deadlineEdit = (taskId: string, deadline: Ymd | null): TaskEdit => ({
  run: () => updateWorkItem(taskId, { deadline }),
  ok: deadline ? `Đã đổi hạn sang ${formatYmd(deadline, true)}` : "Đã xoá hạn",
  fail: "Không đổi được hạn",
});

export const statusEdit = (taskId: string, status: TaskStatus, blockedReason?: string): TaskEdit => ({
  run: () => updateWorkItem(taskId, status === "BLOCKED" ? { status, blockedReason: blockedReason ?? null } : { status }),
  ok: `Đã chuyển sang “${taskStatusLabel(status)}”`,
  fail: "Không đổi được trạng thái việc",
});

/** Thay cả bộ repo của việc (updateWorkItemRepos — quyền sửa việc, hoặc người duyệt plan đang chờ duyệt). */
export const reposEdit = (taskId: string, repoKeys: string[], ok: string): TaskEdit => ({
  run: () => updateWorkItemRepos(taskId, repoKeys),
  ok,
  fail: "Không lưu được repo của việc",
});
