"use client";

import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { MoreHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Priority } from "@prisma/client";
import { cn } from "@/lib/utils";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { isOverdueEntry } from "@/lib/my-work-plan-model";
import { hasNoDate, kanbanMenuTargets, v3BrandCell, type KanbanColumn, type KanbanColumnData } from "@/lib/my-work-v3-model";
import { hasWaiting } from "@/lib/work-waiting-model";
import { ddmm } from "@/lib/my-work-space-model";
import { useAppLocale } from "@/components/i18n/use-format";
import { PRIORITY_LABEL, deadlineHint } from "./my-work-format";
import { entryKey } from "./my-work-cards-model";

// OGS-349 — chế độ Kanban của trang Công việc V3 (máy tính): 5 cột To-do · In progress · Waiting · Review · Done (lib/my-work-v3-model.ts
// buildV3Kanban). Kéo card sang cột khác (kéo thả HTML) hoặc dùng menu ⋯ trên card để đổi trạng thái — màn cha (my-tasks-view.tsx) xét luật
// kanbanMoveCheck: vào Waiting hỏi lý do, việc cần duyệt không vào Done, lưu lỗi → card về chỗ cũ. Card: mã TASK, ưu tiên, tên, Brand, PIC,
// hạn (đỏ khi quá hạn) và dòng "Chờ …" nếu việc có Đang chờ (OGS-311).

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-primary/40";
const DRAG_TYPE = "application/x-ogs-kanban";

const COLUMN_ACCENT: Record<KanbanColumn, string> = {
  TODO: "bg-slate-400",
  IN_PROGRESS: "bg-blue-500",
  BLOCKED: "bg-amber-500",
  IN_REVIEW: "bg-violet-500",
  DONE: "bg-emerald-500",
};

const PRIORITY_META: Record<Priority, { code: string; dot: string }> = {
  CRITICAL: { code: "P0", dot: "bg-red-500" },
  HIGH: { code: "P1", dot: "bg-amber-400" },
  MEDIUM: { code: "P2", dot: "bg-slate-400" },
  LOW: { code: "P3", dot: "bg-slate-200" },
};

export function WorkKanban({
  columns,
  today,
  now,
  activeKey,
  busyKeys,
  doneHidden,
  onShowAll,
  onOpen,
  onMove,
}: {
  columns: readonly KanbanColumnData<MyWorkEntry>[];
  today: Ymd;
  now: Date;
  activeKey: string | null;
  /** Card đang lưu đổi trạng thái (không kéo / mở menu được). */
  busyKeys: ReadonlySet<string>;
  /** Thẻ đang chọn ẩn việc đã xong → cột Done trống có gợi ý "Xem mọi việc". */
  doneHidden: boolean;
  onShowAll: () => void;
  onOpen: (entry: MyWorkEntry) => void;
  onMove: (entry: MyWorkEntry, to: KanbanColumn) => void;
}) {
  const t = useTranslations("components.myTasks.workV3.kanban");
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [overColumn, setOverColumn] = useState<KanbanColumn | null>(null);
  const byKey = new Map(columns.flatMap((c) => c.entries.map((e) => [entryKey(e), e] as const)));

  const endDrag = () => {
    setDragKey(null);
    setOverColumn(null);
  };
  const onDrop = (column: KanbanColumn) => (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    const key = e.dataTransfer.getData(DRAG_TYPE) || dragKey;
    const entry = key ? byKey.get(key) : undefined;
    endDrag();
    if (entry) onMove(entry, column);
  };

  return (
    <div className="overflow-x-auto pb-1" data-work-kanban>
      <div role="list" aria-label={t("aria")} className="grid min-w-[1060px] grid-cols-5 gap-3">
        {columns.map((column) => {
          const over = overColumn === column.status && dragKey !== null;
          return (
            <section
              key={column.status}
              role="listitem"
              aria-label={t("cotAria", { column: t(`col.${column.status}`), hint: t(`colHint.${column.status}`), count: column.entries.length })}
              data-kanban-column={column.status}
              onDragOver={(e) => {
                if (!dragKey) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (overColumn !== column.status) setOverColumn(column.status);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null) && overColumn === column.status) setOverColumn(null);
              }}
              onDrop={onDrop(column.status)}
              className={cn(
                "flex min-h-[320px] min-w-0 flex-col rounded-xl border bg-slate-50/80 transition-colors",
                over ? "border-os-primary bg-os-soft" : "border-slate-200",
              )}
            >
              <header className="flex items-center gap-2 border-b border-slate-200 px-3 py-2.5">
                <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", COLUMN_ACCENT[column.status])} />
                <span className="min-w-0 truncate text-[13px] font-semibold text-slate-800">{t(`col.${column.status}`)}</span>
                <span className="min-w-0 truncate text-[11px] text-slate-500">{t(`colHint.${column.status}`)}</span>
                <span className="ml-auto shrink-0 rounded-full bg-white px-2 text-[12px] font-semibold tabular-nums text-slate-600" data-kanban-count>
                  {column.entries.length}
                </span>
              </header>
              <div className="flex flex-1 flex-col gap-2 p-2">
                {column.entries.map((entry) => {
                  const key = entryKey(entry);
                  return (
                    <KanbanCard
                      key={key}
                      entry={entry}
                      today={today}
                      now={now}
                      active={activeKey === key}
                      busy={busyKeys.has(key)}
                      dragging={dragKey === key}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(DRAG_TYPE, key);
                        e.dataTransfer.effectAllowed = "move";
                        setDragKey(key);
                      }}
                      onDragEnd={endDrag}
                      onOpen={onOpen}
                      onMove={onMove}
                    />
                  );
                })}
                {column.entries.length === 0 && (
                  <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-2 py-6 text-center text-[12px] text-slate-400" data-kanban-empty>
                    {column.status === "DONE" && doneHidden ? (
                      <>
                        <span>{t("anXong")}</span>
                        <button type="button" onClick={onShowAll} className={cn("rounded font-semibold text-os-primary hover:underline", FOCUS_RING)} data-kanban-show-all>
                          {t("xemMoiViec")}
                        </button>
                      </>
                    ) : (
                      t("trong")
                    )}
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

function KanbanCard({
  entry,
  today,
  now,
  active,
  busy,
  dragging,
  onDragStart,
  onDragEnd,
  onOpen,
  onMove,
}: {
  entry: MyWorkEntry;
  today: Ymd;
  now: Date;
  active: boolean;
  busy: boolean;
  dragging: boolean;
  onDragStart: (e: DragEvent<HTMLElement>) => void;
  onDragEnd: () => void;
  onOpen: (entry: MyWorkEntry) => void;
  onMove: (entry: MyWorkEntry, to: KanbanColumn) => void;
}) {
  const t = useTranslations("components.myTasks.workV3.kanban");
  const tV3 = useTranslations("components.myTasks.workV3");
  const tFormat = useTranslations("components.myTasks.myWorkFormat");
  const locale = useAppLocale();
  const overdue = isOverdueEntry(entry, now);
  const brand = v3BrandCell(entry, false).label;
  const priority = PRIORITY_META[entry.priority];
  const waiting = entry.waiting && hasWaiting(entry.waiting) ? entry.waiting : null;
  const waitingLine = waiting
    ? [waiting.name ? t("choTen", { name: waiting.name }) : t("dangCho"), waiting.what].filter(Boolean).join(" · ")
    : null;
  const needsApproval = entry.kind === "item" && entry.needsApproval === true;
  return (
    <article
      draggable={!busy}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      aria-busy={busy || undefined}
      data-kanban-card={entry.kind}
      data-task-id={entry.id}
      className={cn(
        "relative rounded-lg border bg-white px-3 py-2.5 shadow-sm transition-[opacity,box-shadow]",
        busy ? "cursor-progress opacity-60" : "cursor-grab active:cursor-grabbing hover:shadow",
        dragging && "opacity-40",
        active ? "border-os-primary ring-1 ring-os-primary/30" : "border-slate-200",
      )}
    >
      <div className="flex items-center gap-2 text-[11px]">
        {entry.key && <span className="font-mono font-semibold text-slate-500" data-kanban-code>{entry.key}</span>}
        <span className="inline-flex items-center gap-1 font-semibold text-slate-600" title={PRIORITY_LABEL(tFormat)[entry.priority]} data-kanban-priority={priority.code}>
          <span aria-hidden className={cn("h-2 w-2 rounded-full", priority.dot)} />
          {priority.code}
        </span>
        <CardMenu entry={entry} disabled={busy} onMove={onMove} />
      </div>
      <button
        type="button"
        onClick={() => onOpen(entry)}
        aria-haspopup="dialog"
        title={entry.title}
        className={cn("mt-1 line-clamp-2 block w-full rounded text-left text-[13px] font-medium leading-snug text-slate-800 hover:text-os-primary", FOCUS_RING)}
        data-kanban-title
      >
        {entry.title}
      </button>
      {brand && (
        <p className="mt-1 truncate text-[12px] text-slate-500" title={brand} data-kanban-brand>
          {brand}
        </p>
      )}
      {waitingLine && (
        <p className="mt-1 truncate text-[12px] font-medium text-amber-700" title={waitingLine} data-kanban-waiting>
          {waitingLine}
        </p>
      )}
      <div className="mt-2 flex items-center gap-2 text-[12px]">
        <span className="min-w-0 truncate text-slate-600" title={entry.assignee?.name} data-kanban-pic>
          {entry.assignee?.name ?? <span className="text-slate-400">{tV3("chuaGiao")}</span>}
        </span>
        <span
          className={cn("ml-auto shrink-0 whitespace-nowrap tabular-nums", overdue ? "font-semibold text-red-600" : "text-slate-500")}
          title={entry.deadline ? deadlineHint(tFormat, entry, today, locale) : undefined}
          data-kanban-deadline={overdue ? "overdue" : entry.deadline ? "due" : "none"}
        >
          {entry.deadline
            ? [ddmm(entry.deadline), entry.deadlineTime].filter(Boolean).join(" ") + (overdue ? " !" : "")
            : hasNoDate(entry)
              ? t("chuaCoNgay")
              : t("chuaCoHan")}
        </span>
      </div>
      {needsApproval && entry.status !== "IN_REVIEW" && entry.status !== "DONE" && (
        <p className="mt-1.5 text-[11px] text-violet-700" data-kanban-needs-approval>
          {t("canDuyetGoiY")}
        </p>
      )}
    </article>
  );
}

/** Menu ⋯ "Đổi trạng thái": chỉ các cột được chuyển theo luật (cùng luật kéo thả). */
function CardMenu({ entry, disabled, onMove }: { entry: MyWorkEntry; disabled: boolean; onMove: (entry: MyWorkEntry, to: KanbanColumn) => void }) {
  const t = useTranslations("components.myTasks.workV3.kanban");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const targets = kanbanMenuTargets({ kind: entry.kind, status: entry.status, needsApproval: entry.kind === "item" ? entry.needsApproval : false });

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  useEffect(() => {
    if (open) rootRef.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
  }, [open]);

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const items = [...(rootRef.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length];
      next?.focus();
    }
  };

  if (targets.length === 0) return null;
  return (
    <div ref={rootRef} className="relative ml-auto">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("doiTrangThaiViec", { title: entry.title })}
        title={t("doiTrangThai")}
        onClick={() => setOpen((v) => !v)}
        className={cn("inline-flex h-6 w-6 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50", FOCUS_RING)}
        data-kanban-menu
      >
        <MoreHorizontal size={15} aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          aria-label={t("doiTrangThai")}
          onKeyDown={onMenuKey}
          className="absolute right-0 top-7 z-20 w-48 rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          <p className="px-3 pb-1 pt-0.5 text-[11px] font-semibold text-slate-500">{t("doiTrangThai")}</p>
          {targets.map((to) => (
            <button
              key={to}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                setOpen(false);
                onMove(entry, to);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"
              data-kanban-menu-item={to}
            >
              <span aria-hidden className={cn("h-2 w-2 shrink-0 rounded-full", COLUMN_ACCENT[to])} />
              <span className="font-medium">{t(`col.${to}`)}</span>
              <span className="truncate text-[12px] text-slate-500">{t(`colHint.${to}`)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
