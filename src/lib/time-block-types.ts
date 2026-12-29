import type { WorkItemStatus } from "@prisma/client";
import type { CalendarEventColor } from "@/lib/calendar-event-colors";
import type { Ymd } from "@/lib/calendar-time";

// Kiểu dữ liệu dùng chung (server actions ↔ UI) cho Calendar cá nhân (/calendar — mọi space).
// Thời điểm truyền qua server action dạng ISO string; hiển thị theo giờ VN (src/lib/calendar-time.ts).

export interface CalendarPerson {
  id: string;
  name: string;
  /** Ảnh đại diện (R2) — chỉ có ở nơi UI hiện avatar (người chọn lịch, khối, checklist). */
  avatarUrl?: string | null;
}

export interface CalendarWorkItemType {
  name: string;
  icon: string;
  color: string;
}

/**
 * Epic chứa việc (Epic → Story/Task) — "Tô màu theo Epic" trên Calendar. `colorIndex` = thứ tự tạo của epic trong space
 * (epic thứ 1–11 luôn khác màu, giữ nguyên giữa các tuần). `title` null = người xem không được thấy epic (security level).
 */
export interface CalendarEpicRef {
  id: string;
  title: string | null;
  colorIndex: number;
}

/** Work item gắn với block (đã lọc theo security level của người xem). */
export interface TimeBlockWorkItem {
  id: string;
  /** Space của việc — link mở chi tiết /spaces/<spaceId>/work-items/<id>. */
  spaceId: string | null;
  /** "APP-12" — null nếu chưa có số. */
  key: string | null;
  title: string;
  status: WorkItemStatus;
  type: CalendarWorkItemType | null;
  /** Epic của việc (việc là Epic → chính nó). Thiếu trường = dữ liệu cũ. */
  epic?: CalendarEpicRef | null;
  /** % hoàn thành 0..100 (checklist → trung bình subtask · không → % tự cập nhật · Xong = 100). Thiếu = dữ liệu cũ. */
  progress?: number;
}

/** Subtask gắn với block (ưu tiên hiển thị: tên subtask lên đầu, việc cha bên dưới). */
export interface TimeBlockSubtask {
  id: string;
  /** "APP-312" — null nếu chưa có số. */
  key: string | null;
  title: string;
  status: WorkItemStatus;
  /** % hoàn thành 0..100 (% tự cập nhật · Xong = 100). Thiếu = dữ liệu cũ. */
  progress?: number;
}

export interface TimeBlockItem {
  id: string;
  /** Space của công việc gắn kèm; null = sự kiện riêng. */
  spaceId: string | null;
  /** Block gắn work item mà người xem KHÔNG được thấy (security level) → "Bận", notes/workItem ẩn. */
  title: string;
  notes: string | null;
  /** ISO instant. */
  startAt: string;
  /** ISO instant. */
  endAt: string;
  /** Lịch của ai. */
  user: CalendarPerson;
  createdBy: CalendarPerson;
  /** Người tham gia (sự kiện hiện cả trên lịch của họ). */
  attendees: CalendarPerson[];
  workItem: TimeBlockWorkItem | null;
  /** Subtask đang làm (workItem = việc cha). Thiếu trường = dữ liệu cũ. */
  subtask?: TimeBlockSubtask | null;
  /** Màu riêng người dùng chọn; null / thiếu = màu mặc định của lịch. */
  color?: CalendarEventColor | null;
  /**
   * Sản phẩm HIỆU LỰC (src/lib/time-block-product.ts): gắn việc → theo việc (không thì việc cha); tự do → sản phẩm đã chọn.
   * null = không thuộc sản phẩm nào / khối "Bận". Thiếu trường = dữ liệu cũ.
   */
  product?: CalendarProductOption | null;
  /** Người xem được sửa / kéo / xoá block này. */
  canEdit: boolean;
  /** Link Google Meet tự tạo (src/lib/google/time-block-sync.ts); null / thiếu = không họp online. Khối "Bận" → null. */
  meetUrl?: string | null;
  /** Ca live (OGS-64) — người làm check-in trên điện thoại. Thiếu = dữ liệu cũ (không phải ca live). */
  isLiveShift?: boolean;
  /** OGS-371: sự kiện là cuộc họp (trạng thái) — sửa / hủy ở chi tiết cuộc họp, không kéo / sửa như sự kiện thường. null = không phải. */
  meeting?: { status: "SCHEDULED" | "DONE" | "CANCELLED" } | null;
}

/** Kết nối Google của người xem: `configured` = máy chủ có Google OAuth; `email` = tài khoản đã kết nối (null = chưa). */
export interface GoogleStatus {
  configured: boolean;
  email: string | null;
}

/** Checklist của 1 work item (= các subtask của nó): đã xong / tổng. */
export interface CalendarChecklistCount {
  done: number;
  total: number;
}

/** Việc cha của subtask trong danh sách việc (kèm checklist = mọi subtask của việc cha). */
export interface CalendarTaskParentInfo {
  id: string;
  key: string | null;
  title: string;
  checklist?: CalendarChecklistCount;
  /** Cờ rủi ro + mô tả của việc cha (EXC-1786) — chỉ hiện khi typeName là Story / Task. */
  atRisk?: boolean;
  riskNote?: string | null;
  typeName?: string | null;
}

/** Việc trong space để chọn khi tạo block / kéo vào lịch (panel "Việc cần làm"). */
export interface CalendarTask {
  id: string;
  key: string | null;
  title: string;
  status: WorkItemStatus;
  type: CalendarWorkItemType | null;
  assignee: CalendarPerson | null;
  /** Ước lượng (giờ) của work item. */
  estimate: number | null;
  /** Hạn chót "YYYY-MM-DD". */
  deadline: Ymd | null;
  /** Giờ hạn "HH:mm" (GMT+7 — OGS-152); null / thiếu = chỉ ngày (hạn 23:59). */
  deadlineTime?: string | null;
  /** Tổng phút đã xếp lịch cho việc này (mọi block, mọi tuần) = spentMinutes + upcomingMinutes. */
  scheduledMinutes: number;
  /** Phút ĐÃ làm: khối đã diễn ra (khối đang diễn ra tính tới lúc tải) — mọi tuần, mọi người. */
  spentMinutes: number;
  /** Phút sắp tới: phần khối chưa diễn ra. */
  upcomingMinutes: number;
  /** Checklist (subtask) của work item — subtask: null. */
  checklist: CalendarChecklistCount | null;
  /** "item" (mặc định) = work item; "subtask" = subtask (id là id subtask), kèm việc cha. */
  kind?: "item" | "subtask";
  parent?: CalendarTaskParentInfo | null;
  /** Cờ rủi ro + mô tả (EXC-1786) — work item; subtask không có. */
  atRisk?: boolean;
  riskNote?: string | null;
}

// ===== Chi tiết 1 việc trên Calendar (tiến độ, checklist, thời gian) =====

/** Tham chiếu 1 việc của lịch: work item hoặc subtask. */
export interface CalendarTaskRef {
  kind: "item" | "subtask";
  id: string;
}

/** 1 mục checklist (= 1 subtask của việc). */
export interface CalendarChecklistItem {
  id: string;
  key: string | null;
  title: string;
  status: WorkItemStatus;
  assignee: CalendarPerson | null;
  /** Ước lượng (giờ). */
  estimate: number | null;
  /** % tự cập nhật của subtask (null = chưa cập nhật; Xong luôn tính 100). */
  progress: number | null;
}

/** 1 khối thời gian của việc (đã lọc security level của người xem). */
export interface CalendarTaskEvent {
  id: string;
  /** ISO instant. */
  startAt: string;
  /** ISO instant. */
  endAt: string;
  user: CalendarPerson;
  /** Người xem sửa / xoá được khối này (chủ lịch, người tạo, hoặc “Xếp lịch cho người khác”). */
  canEdit: boolean;
  /** Khối gắn subtask (khi xem việc cha) → subtask đó. */
  subtask: { id: string; key: string | null; title: string } | null;
}

/** Mục "Kế hoạch" trong panel work item / subtask: các mốc thời gian (khối lịch) đã xếp cho việc. */
export interface CalendarTaskPlan {
  /** Mới nhất trước, tối đa CALENDAR_TASK_EVENTS_MAX khối. */
  events: CalendarTaskEvent[];
  eventCount: number;
}

/** Phút đã làm / sắp tới của 1 nhóm khối. */
export interface CalendarMinutes {
  spentMinutes: number;
  upcomingMinutes: number;
}

export interface CalendarTaskDetail {
  ref: CalendarTaskRef;
  key: string | null;
  title: string;
  status: WorkItemStatus;
  type: CalendarWorkItemType | null;
  assignee: CalendarPerson | null;
  /** Ước lượng (giờ) của chính việc này. */
  estimate: number | null;
  /** % hoàn thành nhập tay 0..100 (Calendar → Công việc tuần; null = chưa cập nhật) — chỉ dùng khi không có checklist. */
  progress: number | null;
  /** Tổng ước lượng (giờ) các subtask — chỉ work item có subtask. */
  subtaskEstimate: number | null;
  deadline: Ymd | null;
  /** Giờ hạn "HH:mm" (GMT+7 — OGS-152); null / thiếu = chỉ ngày. */
  deadlineTime?: string | null;
  /** Work item để mở trang chi tiết (subtask → việc cha). */
  workItemId: string;
  /** Space của work item — link trang chi tiết. */
  spaceId: string | null;
  /** Subtask → việc cha. */
  parent: { id: string; key: string | null; title: string } | null;
  /** Mọi khối của việc (work item: gồm khối của subtask). */
  time: CalendarMinutes;
  /** Work item: phần đến từ khối gắn subtask (đã nằm trong `time`). */
  subtaskTime: CalendarMinutes | null;
  /** Checklist = subtask của work item (subtask: subtask của việc cha, `ref.id` là mục đang xem). */
  checklist: CalendarChecklistItem[];
  /** Khối mới nhất trước (tối đa CALENDAR_TASK_EVENTS_MAX). */
  events: CalendarTaskEvent[];
  /** Tổng số khối (kể cả phần không trả về). */
  eventCount: number;
  /** Người xem được đổi trạng thái / checklist (quyền edit_issue của space). */
  canEdit: boolean;
  /** Lý do chỉ xem — null khi canEdit. */
  readOnlyReason: string | null;
}

/** Dòng "Cả ngày": việc có hạn chót trong tuần đang xem. */
export interface CalendarDeadline {
  id: string;
  key: string | null;
  title: string;
  status: WorkItemStatus;
  type: CalendarWorkItemType | null;
  /** "YYYY-MM-DD". */
  deadline: Ymd;
  /** Giờ hạn "HH:mm" (GMT+7 — OGS-152); null / thiếu = chỉ ngày. */
  deadlineTime?: string | null;
  assignee: CalendarPerson | null;
  /** Space của việc (subtask: của việc cha) — link trang chi tiết. */
  spaceId: string | null;
  /** Hạn chót của subtask → kèm việc cha; id là id subtask. */
  kind?: "item" | "subtask";
  parent?: { id: string; key: string | null; title: string } | null;
  /** Epic của việc (subtask: epic của việc cha). */
  epic?: CalendarEpicRef | null;
  /** % hoàn thành 0..100 — như Công việc tuần (src/lib/work-week/progress.ts taskPercent). */
  progress: number;
  /** Ước lượng (giờ) — kéo chip xuống lưới tạo khối dài đúng ước lượng. */
  estimate: number | null;
  /** Work item: subtask của nó (mở ra ngay dưới chip để kéo xuống lưới — owner 2026-10-27). Subtask: không có. */
  subtasks?: CalendarDeadlineSubtask[];
}

/** 1 subtask hiện dưới chip hạn chót của việc cha. */
export interface CalendarDeadlineSubtask {
  id: string;
  key: string | null;
  title: string;
  status: WorkItemStatus;
  estimate: number | null;
  /** % 0..100 (Xong = 100). */
  progress: number;
  assignee: CalendarPerson | null;
}

export interface CalendarWeekData {
  weekStart: Ymd;
  blocks: TimeBlockItem[];
  deadlines: CalendarDeadline[];
}

/** Space lọc được trong panel "Việc cần làm" (không gồm CRM). */
export interface CalendarSpaceOption {
  id: string;
  name: string;
  key: string;
}

/** Sản phẩm (gắn cho sự kiện tự do — tab "Theo sản phẩm"). */
export interface CalendarProductOption {
  id: string;
  name: string;
}

/** Ngữ cảnh trang Calendar cá nhân: người xem + mọi người dùng đang hoạt động (để mời tham gia) + space lọc việc. */
export interface CalendarContext {
  me: CalendarPerson;
  /** Người mời được (đã sắp tên, gồm cả tôi). */
  people: CalendarPerson[];
  /** Space người xem truy cập được (không gồm CRM), đã sắp tên. */
  spaces: CalendarSpaceOption[];
  /** Mọi sản phẩm (đã sắp tên) — chọn sản phẩm cho sự kiện tự do. Thiếu = chưa tải. */
  products?: CalendarProductOption[];
  /** Người mình xem được lịch (mình + người cùng space; Admin: mọi người), đã sắp tên. */
  viewable: CalendarViewablePerson[];
  /** Google Meet: trạng thái kết nối của người xem. Thiếu = không hiện tuỳ chọn Meet. */
  google?: GoogleStatus;
}

/** 1 người trong ô "Lịch của: …". */
export interface CalendarViewablePerson extends CalendarPerson {
  /** Mình xếp / sửa lịch của người này được (chính mình, Admin, quyền “Xếp lịch cho người khác” ở space có người đó). */
  canManage: boolean;
}

/** Xem lịch của: "me" · "all" (cả team) · id 1 thành viên. Lưu trên URL `?who=`. */
export type CalendarWho = "me" | "all" | string;

// ===== Mở rộng kiểu Google Calendar (lọc nhiều người, xem Ngày / Tuần / Tháng) =====

/** Dữ liệu lịch trong 1 khoảng ngày bất kỳ (≤ 42 ngày) cho danh sách người. */
export interface CalendarRangeData {
  from: Ymd;
  to: Ymd;
  blocks: TimeBlockItem[];
  deadlines: CalendarDeadline[];
}
