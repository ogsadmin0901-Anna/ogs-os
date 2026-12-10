import type { Ymd } from "@/lib/calendar-time";

// Kiểu dữ liệu "Ca live của tôi" (OGS-64) — server action (src/actions/live-shifts.ts) ↔ màn check-in
// (src/components/live-shift/). Module THUẦN (chỉ kiểu).

/** Lần check-in đã lưu. */
export interface LiveShiftCheckInView {
  /** ISO instant — giờ máy chủ lúc lưu. */
  checkedInAt: string;
  note: string | null;
}

/** Việc gắn với ca (subtask → kèm việc cha qua workItemId). */
export interface LiveShiftTask {
  kind: "item" | "subtask";
  id: string;
  key: string | null;
  title: string;
  /** Work item mở trang chi tiết (subtask → việc cha). */
  workItemId: string;
  spaceId: string | null;
}

export interface LiveShiftItem {
  /** Id sự kiện (TimeBlock). */
  id: string;
  title: string;
  /** ISO instant. */
  startAt: string;
  /** ISO instant. */
  endAt: string;
  /** null = người xem không được xem việc gắn kèm (security level) → chỉ hiện giờ. */
  task: LiveShiftTask | null;
  /** Dự án lấy theo việc (Epic → dự án); null = việc không thuộc dự án / không xem được. */
  project: { id: string; name: string } | null;
  checkIn: LiveShiftCheckInView | null;
}

export interface LiveShiftList {
  /** ISO instant — giờ máy chủ lúc tải (client tính lệch đồng hồ để bật / tắt nút Check-in). */
  now: string;
  /** Hôm nay theo giờ VN. */
  today: Ymd;
  shifts: LiveShiftItem[];
}

/** Kết quả check-in (lần đầu hoặc bản ghi đã có khi bấm lại / thử lại). */
export interface LiveShiftCheckInResult {
  timeBlockId: string;
  checkIn: LiveShiftCheckInView;
  /** true = bản ghi đã có từ trước (bấm 2 lần / thử lại sau rớt mạng). */
  existed: boolean;
}
