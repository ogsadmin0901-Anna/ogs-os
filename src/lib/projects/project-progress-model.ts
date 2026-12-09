// Tab "Tiến độ" của trang dự án (OGS-66) — luật THUẦN, test ở project-progress-model.test.ts. Mọi mốc ngày theo giờ VN.
//  - 3 nhóm việc còn mở (không Xong / Hủy): Quá hạn (hạn thật đã qua) · Hôm nay (hạn trong hôm nay) · Tuần này (sau hôm nay tới hết
//    Chủ nhật, tuần T2 → CN). Hạn thật = "Hạn (ngày giờ)", chỉ có ô Hạn (ngày) → 23:59 ngày đó (effectiveDeadline).
//  - Bị chặn: việc còn mở đang Bị chặn, kèm lý do.
//  - Mốc chưa có người phụ trách: Epic của dự án chưa đóng, chưa có PIC.
//  - Lọc PIC: "" = tất cả, NO_PIC = việc chưa giao, còn lại = id người.
// Dữ liệu: src/actions/project-progress.ts · Giao diện: src/components/projects/project-progress-tab.tsx.

import { effectiveDeadline } from "@/lib/crm/customer-work-model";
import { isClosedStatus } from "@/lib/work-item-status";
import { progressBucket, type ProgressBucket } from "@/lib/work-reminder-model";

export const NO_PIC = "__none__";
export const PROGRESS_BUCKETS: readonly ProgressBucket[] = ["overdue", "today", "week"];
export const PROGRESS_BUCKET_LABEL: Readonly<Record<ProgressBucket, string>> = {
  overdue: "Quá hạn",
  today: "Hôm nay",
  week: "Tuần này",
};

export interface ProgressPerson {
  id: string;
  name: string;
}

export interface ProgressTask {
  id: string;
  spaceId: string | null;
  code: string;
  title: string;
  status: string;
  assignee: ProgressPerson | null;
  /** Hạn thật (ISO) — null = không có hạn. */
  due: string | null;
  epicTitle: string | null;
  blockedReason: string | null;
}

export interface ProgressMilestone {
  id: string;
  spaceId: string | null;
  code: string;
  title: string;
  /** Mốc bàn giao "YYYY-MM-DD". */
  deliveryDate: string | null;
}

export interface ProjectProgress {
  groups: Record<ProgressBucket, ProgressTask[]>;
  blocked: ProgressTask[];
  unownedMilestones: ProgressMilestone[];
  /** PIC có việc trong dự án (ô lọc). */
  pics: ProgressPerson[];
  /** Có việc chưa giao (ô lọc có mục "Chưa giao"). */
  hasUnassigned: boolean;
}

/** Hạn thật (ISO) của việc từ 2 cột hạn. */
export function taskDueIso(task: { deadline: Date | null; deadlineAt: Date | null }): string | null {
  return effectiveDeadline(task)?.toISOString() ?? null;
}

const byDue = (a: ProgressTask, b: ProgressTask) => (a.due ?? "").localeCompare(b.due ?? "") || a.title.localeCompare(b.title, "vi");

/** Chia việc vào 3 nhóm + khối Bị chặn (chỉ việc còn mở). */
export function buildProgress(
  tasks: readonly ProgressTask[],
  milestones: readonly (ProgressMilestone & { status: string; assigneeId: string | null })[],
  now: Date,
): ProjectProgress {
  const groups: Record<ProgressBucket, ProgressTask[]> = { overdue: [], today: [], week: [] };
  const blocked: ProgressTask[] = [];
  const pics = new Map<string, ProgressPerson>();
  let hasUnassigned = false;
  for (const task of tasks) {
    if (isClosedStatus(task.status)) continue;
    if (task.assignee) pics.set(task.assignee.id, task.assignee);
    else hasUnassigned = true;
    const bucket = progressBucket(task.due ? new Date(task.due) : null, now);
    if (bucket) groups[bucket].push(task);
    if (task.status === "BLOCKED") blocked.push(task);
  }
  for (const key of PROGRESS_BUCKETS) groups[key].sort(byDue);
  blocked.sort(byDue);
  const unownedMilestones = milestones
    .filter((m) => !m.assigneeId && !isClosedStatus(m.status))
    .map(({ id, spaceId, code, title, deliveryDate }) => ({ id, spaceId, code, title, deliveryDate }))
    .sort((a, b) => (a.deliveryDate ?? "9999").localeCompare(b.deliveryDate ?? "9999") || a.title.localeCompare(b.title, "vi"));
  return {
    groups,
    blocked,
    unownedMilestones,
    pics: [...pics.values()].sort((a, b) => a.name.localeCompare(b.name, "vi")),
    hasUnassigned,
  };
}

/** Việc khớp ô lọc PIC. */
export function matchesPic(task: Pick<ProgressTask, "assignee">, pic: string): boolean {
  if (!pic) return true;
  if (pic === NO_PIC) return task.assignee === null;
  return task.assignee?.id === pic;
}

/** Áp ô lọc PIC lên 3 nhóm + Bị chặn (mốc chưa có người phụ trách không lọc theo PIC). */
export function filterProgressByPic(progress: ProjectProgress, pic: string): ProjectProgress {
  if (!pic) return progress;
  const keep = (list: ProgressTask[]) => list.filter((t) => matchesPic(t, pic));
  return {
    ...progress,
    groups: { overdue: keep(progress.groups.overdue), today: keep(progress.groups.today), week: keep(progress.groups.week) },
    blocked: keep(progress.blocked),
  };
}
