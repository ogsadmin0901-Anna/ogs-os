// Calendar → tab "Tuần làm việc" (docs/calendar/WORK-WEEK.md) — HỢP ĐỒNG dữ liệu server ↔ UI. THUẦN (dùng được ở client).
// Một chỗ cập nhật hết trong tuần: tiến độ từng việc (checklist / % nhập tay / giờ đã làm), Daily Report.

import type { Ymd } from "@/lib/calendar-time";

export interface WeekPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export type WeekTaskKind = "item" | "subtask";
/** % lấy từ đâu: checklist (subtask xong / tổng) · manual (người làm tự cập nhật) · status (DONE = 100, khác = 0). */
export type ProgressSource = "checklist" | "manual" | "status";

export interface WeekChecklistItem {
  id: string;
  title: string;
  done: boolean;
  /** % của subtask (Xong = 100, còn lại = % tự cập nhật, chưa có → 0). */
  progress: number;
  canEdit: boolean;
}

/** 1 điểm của đường tiến độ theo ngày (T2 → CN của tuần). null = chưa có số ngày đó (tương lai / chưa ghi). */
export interface WeekProgressPoint {
  date: Ymd;
  percent: number | null;
  /** Giờ đã làm cộng dồn tới hết ngày (phút). */
  spentMinutes: number | null;
}

export interface WeekTask {
  kind: WeekTaskKind;
  id: string;
  /** "APP-12" (subtask: mã subtask nếu có, không thì mã việc cha). */
  key: string;
  title: string;
  spaceId: string;
  spaceName: string;
  /** Subtask: việc cha. */
  parent: { id: string; key: string; title: string } | null;
  status: string;
  deadline: Ymd | null;
  estimateMinutes: number | null;
  /** Trọng số của việc trong % tuần (phút): giờ của chính việc, US không có giờ → cộng giờ subtask; 0 / thiếu = không tính (QMSDEV-55). */
  weightMinutes?: number;
  /** Đã làm (khối thời gian đã qua gắn việc này). */
  spentMinutes: number;
  /** Đã xếp lịch phía trước trong tuần. */
  upcomingMinutes: number;
  checklist: { done: number; total: number } | null;
  /** Các mục checklist (subtask của việc) — tick ngay trên Calendar. Rỗng với subtask. */
  checklistItems: WeekChecklistItem[];
  progress: number;
  progressSource: ProgressSource;
  /** % người làm tự cập nhật (null = chưa cập nhật). Chỉ dùng khi không có checklist. */
  manualProgress: number | null;
  /** 7 điểm T2 → CN. */
  history: WeekProgressPoint[];
  /** % lúc vào tuần (snapshot gần nhất trước T2) — % tuần chỉ tính phần làm sau mốc này (burndown.ts). */
  startPercent: number;
  /** Sửa được việc này (quyền sửa việc — của mình / của người khác). */
  canEdit: boolean;
  /** Vì sao việc có trong tuần: có lịch / hạn chót / sprint đang chạy / xong trong tuần. */
  reasons: ("scheduled" | "deadline" | "sprint" | "done")[];  /** Cờ rủi ro người đặt (EXC-1885) — chỉ việc, subtask không có; hiện khi là Story / Task (showsRiskFlag). */
  atRisk?: boolean;
  riskNote?: string | null;
  /** Tên loại việc (Story / Task / Bug…) — để quyết định hiện cờ; subtask = null. */
  typeName?: string | null;
}

export interface WorkWeekView {
  person: WeekPerson;
  weekStart: Ymd;
  days: Ymd[];
  today: Ymd;
  tasks: WeekTask[];
  summary: { tasks: number; done: number; avgProgress: number | null; estimateMinutes: number; spentMinutes: number };
  /** Người xem là chính người đó (hoặc ADMIN) — được sửa % / báo cáo của người này. */
  isSelf: boolean;
}

// ---------- Daily Report ----------

/** Tự tổng hợp từ dữ liệu trong ngày (chụp lại khi lưu báo cáo). */
export interface DailyAutoSummary {
  /** Khối thời gian đã qua trong ngày (gắn việc hoặc không). */
  blocks: { title: string; minutes: number; taskKey: string | null }[];
  totalMinutes: number;
  /** Việc có tiến độ thay đổi trong ngày: % đầu ngày → cuối ngày. */
  progressed: { key: string; title: string; from: number | null; to: number }[];
  /** Checklist hoàn thành trong ngày. */
  checklistDone: { key: string; title: string }[];
}

/** File đính kèm báo cáo ngày (R2: daily-reports/<userId>/<yyyy-mm-dd>/<ms>-<tên>). */
export interface DailyAttachment {
  url: string;
  name: string;
  size: number;
  mimeType: string;
}

export interface DailyReport {
  id: string | null; // null = chưa nộp (bản nháp tự tổng hợp)
  user: WeekPerson;
  date: Ymd;
  /** Nội dung báo cáo (1 ô — cột "results"). */
  report: string;
  /** Báo cáo CŨ (thời 3 ô) còn "Ngày mai" / "Vướng mắc" — báo cáo mới luôn rỗng. */
  legacy: { tomorrow: string; blockers: string };
  attachments: DailyAttachment[];
  auto: DailyAutoSummary;
  submittedAt: string | null; // ISO
  updatedAt: string | null;
  /** Người xem sửa được (chính chủ, trong ngày hoặc trước 12h hôm sau). */
  canEdit: boolean;
}

export interface DailyReportListItem {
  user: WeekPerson;
  submitted: boolean;
  submittedAt: string | null;
  /** 1 dòng tóm tắt (báo cáo cắt ngắn) để quét nhanh. */
  preview: string;
  totalMinutes: number;
  attachmentCount: number;
}
