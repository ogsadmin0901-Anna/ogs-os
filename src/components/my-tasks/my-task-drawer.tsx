"use client";

import Link from "next/link";
import { CalendarDays, ExternalLink, LoaderCircle, RotateCw } from "lucide-react";
import { SidePanel } from "@/components/side-panel";
import { FieldRow, PanelSection } from "@/components/panel/panel-kit";
import { taskTimeMetrics } from "@/lib/calendar-task-metrics";
import { formatDayMonth, type Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import type { CalendarTaskDetail } from "@/lib/time-block-types";
import { useNowMinute } from "@/components/spaces/calendar/calendar-hooks";
import { CalendarItemIcon } from "@/components/spaces/calendar/calendar-type-icon";
import { Checklist, EventList, StatusControl, TimeStats, checklistAside } from "@/components/spaces/calendar/task-detail-sections";
import { useTaskDetail, type TaskStatusChange } from "@/components/spaces/calendar/use-task-detail";
import { PriorityGlyph } from "@/components/spaces/intake/work-item-intake-row-parts";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { PRIORITY_LABEL, blockDay, deadlineHint, deadlineRelative } from "./my-work-format";

// Drawer phải (portal — SidePanel) của "Việc của tôi": dùng lại chi tiết việc của Calendar (getCalendarTaskDetail +
// các phần của popup: tiến độ, thời gian, checklist, khối đã xếp) trong khung panel phẳng (PanelSection / FieldRow).
// Đổi trạng thái / tick checklist qua setCalendarTaskStatus (việc của mình, hoặc quyền "Sửa việc của người khác" của
// space) — y như trên Calendar.

const LINK_BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-[12px] font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 active:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

interface MyTaskDrawerProps {
  entry: MyWorkEntry | null;
  today: Ymd;
  onClose: () => void;
  /** Đã đổi trạng thái / checklist → tải lại danh sách. */
  onChanged: (entry: MyWorkEntry, change: TaskStatusChange) => void;
}

/** Thanh tiêu đề kiểu Jira: icon + mã + loại (tên đầy đủ nằm ở thân drawer; trình đọc màn hình vẫn nghe tên). */
function DrawerTitle({ entry }: { entry: MyWorkEntry }) {
  const kindLabel = entry.kind === "subtask" ? "Subtask" : (entry.type?.name ?? "Công việc");
  return (
    <span className="flex min-w-0 items-center gap-2">
      <CalendarItemIcon kind={entry.kind} type={entry.kind === "item" ? entry.type : null} size={15} />
      {entry.key && <span className="shrink-0 font-mono text-[12px] font-semibold text-slate-600">{entry.key}</span>}
      <span className="truncate text-[12px] font-medium text-slate-500">{kindLabel}</span>
      <span className="sr-only">: {entry.title}</span>
    </span>
  );
}

function calendarHref(entry: MyWorkEntry): string {
  const base = `/spaces/${entry.space.id}/calendar`;
  return entry.nextBlock ? `${base}?date=${blockDay(entry.nextBlock)}` : base;
}

function Fields({ entry, detail, today }: { entry: MyWorkEntry; detail: CalendarTaskDetail | null; today: Ymd }) {
  const parent = entry.kind === "subtask" ? entry.parent : entry.epic;
  return (
    <PanelSection title="Chi tiết">
      <FieldRow label="Space">
        <span className="text-[13px] text-slate-700">
          {entry.space.name} <span className="font-mono text-[11px] text-slate-500">{entry.space.key}</span>
        </span>
      </FieldRow>
      <FieldRow label={entry.kind === "subtask" ? "Việc cha" : "Epic"}>
        {parent ? (
          <Link
            href={`/spaces/${entry.space.id}/work-items/${parent.id}`}
            className="block truncate rounded text-[13px] text-slate-700 hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          >
            {parent.key && <span className="mr-1 font-mono text-[11px] text-slate-500">{parent.key}</span>}
            {parent.title}
          </Link>
        ) : (
          <span className="text-[13px] text-slate-500">—</span>
        )}
      </FieldRow>
      <FieldRow label="Sprint">
        <span className="text-[13px] text-slate-700">{entry.sprint?.name ?? <span className="text-slate-500">Backlog</span>}</span>
      </FieldRow>
      <FieldRow label="Hạn">
        {entry.deadline ? (
          <span className="text-[13px] text-slate-700" title={deadlineHint(entry, today)}>
            {formatDayMonth(entry.deadline)}{" "}
            <span className={entry.deadline < today ? "font-semibold text-red-600" : "text-slate-500"}>
              · {deadlineRelative(entry.deadline, today)}
            </span>
            {entry.deadlineFromParent && <span className="text-slate-500"> · theo việc cha</span>}
          </span>
        ) : (
          <span className="text-[13px] text-slate-500">Chưa có hạn</span>
        )}
      </FieldRow>
      <FieldRow label="Ưu tiên">
        <span className="inline-flex items-center gap-1.5 text-[13px] text-slate-700">
          <PriorityGlyph priority={entry.priority} />
          <span aria-hidden>{PRIORITY_LABEL[entry.priority]}</span>
        </span>
      </FieldRow>
      <FieldRow label="Giao cho">
        {detail?.assignee ? (
          <UserCardTrigger userId={detail.assignee.id} name={detail.assignee.name} className="rounded">
            <span className="text-[13px] text-slate-700 hover:underline">{detail.assignee.name}</span>
          </UserCardTrigger>
        ) : (
          <span className="text-[13px] text-slate-700">{detail ? "Chưa giao" : "—"}</span>
        )}
      </FieldRow>
    </PanelSection>
  );
}

function DetailSections({ detail, pendingId, onChange }: {
  detail: CalendarTaskDetail;
  pendingId: string | null;
  onChange: (change: TaskStatusChange) => void;
}) {
  const now = useNowMinute();
  const metrics = taskTimeMetrics({ estimateHours: detail.estimate, ...detail.time });
  const isSubtask = detail.ref.kind === "subtask";
  return (
    <>
      <PanelSection title="Tiến độ">
        <div className="px-1">
          <StatusControl
            status={detail.status}
            disabledReason={detail.readOnlyReason}
            pending={pendingId === detail.ref.id}
            busy={pendingId !== null}
            onChange={(status) => onChange({ task: detail.ref, status })}
          />
          {detail.readOnlyReason && <p className="mt-1.5 text-[12px] text-slate-500">{detail.readOnlyReason}</p>}
        </div>
      </PanelSection>
      <PanelSection title="Thời gian">
        <div className="px-1">
          <TimeStats metrics={metrics} subtaskTime={detail.subtaskTime} subtaskEstimate={detail.subtaskEstimate} />
        </div>
      </PanelSection>
      <PanelSection
        title={isSubtask ? `Checklist của ${detail.parent?.key ?? "việc cha"}` : "Checklist"}
        action={checklistAside(detail.checklist)}
      >
        <div className="px-1" data-drawer-section="checklist">
          <Checklist
            items={detail.checklist}
            currentId={isSubtask ? detail.ref.id : null}
            disabledReason={detail.readOnlyReason}
            pendingId={pendingId}
            onToggle={(item, done) => onChange({ task: { kind: "subtask", id: item.id }, status: done ? "DONE" : "TODO" })}
          />
        </div>
      </PanelSection>
      <PanelSection title="Nhật ký trên Calendar" action={detail.eventCount > 0 ? `${detail.eventCount} khối` : undefined}>
        <div className="px-1" data-drawer-section="events">
          <EventList events={detail.events} eventCount={detail.eventCount} now={now} defaultOpen />
        </div>
      </PanelSection>
    </>
  );
}

function DetailPlaceholder({ error, onRetry }: { error: string | null; onRetry: () => void }) {
  if (error) {
    return (
      <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[12px] text-red-700">
        <p>{error}</p>
        <button type="button" onClick={onRetry} className="mt-1.5 inline-flex items-center gap-1 rounded font-semibold hover:underline">
          <RotateCw size={12} aria-hidden /> Thử lại
        </button>
      </div>
    );
  }
  return (
    <div className="border-t border-slate-200/70 py-4" aria-busy="true">
      <p className="flex items-center gap-2 px-1 text-[13px] text-slate-500">
        <LoaderCircle size={14} aria-hidden className="animate-spin" /> Đang tải tiến độ, thời gian và nhật ký…
      </p>
      <div className="mt-3 space-y-2 px-1" aria-hidden>
        <div className="h-8 animate-pulse rounded-lg bg-slate-100" />
        <div className="h-16 animate-pulse rounded-lg bg-slate-100" />
        <div className="h-24 animate-pulse rounded-lg bg-slate-100" />
      </div>
    </div>
  );
}

function DrawerBody({ entry, today, onChanged }: Omit<MyTaskDrawerProps, "entry" | "onClose"> & { entry: MyWorkEntry }) {
  // Chi tiết việc dùng chung với Calendar cá nhân (không còn theo space — quyền theo space của chính việc).
  const { detail, error, retry, pendingId, changeStatus } = useTaskDetail(
    { kind: entry.kind, id: entry.id },
    (change) => onChanged(entry, change),
  );
  const isSubtask = entry.kind === "subtask";
  return (
    <div data-my-task-drawer className="px-5 pb-8 pt-4">
      {isSubtask && (
        <p className="mb-1 truncate text-[12px] text-slate-500">
          Subtask thuộc {entry.parent.key && <span className="font-mono text-[11px] text-slate-600">{entry.parent.key}</span>} {entry.parent.title}
        </p>
      )}
      <h2 className="break-words text-[17px] font-semibold leading-snug text-slate-900">{entry.title}</h2>
      <div className="mt-3 flex flex-wrap gap-2 pb-4">
        <Link href={`/spaces/${entry.space.id}/work-items/${entry.workItemId}`} className={LINK_BUTTON}>
          <ExternalLink size={13} aria-hidden />
          {isSubtask ? "Mở việc cha" : "Mở công việc"}
        </Link>
        <Link href={calendarHref(entry)} className={LINK_BUTTON}>
          <CalendarDays size={13} aria-hidden />
          Mở trong Calendar
        </Link>
      </div>
      <Fields entry={entry} detail={detail} today={today} />
      {detail ? (
        <DetailSections detail={detail} pendingId={pendingId} onChange={changeStatus} />
      ) : (
        <DetailPlaceholder error={error} onRetry={retry} />
      )}
    </div>
  );
}

export function MyTaskDrawer({ entry, today, onClose, onChanged }: MyTaskDrawerProps) {
  return (
    <SidePanel
      open={entry !== null}
      onClose={onClose}
      title={entry ? <DrawerTitle entry={entry} /> : null}
      width="w-full sm:w-[560px]"
    >
      {entry && <DrawerBody key={`${entry.kind}-${entry.id}`} entry={entry} today={today} onChanged={onChanged} />}
    </SidePanel>
  );
}
