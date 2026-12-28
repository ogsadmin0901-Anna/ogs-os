import type { Priority, WorkItemStatus } from "@prisma/client";
import type { Ymd } from "@/lib/calendar-time";
import type { CalendarChecklistCount, CalendarPerson, CalendarWorkItemType } from "@/lib/time-block-types";
import type { WorkStageView } from "@/lib/work-stage-model";
import type { MyWorkSpaceRow } from "@/lib/my-work-space-model";
import type { WorkWaiting } from "@/lib/work-waiting-model";
import type { MyWorkSort } from "@/lib/my-work-order-model";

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

/** Khách của việc (OGS-187: + mã khách — tính màu Không gian). */
export interface MyWorkCustomer extends MyWorkNamed {
  code?: string | null;
}

/**
 * Phạm vi xem của tab My Tasks (OGS-56): "mine" = việc giao cho tôi; "team" = thêm việc giao cho thành viên phòng tôi làm Trưởng
 * phòng (+ phòng con); "company" = mọi việc tôi đọc được (admin hệ thống). OGS-179: việc chờ tôi duyệt KHÔNG trộn vào nữa — chỉ ở nút
 * "Chờ tôi duyệt" (src/lib/approvals). Server kiểm quyền.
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
  /**
   * OGS-312: "Ngày làm" "YYYY-MM-DD" của chính việc / việc con (không mượn việc cha) — null / thiếu = chưa đặt. Việc chưa xong có Ngày làm cũ
   * được tự dời sang hôm nay (lib/work-rollover-model.ts — effectiveWorkDate / workDayGroup).
   */
  startDate?: Ymd | null;
  /** OGS-312: số lần hệ thống tự dời Ngày làm — nhãn "dời N lần" khi ≥ 1. Thiếu = 0. */
  rolloverCount?: number;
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
  customer: MyWorkCustomer | null;
  /** OGS-309: Nhãn hàng (WorkItem.brand; subtask: của việc cha). null / thiếu = chưa gắn nhãn. */
  brand?: MyWorkNamed | null;
  /** Người được giao. */
  assignee: MyWorkNamed | null;
  /** Không gian (workspace — OGS-171) của việc; subtask theo việc cha. null / thiếu = chưa gán. */
  workspace?: string | null;
  /**
   * Việc đã đóng: lúc đổi sang trạng thái đóng hiện tại theo lịch sử việc (OGS-349); không có lịch sử → lần cập nhật cuối (ISO). Chưa đóng →
   * null / thiếu (OGS-173).
   */
  closedAt?: string | null;
  /** WorkArea (OGS-171) của việc; subtask theo việc cha — để nhận việc FIN gắn khách (OGS-187). */
  area?: string | null;
  /** Ghi chú (mô tả, đã bỏ thẻ, cắt ngắn) — chỉ để ô Tìm việc tìm (OGS-187). */
  note?: string | null;
  /** OGS-270: người XEM đã lưu trữ việc này khỏi "Việc của tôi" (riêng từng người) — chỉ hiện ở ô "Đã lưu trữ". */
  archived?: boolean;
  /**
   * OGS-270: hiện nút Xoá ở màn Việc của tôi — người tạo việc (có quyền "Xoá việc của mình"), Admin / Owner, vai có quyền "Xoá việc của
   * người khác"; Epic không. Chỉ là cờ giao diện: máy chủ vẫn kiểm theo luật xoá hiện tại (work-item-delete.ts / deleteSubItem).
   */
  canDelete?: boolean;
  /**
   * OGS-311: "Đang chờ" — đang chờ ai, chờ gì, ngày follow-up (luật: src/lib/work-waiting-model.ts). null / thiếu = không chờ. Chỉ work
   * item (subtask chưa có).
   */
  waiting?: WorkWaiting | null;
}

export interface MyWorkItemEntry extends MyWorkBase {
  kind: "item";
  /** Việc Riêng tư (OGS-175) — chỉ người tạo thấy được việc, nên chỉ họ thấy khoá cạnh tên. */
  isPrivate?: boolean;
  /** OGS-235: việc mình tạo đang giao người khác (phạm vi "Của tôi") — nhãn "Mình tạo". */
  createdByMe?: boolean;
  type: CalendarWorkItemType | null;
  /** Việc cha của work item (thường là Epic). */
  epic: MyWorkRef | null;
  /** Checklist = subtask của work item: đã xong / tổng. */
  checklist: CalendarChecklistCount;
  /** OGS-349: việc cần duyệt (Kanban không kéo thẳng sang Done) — chỉ là cờ giao diện, máy chủ kiểm lại. Thiếu = không. */
  needsApproval?: boolean;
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
  /** Loại của việc mở ra (`workItemId`; subtask → loại việc cha) — chọn màn gọn / trang cũ (OGS-242). Thiếu = chưa biết. */
  typeName?: string | null;
  /** ISO instant — lần cập nhật cuối (≈ lúc hoàn thành). */
  doneAt: string;
}

/** Nhóm việc agent của trang "Chờ tôi": chờ duyệt code · bước người · Cần người · PO đề xuất. */
export type MyWorkAiGroup = "codeReview" | "humanStep" | "needsHuman" | "planProposal";

/** 1 dòng tab "AI cần tôi xử lý" (OGS-187: CEO — ceo / v63_ceo — và Admin hệ thống). Bấm = mở `href` (như trang "Chờ tôi"). */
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
  /** OGS-309: id người xem — Nhóm theo PIC xếp khối của người xem đầu tiên. Thiếu (dữ liệu cũ) = không ưu tiên ai. */
  viewerId?: string;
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
  /** Tab "AI cần tôi xử lý" — null = người xem không phải CEO / Admin hệ thống (không có tab). OGS-187: bỏ tab Deal. */
  ai: MyWorkAiEntry[] | null;
  /**
   * OGS-187: Không gian người xem được thấy theo bảng quyền V6.3 (cột trái, ô lọc, chip) — kể cả Không gian 0 việc. Thiếu = chỉ 5
   * Không gian cũ (dữ liệu cũ).
   */
  spaces?: MyWorkSpaceRow[];
  /**
   * OGS-173: kế hoạch đã tải — chế độ + ngày mốc. `entries` gồm mọi việc trong khoảng của chế độ đó (không trần 300; lọc ưu tiên /
   * Không gian / ô trạng thái ở client — my-work-plan-model.ts) + việc chưa xong hạn 7 ngày tới (cột phải) + "Chưa có hạn" (Ngày).
   */
  plan?: { view: "day" | "week" | "month"; from: Ymd } | null;
  /** OGS-334: lựa chọn "Sắp xếp" đã lưu của người xem — Theo hạn / Tự xếp. Thiếu (dữ liệu cũ) = Theo hạn. */
  sort?: MyWorkSort;
  /**
   * OGS-334: thứ tự "Tự xếp" riêng của người xem — khoá "item:<id>" | "subtask:<id>" (như entryKey) → số thứ tự (nhỏ đứng trước). Chỉ việc
   * đang tải và đã từng kéo. Thiếu = chưa kéo việc nào.
   */
  myOrder?: Record<string, number>;
}

/**
 * Chấm lịch nhỏ (OGS-187): ngày trong tháng có việc người xem thấy (mọi trạng thái) → khoá Không gian của các việc ngày đó (client lọc
 * theo Không gian đang chọn). `month` = ngày 1 của tháng.
 */
export interface MyTaskDayMarks {
  month: Ymd;
  days: Record<Ymd, string[]>;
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
