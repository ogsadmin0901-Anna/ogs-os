import { avatarColor } from "@/components/goals/goal-ui";
import { UserAvatar } from "@/components/ui/user-avatar";
import { WORK_ITEM_STATUS_BADGE } from "@/lib/constants";
import type { Ymd } from "@/lib/calendar-time";
import type { ProjectPerson, ProjectTask } from "@/lib/projects/types";
import { cn } from "@/lib/utils";

// Tab Dự án: mảnh giao diện dùng chung danh sách + trang dự án (không state). Kiểu dáng theo kế hoạch chiến dịch cũ owner thích.

export const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 focus-visible:ring-offset-2";

export const CARD = "rounded-2xl border border-slate-200 bg-white";
/** Tiêu đề khối (Mục tiêu, Kế hoạch) — owner: tiêu đề phải rõ, không mờ. */
export const BLOCK_TITLE = "text-[15px] font-semibold text-slate-900";
/** Nút nhỏ trong đầu khối (Sửa, Thêm…). */
export const SMALL_BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-100 active:bg-slate-200 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60";
export const ICON_BUTTON =
  "inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60";
export const SECONDARY_BUTTON =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60";
export const SUBMIT_BUTTON =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 text-[13px] font-semibold text-white transition-colors hover:bg-blue-700 active:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 focus-visible:ring-offset-2";
export const GHOST_BUTTON = `inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-100 active:bg-slate-200 ${FOCUS}`;
export const DANGER_GHOST_BUTTON = `inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-rose-700 transition-colors hover:bg-rose-50 active:bg-rose-100 ${FOCUS}`;
export const INPUT =
  "h-9 w-full min-w-0 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 aria-[invalid=true]:border-rose-400";

export const TEXTAREA =
  "block w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-[13px] leading-relaxed text-slate-800 outline-none transition-colors placeholder:text-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15";

export const projectsHref = (spaceId: string) => `/spaces/${spaceId}/projects`;
export const projectHref = (spaceId: string, id: string) => `/spaces/${spaceId}/projects/${id}`;
export const workItemHref = (spaceId: string, id: string) => `/spaces/${spaceId}/work-items/${id}`;

export const TASK_STATUSES = ["TODO", "IN_PROGRESS", "DONE"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

// Trạng thái việc giống hệt Backlog (owner 2026-11-05: "chưa đổi status như hình" — TO DO / IN PROCESS / DONE, chấm màu).
const TASK_STATUS_LABEL: Readonly<Record<TaskStatus, string>> = {
  TODO: "TO DO",
  IN_PROGRESS: "IN PROCESS",
  DONE: "DONE",
};
/** Viên trạng thái (nền + chữ + viền) — cùng màu WORK_ITEM_STATUS_BADGE của Backlog. */
const TASK_STATUS_TONE: Readonly<Record<TaskStatus, string>> = {
  TODO: WORK_ITEM_STATUS_BADGE.TODO,
  IN_PROGRESS: WORK_ITEM_STATUS_BADGE.IN_PROGRESS,
  DONE: WORK_ITEM_STATUS_BADGE.DONE,
};
/** Chấm màu trong menu chọn trạng thái (như Backlog). */
export const TASK_STATUS_DOT: Readonly<Record<TaskStatus, string>> = {
  TODO: "bg-slate-400",
  IN_PROGRESS: "bg-blue-500",
  DONE: "bg-green-500",
};

export const isTaskStatus = (value: string): value is TaskStatus => (TASK_STATUSES as readonly string[]).includes(value);
export const taskStatusLabel = (status: string): string => (isTaskStatus(status) ? TASK_STATUS_LABEL[status] : status);
export const taskStatusTone = (status: string): string => (isTaskStatus(status) ? TASK_STATUS_TONE[status] : "bg-slate-100 text-slate-700");

export const isOverdue = (task: Pick<ProjectTask, "status" | "deadline">, today: Ymd): boolean =>
  task.status !== "DONE" && task.deadline !== null && task.deadline < today;

export function PersonAvatar({ person, size = "md" }: { person: ProjectPerson; size?: "sm" | "md" }) {
  return (
    <UserAvatar
      name={person.name}
      avatarUrl={person.avatarUrl}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-bold text-white",
        size === "sm" ? "h-5 w-5 text-[8px]" : "h-7 w-7 text-[10px]",
        avatarColor(person.name),
      )}
    />
  );
}

/**
 * Thanh tiến độ mảnh, `pct` theo phần trăm (0 → 100, vượt 100 vẫn đầy thanh). tone "goal": đạt từ 100% tô xanh lá (đạt chỉ tiêu).
 */
export function ProgressBar({
  pct,
  label,
  className,
  tone = "plain",
}: {
  pct: number | null;
  label: string;
  className?: string;
  tone?: "plain" | "goal";
}) {
  const value = Math.round(Math.max(0, pct ?? 0));
  const fill = tone === "goal" && value >= 100 ? "bg-emerald-500" : "bg-blue-500";
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.min(value, 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={cn("block h-1.5 w-full overflow-hidden rounded-full bg-slate-100", className)}
    >
      <span className={cn("block h-full rounded-full", fill)} style={{ width: `${Math.min(value, 100)}%` }} />
    </span>
  );
}

/** Mã epic / việc (vd "EXC-301") dạng chip nhỏ. */
export function KeyChip({ value, className }: { value: string; className?: string }) {
  if (!value) return null;
  return (
    <span className={cn("inline-flex h-5 shrink-0 items-center rounded bg-slate-100 px-1.5 font-mono text-[11px] font-medium text-slate-600", className)}>
      {value}
    </span>
  );
}
