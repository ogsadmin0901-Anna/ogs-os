"use client";

import type { Ref } from "react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { clockLabel, elapsedLabel } from "@/lib/agent/live-model";
import type { PipelineCard, PipelineColumnView } from "@/lib/agent/live-types";
import { cn } from "@/lib/utils";
import { FOCUS } from "./live-ui";

// Phần 2: luồng việc — các cột theo dây chuyền kiểu board của app (cuộn ngang trong khung board). "Cần người" (đỏ) đứng đầu, chỉ hiện
// khi có việc. Ở 1 bước quá 2 giờ → viền trái cam + "Có thể kẹt".

export const NEEDS_HUMAN_COLUMN_ID = "live-col-needs-human";

interface PipelineProps {
  columns: PipelineColumnView[];
  now: Date;
  /** Đang nháy cột Cần người (bấm ô "việc cần người giúp"). */
  flashHuman: boolean;
  /** Ref tới cột Cần người (cuộn tới + focus). */
  humanRef: Ref<HTMLDivElement>;
}

export function LivePipeline({ columns, now, flashHuman, humanRef }: PipelineProps) {
  const shown = columns.filter((c) => c.key !== "needs-human" || c.cards.length > 0);
  const total = columns.reduce((n, c) => n + (c.key === "done" ? 0 : c.cards.length), 0);
  return (
    <section aria-labelledby="live-flow-title" className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="live-flow-title" className="text-[15px] font-semibold text-slate-900">
          Luồng việc
        </h2>
        <p className="text-[12px] text-slate-500">{total} việc đang trong dây chuyền · ở một bước quá 2 giờ có viền cam</p>
      </div>
      <div className="-mx-1 overflow-x-auto px-1 pb-2">
        <div className="flex items-start gap-3" role="list">
          {shown.map((col) => (
            <Column key={col.key} column={col} now={now} ref={col.key === "needs-human" ? humanRef : undefined} flash={col.key === "needs-human" && flashHuman} />
          ))}
        </div>
      </div>
    </section>
  );
}

interface ColumnProps {
  column: PipelineColumnView;
  now: Date;
  flash: boolean;
  ref?: Ref<HTMLDivElement>;
}

function Column({ column, now, flash, ref }: ColumnProps) {
  const human = column.key === "needs-human";
  const done = column.key === "done";
  const titleId = `live-col-title-${column.key}`;
  return (
    <div
      ref={ref}
      id={human ? NEEDS_HUMAN_COLUMN_ID : undefined}
      tabIndex={human ? -1 : undefined}
      role="listitem"
      aria-labelledby={titleId}
      className={cn(
        "flex w-[264px] shrink-0 flex-col rounded-xl border outline-none transition-shadow duration-300",
        human ? "border-red-200 bg-red-50/60" : "border-slate-200 bg-[#f4f6f8]",
        flash && "ring-2 ring-red-400 ring-offset-2",
      )}
    >
      <div className={cn("flex items-center gap-2 border-b px-3 py-2.5", human ? "border-red-200" : "border-slate-200/70")}>
        <h3 id={titleId} className={cn("text-[13px] font-semibold", human ? "text-red-700" : "text-slate-700")}>
          {column.title}
        </h3>
        <span
          className={cn(
            "ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold tabular-nums",
            human ? "bg-red-600 text-white" : column.cards.length > 0 ? "bg-slate-200 text-slate-700" : "bg-slate-100 text-slate-400",
          )}
        >
          {column.cards.length}
        </span>
      </div>
      <div className="max-h-[560px] space-y-1.5 overflow-y-auto p-2">
        {column.cards.length === 0 ? (
          <p className="flex h-14 items-center justify-center rounded-lg border border-dashed border-slate-200 text-[12px] text-slate-400">
            {done ? "Chưa có việc xong hôm nay" : "Không có việc"}
          </p>
        ) : (
          column.cards.map((card) => <Card key={card.key} card={card} human={human} done={done} now={now} />)
        )}
      </div>
    </div>
  );
}

function Card({ card, human, done, now }: { card: PipelineCard; human: boolean; done: boolean; now: Date }) {
  const body = (
    <>
      <div className="flex items-center gap-1.5">
        <span className="text-[12px] font-semibold text-slate-500">{card.code}</span>
        {card.isSubtask && <span className="rounded border border-slate-200 px-1 text-[11px] font-medium text-slate-500">Việc con</span>}
        {card.stuck && <span className="ml-auto rounded border border-orange-200 bg-orange-50 px-1.5 text-[11px] font-semibold text-orange-700">Có thể kẹt</span>}
      </div>
      <p className="mt-1 line-clamp-2 text-[13px] font-medium leading-snug text-slate-900">{card.title}</p>
      <p className="mt-0.5 truncate text-[12px] text-slate-500">{card.plain}</p>
      <div className="mt-2 space-y-1 text-[12px] text-slate-600">
        {card.assignee && (
          <span className="flex min-w-0 items-center gap-1.5">
            <UserAvatar name={card.assignee.name} avatarUrl={card.assignee.avatarUrl} className="size-5 shrink-0 rounded-full bg-slate-200 text-[9px] font-semibold text-slate-600" />
            <span className="truncate font-medium text-slate-700">{card.assignee.name}</span>
          </span>
        )}
        {card.manager && <span className="block truncate">Phụ trách: {card.manager}</span>}
        <span className={cn("block tabular-nums", card.stuck ? "font-semibold text-orange-700" : "text-slate-500")}>
          {done ? `Xong lúc ${clockLabel(card.since, now)}` : `Ở bước này ${elapsedLabel(card.since, now)}`}
        </span>
      </div>
    </>
  );
  const cls = cn(
    "block rounded-lg border border-slate-200 bg-white px-3 py-2.5 shadow-[0_1px_2px_0_rgba(0,0,0,0.04)] transition-shadow hover:shadow-[0_3px_8px_-2px_rgba(0,0,0,0.1)]",
    FOCUS,
    card.stuck && "border-l-[3px] border-l-orange-400",
    human && "border-l-[3px] border-l-red-500",
  );
  return card.href ? (
    <a href={card.href} className={cls}>
      {body}
    </a>
  ) : (
    <div className={cls}>{body}</div>
  );
}
