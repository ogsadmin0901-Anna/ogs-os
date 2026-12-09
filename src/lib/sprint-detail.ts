// Chi tiết 1 sprint (/spaces/[spaceId]/sprints/[sprintId] — owner 2026-11-03: "sprint không xem được chi tiết, không thấy
// các công việc hoàn thành đã làm của sprint đó"). Việc của sprint = việc đang ở sprint + việc đã từng ở sprint rồi chuyển đi
// (work_item_sprint — chỉ đủ từ 2026-11-03). HỢP ĐỒNG server ↔ UI + phần THUẦN chia nhóm (có test). Không import server.

import type { SprintHistoryStatus } from "@/lib/sprint-history";
import { isClosedStatus } from "@/lib/work-item-status";

export interface SprintDetailItem {
  id: string;
  /** "EXECUTION-12" — null khi việc chưa có số. */
  key: string | null;
  taskNumber: number | null;
  title: string;
  status: string;
  priority: string;
  points: number;
  type: { name: string; icon: string; color: string } | null;
  assignee: { id: string; name: string; avatarUrl: string | null } | null;
  /** Sprint việc đang ở (null = backlog). */
  currentSprint: { id: string; name: string } | null;
  /** Cờ rủi ro + mô tả (EXC-1786) — chỉ hiện khi loại là Story / Task (RiskFlagBadge). */
  atRisk: boolean;
  riskNote: string | null;
  /** ISO — lần chuyển sang DONE gần nhất (null = chưa xong / không có lịch sử). */
  doneAt: string | null;
  subtasks: { done: number; total: number };
}

export interface SprintDetail {
  id: string;
  name: string;
  goal: string | null;
  status: SprintHistoryStatus;
  /** "YYYY-MM-DD" | null */
  startDate: string | null;
  endDate: string | null;
  spaceId: string;
  spaceName: string;
  productGoals: { productId: string; productName: string; goal: string }[];
  items: SprintDetailItem[];
}

export interface SprintItemGroups {
  /** Còn ở sprint và đã DONE. */
  done: SprintDetailItem[];
  /** Còn ở sprint, chưa DONE. */
  open: SprintDetailItem[];
  /** Đã sang sprint khác / về backlog (kể cả xong ở sprint sau). */
  moved: SprintDetailItem[];
}

function byKey(a: SprintDetailItem, b: SprintDetailItem): number {
  if (a.taskNumber !== b.taskNumber) {
    if (a.taskNumber === null) return 1;
    if (b.taskNumber === null) return -1;
    return a.taskNumber - b.taskNumber;
  }
  return a.title.localeCompare(b.title, "vi");
}

/** Xong gần nhất lên đầu; chưa có ngày xong xếp cuối (theo số việc). */
function byDoneAtDesc(a: SprintDetailItem, b: SprintDetailItem): number {
  if (a.doneAt !== b.doneAt) {
    if (a.doneAt === null) return 1;
    if (b.doneAt === null) return -1;
    return a.doneAt < b.doneAt ? 1 : -1;
  }
  return byKey(a, b);
}

export function groupSprintItems(items: readonly SprintDetailItem[], sprintId: string): SprintItemGroups {
  const inSprint = items.filter((item) => item.currentSprint?.id === sprintId);
  return {
    // Hủy = đã đóng (OGS-35) → nằm nhóm đã xong, không ở nhóm chưa xong.
    done: inSprint.filter((item) => isClosedStatus(item.status)).sort(byDoneAtDesc),
    open: inSprint.filter((item) => !isClosedStatus(item.status)).sort(byKey),
    moved: items.filter((item) => item.currentSprint?.id !== sprintId).sort(byKey),
  };
}

export interface SprintGroupSummary {
  /** Việc còn ở sprint (đã xong + chưa xong) — cùng số với thẻ ở trang Sprints. */
  scope: number;
  done: number;
  open: number;
  moved: number;
  /** done ÷ scope (0..100). */
  percent: number;
  points: { done: number; total: number };
}

export function summarizeSprintGroups(groups: SprintItemGroups): SprintGroupSummary {
  const scope = groups.done.length + groups.open.length;
  const sumPoints = (list: readonly SprintDetailItem[]) => list.reduce((sum, item) => sum + item.points, 0);
  const donePoints = sumPoints(groups.done);
  return {
    scope,
    done: groups.done.length,
    open: groups.open.length,
    moved: groups.moved.length,
    percent: scope > 0 ? Math.round((groups.done.length / scope) * 100) : 0,
    points: { done: donePoints, total: donePoints + sumPoints(groups.open) },
  };
}
