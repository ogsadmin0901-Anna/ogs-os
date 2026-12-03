import type { Priority, WorkItemStatus } from "@prisma/client";
import type { Ymd } from "@/lib/calendar-time";
import type { CalendarChecklistCount, CalendarPerson, CalendarWorkItemType } from "@/lib/time-block-types";
import type { WorkStageView } from "@/lib/work-stage-model";

// Kiểu dữ liệu trang "Việc của tôi" (/my-tasks) — server loader (src/lib/my-work.ts) ↔ UI (src/components/my-tasks).
// Module THUẦN (chỉ kiểu): client import được. Thời gian theo phút, tính từ khối thời gian trên Calendar của space
// (cùng luật với Calendar: khối đã diễn ra = Đã làm, phần chưa tới = Sắp tới, mọi người, mọi tuần).

export interface MyWorkSpace {
  id: string;
  key: string;
  name: string;
}

/** Tham chiếu gọn tới 1 work item (epic / việc cha). */
export interface MyWorkRef {
  id: string;
  /** "APP-12" — null nếu chưa có số. */
  key: string | null;
  title: string;
}

/** Khối kế tiếp trên Calendar (đang diễn ra hoặc sắp tới) của việc. */
export interface MyWorkNextBlock {
  /** ISO instant. */
  startAt: string;
  /** ISO instant. */
  endAt: string;
  /** Lịch của ai. */
  user: CalendarPerson;
}

interface MyWorkBase {
  id: string;
  key: string | null;
  title: string;
  status: WorkItemStatus;
  priority: Priority;
  space: MyWorkSpace;
  sprint: { id: string; name: string } | null;
  /** Hạn chót "YYYY-MM-DD" dùng để xếp nhóm — subtask chưa có hạn lấy hạn của việc cha. */
  deadline: Ymd | null;
  /** `deadline` là hạn của việc cha (subtask chưa đặt hạn riêng). */
  deadlineFromParent: boolean;
  /** Ước lượng (giờ) — null = chưa ước lượng. */
  estimate: number | null;
  /** Phút đã làm (work item: gồm khối gắn subtask của nó, như chi tiết việc trên Calendar). */
  spentMinutes: number;
  /** Phút đã xếp lịch nhưng chưa diễn ra. */
  upcomingMinutes: number;
  /** Ước lượng − Đã làm, không âm — null khi chưa ước lượng. */
  remainingMinutes: number | null;
  /** Đã làm vượt ước lượng bao nhiêu phút (0 = không vượt / chưa ước lượng). */
  overrunMinutes: number;
  nextBlock: MyWorkNextBlock | null;
  /** Work item mở trang chi tiết (subtask → việc cha). */
  workItemId: string;
  /** Giai đoạn việc agent làm (chỉ work item); null / thiếu = việc thường. */
  workStage?: WorkStageView | null;
}

export interface MyWorkItemEntry extends MyWorkBase {
  kind: "item";
  type: CalendarWorkItemType | null;
  /** Việc cha của work item (thường là Epic). */
  epic: MyWorkRef | null;
  /** Checklist = subtask của work item: đã xong / tổng. */
  checklist: CalendarChecklistCount;
}

export interface MyWorkSubtaskEntry extends MyWorkBase {
  kind: "subtask";
  /** Việc cha (subtask luôn thuộc 1 work item). */
  parent: MyWorkRef;
}

export type MyWorkEntry = MyWorkItemEntry | MyWorkSubtaskEntry;

/** Việc / subtask vừa hoàn thành (10 mục mới nhất). */
export interface MyWorkDoneEntry {
  kind: "item" | "subtask";
  id: string;
  key: string | null;
  title: string;
  space: MyWorkSpace;
  /** Subtask → việc cha. */
  parent: MyWorkRef | null;
  workItemId: string;
  /** ISO instant — lần cập nhật cuối (≈ lúc hoàn thành). */
  doneAt: string;
}

export interface MyWorkData {
  /** Hôm nay theo giờ VN. */
  today: Ymd;
  /** Thứ Hai đầu tuần này (giờ VN). */
  weekStart: Ymd;
  /** Lúc tải (ISO) — mốc tính Đã làm / Sắp tới. */
  loadedAt: string;
  entries: MyWorkEntry[];
  /** Phút đã làm tuần này trên lịch của tôi (mọi space tôi là thành viên). */
  weekSpentMinutes: number;
  recentlyDone: MyWorkDoneEntry[];
  /** Số việc / subtask vượt trần → chỉ hiện phần đầu. */
  capped: boolean;
}

/** Trần số work item / subtask mở mỗi loại (loader cắt, UI báo). */
export const MY_WORK_OPEN_CAP = 300;

/** Cách nhóm danh sách — lưu trên URL `?group=`. */
export type MyWorkGrouping = "deadline" | "space";

export const MY_WORK_GROUPINGS: readonly MyWorkGrouping[] = ["deadline", "space"];

export function parseMyWorkGrouping(value: unknown): MyWorkGrouping {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "space" ? "space" : "deadline";
}
