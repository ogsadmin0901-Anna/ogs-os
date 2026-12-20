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

/** Tên gọn (dự án / khách hàng / người làm) — chỉ để hiện và lọc. */
export interface MyWorkNamed {
  id: string;
  name: string;
}

/**
 * Phạm vi xem của tab My Tasks (OGS-56): "mine" = việc giao cho tôi; "team" = thêm việc giao cho thành viên phòng tôi làm Trưởng
 * phòng (+ phòng con); "company" = mọi việc tôi đọc được (admin hệ thống). Mọi phạm vi đều gồm việc chờ tôi duyệt (Người duyệt = tôi). Server kiểm quyền.
 */
export type MyWorkScope = "mine" | "team" | "company";

export const MY_WORK_SCOPES: readonly MyWorkScope[] = ["mine", "team", "company"];

export const MY_WORK_SCOPE_LABEL: Record<MyWorkScope, string> = { mine: "Của tôi", team: "Team", company: "Toàn công ty" };

export function isMyWorkScope(value: unknown): value is MyWorkScope {
  return typeof value === "string" && (MY_WORK_SCOPES as readonly string[]).includes(value);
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
  /** Giờ hạn "HH:mm" (GMT+7 — OGS-152) của `deadline`; null / thiếu = chỉ ngày (hạn 23:59). */
  deadlineTime?: string | null;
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
  /** Dự án (qua Epic cha → SpaceProjectEpic; subtask: theo việc cha). null = việc không thuộc dự án. */
  project: MyWorkNamed | null;
  /** Khách hàng (WorkItem.customer; subtask: của việc cha). */
  customer: MyWorkNamed | null;
  /** Người được giao. */
  assignee: MyWorkNamed | null;
  /** Thẻ "Chờ tôi duyệt" (OGS-151): Người duyệt = người xem và đang Chờ duyệt (IN_REVIEW). Subtask luôn false (không có Người duyệt). */
  waitingForMe: boolean;
  /** Không gian (workspace — OGS-171) của việc; subtask theo việc cha. null / thiếu = chưa gán. */
  workspace?: string | null;
  /** Việc đã đóng: lúc hoàn thành ≈ lần cập nhật cuối (ISO). Chưa đóng → null / thiếu (OGS-173). */
  closedAt?: string | null;
}

export interface MyWorkItemEntry extends MyWorkBase {
  kind: "item";
  /** Việc Riêng tư (OGS-175) — chỉ người tạo thấy được việc, nên chỉ họ thấy khoá cạnh tên. */
  isPrivate?: boolean;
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

/** Deal tôi phụ trách còn mở (tab "Deal tôi phụ trách" — OGS-151). Bấm = mở Deal ở hồ sơ khách (`href`). */
export interface MyWorkDealEntry {
  id: string;
  /** Mã deal (DEAL001) — chưa có thì mã việc; null nếu cả hai đều chưa có. */
  code: string | null;
  title: string;
  space: MyWorkSpace;
  customer: MyWorkNamed | null;
  /** Pipeline Stage hiện tại. */
  stage: { name: string; color: string } | null;
  /** Ngày dự kiến chốt "YYYY-MM-DD". */
  expectedCloseDate: Ymd | null;
  dealValue: number | null;
  currency: string | null;
  /** Tab Deal của hồ sơ khách mở sẵn deal; deal chưa gắn khách → trang việc. */
  href: string;
}

/** Nhóm việc agent của trang "Chờ tôi": chờ duyệt code · bước người · Cần người · PO đề xuất. */
export type MyWorkAiGroup = "codeReview" | "humanStep" | "needsHuman" | "planProposal";

/** 1 dòng tab "AI cần tôi xử lý" (chỉ Admin hệ thống — OGS-151). Bấm = mở `href` (như trang "Chờ tôi"). */
export interface MyWorkAiEntry {
  key: string;
  group: MyWorkAiGroup;
  /** "OGS-12" — nhóm PO đề xuất: null. */
  code: string | null;
  /** Tên việc; nhóm PO đề xuất: tên dự án. */
  title: string;
  spaceName: string;
  /** Tên bước người đang chờ (nhóm humanStep). */
  stepTitle: string | null;
  /** Số việc PO đề xuất đang chờ (nhóm planProposal). */
  count: number | null;
  isSubtask: boolean;
  /** ISO instant — chờ từ lúc nào. */
  since: string;
  href: string;
}

export interface MyWorkData {
  /** Phạm vi đã tải. */
  scope: MyWorkScope;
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
  /** Tab "Deal tôi phụ trách": Deal còn mở của chính người xem (mọi phạm vi). */
  deals: MyWorkDealEntry[];
  /** Tab "AI cần tôi xử lý" — null = người xem không phải Admin hệ thống (không có tab). */
  ai: MyWorkAiEntry[] | null;
  /**
   * OGS-173: kế hoạch đã tải — chế độ + ngày mốc. `entries` gồm mọi việc trong khoảng của chế độ đó (không trần 300; lọc ưu tiên /
   * Không gian / ô trạng thái ở client — my-work-plan-model.ts) + việc chưa xong hạn 7 ngày tới (cột phải) + "Chưa có hạn" (Ngày).
   */
  plan?: { view: "day" | "week" | "month"; from: Ymd } | null;
}

/** Trần số work item / subtask mở mỗi loại (loader cắt, UI báo). */
export const MY_WORK_OPEN_CAP = 300;

/** Sự kiện hôm nay trên lịch của tôi (cột phải). */
export interface MyWorkTodayEvent {
  id: string;
  title: string;
  /** ISO instant. */
  startAt: string;
  /** ISO instant. */
  endAt: string;
  /** Mở trên Calendar. */
  href: string;
}

/** Thông báo chưa đọc mới nhất (nguồn của chuông thông báo). */
export interface MyWorkNotice {
  id: string;
  title: string;
  link: string | null;
  /** ISO instant. */
  createdAt: string;
}

/** Cột phải của My Tasks: lịch hôm nay + thông báo mới (hạn 7 ngày tới tính từ danh sách việc ở client). null = khối không tải được. */
export interface MyWorkSide {
  events: MyWorkTodayEvent[] | null;
  notices: MyWorkNotice[] | null;
}
