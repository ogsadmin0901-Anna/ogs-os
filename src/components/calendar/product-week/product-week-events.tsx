"use client";

import { CalendarClock, Users } from "lucide-react";
import type { Ymd } from "@/lib/calendar-time";
import { formatHm } from "@/lib/calendar-task-metrics";
import { UserAvatar } from "@/components/ui/user-avatar";
import { compactRange, eventChipDescription, type EventLine } from "./product-week-model";
import { CHIP_BUTTON, PersonLabel, dayTint } from "./product-week-ui";
import { useTranslations } from "next-intl";

// Nhóm "Sự kiện" cuối bảng tuần của sản phẩm (owner 2026-10-28): sự kiện / cuộc họp gắn sản phẩm mà KHÔNG gắn việc (sự
// kiện gắn việc đã hiện ở dòng của việc đó). Mỗi dòng = 1 chủ lịch + 1 tên sự kiện (vd họp daily cả tuần): ai tổ chức, ai
// tham gia, giờ ở đúng ngày — bấm giờ mở popup sự kiện của Lịch.

/** Sự kiện: tím — tách khỏi màu trạng thái việc (xanh / lục / đỏ). */
const EVENT_CHIP = "border-violet-200 border-l-violet-500 bg-violet-50 text-violet-900";
const ATTENDEE_AVATAR = "h-5 w-5 rounded-full bg-gradient-to-br from-violet-500 to-fuchsia-600 text-[9px] font-bold text-white ring-2 ring-white";
const MAX_FACES = 4;

function Attendees({ line }: { line: EventLine }) {
  const t = useTranslations("components.calendar.productWeek.productWeekEvents");
  if (line.attendees.length === 0) return null;
  const shown = line.attendees.slice(0, MAX_FACES);
  const more = line.attendees.length - shown.length;
  const names = line.attendees.map((p) => p.name).join(", ");
  return (
    <span className="inline-flex items-center gap-1" title={t("thamGia", { names })}>
      <Users size={11} aria-hidden className="text-slate-400" />
      <span aria-hidden className="flex -space-x-1.5">
        {shown.map((person) => (
          <UserAvatar key={person.id} name={person.name} avatarUrl={person.avatarUrl} className={ATTENDEE_AVATAR} />
        ))}
      </span>
      {more > 0 && <span aria-hidden className="text-[11px] font-medium text-slate-500">+{more}</span>}
      <span className="sr-only">{t("thamGia", { names })}</span>
    </span>
  );
}

function EventCell({ line, day, today, onOpenBlock }: { line: EventLine; day: EventLine["cells"][number]; today: Ymd; onOpenBlock: (id: string) => void }) {
  const tProductWeekModel = useTranslations("components.calendar.productWeek.productWeekModel");
  const t = useTranslations("components.calendar.productWeek.productWeekEvents");
  return (
    <td className={`border-b border-l border-slate-100 p-1 align-top ${dayTint(day.day, today)}`}>
      {day.blocks.length === 0 ? (
        <span className="sr-only">{t("trong")}</span>
      ) : (
        <div className="space-y-1">
          {day.blocks.map((block) => {
            const description = eventChipDescription(tProductWeekModel, block, line.owner);
            return (
              <button
                type="button"
                key={block.id}
                title={description}
                aria-haspopup="dialog"
                onClick={() => onOpenBlock(block.id)}
                data-product-block={block.id}
                data-product-event={block.id}
                className={`${CHIP_BUTTON} ${EVENT_CHIP}`}
              >
                <span className="sr-only">{description}</span>
                <span aria-hidden>{compactRange(block.startMin, block.endMin)}</span>
              </button>
            );
          })}
        </div>
      )}
    </td>
  );
}

interface EventRowsProps {
  lines: readonly EventLine[];
  colSpan: number;
  today: Ymd;
  onOpenBlock: (blockId: string) => void;
}

export function EventRows({ lines, colSpan, today, onOpenBlock }: EventRowsProps) {
  const t = useTranslations("components.calendar.productWeek.productWeekEvents");
  const minutes = lines.reduce((sum, line) => sum + line.minutes, 0);
  return (
    <tbody data-product-events>
      <tr>
        <th scope="rowgroup" colSpan={colSpan} className="border-b border-slate-200 bg-violet-50/60 px-2 py-1.5 text-left font-normal">
          <span className="sticky left-2 inline-flex items-center gap-2 text-[12px]">
            <CalendarClock size={14} aria-hidden className="text-violet-600" />
            <span className="font-semibold text-slate-800">{t("suKien")}</span>
            <span className="text-[11px] text-slate-500">
              {t("khongGanViec")} <span className="font-semibold tabular-nums text-slate-700">{formatHm(minutes)}</span>
            </span>
          </span>
        </th>
      </tr>
      {lines.map((line) => (
        <tr key={line.key} data-product-event-line={line.key} className="hover:bg-slate-50/50">
          <th scope="row" className="sticky left-0 z-10 border-b border-r border-slate-200 bg-white p-2 text-left align-top font-normal">
            <p className="flex min-w-0 items-center gap-1.5">
              <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-violet-500" />
              <span className="min-w-0 truncate text-[12px] font-medium text-slate-800" title={line.title}>
                {line.title}
              </span>
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              <PersonLabel person={line.owner} />
              <Attendees line={line} />
              <span className="text-[11px] tabular-nums text-slate-500">· {formatHm(line.minutes)}</span>
            </div>
          </th>
          {line.cells.map((cell) => (
            <EventCell key={cell.day} line={line} day={cell} today={today} onOpenBlock={onOpenBlock} />
          ))}
        </tr>
      ))}
    </tbody>
  );
}
