"use client";

import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { CalendarClock, Layers, Zap } from "lucide-react";
import { WORK_ITEM_STATUS_BADGE } from "@/lib/constants";
import { formatHm } from "@/lib/calendar-task-metrics";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry, MyWorkSubtaskEntry } from "@/lib/my-work-types";
import { CalendarItemIcon } from "@/components/spaces/calendar/calendar-type-icon";
import { ChecklistPill } from "@/components/spaces/calendar/task-metrics-line";
import { PriorityGlyph } from "@/components/spaces/intake/work-item-intake-row-parts";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { WorkStageChip } from "@/components/spaces/work-stage-chip";
import { deadlineBucket } from "./my-work-groups";
import { ROW_GRID, STATUS_LABEL, deadlineHint, deadlineText, nextBlockText, timeSummary, timeTone, type TimeTone } from "./my-work-format";

// 1 dòng của "Việc của tôi": icon loại · mã · tên (+ ngữ cảnh: Subtask thuộc việc cha, space, epic, sprint) · thời gian
// (Ước lượng · Đã làm · Còn + thanh mảnh) · checklist + khối kế tiếp trên Calendar · trạng thái · ưu tiên · hạn.
// Bố cục: < md xếp chồng · md: hàng 1 tên | trạng thái · ưu tiên · hạn, hàng 2 thời gian + lịch · xl: lưới cột thẳng
// hàng giữa các dòng (kể cả dòng subtask thụt vào — các cột cố định canh phải). Bấm dòng / nút tên → drawer.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

const BAR_TONE: Record<TimeTone, string> = { normal: "bg-blue-500", near: "bg-amber-500", over: "bg-red-500" };

export interface MyTaskRowContext {
  today: Ymd;
  /** Mốc "bây giờ" (ms) — khối đang diễn ra. */
  now: number;
  meId: string;
  /** Hiện tên space trong ngữ cảnh (nhóm theo hạn — nhiều space lẫn nhau). */
  showSpace: boolean;
  onOpen: (entry: MyWorkEntry) => void;
}

const Dot = () => <span aria-hidden className="text-slate-300">·</span>;

function ContextLine({ entry, nested, showSpace }: { entry: MyWorkEntry; nested: boolean; showSpace: boolean }) {
  const parts: ReactNode[] = [];
  if (entry.kind === "subtask") {
    parts.push(
      <span key="sub" className="inline-flex min-w-0 max-w-full items-center gap-1">
        <span className="shrink-0 rounded bg-blue-50 px-1 text-[10px] font-semibold leading-4 text-blue-700 ring-1 ring-inset ring-blue-100">
          Subtask
        </span>
        {!nested && (
          <span data-my-task-parent className="min-w-0 truncate">
            thuộc {entry.parent.key && <span className="font-mono text-[11px] text-slate-600">{entry.parent.key}</span>}{" "}
            {entry.parent.title}
          </span>
        )}
      </span>,
    );
  }
  if (showSpace) parts.push(<span key="space" className="max-w-full truncate md:shrink-0">{entry.space.name}</span>);
  if (entry.kind === "item" && entry.epic) {
    parts.push(
      <span key="epic" className="inline-flex min-w-0 max-w-full items-center gap-1" title={`Epic: ${entry.epic.title}`}>
        <Zap size={11} aria-hidden className="shrink-0 text-violet-500" />
        <span className="truncate">{entry.epic.title}</span>
      </span>,
    );
  }
  // Sprint của subtask = sprint của việc cha → chỉ nhắc ở dòng work item (dòng subtask nhường chỗ cho "thuộc …").
  if (entry.kind === "item" && entry.sprint) {
    parts.push(
      <span key="sprint" className="inline-flex shrink-0 items-center gap-1" title={`Sprint: ${entry.sprint.name}`}>
        <Layers size={11} aria-hidden className="text-slate-400" />
        {entry.sprint.name}
      </span>,
    );
  }
  if (parts.length === 0) return null;
  return (
    <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-slate-500 md:flex-nowrap md:overflow-hidden md:whitespace-nowrap">
      {parts.flatMap((part, i) => (i === 0 ? [part] : [<Dot key={`dot-${i}`} />, part]))}
    </p>
  );
}

/** Thanh mảnh đã làm (đậm) + sắp tới (nhạt) so với ước lượng; ≥ 85% hổ phách, vượt đỏ. */
function TimeBar({ entry, tone }: { entry: MyWorkEntry; tone: TimeTone }) {
  if (entry.estimate === null) return null;
  const estimate = entry.estimate * 60;
  const spent = Math.min(1, entry.spentMinutes / estimate);
  const upcoming = Math.max(0, Math.min(1 - spent, entry.upcomingMinutes / estimate));
  return (
    <span
      role="img"
      aria-label={`Đã làm ${Math.round((entry.spentMinutes / estimate) * 100)}% ước lượng`}
      data-tone={tone}
      className="mt-1.5 flex h-1 w-full max-w-[248px] overflow-hidden rounded-full bg-slate-100"
    >
      <span className={BAR_TONE[tone]} style={{ width: `${spent * 100}%` }} />
      <span className="bg-blue-200" style={{ width: `${upcoming * 100}%` }} />
    </span>
  );
}

function TimeCell({ entry }: { entry: MyWorkEntry }) {
  const tone = timeTone(entry);
  return (
    <div className="min-w-0 md:w-[248px] md:shrink-0 xl:col-start-3 xl:row-start-1 xl:w-auto">
      <p data-my-task-time title={timeSummary(entry)} className="truncate text-[12px] tabular-nums text-slate-600">
        {entry.estimate === null ? "Chưa ước lượng" : `Ước lượng ${formatHm(entry.estimate * 60)}`}
        {" · "}Đã làm {formatHm(entry.spentMinutes)}
        {entry.overrunMinutes > 0 ? (
          <>
            {" · "}
            <span className="font-semibold text-red-600">Vượt {formatHm(entry.overrunMinutes)}</span>
          </>
        ) : entry.remainingMinutes !== null ? (
          <>
            {" · "}
            <span className={`font-medium ${tone === "near" ? "text-amber-700" : "text-slate-800"}`}>Còn {formatHm(entry.remainingMinutes)}</span>
          </>
        ) : null}
      </p>
      <TimeBar entry={entry} tone={tone} />
    </div>
  );
}

function PlanCell({ entry, context }: { entry: MyWorkEntry; context: MyTaskRowContext }) {
  const block = entry.nextBlock;
  // Khối trên lịch người khác → tên người đó bấm được (mở thẻ hồ sơ).
  const otherUser = block && block.user.id !== context.meId ? block.user : null;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12px] xl:col-start-4 xl:row-start-1">
      {entry.kind === "item" && <ChecklistPill count={entry.checklist} />}
      {block ? (
        <span
          data-my-task-next
          className="inline-flex min-w-0 items-center gap-1 text-slate-600"
          title={`Khối kế tiếp trên Calendar${otherUser ? ` · ${otherUser.name}` : ""}`}
        >
          <CalendarClock size={12} aria-hidden className="shrink-0 text-blue-500" />
          <span className="truncate">
            Lịch: {nextBlockText(block, context.today, context.now)}
            {otherUser && (
              <>
                {" · "}
                <UserCardTrigger userId={otherUser.id} name={otherUser.name} className="inline rounded">
                  <span className="hover:underline">{otherUser.name}</span>
                </UserCardTrigger>
              </>
            )}
          </span>
        </span>
      ) : (
        <span className="text-slate-500">Chưa xếp lịch</span>
      )}
    </div>
  );
}

function DeadlineMark({ entry, today }: { entry: MyWorkEntry; today: Ymd }) {
  if (!entry.deadline) {
    return (
      <span className="text-[12px] text-slate-400">
        <span aria-hidden>—</span>
        <span className="sr-only">Chưa có hạn</span>
      </span>
    );
  }
  const bucket = deadlineBucket(entry.deadline, today);
  const tone = bucket === "overdue" ? "font-semibold text-red-600" : bucket === "today" ? "font-semibold text-amber-700" : "text-slate-600";
  return (
    <span
      data-my-task-deadline
      data-overdue={bucket === "overdue" ? "true" : undefined}
      title={deadlineHint(entry, today)}
      className={`whitespace-nowrap text-[12px] tabular-nums ${tone} ${entry.deadlineFromParent ? "underline decoration-dotted underline-offset-2" : ""}`}
    >
      {bucket === "overdue" && <span className="sr-only">Quá hạn </span>}
      {deadlineText(entry.deadline, today)}
    </span>
  );
}

function StatusPill({ entry }: { entry: MyWorkEntry }) {
  return (
    <span
      data-my-task-status
      className={`inline-flex w-fit items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${WORK_ITEM_STATUS_BADGE[entry.status] ?? ""}`}
    >
      {STATUS_LABEL[entry.status]}
    </span>
  );
}

interface RowProps {
  entry: MyWorkEntry;
  context: MyTaskRowContext;
  /** Dòng subtask thụt dưới việc cha (không nhắc lại "thuộc …"). */
  nested?: boolean;
  /** Dòng việc cha có subtask lồng bên dưới. */
  childrenRows?: readonly MyWorkSubtaskEntry[];
}

function RowBody({ entry, context, nested = false }: Omit<RowProps, "childrenRows">) {
  // Bấm vào dòng (chuột) = mở drawer; nút / link bên trong tự xử lý.
  const openFromRow = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!(e.target as Element).closest("button, a")) context.onOpen(entry);
  };
  const label = entry.key ? `${entry.key} ${entry.title}` : entry.title;
  return (
    <div
      onClick={openFromRow}
      data-my-task={entry.kind}
      data-task-id={entry.id}
      className={`${ROW_GRID} group cursor-pointer px-3 py-2.5 transition-colors hover:bg-slate-50/80 sm:px-4`}
    >
      <span className="mt-0.5 flex h-4 items-center xl:col-start-1 xl:row-start-1 xl:mt-0">
        <CalendarItemIcon kind={entry.kind} type={entry.kind === "item" ? entry.type : null} size={15} />
      </span>
      <div className="min-w-0 md:col-start-2 md:row-start-1">
        <button
          type="button"
          onClick={() => context.onOpen(entry)}
          aria-haspopup="dialog"
          aria-label={label}
          className={`flex max-w-full items-baseline gap-1.5 rounded text-left ${FOCUS_RING}`}
        >
          {entry.key && <span className="shrink-0 font-mono text-[11px] font-medium text-slate-500">{entry.key}</span>}
          <span className="line-clamp-2 break-words text-[13px] font-medium leading-snug text-slate-800 group-hover:text-blue-700">
            {entry.title}
          </span>
        </button>
        <ContextLine entry={entry} nested={nested} showSpace={context.showSpace && !nested} />
      </div>
      {/* Trạng thái · ưu tiên · hạn — < md: 1 hàng dưới tên · md: cột phải hàng 1 · xl: mỗi mục 1 cột (display: contents). */}
      <div className="col-start-2 mt-1.5 flex items-center gap-2.5 md:col-start-3 md:row-start-1 md:mt-0 md:self-start md:justify-end xl:contents">
        <span className="flex flex-wrap items-center gap-1 xl:col-start-5 xl:row-start-1">
          <StatusPill entry={entry} />
          <WorkStageChip stage={entry.workStage} />
        </span>
        <span className="flex xl:col-start-6 xl:row-start-1">
          <PriorityGlyph priority={entry.priority} />
        </span>
        <span className="ml-auto md:ml-0 md:w-16 md:text-right xl:col-start-7 xl:row-start-1">
          <DeadlineMark entry={entry} today={context.today} />
        </span>
      </div>
      {/* Thời gian + lịch — < md: xếp chồng · md: 1 hàng dưới tên · xl: 2 cột riêng. */}
      <div className="col-start-2 mt-1.5 flex min-w-0 flex-col gap-1 md:col-end-4 md:flex-row md:items-center md:gap-6 xl:contents">
        <TimeCell entry={entry} />
        <PlanCell entry={entry} context={context} />
      </div>
    </div>
  );
}

export function MyTaskRow({ entry, context, childrenRows = [] }: RowProps) {
  return (
    <li>
      <RowBody entry={entry} context={context} />
      {childrenRows.length > 0 && (
        <ul
          aria-label={`Subtask của tôi trong ${entry.key ?? entry.title}`}
          className="mb-1.5 ml-[26px] border-l-2 border-blue-100 sm:ml-[30px]"
        >
          {childrenRows.map((child) => (
            <li key={child.id}>
              <RowBody entry={child} context={context} nested />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
