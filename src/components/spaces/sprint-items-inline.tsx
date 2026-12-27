"use client";

import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { PersonAvatar, taskStatusLabel, taskStatusTone } from "@/components/projects/project-ui";
import { TaskTitleLink } from "@/components/projects/tasks/task-panel";
import { taskTypeLabel } from "@/lib/projects/model";
import { cn } from "@/lib/utils";
import { isClosedStatus } from "@/lib/work-item-status";
import { useTranslations } from "next-intl";

// Danh sách việc ngay trên thẻ sprint (owner 2026-11-05: "bấm phải xem được list công việc luôn ở giao diện này không cần bấm
// chi tiết"): loại, mã, tên (bấm → side panel như Backlog), người làm, điểm, trạng thái. IN PROCESS → TO DO → DONE.

export interface SprintInlineItem {
  id: string;
  title: string;
  /** Mã TASK-#### (OGS-331 — không hiện khoá KEY-n). */
  taskCode?: string | null;
  status: string;
  points: number;
  taskNumber: number | null;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  workItemType?: { id: string; name: string; icon: string; color: string } | null;
}

const STATUS_ORDER: Readonly<Record<string, number>> = { IN_PROGRESS: 0, IN_REVIEW: 0, BLOCKED: 0, TODO: 1, DONE: 2, CANCELLED: 3 };

function sortItems(items: readonly SprintInlineItem[]): SprintInlineItem[] {
  return [...items].sort(
    (a, b) => (STATUS_ORDER[a.status] ?? 1) - (STATUS_ORDER[b.status] ?? 1) || (a.taskNumber ?? 0) - (b.taskNumber ?? 0),
  );
}

export function SprintItemsInline({ id, items, spaceId }: { id: string; items: readonly SprintInlineItem[]; spaceId: string; spaceKey: string }) {
  const tWorkStatus = useTranslations("common.workStatus");
  if (items.length === 0) {
    return (
      <p id={id} className="rounded-lg bg-slate-50 px-3 py-2.5 text-[13px] text-slate-500">
        Sprint chưa có việc nào.
      </p>
    );
  }
  return (
    <ul id={id} data-sprint-items className="divide-y divide-slate-100 overflow-hidden rounded-lg border border-slate-200">
      {sortItems(items).map((item) => {
        const done = isClosedStatus(item.status);
        return (
          <li key={item.id} data-sprint-item={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 sm:flex-nowrap">
            <span className="flex min-w-0 basis-full items-center gap-2 sm:flex-1 sm:basis-auto">
              <WorkItemTypeIcon type={item.workItemType ?? null} />
              <span className="inline-flex h-5 min-w-[38px] shrink-0 items-center justify-center rounded bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-600">
                {taskTypeLabel(item.workItemType?.name)}
              </span>
              {item.taskCode && (
                <span className="shrink-0 font-mono text-[12px] text-slate-500">
                  {item.taskCode}
                </span>
              )}
              <TaskTitleLink
                taskId={item.id}
                href={`/spaces/${spaceId}/work-items/${item.id}`}
                className={cn(
                  "min-w-0 truncate rounded text-[13px] hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50",
                  done ? "text-slate-500 line-through" : "text-slate-800",
                )}
              >
                {item.title}
              </TaskTitleLink>
            </span>
            <span className="ml-7 flex shrink-0 items-center gap-3 sm:ml-0">
              <span className="flex w-36 min-w-0 items-center gap-1.5 lg:w-44">
                {item.assignee ? (
                  <>
                    <PersonAvatar person={{ id: item.assignee.id, name: item.assignee.name, avatarUrl: item.assignee.avatarUrl ?? null }} size="sm" />
                    <span className="min-w-0 truncate text-[12px] text-slate-700">{item.assignee.name}</span>
                  </>
                ) : (
                  <span className="text-[12px] text-slate-500">Chưa giao</span>
                )}
              </span>
              <span className="w-14 text-right text-[12px] tabular-nums text-slate-500">
                {item.points > 0 ? `${item.points} điểm` : "—"}
              </span>
              <span className={cn("inline-flex h-6 w-[96px] items-center justify-center whitespace-nowrap rounded-full border text-[11px] font-semibold", taskStatusTone(item.status))}>
                {taskStatusLabel(tWorkStatus, item.status)}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
