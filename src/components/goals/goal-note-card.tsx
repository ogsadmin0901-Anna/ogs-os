"use client";

import { useEffect, useRef, type ReactNode, type Ref } from "react";
import { CircleCheck, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { PersonAvatar } from "@/components/goals/goal-ui";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { GoalNoteBody } from "@/components/goals/goal-note-body";
import { GOAL_NOTE_KIND_META, NOTE_FOCUS_RING, type NoteViewItem } from "@/components/goals/goal-note-kinds";
import { fmtDateVN } from "@/lib/date-range";
import { vnDateOnly, vnTimeString } from "@/lib/vn-time";
import { cn } from "@/lib/utils";

interface GoalNoteCardProps {
  note: NoteViewItem;
  canWrite: boolean;
  /** Đang lưu thao tác trên mục này (đổi trạng thái / xoá) → khoá nút. */
  busy: boolean;
  /** Vừa đóng form sửa của mục này → trả focus về nút "Sửa". */
  restoreFocus?: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onToggleResolved: () => void;
}

/** "17/10/2026" theo lịch VN — createdAt/resolvedAt là mốc thời gian (không phải cột @db.Date). */
function vnDate(d: Date): string {
  return fmtDateVN(vnDateOnly(new Date(d))) ?? "";
}

function RiskChip({ resolved }: { resolved: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-[3px] px-1.5 py-px text-[11px] font-semibold leading-4",
        resolved ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800",
      )}
    >
      {resolved ? "Đã xử lý" : "Đang mở"}
    </span>
  );
}

function IconButton({
  ref,
  label,
  danger = false,
  disabled,
  onClick,
  children,
}: {
  ref?: Ref<HTMLButtonElement>;
  label: string;
  danger?: boolean;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        danger ? "hover:bg-red-50 hover:text-red-600" : "hover:bg-slate-100 hover:text-slate-800",
        NOTE_FOCUS_RING,
      )}
    >
      {children}
    </button>
  );
}

function ResolveButton({ resolved, busy, onClick }: { resolved: boolean; busy: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className={cn(
        "ml-auto inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        resolved ? "text-slate-600 hover:bg-slate-100 hover:text-slate-800" : "text-emerald-700 hover:bg-emerald-50",
        NOTE_FOCUS_RING,
      )}
    >
      {resolved ? <RotateCcw size={13} aria-hidden /> : <CircleCheck size={14} aria-hidden />}
      {resolved ? "Mở lại" : "Đánh dấu đã xử lý"}
    </button>
  );
}

/** 1 thẻ learning / rủi ro / quyết định: tiêu đề, nội dung gập được, người viết + ngày, thao tác. */
export function GoalNoteCard({
  note,
  canWrite,
  busy,
  restoreFocus = false,
  onEdit,
  onDelete,
  onToggleResolved,
}: GoalNoteCardProps) {
  const meta = GOAL_NOTE_KIND_META[note.kind];
  const isRisk = note.kind === "RISK";
  const resolvedAt = isRisk ? (note.resolvedAt ?? null) : null;
  const resolved = resolvedAt != null;
  const editRef = useRef<HTMLButtonElement>(null);
  const created = new Date(note.createdAt);
  const createdLabel = vnDate(created);

  useEffect(() => {
    if (restoreFocus) editRef.current?.focus();
  }, [restoreFocus]);

  return (
    <article
      aria-label={note.title}
      className={cn(
        "rounded-lg border px-4 py-3 transition-colors",
        resolved ? "border-slate-200 bg-slate-50" : "border-slate-200 bg-white hover:border-slate-300",
      )}
    >
      <div className="flex items-start gap-2">
        <h3
          className={cn(
            "min-w-0 flex-1 break-words py-0.5 text-[13px] font-semibold leading-5",
            resolved ? "text-slate-600" : "text-slate-800",
          )}
        >
          {note.title}
        </h3>
        {isRisk && (
          <span className="pt-[3px]">
            <RiskChip resolved={resolved} />
          </span>
        )}
        {canWrite && (
          <div className="-mr-1.5 flex shrink-0 items-center">
            <IconButton ref={editRef} label={`Sửa ${meta.noun}`} disabled={busy} onClick={onEdit}>
              <Pencil size={14} aria-hidden />
            </IconButton>
            <IconButton label={`Xoá ${meta.noun}`} danger disabled={busy} onClick={onDelete}>
              <Trash2 size={14} aria-hidden />
            </IconButton>
          </div>
        )}
      </div>

      {note.body && <GoalNoteBody text={note.body} muted={resolved} />}

      <footer className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] text-slate-500">
        <UserCardTrigger userId={note.author.id} name={note.author.name} className="gap-1.5">
          <PersonAvatar person={note.author} size={18} />
          <span className="font-medium text-slate-700 hover:underline">{note.author.name}</span>
        </UserCardTrigger>
        <span aria-hidden>·</span>
        <time dateTime={created.toISOString()} title={`${createdLabel} lúc ${vnTimeString(created)}`}>
          {createdLabel}
        </time>
        {resolvedAt && (
          <>
            <span aria-hidden>·</span>
            <span>xử lý {vnDate(resolvedAt)}</span>
          </>
        )}
        {isRisk && canWrite && <ResolveButton resolved={resolved} busy={busy} onClick={onToggleResolved} />}
      </footer>
    </article>
  );
}
