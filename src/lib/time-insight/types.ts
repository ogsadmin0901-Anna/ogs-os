// Calendar → tab "Phân bổ thời gian" (?view=time&person=<id>&month=YYYY-MM) — owner 2026-10-28: "nhìn từng người theo
// data calendar xem người đó đang phân bổ thời gian công việc cho việc gì, làm việc có hiệu quả không và thời gian nào còn
// trống" (+ "data nó theo tháng"). HỢP ĐỒNG dữ liệu server ↔ UI (THUẦN, client import được).
// Server: src/lib/time-insight/load.ts + src/actions/time-insight.ts · Model thuần: allocation / efficiency / free-time.

import type { Ymd } from "@/lib/calendar-time";
import type { WorkHours } from "@/lib/time-insight/work-hours";
import type { EfficiencyReport } from "@/lib/time-insight/efficiency";
import type { FreeTime } from "@/lib/time-insight/free-time";

export interface TimeInsightPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
}

/**
 * Loại thời gian (thứ tự CỐ ĐỊNH — màu biểu đồ theo thứ tự này): việc gắn User Story / Task / Bug / Subtask / loại khác,
 * sự kiện không gắn việc mà KHÔNG mời ai = việc tự log (làm việc, chỉ không tạo task — owner 2026-10-28: "tương đương
 * task"), sự kiện không gắn việc CÓ người tham gia = họp, "Bận" (việc người xem không được thấy — như Lịch).
 */
export const TIME_KINDS = ["story", "task", "bug", "subtask", "other", "logged", "event", "busy"] as const;
export type TimeKind = (typeof TIME_KINDS)[number];

export type TimeByKind = Record<TimeKind, number>;

/** 1 tuần (ISO, T2 → CN) CẮT theo tháng: tuần đầu / cuối tháng có thể ít hơn 7 ngày. */
export interface MonthWeek {
  /** "2026-W44". */
  key: string;
  /** Số tuần ISO. */
  number: number;
  /** Ngày đầu / cuối của tuần NẰM TRONG tháng. */
  from: Ymd;
  to: Ymd;
}

/** 1 việc (đơn vị: subtask nếu khối gắn subtask, không thì work item) có thời gian trong tháng. */
export interface TaskAllocation {
  kind: "item" | "subtask";
  id: string;
  key: string | null;
  title: string;
  timeKind: TimeKind;
  status: string;
  /** % hiện tại (như Lịch / Công việc tuần). */
  progress: number;
  /** Phút trên lịch của người này trong tháng. */
  minutes: number;
}

export interface ProductAllocation {
  /** null = không thuộc sản phẩm nào · "busy" = khối "Bận" (không biết sản phẩm). */
  id: string | null;
  name: string;
  minutes: number;
  busy?: boolean;
}

export interface Allocation {
  /** Tổng phút có sự kiện trên lịch trong tháng (chồng giờ vẫn cộng — mỗi sự kiện tính đủ thời lượng). */
  totalMinutes: number;
  byKind: TimeByKind;
  /** Mỗi tuần của tháng: phút theo loại. Cùng thứ tự với `TimeInsightView.weeks`. */
  byWeek: { weekKey: string; byKind: TimeByKind; totalMinutes: number }[];
  /** Theo sản phẩm (nhiều → ít; "Không thuộc sản phẩm" / "Bận" cuối). */
  byProduct: ProductAllocation[];
  /** Việc tốn nhiều giờ nhất (tối đa TOP_TASKS). */
  topTasks: TaskAllocation[];
  /** Số việc có thời gian trong tháng (toàn bộ, không chỉ top). */
  taskCount: number;
  /** Số sự kiện (khối) trong tháng. */
  blockCount: number;
}

export interface TimeInsightView {
  person: TimeInsightPerson;
  /** "YYYY-MM". */
  month: string;
  today: Ymd;
  /** Phút hiện tại trong ngày (giờ VN) lúc tải — phân "đã qua / còn lại" của hôm nay. */
  nowMinute: number;
  weeks: MonthWeek[];
  /** Người xem xếp lịch cho người này được (chính mình có quyền sửa lịch / Admin / "Xếp lịch cho người khác"). */
  canSchedule: boolean;
  workHours: WorkHours;
  allocation: Allocation;
  efficiency: EfficiencyReport;
  free: FreeTime;
}
