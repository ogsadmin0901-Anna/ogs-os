import type { GoalStatus } from "@prisma/client";

// Từ vựng trạng thái Goal/KR kiểu Jira (Atlassian Goals). File THƯỜNG (không "use server")
// để cả server action lẫn client component import được.

export type { GoalStatus };

export const GOAL_STATUSES: readonly GoalStatus[] = [
  "PENDING",
  "ON_TRACK",
  "AT_RISK",
  "OFF_TRACK",
  "DONE",
  "PAUSED",
  "CANCELLED",
] as const;

interface StatusMeta {
  /** Nhãn gốc (tiếng Anh) cho văn bản máy / agent. Giao diện dùng khoá i18n common.goalStatus.<mã>.label / .hint. */
  label: string;
  /** Giải thích tiếng Việt cho tooltip / người mới. */
  hint: string;
  lozenge: string;
  dot: string;
  /** Màu chữ/icon (icon KR, điểm số). */
  text: string;
}

export const GOAL_STATUS_META: Record<GoalStatus, StatusMeta> = {
  PENDING: {
    label: "Pending",
    hint: "Chưa có cập nhật nào",
    lozenge: "bg-slate-100 text-slate-700",
    dot: "bg-slate-300",
    text: "text-slate-500",
  },
  ON_TRACK: {
    label: "On track",
    hint: "Đúng tiến độ",
    lozenge: "bg-emerald-100 text-emerald-800",
    dot: "bg-emerald-500",
    text: "text-emerald-600",
  },
  AT_RISK: {
    label: "At risk",
    hint: "Có rủi ro",
    lozenge: "bg-amber-100 text-amber-800",
    dot: "bg-amber-500",
    text: "text-amber-600",
  },
  OFF_TRACK: {
    label: "Off track",
    hint: "Chệch tiến độ",
    lozenge: "bg-red-100 text-red-800",
    dot: "bg-red-500",
    text: "text-red-600",
  },
  DONE: {
    label: "Done",
    hint: "Đã hoàn thành",
    lozenge: "bg-blue-100 text-blue-800",
    dot: "bg-blue-500",
    text: "text-blue-600",
  },
  PAUSED: {
    label: "Paused",
    hint: "Tạm dừng",
    lozenge: "bg-violet-100 text-violet-800",
    dot: "bg-violet-400",
    text: "text-violet-600",
  },
  CANCELLED: {
    label: "Cancelled",
    hint: "Đã huỷ",
    lozenge: "bg-slate-100 text-slate-500 line-through decoration-slate-400",
    dot: "bg-slate-400",
    text: "text-slate-500",
  },
};

/** Thứ tự "cần chú ý trước" — dùng sort danh sách / thẻ Home. */
export const GOAL_STATUS_ATTENTION_RANK: Record<GoalStatus, number> = {
  OFF_TRACK: 0,
  AT_RISK: 1,
  PENDING: 2,
  ON_TRACK: 3,
  PAUSED: 4,
  DONE: 5,
  CANCELLED: 6,
};

/** Goal/KR đã khép lại (không cần cập nhật nữa). */
export function isClosedGoalStatus(status: GoalStatus): boolean {
  return status === "DONE" || status === "CANCELLED";
}

/** Giới hạn ký tự (server kiểm lại bằng zod ở validations/goal.ts). File này không import zod → client dùng được. */
export const GOAL_UPDATE_MAX_CHARS = 280;
export const GOAL_NOTE_TITLE_MAX = 200;
export const GOAL_NOTE_BODY_MAX = 5000;

/** Điểm lưu dạng 0–10 (10 chấm) ↔ hiển thị 0.0–1.0. */
export const GOAL_SCORE_MAX = 10;

export function formatGoalScore(score: number | null | undefined): string | null {
  if (score == null) return null;
  return (score / GOAL_SCORE_MAX).toFixed(1);
}

/**
 * Màu trạng thái theo điểm (quy ước Atlassian): 0.0–0.3 Off track · 0.4–0.6 At risk · 0.7–1.0 On track.
 * Chỉ là bảng tra cho điểm NGƯỜI DÙNG tự chấm — không suy ra từ dữ liệu khác.
 */
export function statusForScore(score: number): "ON_TRACK" | "AT_RISK" | "OFF_TRACK" {
  if (score >= 7) return "ON_TRACK";
  if (score >= 4) return "AT_RISK";
  return "OFF_TRACK";
}
