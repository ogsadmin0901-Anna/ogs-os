"use client";

import { useState, type DragEvent as ReactDragEvent, type ReactNode } from "react";
import { BlockedReasonDialog } from "@/components/spaces/task-fields/blocked-reason-dialog";
import { CalendarPlus, Check, GripVertical, LoaderCircle } from "lucide-react";
import type { WorkItemStatus } from "@prisma/client";
import { formatBlockRange } from "@/lib/calendar-time";
import { checklistRatio, countChecklist, formatHm, type TaskTimeMetrics } from "@/lib/calendar-task-metrics";
import { LIB_FORMAT_NS, remainingLabel } from "@/components/i18n/lib-format";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import type { CalendarChecklistItem, CalendarMinutes, CalendarTaskEvent } from "@/lib/time-block-types";
import { CALENDAR_TASK_EVENTS_MAX } from "@/lib/validations/time-block";
import { personColor } from "./calendar-colors";
import { MetricsBar } from "./task-metrics-line";
import { MiniPercent } from "@/components/calendar/work-week/mini-percent";
import { checklistPercent, subtaskPercent } from "@/lib/work-week/progress";
import { STATUS_LABEL, SUBTASK_STATUSES } from "@/lib/work-item-status";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { useAppLocale } from "@/components/i18n/use-format";

// Các phần của popup chi tiết việc (task-detail-dialog): trạng thái (tiến độ), thời gian, checklist, lịch đã xếp.
// Chỉ hiển thị + gọi callback; ghi / quyền ở use-task-detail + server (src/actions/calendar-tasks.ts).

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

/** 6 trạng thái việc (OGS-35); checklist (subtask) chỉ 3 trạng thái gốc. */
export const STATUS_OPTIONS: ReadonlyArray<{ value: WorkItemStatus; label: string; active: string }> = [
  { value: "TODO", label: STATUS_LABEL.TODO, active: "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200" },
  { value: "IN_PROGRESS", label: STATUS_LABEL.IN_PROGRESS, active: "bg-blue-600 text-white shadow-sm" },
  { value: "IN_REVIEW", label: STATUS_LABEL.IN_REVIEW, active: "bg-violet-600 text-white shadow-sm" },
  { value: "DONE", label: STATUS_LABEL.DONE, active: "bg-emerald-600 text-white shadow-sm" },
  { value: "BLOCKED", label: STATUS_LABEL.BLOCKED, active: "bg-red-600 text-white shadow-sm" },
  { value: "CANCELLED", label: STATUS_LABEL.CANCELLED, active: "bg-slate-500 text-white shadow-sm" },
];
const SUBTASK_OPTIONS = STATUS_OPTIONS.filter((o) => (SUBTASK_STATUSES as readonly string[]).includes(o.value));

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2">
      <div className="flex items-baseline gap-2">
        <h3 className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
        {aside && <div className="ml-auto text-[12px] text-slate-500">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

interface StatusControlProps {
  status: WorkItemStatus;
  /** null = đổi được; có lý do → khoá (tooltip = lý do). */
  disabledReason: string | null;
  /** Trạng thái của chính việc này đang gửi (hiện vòng xoay). */
  pending: boolean;
  /** Có thay đổi khác đang gửi (vd tick checklist) → tạm khoá, không nuốt cú bấm. */
  busy: boolean;
  /** Checklist (subtask) → 3 trạng thái gốc; việc → 6 trạng thái. */
  kind?: "item" | "subtask";
  /** blockedReason có khi chọn Bị chặn (đã nhập lý do ở hộp thoại). */
  onChange: (status: WorkItemStatus, blockedReason?: string) => void;
}

/** Nút trạng thái (việc: 6 nút 2 hàng; checklist: 3 nút) — nút đang chọn có aria-pressed. Bị chặn → hỏi lý do trước. */
export function StatusControl({ status, disabledReason, pending, busy, kind = "item", onChange }: StatusControlProps) {
  const t = useTranslations("components.spaces.calendar.taskDetailSections");
  const [askBlocked, setAskBlocked] = useState(false);
  const tlWorkStatus = useTranslations("common.workStatus");
  const options = (kind === "subtask" ? SUBTASK_OPTIONS : STATUS_OPTIONS).map((o) => ({ ...o, label: tlWorkStatus(o.value) }));
  return (
    <div role="group" aria-label={t("trangThai")} aria-busy={busy} className="grid grid-cols-3 gap-0.5 rounded-lg bg-slate-100 p-0.5">
      <BlockedReasonDialog open={askBlocked} onCancel={() => setAskBlocked(false)}
        onConfirm={(reason) => { setAskBlocked(false); onChange("BLOCKED", reason); }} />
      {options.map((option) => {
        const selected = option.value === status;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            aria-disabled={disabledReason ? true : undefined}
            disabled={busy && !disabledReason}
            title={disabledReason ?? undefined}
            onClick={() => {
              if (disabledReason || selected) return;
              if (option.value === "BLOCKED") setAskBlocked(true);
              else onChange(option.value);
            }}
            className={`inline-flex h-8 items-center justify-center gap-1 rounded-md px-2 text-[12px] font-semibold transition-colors disabled:cursor-wait ${FOCUS_RING} ${
              selected ? option.active : "text-slate-600 hover:bg-white/70 hover:text-slate-900"
            } ${disabledReason ? "cursor-not-allowed" : ""}`}
          >
            {selected && pending ? <LoaderCircle size={12} aria-hidden className="animate-spin" /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function Stat({ label, value, tone = "default" }: { label: string; value: string; tone?: "default" | "danger" | "muted" }) {
  const color = tone === "danger" ? "text-red-600" : tone === "muted" ? "text-slate-500" : "text-slate-900";
  return (
    <div className="min-w-0 rounded-lg border border-slate-200 px-2.5 py-2">
      <dt className="truncate text-[11px] font-medium text-slate-500">{label}</dt>
      <dd className={`mt-0.5 truncate text-[15px] font-semibold tabular-nums ${color}`}>{value}</dd>
    </div>
  );
}

interface TimeStatsProps {
  metrics: TaskTimeMetrics;
  /** Work item có subtask: phần đến từ khối gắn subtask. */
  subtaskTime: CalendarMinutes | null;
  /** Tổng ước lượng (giờ) các subtask. */
  subtaskEstimate: number | null;
}

/** Ước lượng · Đã làm · Còn lại (vượt → đỏ) · Sắp tới + thanh tiến độ + phần qua subtask. */
export function TimeStats({ metrics, subtaskTime, subtaskEstimate }: TimeStatsProps) {
  const t = useTranslations("components.spaces.calendar.taskDetailSections");
  const tLib = useTranslations(LIB_FORMAT_NS);
  const remaining = metrics.remainingMinutes;
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={t("uocLuong")} value={metrics.estimateMinutes === null ? "—" : formatHm(metrics.estimateMinutes)} />
        <Stat label={t("daLam")} value={formatHm(metrics.spentMinutes)} />
        <Stat
          label={remaining !== null && remaining < 0 ? t("vuotUocLuong") : t("conLai")}
          value={remaining === null ? "—" : formatHm(Math.abs(remaining))}
          tone={metrics.overrun ? "danger" : remaining === null ? "muted" : "default"}
        />
        <Stat label={t("sapToi")} value={formatHm(metrics.upcomingMinutes)} tone="muted" />
      </dl>
      <MetricsBar metrics={metrics} />
      <p className="text-[12px] leading-relaxed text-slate-500">
        {metrics.overrun ? <span className="font-semibold text-red-600">{remainingLabel(tLib, metrics)} · </span> : null}
        {t("daLamCacKhoiTren")}
        {subtaskTime && (subtaskTime.spentMinutes > 0 || subtaskTime.upcomingMinutes > 0) && (
          <> {t("trongDoQuaSubtaskDa", { value: formatHm(subtaskTime.spentMinutes), value2: formatHm(subtaskTime.upcomingMinutes) })}</>
        )}
        {subtaskEstimate !== null && <> {t("tongUocLuongSubtask", { value: formatHm(Math.round(subtaskEstimate * 60)) })}</>}
      </p>
    </div>
  );
}

interface ChecklistProps {
  items: readonly CalendarChecklistItem[];
  /** Subtask đang xem (khi mở chi tiết 1 subtask) → tô nền. */
  currentId: string | null;
  disabledReason: string | null;
  pendingId: string | null;
  onToggle: (item: CalendarChecklistItem, done: boolean) => void;
  /** Có → mỗi subtask chưa xong có ô % (đang làm dở cũng tính vào % việc cha). */
  onProgress?: (item: CalendarChecklistItem, percent: number) => void;
  /** Có (lịch tạo được khối) → subtask chưa xong kéo được xuống lưới + nút "Xếp lịch" (owner 2026-10-27). */
  schedule?: {
    onSchedule: (item: CalendarChecklistItem) => void;
    onDragStart: (item: CalendarChecklistItem, e: ReactDragEvent<HTMLElement>) => void;
    onDragEnd: () => void;
  };
}

/** Tiêu đề phần checklist: "1/2 · 50%" — % = trung bình % các subtask (Xong = 100). */
export function checklistAside(items: readonly CalendarChecklistItem[]): string | null {
  const count = countChecklist(items.map((item) => item.status));
  const percent = checklistPercent(items);
  return percent === null ? null : `${count.done}/${count.total} · ${percent}%`;
}

export function Checklist({ items, currentId, disabledReason, pendingId, onToggle, onProgress, schedule }: ChecklistProps) {
  const t = useTranslations("components.spaces.calendar.taskDetailSections");
  if (items.length === 0) return <p className="text-[12px] text-slate-500">{t("chuaCoSubtaskNao")}</p>;
  return (
    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
      {items.map((item) => {
        const done = item.status === "DONE";
        const current = item.id === currentId;
        const canSchedule = !!schedule && !done;
        return (
          <li
            key={item.id}
            data-checklist-item={item.id}
            draggable={canSchedule}
            onDragStart={canSchedule ? (e) => schedule.onDragStart(item, e) : undefined}
            onDragEnd={canSchedule ? () => schedule.onDragEnd() : undefined}
            title={canSchedule ? t("keoXuongLichDeXep") : undefined}
            className={`flex flex-wrap items-center ${current ? "bg-blue-50/60" : ""} ${disabledReason ? "" : "hover:bg-slate-50"} ${canSchedule ? "cursor-grab active:cursor-grabbing" : ""}`}
          >
            {canSchedule && <GripVertical size={14} aria-hidden className="ml-1 shrink-0 text-slate-400" />}
            <label
              title={disabledReason ?? undefined}
              className={`flex min-w-0 flex-1 items-center gap-2 py-2 pl-2.5 text-[13px] ${item.assignee ? "pr-2" : "pr-2.5"} ${disabledReason ? "cursor-not-allowed" : "cursor-pointer"}`}
            >
              <input
                type="checkbox"
                checked={done}
                disabled={disabledReason !== null || pendingId !== null}
                onChange={(e) => onToggle(item, e.target.checked)}
                className="h-4 w-4 shrink-0 accent-emerald-600"
              />
              <span className={`min-w-0 flex-1 break-words ${done ? "text-slate-500 line-through" : "text-slate-800"}`}>{item.title}</span>
              {pendingId === item.id && <LoaderCircle size={13} aria-hidden className="shrink-0 animate-spin text-slate-500" />}
              {current && <span className="shrink-0 rounded bg-blue-100 px-1 text-[10px] font-semibold text-blue-700">{t("dangXem")}</span>}
              {item.key && <span className="shrink-0 font-mono text-[11px] text-slate-500">{item.key}</span>}
            </label>
            {canSchedule && (
              <button
                type="button"
                onClick={() => schedule.onSchedule(item)}
                aria-label={t("xepLich", { title: item.title })}
                title={t("xepLichLamSubtaskNay")}
                className="mr-1.5 inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
              >
                <CalendarPlus size={13} aria-hidden />
                <span className="hidden sm:inline">{t("xepLich2")}</span>
              </button>
            )}
            {onProgress && (
              // Dòng riêng dưới tên (popup hẹp không ép tên subtask).
              <span className="order-last flex basis-full pb-2 pl-8 pr-2.5">
                <MiniPercent
                  value={subtaskPercent(item.status, item.progress)}
                  label={t("hoanThanh", { title: item.title })}
                  editable={disabledReason === null && !done && pendingId === null}
                  onCommit={(percent) => onProgress(item, percent)}
                  className="w-full max-w-[260px]"
                />
              </span>
            )}
            {/* Avatar người được giao = nút hồ sơ riêng, đứng cạnh label (không lồng nút trong <label>). */}
            {item.assignee && (
              <UserCardTrigger userId={item.assignee.id} name={item.assignee.name} className="mr-2.5 shrink-0">
                <span title={t("giaoCho", { name: item.assignee.name })} className="inline-flex shrink-0">
                  <UserAvatar
                    name={item.assignee.name}
                    avatarUrl={item.assignee.avatarUrl}
                    className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold ${personColor(item.assignee.id).fill}`}
                  />
                </span>
              </UserCardTrigger>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function eventPhase(t: Translate, event: CalendarTaskEvent, now: number | null): { label: string; className: string; past?: boolean } {
  const start = Date.parse(event.startAt);
  const end = Date.parse(event.endAt);
  if (now !== null && end <= now) return { label: t("daQua"), className: "text-slate-500", past: true };
  if (now !== null && start <= now) return { label: t("dangDienRa"), className: "text-blue-700" };
  return { label: t("sapToi"), className: "text-emerald-700" };
}

interface EventListProps {
  events: readonly CalendarTaskEvent[];
  eventCount: number;
  now: number | null;
  /** Mở sẵn danh sách (drawer "Việc của tôi"); mặc định thu gọn như popup Calendar. */
  defaultOpen?: boolean;
}

/** Lịch đã xếp cho việc (mới nhất trước), thu gọn mặc định. */
export function EventList({ events, eventCount, now, defaultOpen = false }: EventListProps) {
  const locale = useAppLocale();
  const t = useTranslations("components.spaces.calendar.taskDetailSections");
  if (eventCount === 0) return <p className="text-[12px] text-slate-500">{t("chuaXepLichLanNao")}</p>;
  return (
    <details open={defaultOpen || undefined} className="rounded-lg border border-slate-200">
      <summary className={`cursor-pointer select-none rounded-lg px-2.5 py-2 text-[13px] font-medium text-slate-700 hover:bg-slate-50 ${FOCUS_RING}`}>
        {t("khoiThoiGian", { eventCount })}
        {eventCount > events.length && <span className="font-normal text-slate-500"> {t("hienKhoiMoiNhat", { CALENDAR_TASK_EVENTS_MAX })}</span>}
      </summary>
      <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto border-t border-slate-100">
        {events.map((event) => {
          const start = new Date(event.startAt);
          const end = new Date(event.endAt);
          const phase = eventPhase(t, event, now);
          return (
            <li key={event.id} data-task-event={event.id} className="flex items-center gap-2 px-2.5 py-1.5 text-[12px]">
              <span className="min-w-0 flex-1">
                <span className="block truncate tabular-nums text-slate-800">{formatBlockRange(start, end, locale)}</span>
                <span className="block truncate text-slate-500">
                  <UserCardTrigger userId={event.user.id} name={event.user.name}>
                    <span className="hover:underline">{event.user.name}</span>
                  </UserCardTrigger>
                  {event.subtask ? ` · ${event.subtask.key ?? event.subtask.title}` : ""}
                </span>
              </span>
              <span className="shrink-0 tabular-nums text-slate-600">{formatHm((end.getTime() - start.getTime()) / 60_000)}</span>
              <span className={`inline-flex w-[84px] shrink-0 items-center justify-end gap-0.5 font-medium ${phase.className}`}>
                {phase.past && <Check size={12} aria-hidden />}
                {phase.label}
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
