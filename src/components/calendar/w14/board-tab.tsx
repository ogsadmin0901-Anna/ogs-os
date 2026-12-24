"use client";

import { useState, type DragEvent } from "react";
import { Lock } from "lucide-react";
import { useTranslations } from "next-intl";
import type { WorkItemStatus } from "@prisma/client";
import { cn } from "@/lib/utils";
import { useAppLocale } from "@/components/i18n/use-format";
import { CustomSelect } from "@/components/custom-select";
import { CalendarItemIcon } from "@/components/spaces/calendar/calendar-type-icon";
import { SUBTASK_STATUSES } from "@/lib/work-item-status";
import { BOARD_COLUMNS, boardColumns, formatCalendarDay, personColor, taskKeyOf, type BoardColumn } from "@/lib/calendar-w14/calendar-w14-model";
import { usePersonColors } from "./calendar-entry";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { NoResults } from "./no-results";

// OGS-208 — tab Board: đúng 5 cột Cần làm · Đang làm · Chờ duyệt · Hoàn thành · Tạm hoãn (spec mục 5). Chỉ Việc / Việc con — không Đã
// hủy, không Sự kiện / Live / Google. Máy tính: kéo thẻ sang cột khác; điện thoại (≤ 760px): chọn trạng thái ngay trên thẻ. Thẻ người
// xem không sửa được thì không kéo / không chọn được (máy chủ vẫn chặn). Đổi tại chỗ trong lúc chờ máy chủ; bị từ chối → về cột cũ + báo
// lỗi (trang lo phần gọi API).

const COLUMN_KEY: Record<BoardColumn, string> = {
  TODO: "canLam",
  IN_PROGRESS: "dangLam",
  IN_REVIEW: "choDuyet",
  DONE: "hoanThanh",
  BLOCKED: "tamHoan",
};

const DRAG_TYPE = "application/x-ogs-calendar-task";

function BoardCard({
  task,
  editable,
  pending,
  onOpen,
  onStatus,
}: {
  task: MyWorkEntry;
  editable: boolean;
  pending: boolean;
  onOpen: (task: MyWorkEntry) => void;
  onStatus: (task: MyWorkEntry, status: WorkItemStatus) => void;
}) {
  const t = useTranslations("components.calendar.w14.board");
  const tEntry = useTranslations("components.calendar.w14.entry");
  const locale = useAppLocale();
  const draggable = editable && !pending;
  const statuses: readonly BoardColumn[] = task.kind === "subtask" ? BOARD_COLUMNS.filter((s) => (SUBTASK_STATUSES as readonly string[]).includes(s)) : BOARD_COLUMNS;
  const colors = usePersonColors();
  const onDragStart = (e: DragEvent<HTMLElement>) => {
    e.dataTransfer.setData(DRAG_TYPE, taskKeyOf(task));
    e.dataTransfer.effectAllowed = "move";
  };
  return (
    <li
      draggable={draggable}
      onDragStart={draggable ? onDragStart : undefined}
      className={cn(
        "rounded-lg border border-l-[3px] border-slate-200 bg-white p-2 shadow-sm",
        draggable && "cursor-grab active:cursor-grabbing max-[760px]:cursor-auto",
        pending && "opacity-60",
      )}
      style={{ borderLeftColor: task.assignee ? personColor(colors, task.assignee.id).solid : undefined }}
      data-board-card={taskKeyOf(task)}
      data-board-editable={editable ? "true" : "false"}
      aria-busy={pending || undefined}
    >
      <div className="flex items-start gap-1.5">
        <span className="mt-0.5 flex h-4 shrink-0 items-center">
          <CalendarItemIcon kind={task.kind} type={task.kind === "item" ? task.type : null} size={14} />
        </span>
        <button
          type="button"
          onClick={() => onOpen(task)}
          aria-haspopup="dialog"
          className="min-w-0 flex-1 text-left text-[13px] font-medium leading-snug text-slate-800 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
        >
          <span className="break-words">{task.title}</span>
        </button>
        {!editable && (
          <span title={t("khongCoQuyenSua")} className="mt-0.5 shrink-0 text-slate-400" data-board-locked>
            <Lock size={13} aria-hidden />
            <span className="sr-only">{t("khongCoQuyenSua")}</span>
          </span>
        )}
      </div>
      <p className="mt-1 flex flex-wrap gap-x-2 text-[12px] text-slate-500">
        <span>{task.assignee?.name ?? tEntry("chuaGiao")}</span>
        {task.deadline && (
          <span className="tabular-nums">
            {formatCalendarDay(task.deadline, locale)}
            {task.deadlineTime ? ` ${task.deadlineTime}` : ""}
          </span>
        )}
      </p>
      {editable && (
        <div className="mt-2 hidden max-[760px]:block">
          <CustomSelect
            value={task.status}
            onChange={(value) => value !== task.status && onStatus(task, value as WorkItemStatus)}
            options={statuses.map((s) => ({ value: s, label: t(COLUMN_KEY[s]) }))}
            size="sm"
            disabled={pending}
            aria-label={t("doiTrangThai", { title: task.title })}
          />
        </div>
      )}
    </li>
  );
}

export function BoardTab({
  tasks,
  override,
  editableKeys,
  pendingKeys,
  onOpen,
  onStatus,
}: {
  /** Việc đã lọc (khoảng + PIC). */
  tasks: readonly MyWorkEntry[];
  /** Trạng thái đổi tại chỗ đang chờ máy chủ. */
  override: ReadonlyMap<string, WorkItemStatus>;
  editableKeys: ReadonlySet<string>;
  pendingKeys: ReadonlySet<string>;
  onOpen: (task: MyWorkEntry) => void;
  onStatus: (task: MyWorkEntry, status: WorkItemStatus) => void;
}) {
  const t = useTranslations("components.calendar.w14.board");
  const [over, setOver] = useState<BoardColumn | null>(null);
  const columns = boardColumns(tasks, override);
  const total = BOARD_COLUMNS.reduce((sum, c) => sum + columns[c].length, 0);
  if (total === 0) return <NoResults />;
  const byKey = new Map(tasks.map((task) => [taskKeyOf(task), task]));
  const onDrop = (column: BoardColumn) => (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setOver(null);
    const task = byKey.get(e.dataTransfer.getData(DRAG_TYPE));
    if (!task) return;
    const current = override.get(taskKeyOf(task)) ?? task.status;
    if (current !== column) onStatus({ ...task, status: current }, column);
  };
  return (
    <div className="grid gap-3 overflow-x-auto pb-1 md:grid-cols-5 max-md:grid-flow-col max-md:auto-cols-[minmax(240px,80%)] max-[760px]:grid-flow-row max-[760px]:auto-cols-auto" data-calendar-board>
      {BOARD_COLUMNS.map((column) => (
        <section
          key={column}
          aria-labelledby={`board-col-${column}`}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            if (over !== column) setOver(column);
          }}
          onDragLeave={() => setOver((cur) => (cur === column ? null : cur))}
          onDrop={onDrop(column)}
          className={cn("flex min-w-0 flex-col rounded-xl border border-slate-200 bg-slate-50 p-2", over === column && "border-blue-400 bg-blue-50")}
          data-board-column={column}
        >
          <h3 id={`board-col-${column}`} className="mb-2 flex items-center justify-between px-1 text-[13px] font-semibold text-slate-700">
            {t(COLUMN_KEY[column])}
            <span className="text-[12px] font-normal tabular-nums text-slate-500">{columns[column].length}</span>
          </h3>
          <ul className="flex min-h-[48px] flex-col gap-2">
            {columns[column].map((task) => (
              <BoardCard
                key={taskKeyOf(task)}
                task={task}
                editable={editableKeys.has(taskKeyOf(task))}
                pending={pendingKeys.has(taskKeyOf(task))}
                onOpen={onOpen}
                onStatus={onStatus}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
