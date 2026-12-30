"use client";

import { useState, type DragEvent } from "react";
import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import type { Priority } from "@prisma/client";
import { cn } from "@/lib/utils";
import type { Ymd } from "@/lib/calendar-time";
import type { MyWorkEntry } from "@/lib/my-work-types";
import { isOverdueEntry } from "@/lib/my-work-plan-model";
import { KANBAN_COLUMNS, hasNoDate, kanbanMoveCheck, v3BrandCell, type KanbanColumn, type KanbanColumnData } from "@/lib/my-work-v3-model";
import { hasWaiting } from "@/lib/work-waiting-model";
import { ddmm } from "@/lib/my-work-space-model";
import { CustomSelect } from "@/components/custom-select";
import { useAppLocale } from "@/components/i18n/use-format";
import { PRIORITY_LABEL, deadlineHint } from "./my-work-format";
import { entryKey } from "./my-work-cards-model";
import { MT_FOCUS } from "./work-v3-style";

// OGS-349 — chế độ Kanban của trang Công việc V3 (máy tính): 5 cột To-do · In progress · Đang chờ · Review · Done (lib/my-work-v3-model.ts
// buildV3Kanban). Kéo card sang cột khác (kéo thả HTML) hoặc chọn trạng thái ở ô cuối card để đổi trạng thái — màn cha (my-tasks-view.tsx)
// xét luật kanbanMoveCheck: vào Đang chờ hỏi lý do, việc cần duyệt không vào Done, lưu lỗi → card về chỗ cũ. Card: mã TASK, ưu tiên, tên,
// Brand, PIC, hạn (đỏ khi quá hạn) và dòng "Chờ …" nếu việc có Đang chờ (OGS-311).
// OGS-364 — kiểu theo CSS mockup My Task Studio: .kanbanHint · .kanban (5 cột minmax(205px,1fr), cuộn ngang trong khung) · .lane ·
// .laneHead (màu chữ riêng từng cột, số việc trong ô tròn trắng) · .laneEmpty «Chưa có việc» · .kcard (header mã · ưu tiên, .title, .meta
// chip Brand, .kbottom PIC · hạn, ô đổi trạng thái kiểu .kcard select — CustomSelect thay menu ⋯ cũ, cùng luật).

const DRAG_TYPE = "application/x-ogs-kanban";

/** Màu chữ tiêu đề 5 cột (người giao chốt 28/12). */
const COLUMN_INK: Record<KanbanColumn, string> = {
  TODO: "text-[#66746b]",
  IN_PROGRESS: "text-[#23623d]",
  BLOCKED: "text-[#a46b16]",
  IN_REVIEW: "text-[#7652b5]",
  DONE: "text-[#2b8050]",
};

const PRIORITY_CODE: Record<Priority, string> = { CRITICAL: "P0", HIGH: "P1", MEDIUM: "P2", LOW: "P3" };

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
  readOnly = false,
}: {
  columns: readonly KanbanColumnData<MyWorkEntry>[];
  today: Ymd;
  now: Date;
  activeKey: string | null;
  /** Card đang lưu đổi trạng thái (không kéo / đổi trạng thái được). */
  busyKeys: ReadonlySet<string>;
  /** Thẻ đang chọn ẩn việc đã xong → cột Done trống có gợi ý "Xem mọi việc". */
  doneHidden: boolean;
  onShowAll: () => void;
  onOpen: (entry: MyWorkEntry) => void;
  onMove: (entry: MyWorkEntry, to: KanbanColumn) => void;
  /** OGS-360: chỉ xem (Tài chính ở tab Công việc của Client Studio) — không kéo, không có ô đổi trạng thái. Mặc định: đổi được. */
  readOnly?: boolean;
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
    <div data-work-kanban>
      <p className="px-[14px] pt-3 text-[12px] text-[#657168]" data-kanban-hint>
        {t("goiY")}
      </p>
      <div role="list" aria-label={t("aria")} className="grid grid-cols-[repeat(5,minmax(205px,1fr))] items-start gap-[10px] overflow-x-auto p-[14px]">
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
              // .lane: cao tối thiểu 380px, viền --line, nền #f5f7f4, bo 11px, 9px; đang kéo vào → nền --soft.
              className={cn(
                "min-h-[380px] min-w-0 rounded-[11px] border p-[9px] transition-colors duration-150",
                over ? "border-[#a7c1ad] bg-[#e8f1e8]" : "border-[#e3e9e1] bg-[#f5f7f4]",
              )}
            >
              <header className={cn("flex items-center justify-between gap-2 px-[3px] pb-[10px] pt-[5px] text-[14px] font-[750]", COLUMN_INK[column.status])} title={t(`colHint.${column.status}`)}>
                <span className="min-w-0 truncate">{t(`col.${column.status}`)}</span>
                <span className="min-w-[23px] shrink-0 rounded-[12px] bg-white px-1.5 py-[3px] text-center text-[12px] font-normal tabular-nums text-[#657168]" data-kanban-count>
                  {column.entries.length}
                </span>
              </header>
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
                    readOnly={readOnly}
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
                // .laneEmpty
                <div className="px-1 py-[10px] text-[12px] text-[#849084]" data-kanban-empty>
                  {column.status === "DONE" && doneHidden ? (
                    <>
                      <span className="block">{t("anXong")}</span>
                      <button
                        type="button"
                        onClick={onShowAll}
                        className={cn("mt-1 rounded border-0 bg-transparent p-0 font-bold text-[#23623d] hover:underline", MT_FOCUS)}
                        data-kanban-show-all
                      >
                        {t("xemMoiViec")}
                      </button>
                    </>
                  ) : (
                    t("trong")
                  )}
                </div>
              )}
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
  readOnly,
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
  readOnly: boolean;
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
  const priority = PRIORITY_CODE[entry.priority];
  const waiting = entry.waiting && hasWaiting(entry.waiting) ? entry.waiting : null;
  const waitingLine = waiting
    ? [waiting.name ? t("choTen", { name: waiting.name }) : t("dangCho"), waiting.what].filter(Boolean).join(" · ")
    : null;
  const needsApproval = entry.kind === "item" && entry.needsApproval === true;
  const deadline = entry.deadline ? [ddmm(entry.deadline), entry.deadlineTime].filter(Boolean).join(" ") : null;
  return (
    // .kcard: 12px, nền trắng, viền --line, bo 10px, cách dưới 8px, bóng --shadow, con trỏ cầm.
    <article
      draggable={!busy && !readOnly}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      aria-busy={busy || undefined}
      data-kanban-card={entry.kind}
      data-task-id={entry.id}
      className={cn(
        "relative mb-2 rounded-[10px] border bg-white p-3 shadow-[0_3px_14px_#1b39200b] transition-[opacity,box-shadow]",
        busy ? "cursor-progress opacity-60" : readOnly ? "cursor-default" : "cursor-grab active:cursor-grabbing",
        dragging && "opacity-40",
        active ? "border-[#4a805a] shadow-[inset_0_0_0_1px_#4a805a]" : "border-[#e3e9e1]",
      )}
    >
      <header className="flex items-center justify-between gap-2 text-[11px] text-[#657168]">
        {entry.key ? (
          <span className="min-w-0 truncate" data-kanban-code>
            {entry.key}
          </span>
        ) : (
          <span />
        )}
        <span className="shrink-0" title={PRIORITY_LABEL(tFormat)[entry.priority]} data-kanban-priority={priority}>
          {priority}
        </span>
      </header>
      <button
        type="button"
        onClick={() => onOpen(entry)}
        aria-haspopup="dialog"
        title={entry.title}
        className={cn(
          "my-[7px] line-clamp-3 block w-full whitespace-normal break-words rounded border-0 bg-transparent p-0 text-left text-[14px] font-[650] leading-[1.45] text-[#17241c] hover:text-[#23623d]",
          MT_FOCUS,
        )}
        data-kanban-title
      >
        {entry.title}
      </button>
      {(brand || waitingLine) && (
        // .meta: chip Brand + dòng Đang chờ.
        <div className="mt-[5px] flex min-w-0 flex-wrap items-center gap-[5px] text-[12px] text-[#657168]">
          {brand && (
            <span className="min-w-0 max-w-full truncate whitespace-nowrap rounded-[6px] bg-[#edf3ec] px-2 py-[3px] text-[12px] text-[#45624b]" title={brand} data-kanban-brand>
              {brand}
            </span>
          )}
          {waitingLine && (
            <span className="min-w-0 max-w-full truncate text-[#9b680e]" title={waitingLine} data-kanban-waiting>
              {waitingLine}
            </span>
          )}
        </div>
      )}
      {/* .kbottom: ● PIC · Hạn dd/mm (quá hạn: đỏ đậm). */}
      <div className="mt-[10px] flex items-center justify-between gap-[7px] text-[12px]">
        <span className="min-w-0 truncate text-[#17241c]" title={entry.assignee?.name} data-kanban-pic>
          <span aria-hidden className="mr-1 text-[#50986b]">
            ●
          </span>
          {entry.assignee?.name ?? <span className="text-[#657168]">{tV3("chuaGiao")}</span>}
        </span>
        <span
          className={cn("shrink-0 whitespace-nowrap tabular-nums", overdue ? "font-bold text-[#b94643]" : "text-[#17241c]")}
          title={entry.deadline ? deadlineHint(tFormat, entry, today, locale) : undefined}
          data-kanban-deadline={overdue ? "overdue" : entry.deadline ? "due" : "none"}
        >
          {deadline ? t("han", { date: deadline }) + (overdue ? " !" : "") : hasNoDate(entry) ? t("chuaCoNgay") : t("chuaCoHan")}
        </span>
      </div>
      {needsApproval && entry.status !== "IN_REVIEW" && entry.status !== "DONE" && (
        <p className="mt-1.5 text-[11px] text-[#7652b5]" data-kanban-needs-approval>
          {t("canDuyetGoiY")}
        </p>
      )}
      {!readOnly && <StatusSelect entry={entry} disabled={busy} onMove={onMove} />}
    </article>
  );
}

/**
 * Ô đổi trạng thái cuối card (.kcard select của mockup — CustomSelect của repo): 5 trạng thái, cột không được chuyển theo luật (việc cần
 * duyệt → Done, việc con → Đang chờ / Review) hiện mờ. Chọn = cùng đường với kéo thả (màn cha hỏi lý do Đang chờ, lưu, lỗi thì về chỗ cũ).
 */
function StatusSelect({ entry, disabled, onMove }: { entry: MyWorkEntry; disabled: boolean; onMove: (entry: MyWorkEntry, to: KanbanColumn) => void }) {
  const t = useTranslations("components.myTasks.workV3.kanban");
  const rule = { kind: entry.kind, status: entry.status, needsApproval: entry.kind === "item" ? entry.needsApproval : false };
  const options = KANBAN_COLUMNS.map((to) => ({
    value: to,
    label: t(`col.${to}`),
    keywords: t(`colHint.${to}`),
    disabled: kanbanMoveCheck(rule, to).kind === "denied",
  }));
  const current = KANBAN_COLUMNS.find((c) => c === entry.status);
  return (
    <div className="mt-[9px]" data-kanban-status>
      <CustomSelect
        value={current ?? ""}
        onChange={(v) => {
          const to = KANBAN_COLUMNS.find((c) => c === v);
          if (to && to !== entry.status) onMove(entry, to);
        }}
        options={options}
        disabled={disabled}
        aria-label={t("doiTrangThaiViec", { title: entry.title })}
        menuMinWidth={180}
        triggerContent={
          <>
            <span className="min-w-0 flex-1 truncate text-left">{current ? t(`col.${current}`) : t("doiTrangThai")}</span>
            <ChevronDown size={13} aria-hidden className="shrink-0" />
          </>
        }
        triggerClassName={cn(
          "flex w-full items-center gap-1 rounded-[7px] border border-[#e3e9e1] bg-[#f7f9f6] p-1.5 text-[12px] leading-[1.45] text-[#657168] transition-colors hover:border-[#a6b9a7] disabled:opacity-60",
          MT_FOCUS,
        )}
      />
    </div>
  );
}
