"use client";

import Link from "next/link";
import { BookOpen, CircleCheck, Lightbulb, Ruler, StickyNote, ThumbsUp, type LucideIcon } from "lucide-react";
import { KIND_LABEL, roleLabel, type MemoryKind, type TrainingListItem } from "@/lib/agent-training/types";
import { cn } from "@/lib/utils";
import { FOCUS, PinnedMark, shortDate } from "./training-ui";

// Danh sách kiến thức: mỗi dòng = biểu tượng + Loại · phạm vi (Dùng chung / tên vai) · space + tiêu đề (+ Luôn đưa). Mục Chờ duyệt có
// Duyệt / Bỏ ngay trên dòng và ô chọn để duyệt hàng loạt. Bấm tiêu đề mở panel chi tiết.

const KIND_ICON: Readonly<Record<MemoryKind, LucideIcon>> = {
  DECISION: CircleCheck,
  CONVENTION: Ruler,
  LESSON: Lightbulb,
  PREFERENCE: ThumbsUp,
  GLOSSARY: BookOpen,
  NOTE: StickyNote,
};

const ROW_ACTION = cn(
  "inline-flex h-7 items-center rounded-md px-2.5 text-[12px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50",
  FOCUS,
);

interface TrainingListProps {
  items: TrainingListItem[];
  selectable: boolean;
  selected: ReadonlySet<string>;
  /** Mục đang duyệt / bỏ (khoá nút trên dòng). */
  busyId: string | null;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  onOpen: (id: string) => void;
  onApprove: (item: TrainingListItem) => void;
  onDiscard: (item: TrainingListItem) => void;
}

export function TrainingList({ items, selectable, selected, busyId, onToggle, onToggleAll, onOpen, onApprove, onDiscard }: TrainingListProps) {
  const allSelected = items.length > 0 && items.every((i) => selected.has(i.id));
  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      {selectable && (
        <label className="flex items-center gap-3 border-b border-slate-200 px-4 py-2 text-[12px] font-medium text-slate-500">
          <input type="checkbox" checked={allSelected} onChange={onToggleAll} className="size-4 accent-blue-600" aria-label="Chọn tất cả" />
          Chọn tất cả {items.length} mục để duyệt một lần
        </label>
      )}
      <ul className="divide-y divide-slate-100">
        {items.map((item) => (
          <TrainingRow
            key={item.id}
            item={item}
            selectable={selectable}
            checked={selected.has(item.id)}
            busy={busyId === item.id}
            onToggle={() => onToggle(item.id)}
            onOpen={() => onOpen(item.id)}
            onApprove={() => onApprove(item)}
            onDiscard={() => onDiscard(item)}
          />
        ))}
      </ul>
    </div>
  );
}

interface TrainingRowProps {
  item: TrainingListItem;
  selectable: boolean;
  checked: boolean;
  busy: boolean;
  onToggle: () => void;
  onOpen: () => void;
  onApprove: () => void;
  onDiscard: () => void;
}

function TrainingRow({ item, selectable, checked, busy, onToggle, onOpen, onApprove, onDiscard }: TrainingRowProps) {
  const Icon = KIND_ICON[item.kind];
  const draft = item.status === "DRAFT";
  return (
    <li className={cn("flex items-start gap-3 px-4 py-3 transition-colors hover:bg-slate-50", checked && "bg-blue-50/40")}>
      {selectable && (
        <input type="checkbox" checked={checked} onChange={onToggle} className="mt-1 size-4 shrink-0 accent-blue-600" aria-label={`Chọn "${item.title}"`} />
      )}
      <span
        aria-hidden
        className={cn(
          "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md border",
          draft ? "border-amber-200 bg-amber-50 text-amber-700" : "border-slate-200 bg-slate-50 text-slate-500",
        )}
      >
        <Icon className="size-3.5" strokeWidth={2.2} />
      </span>

      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="flex flex-wrap items-center gap-x-1.5 text-[12px] text-slate-500">
          <span className="font-semibold text-slate-700">{KIND_LABEL[item.kind]}</span>
          <span aria-hidden>·</span>
          <span>{item.roles.length === 0 ? "Dùng chung" : item.roles.map(roleLabel).join(", ")}</span>
          {item.spaceKey && (
            <>
              <span aria-hidden>·</span>
              <span className="font-mono text-[11px] text-slate-600" title="Chỉ đưa khi việc thuộc space này">
                {item.spaceKey}
              </span>
            </>
          )}
          {item.fileCount > 0 && (
            <>
              <span aria-hidden>·</span>
              <span>{item.fileCount} ảnh / tệp</span>
            </>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <button
            type="button"
            onClick={onOpen}
            className={cn("min-w-0 rounded text-left text-[13px] font-semibold text-slate-900 hover:text-blue-700 hover:underline", FOCUS)}
          >
            {item.title}
          </button>
          {item.pinned && <PinnedMark />}
        </div>
        {item.summary && <p className="line-clamp-1 text-[12px] text-slate-600">{item.summary}</p>}
        <p className="text-[11px] text-slate-500">
          <Source item={item} />
          {item.supersedes && <> · thay cho “{clip(item.supersedes.title, 40)}”</>}
        </p>
        <RowActions item={item} busy={busy} onApprove={onApprove} onDiscard={onDiscard} className="flex pt-1.5 sm:hidden" />
      </div>

      <RowActions item={item} busy={busy} onApprove={onApprove} onDiscard={onDiscard} className="hidden shrink-0 sm:flex" />
    </li>
  );
}

interface RowActionsProps {
  item: TrainingListItem;
  busy: boolean;
  onApprove: () => void;
  onDiscard: () => void;
  className: string;
}

/** Chờ duyệt → Duyệt / Bỏ; còn lại → số lần agent dùng. Màn hẹp: nằm dưới nội dung; rộng: cột phải. */
function RowActions({ item, busy, onApprove, onDiscard, className }: RowActionsProps) {
  if (item.status === "DRAFT") {
    return (
      <div className={cn("items-center gap-1", className)}>
        <button type="button" disabled={busy} onClick={onApprove} className={cn(ROW_ACTION, "bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-800")}>
          Duyệt
        </button>
        <button type="button" disabled={busy} onClick={onDiscard} className={cn(ROW_ACTION, "text-slate-600 hover:bg-slate-100 hover:text-slate-900")}>
          Bỏ
        </button>
      </div>
    );
  }
  return (
    <div className={cn("gap-x-1.5 text-[12px] text-slate-500 sm:flex-col sm:text-right", className)}>
      <span className="font-medium tabular-nums text-slate-700">{item.useCount > 0 ? `Dùng ${item.useCount} lần` : "Chưa dùng"}</span>
      {item.lastUsedAt && <span className="tabular-nums">gần nhất {shortDate(item.lastUsedAt)}</span>}
    </div>
  );
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

function Source({ item }: { item: TrainingListItem }) {
  const { taskCode, taskHref, createdByName, createdByAgent } = item.source;
  if (taskCode && taskHref) {
    return (
      <>
        từ{" "}
        <Link href={taskHref} className={cn("rounded font-mono font-medium text-blue-700 hover:underline", FOCUS)}>
          {taskCode}
        </Link>
        {createdByName && <> · {createdByName}</>}
      </>
    );
  }
  if (!createdByName) return <>Không rõ người tạo</>;
  return <>{createdByAgent ? `${createdByName} (agent) ghi` : `${createdByName} thêm`}</>;
}
