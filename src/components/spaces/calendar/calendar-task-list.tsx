"use client";

import type { DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent } from "react";
import { CalendarPlus, GripVertical } from "lucide-react";
import { formatDayMonth, type Ymd } from "@/lib/calendar-time";
import type { CalendarTask, CalendarTaskRef } from "@/lib/time-block-types";
import { isOwnUnitUnscheduled } from "@/lib/calendar-unscheduled";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";
import { groupCalendarTasks, parentLabel, type CalendarTaskParent } from "./calendar-task-groups";
import { CalendarItemIcon } from "./calendar-type-icon";
import { UnscheduledBadge, useUnscheduled } from "./calendar-unscheduled";
import { ChecklistPill, MetricsBar, MetricsText, UpcomingNote, metricsOf } from "./task-metrics-line";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { CompleteTaskButton } from "@/components/complete-task/complete-task-button";
import type { CompleteTaskChange } from "@/components/complete-task/use-complete-task";
import { withDueTime } from "@/lib/work-item-deadline-model";

// Danh sách của panel "Việc cần làm": SUBTASK ưu tiên — subtask gom dưới việc cha (dòng cha là tiêu đề, không kéo được,
// "x/y subtask" = số subtask đã xếp lịch / số subtask chưa xong, ô checklist = subtask đã xong / tổng), mỗi subtask là
// 1 dòng kéo được + "Xếp lịch"; work item không có subtask vẫn là 1 dòng kéo được như cũ.
// Mỗi dòng: "Est · Đã làm · Còn" (+ "Sắp tới") + thanh tiến độ + checklist. BẤM dòng (không kéo) / tiêu đề (bàn phím)
// → popup chi tiết việc (tiến độ, checklist, thời gian); kéo dòng vào lưới vẫn để xếp lịch như cũ.
// Ô tick "Hoàn thành" 1 chạm trước tên (OGS-136 — chỉ người làm / người phụ trách / Admin, không phải việc của Agent).

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

interface TaskListProps {
  tasks: readonly CalendarTask[];
  today: Ymd;
  /** Người xem — việc giao cho người khác / chưa giao hiện thêm dòng "Giao: …" (backlog, việc tôi báo cáo). */
  meId: string;
  /** null = được xếp lịch; có lý do → chỉ xem (không kéo, "Xếp lịch" bị khoá, tooltip = lý do). */
  disabledReason: string | null;
  onSchedule: (task: CalendarTask) => void;
  onDragStart: (task: CalendarTask) => (e: ReactDragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  /** Mở popup chi tiết việc (tiêu đề dùng làm tên popup trong lúc tải). */
  onOpen: (ref: CalendarTaskRef, title: string) => void;
  /** Ô tick Hoàn thành vừa đổi trạng thái (Xong / Chờ duyệt, hoặc Hoàn tác) — lịch + danh sách cập nhật. */
  onCompleteChange?: (change: CompleteTaskChange) => void;
}

type TaskRowProps = Omit<TaskListProps, "tasks" | "onSchedule" | "onDragStart" | "onOpen"> & {
  task: CalendarTask;
  onSchedule: () => void;
  onDragStart: (e: ReactDragEvent<HTMLDivElement>) => void;
  onOpen: () => void;
};

const taskRef = (task: CalendarTask): CalendarTaskRef => ({ kind: task.kind === "subtask" ? "subtask" : "item", id: task.id });

function TaskRow({ task, today, meId, disabledReason, onSchedule, onDragStart, onDragEnd, onOpen, onCompleteChange }: TaskRowProps) {
  const locale = useAppLocale();
  const t = useTranslations("components.spaces.calendar.calendarTaskList");
  const overdue = task.deadline !== null && task.deadline < today;
  const metrics = metricsOf(task);
  // Chính việc này là 1 việc của tuần chưa có khối (subtask của việc cha chưa xếp → nhãn nằm ở dòng việc cha).
  const unscheduled = isOwnUnitUnscheduled(useUnscheduled(), { kind: task.kind, id: task.id });
  // Bấm vào dòng (chuột) = mở chi tiết; nút / link bên trong tự xử lý. Kéo (HTML5 drag) không sinh click.
  const openFromRow = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!(e.target as Element).closest("button, a")) onOpen();
  };
  return (
    <li>
      <div
        draggable={!disabledReason}
        data-task-kind={task.kind ?? "item"}
        data-task-id={task.id}
        data-unscheduled={unscheduled || undefined}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onClick={openFromRow}
        className={`group cursor-pointer rounded-lg border px-2.5 py-2 transition-colors ${
          unscheduled ? "border-amber-300 bg-amber-50/40 hover:border-amber-400 hover:bg-amber-50" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
        } ${
          disabledReason ? "" : "active:cursor-grabbing"
        }`}
      >
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          {!disabledReason && <GripVertical size={14} aria-hidden className="-ml-1 shrink-0 cursor-grab text-slate-300 group-hover:text-slate-400" />}
          <CalendarItemIcon kind={task.kind} type={task.type} size={14} />
          {task.key && <span className="shrink-0 font-mono text-[11px] font-medium text-slate-600">{task.key}</span>}
          <ChecklistPill count={task.checklist} />
          {unscheduled && <UnscheduledBadge />}
          {task.deadline && (
            <span className={`ml-auto shrink-0 text-[11px] font-medium ${overdue ? "text-red-600" : "text-slate-500"}`}>
              {overdue ? t("quaHan") : t("han")} {withDueTime(formatDayMonth(task.deadline, locale), task.deadlineTime)}
            </span>
          )}
        </div>
        <div className="mt-1 flex min-w-0 items-start gap-1">
          {/* Cờ rủi ro (EXC-1786): chạm icon chỉ mở mô tả, không mở chi tiết việc. */}
          {task.kind !== "subtask" && <RiskFlagBadge item={task} typeName={task.type?.name} />}
          <CompleteTaskButton
            task={{ ...taskRef(task), status: task.status, title: task.title }}
            variant="icon"
            className="-mt-0.5"
            onCompleted={onCompleteChange}
            onUndone={onCompleteChange}
            onEvidence={onOpen}
          />
          <button
            type="button"
            onClick={onOpen}
            aria-haspopup="dialog"
            title={t("xemTienDoChecklistThoi")}
            className={`line-clamp-2 min-w-0 flex-1 break-words rounded text-left text-[13px] leading-snug text-slate-800 hover:text-blue-700 ${FOCUS_RING}`}
          >
            {task.title}
          </button>
        </div>
        {task.assignee?.id !== meId && (
          <p data-task-assignee className="mt-0.5 truncate text-[11px] text-slate-500">
            {task.assignee ? (
              <>
                {t("giao")}
                <UserCardTrigger userId={task.assignee.id} name={task.assignee.name}>
                  <span className="hover:underline">{task.assignee.name}</span>
                </UserCardTrigger>
              </>
            ) : (
              t("chuaGiaoChoAi")
            )}
          </p>
        )}
        <div className="mt-1.5 flex items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
          <span className="flex min-w-0 flex-wrap gap-x-2">
            <MetricsText metrics={metrics} />
            <UpcomingNote minutes={metrics.upcomingMinutes} />
          </span>
          {/* aria-disabled (không phải disabled): vẫn focus / rê chuột được để đọc lý do. */}
          <button
            type="button"
            onClick={() => !disabledReason && onSchedule()}
            aria-disabled={disabledReason ? true : undefined}
            title={disabledReason ?? undefined}
            aria-label={t("xepLich", { value: task.key ? `${task.key} ` : "", title: task.title })}
            className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[12px] font-medium transition-colors ${FOCUS_RING} ${
              disabledReason ? "cursor-not-allowed text-slate-400" : "text-blue-700 hover:bg-blue-50 active:bg-blue-100"
            }`}
          >
            <CalendarPlus size={13} aria-hidden />
            {t("xepLich2")}
          </button>
        </div>
        <MetricsBar metrics={metrics} className="mt-1.5" />
      </div>
    </li>
  );
}

/** Tiêu đề nhóm (việc cha, không kéo được) + các subtask thụt vào dưới. */
function ParentGroup({
  parent,
  subtasks,
  ...rowProps
}: Omit<TaskListProps, "tasks"> & { parent: CalendarTaskParent; subtasks: readonly CalendarTask[] }) {
  const t = useTranslations("components.spaces.calendar.calendarTaskList");
  const scheduled = subtasks.filter((task) => task.scheduledMinutes > 0).length;
  const unscheduled = isOwnUnitUnscheduled(useUnscheduled(), { kind: "item", id: parent.id });
  return (
    <li role="group" aria-label={t("viecCha", { value: parentLabel(parent) })} data-parent-id={parent.id} data-unscheduled={unscheduled || undefined}>
      <div className="flex min-w-0 items-center gap-1.5 px-0.5 pb-1 text-[12px]">
        <button
          type="button"
          onClick={() => rowProps.onOpen({ kind: "item", id: parent.id }, parent.title)}
          aria-haspopup="dialog"
          aria-label={t("chiTietViecCha", { value: parentLabel(parent) })}
          title={t("xemTienDoChecklistThoi2", { title: parent.title })}
          className={`flex min-w-0 items-center gap-1.5 rounded text-left hover:text-blue-700 ${FOCUS_RING}`}
        >
          {parent.key && <span className="shrink-0 font-mono text-[11px] font-semibold text-slate-500">{parent.key}</span>}
          <span className="min-w-0 truncate font-medium text-slate-700">{parent.title}</span>
        </button>
        <RiskFlagBadge item={parent} typeName={parent.typeName} />
        <ChecklistPill count={parent.checklist} />
        {unscheduled && <UnscheduledBadge />}
        <span
          title={t("daXepLichSubtaskChua", { scheduled, length: subtasks.length })}
          className="ml-auto shrink-0 rounded-full bg-slate-100 px-1.5 text-[11px] font-medium tabular-nums text-slate-600"
        >
          {t("subtask", { scheduled, length: subtasks.length })}
        </span>
      </div>
      <ul className="ml-1 space-y-1.5 border-l-2 border-blue-200 pl-2">
        {subtasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            today={rowProps.today}
            meId={rowProps.meId}
            disabledReason={rowProps.disabledReason}
            onSchedule={() => rowProps.onSchedule(task)}
            onDragStart={rowProps.onDragStart(task)}
            onDragEnd={rowProps.onDragEnd}
            onOpen={() => rowProps.onOpen(taskRef(task), task.title)}
            onCompleteChange={rowProps.onCompleteChange}
          />
        ))}
      </ul>
    </li>
  );
}

export function CalendarTaskList({ tasks, ...rowProps }: TaskListProps) {
  return (
    <>
      {groupCalendarTasks(tasks).map((group) =>
        group.kind === "parent" ? (
          <ParentGroup key={`parent-${group.parent.id}`} parent={group.parent} subtasks={group.subtasks} {...rowProps} />
        ) : (
          <TaskRow
            key={group.task.id}
            task={group.task}
            today={rowProps.today}
            meId={rowProps.meId}
            disabledReason={rowProps.disabledReason}
            onSchedule={() => rowProps.onSchedule(group.task)}
            onDragStart={rowProps.onDragStart(group.task)}
            onDragEnd={rowProps.onDragEnd}
            onOpen={() => rowProps.onOpen(taskRef(group.task), group.task.title)}
            onCompleteChange={rowProps.onCompleteChange}
          />
        ),
      )}
    </>
  );
}
