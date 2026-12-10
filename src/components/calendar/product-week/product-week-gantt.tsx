"use client";

import { AlertTriangle, Check, Flag, Plus } from "lucide-react";
import { formatDayMonth, type Ymd } from "@/lib/calendar-time";
import { formatHm } from "@/lib/calendar-task-metrics";
import type { ProductWeekTask } from "@/lib/product-week/types";
import { CalendarItemIcon } from "@/components/spaces/calendar/calendar-type-icon";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";
import {
  TONE_LABEL,
  blockChipDescription,
  compactRange,
  dayHeading,
  isWeekend,
  taskItemId,
  taskTone,
  type GanttCell,
  type GanttGroup,
  type GanttLine,
  type TaskTone,
} from "./product-week-model";
import { CHIP_BUTTON, FOCUS, PersonLabel, ProgressBar, StatusLozenge, dayTint } from "./product-week-ui";
import { EventRows } from "./product-week-events";
import type { EventLine } from "./product-week-model";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// 1 bảng duy nhất cho tuần của sản phẩm (owner 2026-10-27: không cần timeline + danh sách riêng): nhóm theo người làm →
// mỗi việc 1 dòng (subtask lồng dưới việc cha): tên · % · trạng thái · hạn, rồi 7 ô ngày = lịch đã xếp cho ĐÚNG việc đó
// ("09:00–10:30", màu theo trạng thái) + cờ ⚑ ở ngày hạn chót. Cột việc dính trái; bảng cuộn ngang trong khung.


const CHIP_TONE: Record<TaskTone, string> = {
  done: "border-emerald-200 border-l-emerald-500 bg-emerald-50 text-emerald-900",
  overdue: "border-rose-200 border-l-rose-500 bg-rose-50 text-rose-900",
  active: "border-blue-200 border-l-blue-600 bg-blue-50 text-blue-900",
};

const FLAG_TONE: Record<TaskTone, string> = {
  done: "border-emerald-200 bg-white text-emerald-700",
  overdue: "border-rose-300 bg-rose-50 text-rose-700",
  active: "border-amber-200 bg-amber-50 text-amber-800",
};

/** Bấm chip giờ → popup sự kiện của Lịch (cùng popup với /calendar). */
export type OpenBlock = (blockId: string) => void;
/** Bấm tên việc → side panel chi tiết work item (không rời trang). */
export type OpenItem = (itemId: string) => void;

/** Bấm chỗ trống trong ô ngày → form tạo khối cho việc đó (QMSDEV-46). */
export type CreateBlock = (task: ProductWeekTask, day: Ymd) => void;

function CreateButton({ cell, line, onCreate, fill }: { cell: GanttCell; line: GanttLine; onCreate: CreateBlock; fill: boolean }) {
  const locale = useAppLocale();
  const t = useTranslations("components.calendar.productWeek.productWeekGantt");
  const label = t("taoKhoiThoiGianCho", { title: line.task.title, value: formatDayMonth(cell.day, locale) });
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-product-create={`${line.task.kind}:${line.task.id}:${cell.day}`}
      onClick={() => onCreate(line.task, cell.day)}
      className={`group/create flex w-full items-center justify-center rounded text-slate-400 hover:bg-blue-50/70 hover:text-blue-700 ${FOCUS} ${fill ? "min-h-[2.5rem]" : "mt-1 h-4"}`}
    >
      <Plus size={12} aria-hidden className="opacity-0 group-hover/create:opacity-100 group-focus-visible/create:opacity-100" />
    </button>
  );
}

function DayCellView({
  cell,
  line,
  today,
  onOpenBlock,
  onCreate,
}: {
  cell: GanttCell;
  line: GanttLine;
  today: Ymd;
  onOpenBlock: OpenBlock;
  onCreate?: CreateBlock;
}) {
  const locale = useAppLocale();
  const tProductWeekModel = useTranslations("components.calendar.productWeek.productWeekModel");
  const t = useTranslations("components.calendar.productWeek.productWeekGantt");
  const tone = taskTone(line.task);
  const empty = cell.blocks.length === 0 && !cell.deadline;
  return (
    <td className={`border-b border-l border-slate-100 p-1 align-top ${dayTint(cell.day, today)}`}>
      {empty ? (
        onCreate ? <CreateButton cell={cell} line={line} onCreate={onCreate} fill /> : <span className="sr-only">{t("trong")}</span>
      ) : (
        <div className="space-y-1">
          {cell.deadline && (
            <span
              title={t("hanChot", { value: formatDayMonth(cell.day, locale) })}
              data-product-deadline={line.task.id}
              className={`inline-flex items-center gap-1 rounded border px-1 text-[11px] font-medium leading-[18px] ${FLAG_TONE[tone]}`}
            >
              <Flag size={10} aria-hidden />
              {t("han")}
            </span>
          )}
          {cell.blocks.map((chip) => {
            const description = `${blockChipDescription(tProductWeekModel, chip)}${chip.helper ? t("lam", { name: chip.helper.name }) : ""}`;
            return (
              <button
                type="button"
                key={chip.block.id}
                title={description}
                aria-haspopup="dialog"
                onClick={() => onOpenBlock(chip.block.id)}
                data-product-block={chip.block.id}
                className={`${CHIP_BUTTON} ${CHIP_TONE[tone]}`}
              >
                <span className="sr-only">{description}</span>
                <span aria-hidden>
                  {compactRange(chip.block.startMin, chip.block.endMin)}
                  {chip.helper && <span className="ml-1 font-normal opacity-80">· {chip.helper.name.split(" ").slice(-1)[0]}</span>}
                </span>
              </button>
            );
          })}
          {onCreate && <CreateButton cell={cell} line={line} onCreate={onCreate} fill={false} />}
        </div>
      )}
    </td>
  );
}

function TaskCell({ task, depth, onOpenItem, showProduct }: { task: ProductWeekTask; depth: 0 | 1; onOpenItem: OpenItem; showProduct: boolean }) {
  const locale = useAppLocale();
  const t = useTranslations("components.calendar.productWeek.productWeekGantt");
  const itemId = taskItemId(task);
  const tone = taskTone(task);
  const label = `${task.key ? `${task.key} ` : ""}${task.title}`;
  return (
    <th scope="row" className={`sticky left-0 z-10 border-b border-r border-slate-200 bg-white p-2 text-left align-top font-normal ${depth ? "pl-6" : ""}`}>
      <div className="flex min-w-0 items-start gap-1.5">
        {depth === 1 && <span aria-hidden className="mt-1 h-3 w-2 shrink-0 rounded-bl border-b border-l border-slate-300" />}
        <span className="mt-0.5 shrink-0">
          <CalendarItemIcon kind={task.kind} type={task.type} size={13} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="flex min-w-0 items-baseline gap-1.5">
            {itemId ? (
              <button
                type="button"
                onClick={() => onOpenItem(itemId)}
                aria-haspopup="dialog"
                className={`min-w-0 truncate text-left text-[12px] font-medium text-slate-800 hover:text-blue-700 hover:underline ${FOCUS}`}
                title={label}
              >
                {task.title}
              </button>
            ) : (
              <span className="min-w-0 truncate text-[12px] font-medium text-slate-800" title={label}>
                {task.title}
              </span>
            )}
            {task.kind === "item" && <RiskFlagBadge item={task} typeName={task.type?.name} className="h-4 w-4 self-center" />}
          </p>
          <div className="mt-1 flex items-center gap-1.5">
            <ProgressBar value={task.progress} label={t("tienDo", { label })} tone={tone} className="h-1.5 flex-1" />
            <span className="w-8 text-right text-[11px] font-semibold tabular-nums text-slate-700">{task.progress}%</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px]">
            <StatusLozenge task={task} />
            {/* "Tất cả sản phẩm": việc thuộc sản phẩm nào (subtask lồng dưới việc cha thì cha đã ghi). */}
            {showProduct && depth === 0 && task.product && (
              <span className="max-w-[9rem] truncate rounded bg-violet-50 px-1.5 font-medium text-violet-700" title={task.product.name} data-task-product>
                {task.product.name}
              </span>
            )}
            {task.deadline && (
              <span className={`inline-flex items-center gap-0.5 tabular-nums ${tone === "overdue" ? "font-semibold text-rose-700" : "text-slate-500"}`}>
                {tone === "overdue" ? <AlertTriangle size={11} aria-hidden /> : <Flag size={10} aria-hidden />}
                {formatDayMonth(task.deadline, locale)}
                {tone === "overdue" && <span className="sr-only"> {t("quaHan")}</span>}
              </span>
            )}
            {task.weekMinutes > 0 && <span className="text-slate-500">{t("lich", { value: formatHm(task.weekMinutes) })}</span>}
          </div>
        </div>
      </div>
    </th>
  );
}

function GroupHeader({ group, colSpan }: { group: GanttGroup; colSpan: number }) {
  const t = useTranslations("components.calendar.productWeek.productWeekGantt");
  const name = group.person?.name ?? t("chuaGiao");
  return (
    <tr data-product-person={group.key}>
      <th scope="rowgroup" colSpan={colSpan} className="border-b border-slate-200 bg-slate-50/80 px-2 py-1.5 text-left font-normal">
        <div className="sticky left-2 inline-flex max-w-[calc(100vw-4rem)] flex-wrap items-center gap-x-3 gap-y-1">
          <PersonLabel person={group.person} />
          <span className="text-[11px] text-slate-500">
            <span className="font-semibold tabular-nums text-slate-700">{group.taskCount}</span> {t("viec")}
            {group.avgProgress !== null && (
              <>
                {" · TB "}
                <span className="font-semibold tabular-nums text-slate-700">{group.avgProgress}%</span>
              </>
            )}
            {group.scheduledMinutes > 0 && <> {t("lich", { value: formatHm(group.scheduledMinutes) })}</>}
          </span>
          {group.avgProgress !== null && (
            <ProgressBar value={group.avgProgress} label={t("tienDoTrungBinhCua", { name })} tone={group.avgProgress >= 100 ? "done" : "active"} className="h-1 w-24" />
          )}
        </div>
      </th>
    </tr>
  );
}

function Legend({ hasEvents, canCreate }: { hasEvents: boolean; canCreate: boolean }) {
  const tProductWeekModel = useTranslations("components.calendar.productWeek.productWeekModel");
  const t = useTranslations("components.calendar.productWeek.productWeekGantt");
  const items: { tone: TaskTone; swatch: string }[] = [
    { tone: "active", swatch: "bg-blue-600" },
    { tone: "done", swatch: "bg-emerald-500" },
    { tone: "overdue", swatch: "bg-rose-500" },
  ];
  return (
    <ul aria-label={t("chuThich")} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
      {items.map(({ tone, swatch }) => (
        <li key={tone} className="inline-flex items-center gap-1">
          <span aria-hidden className={`h-2.5 w-2.5 rounded-sm ${swatch}`} />
          {TONE_LABEL(tProductWeekModel)[tone]}
        </li>
      ))}
      {hasEvents && (
        <li className="inline-flex items-center gap-1">
          <span aria-hidden className="h-2.5 w-2.5 rounded-sm bg-violet-500" />
          {t("suKien")}
        </li>
      )}
      <li className="inline-flex items-center gap-1">
        <Check size={11} aria-hidden /> {t("oNgayGioDaXep")}
      </li>
      {canCreate && (
        <li className="inline-flex items-center gap-1">
          <Plus size={11} aria-hidden /> {t("bamChoTrongTrongO")}
        </li>
      )}
      <li className="inline-flex items-center gap-1">
        <Flag size={11} aria-hidden /> {t("hanChot2")}
      </li>
    </ul>
  );
}

interface ProductWeekGanttProps {
  groups: readonly GanttGroup[];
  /** Sự kiện của sản phẩm (không gắn việc) — nhóm "Sự kiện" cuối bảng. */
  events: readonly EventLine[];
  days: readonly Ymd[];
  today: Ymd;
  productName: string;
  onOpenBlock: OpenBlock;
  onOpenItem: OpenItem;
  /** Bấm chỗ trống trong ô ngày của dòng việc → tạo khối. Không truyền = không có nút "+". */
  onCreate?: CreateBlock;
  /** Đang lọc 1 người → câu trống nói rõ. */
  filteredName?: string | null;
  /** Xem "Tất cả sản phẩm" → mỗi việc ghi tên sản phẩm. */
  showProduct?: boolean;
}

export function ProductWeekGantt({ groups, events, days, today, productName, onOpenBlock, onOpenItem, onCreate, filteredName = null, showProduct = false }: ProductWeekGanttProps) {
  const locale = useAppLocale();
  const t = useTranslations("components.calendar.productWeek.productWeekGantt");
  const taskCount = groups.reduce((sum, g) => sum + g.lines.length, 0);
  const eventCount = events.reduce((sum, line) => sum + line.cells.reduce((n, c) => n + c.blocks.length, 0), 0);
  const empty = groups.length === 0 && events.length === 0;
  return (
    <section aria-labelledby="product-week-gantt-heading" className="min-w-0 rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-slate-200 px-3 py-2">
        <h3 id="product-week-gantt-heading" className="text-[13px] font-semibold text-slate-800">
          {t("viecTrongTuan")} <span className="font-normal tabular-nums text-slate-500">({taskCount})</span>
          {eventCount > 0 && (
            <span className="font-normal text-slate-500">
              {" "}· <span className="tabular-nums">{eventCount}</span> {t("suKien2")}
            </span>
          )}
        </h3>
        <Legend hasEvents={events.length > 0} canCreate={!!onCreate} />
      </div>
      {empty ? (
        <p className="px-3 py-6 text-center text-[13px] text-slate-500">
          {filteredName ? t("khongCoViecHaySu", { filteredName }) : t("chuaCoViecNaoCua")}
        </p>
      ) : (
        <div className="relative overflow-x-auto overscroll-x-contain rounded-b-lg">
          <table className="w-full min-w-[1040px] table-fixed border-separate border-spacing-0 text-[12px]">
            <caption className="sr-only">
              {t("viecVaSuKienCua", { productName })}
            </caption>
            <colgroup>
              <col className="w-[300px]" />
              {days.map((d) => (
                <col key={d} />
              ))}
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className="sticky left-0 z-20 border-b border-r border-slate-200 bg-white px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {t("viecTienDo")}
                </th>
                {days.map((d) => {
                  const h = dayHeading(d, locale);
                  const isToday = d === today;
                  return (
                    <th
                      key={d}
                      scope="col"
                      aria-current={isToday ? "date" : undefined}
                      className={`border-b border-l border-slate-200 px-2 py-1.5 text-left font-normal ${isToday ? "bg-blue-50 text-blue-700" : isWeekend(d) ? "bg-slate-50 text-slate-500" : "bg-white text-slate-600"}`}
                    >
                      <span className="text-[11px] font-semibold uppercase">{h.weekday}</span>{" "}
                      <span className={`tabular-nums ${isToday ? "font-semibold" : ""}`}>{h.date}</span>
                      {isToday && <span className="ml-1 rounded bg-blue-600 px-1 text-[10px] font-semibold text-white">{t("homNay")}</span>}
                    </th>
                  );
                })}
              </tr>
            </thead>
            {groups.map((group) => (
              <tbody key={group.key}>
                <GroupHeader group={group} colSpan={days.length + 1} />
                {group.lines.map((line) => (
                  <tr key={`${line.task.kind}:${line.task.id}`} data-product-task={`${line.task.kind}:${line.task.id}`} className="hover:bg-slate-50/50">
                    <TaskCell task={line.task} depth={line.depth} onOpenItem={onOpenItem} showProduct={showProduct} />
                    {line.cells.map((cell) => (
                      <DayCellView key={cell.day} cell={cell} line={line} today={today} onOpenBlock={onOpenBlock} onCreate={onCreate} />
                    ))}
                  </tr>
                ))}
              </tbody>
            ))}
            {events.length > 0 && <EventRows lines={events} colSpan={days.length + 1} today={today} onOpenBlock={onOpenBlock} />}
          </table>
        </div>
      )}
    </section>
  );
}
