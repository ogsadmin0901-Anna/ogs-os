"use client";

import { isClosedStatus } from "@/lib/work-item-status";
import type { MouseEvent as ReactMouseEvent } from "react";
import { WORK_ITEM_STATUS_BADGE } from "@/lib/constants";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { CalendarItemIcon } from "@/components/spaces/calendar/calendar-type-icon";
import { PriorityGlyph } from "@/components/spaces/intake/work-item-intake-row-parts";
import { WorkStageChip } from "@/components/spaces/work-stage-chip";
import { deadlineBucket } from "./my-work-groups";
import { PRIORITY_LABEL, STATUS_LABEL, deadlineHint, deadlineText } from "./my-work-format";
import { entryKey } from "./my-work-cards-model";

// Bảng việc của tab My Tasks (OGS-56): Tên việc · Dự án · Khách hàng · Hạn · Ưu tiên · Trạng thái. Chỉ hiện TÊN — không hiện mã việc /
// dự án / khách hàng. Ô trống hiện "—". Bấm tên (hoặc cả dòng) → drawer chi tiết việc như trước. Màn hẹp: bảng cuộn ngang.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

function Empty({ label }: { label: string }) {
  return (
    <span className="text-slate-400">
      <span aria-hidden>—</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}

function DeadlineCell({ entry, today }: { entry: MyWorkEntry; today: Ymd }) {
  if (!entry.deadline) return <Empty label="Chưa có hạn" />;
  const bucket = isClosedStatus(entry.status) ? "done" : deadlineBucket(entry.deadline, today);
  const tone = bucket === "overdue" ? "font-semibold text-red-600" : bucket === "today" ? "font-semibold text-amber-700" : "text-slate-600";
  return (
    <span
      data-my-task-deadline
      data-overdue={bucket === "overdue" ? "true" : undefined}
      title={deadlineHint(entry, today)}
      className={`whitespace-nowrap tabular-nums ${tone} ${entry.deadlineFromParent ? "underline decoration-dotted underline-offset-2" : ""}`}
    >
      {bucket === "overdue" && <span className="sr-only">Quá hạn </span>}
      {deadlineText(entry.deadline, today)}
    </span>
  );
}

function NameCell({ entry, showAssignee, onOpen }: { entry: MyWorkEntry; showAssignee: boolean; onOpen: (entry: MyWorkEntry) => void }) {
  const context: string[] = [];
  if (entry.kind === "subtask") context.push(`Subtask · thuộc ${entry.parent.title}`);
  if (showAssignee) context.push(entry.assignee ? `Giao cho ${entry.assignee.name}` : "Chưa giao");
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <span className="mt-0.5 flex h-4 shrink-0 items-center">
        <CalendarItemIcon kind={entry.kind} type={entry.kind === "item" ? entry.type : null} size={15} />
      </span>
      <div className="min-w-0">
        <button
          type="button"
          onClick={() => onOpen(entry)}
          aria-haspopup="dialog"
          className={`max-w-full rounded text-left ${FOCUS_RING}`}
        >
          <span className="line-clamp-2 break-words text-[13px] font-medium leading-snug text-slate-800 group-hover:text-blue-700">
            {entry.title}
          </span>
        </button>
        {(context.length > 0 || entry.waitingForMe) && (
          <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-slate-500">
            {entry.waitingForMe && (
              <span className="shrink-0 rounded bg-blue-50 px-1 text-[10px] font-semibold leading-4 text-blue-700 ring-1 ring-inset ring-blue-100">
                Chờ tôi duyệt
              </span>
            )}
            {context.length > 0 && <span className="min-w-0 truncate">{context.join(" · ")}</span>}
          </p>
        )}
      </div>
    </div>
  );
}

interface TableProps {
  entries: readonly MyWorkEntry[];
  today: Ymd;
  /** Phạm vi Team / Toàn công ty: nhắc người được giao dưới tên việc. */
  showAssignee: boolean;
  onOpen: (entry: MyWorkEntry) => void;
}

export function MyTasksTable({ entries, today, showAssignee, onOpen }: TableProps) {
  // Bấm vào dòng (chuột) = mở drawer; nút bên trong tự xử lý.
  const openFromRow = (e: ReactMouseEvent<HTMLTableRowElement>, entry: MyWorkEntry) => {
    if (!(e.target as Element).closest("button, a")) onOpen(entry);
  };
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200/70 bg-white shadow-[0_1px_3px_0_rgba(15,23,42,0.04)]">
      <table className="w-full min-w-[880px] table-fixed text-[13px]">
        <colgroup>
          <col />
          <col className="w-[150px]" />
          <col className="w-[150px]" />
          <col className="w-[84px]" />
          <col className="w-[112px]" />
          <col className="w-[132px]" />
        </colgroup>
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/70 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <th scope="col" className="px-4 py-2">Tên việc</th>
            <th scope="col" className="px-3 py-2">Dự án</th>
            <th scope="col" className="px-3 py-2">Khách hàng</th>
            <th scope="col" className="px-3 py-2">Hạn</th>
            <th scope="col" className="px-3 py-2">Ưu tiên</th>
            <th scope="col" className="px-3 py-2">Trạng thái</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {entries.map((entry) => (
            <tr
              key={entryKey(entry)}
              data-my-task={entry.kind}
              data-task-id={entry.id}
              onClick={(e) => openFromRow(e, entry)}
              className="group cursor-pointer align-top transition-colors hover:bg-slate-50/80"
            >
              <td className="px-4 py-2.5">
                <NameCell entry={entry} showAssignee={showAssignee} onOpen={onOpen} />
              </td>
              <td className="truncate px-3 py-2.5 text-slate-600" title={entry.project?.name}>
                {entry.project ? entry.project.name : <Empty label="Không thuộc dự án" />}
              </td>
              <td className="truncate px-3 py-2.5 text-slate-600" title={entry.customer?.name}>
                {entry.customer ? entry.customer.name : <Empty label="Không có khách hàng" />}
              </td>
              <td className="px-3 py-2.5">
                <DeadlineCell entry={entry} today={today} />
              </td>
              <td className="px-3 py-2.5">
                <span className="inline-flex items-center gap-1.5" title={`Ưu tiên: ${PRIORITY_LABEL[entry.priority]}`}>
                  <PriorityGlyph priority={entry.priority} />
                  <span className="text-[12px] text-slate-600" aria-hidden>
                    {PRIORITY_LABEL[entry.priority]}
                  </span>
                </span>
              </td>
              <td className="px-3 py-2.5">
                <span className="flex flex-wrap items-center gap-1">
                  <span
                    data-my-task-status
                    className={`inline-flex w-fit items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${WORK_ITEM_STATUS_BADGE[entry.status] ?? ""}`}
                  >
                    {STATUS_LABEL[entry.status]}
                  </span>
                  <WorkStageChip stage={entry.workStage} />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
