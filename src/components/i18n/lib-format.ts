// Bản dịch (VI / EN) của các câu chữ sinh trong src/lib mà giao diện 00–09 hiện ra (OGS-130). Hàm trong src/lib giữ nguyên
// (server, test, agent dùng) — màn hình gọi bản ở đây với `t = useTranslations(LIB_FORMAT_NS)`.
import type { Translate } from "@/i18n/translate";
import { formatHm, type TaskTimeMetrics } from "@/lib/calendar-task-metrics";
import { formatSyncTime } from "@/lib/screen-state-model";
import type { PanelProgress } from "@/lib/work-week/panel-progress";
import type { PlanChip, PlanStatus } from "@/lib/projects/plan";
import { planChipOf } from "@/lib/projects/plan";
import { vnYmd } from "@/lib/calendar-time";

export const LIB_FORMAT_NS = "common.libFormat";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "Còn 2h" · "Vượt 1h 30m" · "Còn —" — như remainingText (calendar-task-metrics). */
export function remainingLabel(t: Translate, metrics: Pick<TaskTimeMetrics, "remainingMinutes">): string {
  const remaining = metrics.remainingMinutes;
  if (remaining === null) return t("remainingUnknown");
  return remaining < 0 ? t("overrun", { value: formatHm(-remaining) }) : t("remaining", { value: formatHm(remaining) });
}

/** "45 phút" · "2 giờ" · "2 giờ 15 phút" — như formatDuration (calendar-time). */
export function durationLabel(t: Translate, minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return t("minutes", { count: m });
  return m === 0 ? t("hours", { count: h }) : t("hoursMinutes", { hours: h, minutes: m });
}

/** "vừa xong" · "5 phút" · "3 giờ" · "2 ngày" — như waitingAgeLabel (waiting-model). */
export function ageLabel(t: Translate, since: Date, now: Date = new Date()): string {
  const ms = now.getTime() - since.getTime();
  if (ms < MINUTE) return t("justNow");
  if (ms < HOUR) return t("minutes", { count: Math.floor(ms / MINUTE) });
  if (ms < DAY) return t("hours", { count: Math.floor(ms / HOUR) });
  return t("days", { count: Math.floor(ms / DAY) });
}

/** "Check-in 14/10" · "Chưa check-in" — như checkInDateLabel (projects/check-in). */
export function checkInLabel(t: Translate, at: Date | string | null | undefined): string {
  if (!at) return t("noCheckIn");
  const date = typeof at === "string" ? new Date(at) : at;
  if (Number.isNaN(date.getTime())) return t("noCheckIn");
  const ymd = vnYmd(date);
  return t("checkInOn", { date: `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` });
}

/** "14/10 – 28/10" · "từ 14/10" · "đến 28/10" — như sprintRangeLabel (sprint-history). */
export function dateRangeLabel(t: Translate, startDate: string | null, endDate: string | null): string {
  const dm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
  if (startDate && endDate) return `${dm(startDate)} – ${dm(endDate)}`;
  if (startDate) return t("rangeFrom", { date: dm(startDate) });
  return endDate ? t("rangeTo", { date: dm(endDate) }) : "";
}

/** "60% · theo checklist 3/5" · "100% · Đã xong" · "40%" — như panelProgressLabel (work-week/panel-progress). */
export function progressLabel(t: Translate, view: PanelProgress): string {
  if (view.mode === "checklist") return t("progressChecklist", { percent: view.percent, done: view.done, total: view.total });
  if (view.mode === "done") return t("progressDone", { percent: view.percent });
  return `${view.percent}%`;
}

/** Tên loại việc ngắn: Story → "US", trống → "Việc" / "Item" — như taskTypeLabel (projects/model). */
export function taskTypeText(t: Translate, typeName: string | null | undefined): string {
  if (!typeName) return t("taskTypeFallback");
  return typeName.toLowerCase() === "story" ? "US" : typeName;
}

/** "Số liệu cũ – cập nhật lúc 14:05" — như staleLabel (screen-state-model). */
export function staleText(t: Translate, at: number): string {
  return t("staleData", { time: formatSyncTime(at) });
}

/** Viên trạng thái việc PO đề xuất — luật của planChipOf (projects/plan), chữ theo ngôn ngữ giao diện. */
export function planChipText(t: Translate, status: PlanStatus | null, counts: { pending: number; needsChanges: number }): PlanChip | null {
  const chip = planChipOf(status, counts);
  if (!chip) return null;
  if (status === "dang-len-plan") return { ...chip, text: t("planProposing") };
  if (status === "can-sua") return { ...chip, text: t("planAsked") };
  const { pending, needsChanges } = counts;
  if (pending > 0) {
    return { ...chip, text: needsChanges > 0 ? t("planPendingNeedsChanges", { pending, needsChanges }) : t("planPending", { pending }) };
  }
  return { ...chip, text: t("planNeedsChanges", { needsChanges }) };
}
