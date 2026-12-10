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
import { useTranslations } from "next-intl";
import type { GoalDecisionStatus } from "@prisma/client";
import { useBizT } from "@/components/ceo/biz-locale";
import { formatYmdShort, isOverdue } from "@/lib/ceo/goal-business-model";
import { vnToday } from "@/lib/calendar-time";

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
  /** Decision (OGS-78): đổi trạng thái Chờ quyết → Đã quyết / Hủy, hoặc mở lại. Không truyền → không có nút. */
  onDecisionStatus?: (status: GoalDecisionStatus) => void;
}

const DECISION_TONE: Record<GoalDecisionStatus, string> = {
  OPEN: "bg-amber-100 text-amber-800",
  DECIDED: "bg-emerald-100 text-emerald-800",
  CANCELLED: "bg-slate-200 text-slate-700",
};

/** Người quyết · hạn (quá hạn tô đỏ khi còn Chờ quyết) · lý do. */
function DecisionMeta({ note }: { note: NoteViewItem }) {
  const { t } = useBizT();
  const due = note.dueDate ? new Date(note.dueDate).toISOString().slice(0, 10) : null;
  const overdue = note.status === "OPEN" && isOverdue(due, vnToday());
  return (
    <dl className="mt-1.5 grid grid-cols-1 gap-x-4 gap-y-0.5 text-[12px] sm:grid-cols-2">
      <div className="flex gap-1">
        <dt className="text-slate-500">{t.decisions.decider}:</dt>
        <dd className="text-slate-700">{note.decider?.name ?? t.decisions.none}</dd>
      </div>
      <div className="flex gap-1">
        <dt className="text-slate-500">{t.decisions.due}:</dt>
        <dd className={cn("tabular-nums", overdue ? "font-semibold text-red-600" : "text-slate-700")}>
          {formatYmdShort(due)}
          {overdue && ` · ${t.decisions.overdue}`}
        </dd>
      </div>
      {note.reason && (
        <div className="flex gap-1 sm:col-span-2">
          <dt className="shrink-0 text-slate-500">{t.decisions.reason}:</dt>
          <dd className="min-w-0 whitespace-pre-line break-words text-slate-700">{note.reason}</dd>
        </div>
      )}
    </dl>
  );
}

function DecisionActions({ status, busy, onChange }: { status: GoalDecisionStatus; busy: boolean; onChange: (s: GoalDecisionStatus) => void }) {
  const { t } = useBizT();
  const btn = cn(
    "inline-flex h-7 items-center rounded-md px-2 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
    NOTE_FOCUS_RING,
  );
  if (status !== "OPEN") {
    return (
      <button type="button" disabled={busy} onClick={() => onChange("OPEN")} className={cn(btn, "ml-auto text-slate-600 hover:bg-slate-100")}>
        <RotateCcw size={13} aria-hidden className="mr-1" />
        {t.decisionActions.reopen}
      </button>
    );
  }
  return (
    <span className="ml-auto inline-flex gap-1">
      <button type="button" disabled={busy} onClick={() => onChange("DECIDED")} className={cn(btn, "text-emerald-700 hover:bg-emerald-50")}>
        <CircleCheck size={14} aria-hidden className="mr-1" />
        {t.decisionActions.decide}
      </button>
      <button type="button" disabled={busy} onClick={() => onChange("CANCELLED")} className={cn(btn, "text-slate-600 hover:bg-slate-100")}>
        {t.decisionActions.cancel}
      </button>
    </span>
  );
}

/** "17/10/2026" theo lịch VN — createdAt/resolvedAt là mốc thời gian (không phải cột @db.Date). */
function vnDate(d: Date): string {
  return fmtDateVN(vnDateOnly(new Date(d))) ?? "";
}

function RiskChip({ resolved }: { resolved: boolean }) {
  const t = useTranslations("components.goals.goalNoteCard");
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-[3px] px-1.5 py-px text-[11px] font-semibold leading-4",
        resolved ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800",
      )}
    >
      {resolved ? t("daXuLy") : t("dangMo")}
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
  const t = useTranslations("components.goals.goalNoteCard");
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
      {resolved ? t("moLai") : t("danhDauDaXuLy")}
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
  onDecisionStatus,
}: GoalNoteCardProps) {
  const tGoalNoteKinds = useTranslations("components.goals.goalNoteKinds");
  const t = useTranslations("components.goals.goalNoteCard");
  const { t: bt } = useBizT();
  const isDecision = note.kind === "DECISION" && note.status != null;
  const meta = GOAL_NOTE_KIND_META(tGoalNoteKinds)[note.kind];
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
        {isDecision && note.status && (
          <span className="pt-[3px]">
            <span className={cn("inline-flex shrink-0 items-center whitespace-nowrap rounded-[3px] px-1.5 py-px text-[11px] font-semibold leading-4", DECISION_TONE[note.status])}>
              {bt.decisionStatus[note.status]}
            </span>
          </span>
        )}
        {canWrite && (
          <div className="-mr-1.5 flex shrink-0 items-center">
            <IconButton ref={editRef} label={t("sua", { noun: meta.noun })} disabled={busy} onClick={onEdit}>
              <Pencil size={14} aria-hidden />
            </IconButton>
            <IconButton label={t("xoa", { noun: meta.noun })} danger disabled={busy} onClick={onDelete}>
              <Trash2 size={14} aria-hidden />
            </IconButton>
          </div>
        )}
      </div>

      {note.body && <GoalNoteBody text={note.body} muted={resolved} />}
      {isDecision && <DecisionMeta note={note} />}

      <footer className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[12px] text-slate-500">
        <UserCardTrigger userId={note.author.id} name={note.author.name} className="gap-1.5">
          <PersonAvatar person={note.author} size={18} />
          <span className="font-medium text-slate-700 hover:underline">{note.author.name}</span>
        </UserCardTrigger>
        <span aria-hidden>·</span>
        <time dateTime={created.toISOString()} title={t("luc", { createdLabel, value: vnTimeString(created) })}>
          {createdLabel}
        </time>
        {resolvedAt && (
          <>
            <span aria-hidden>·</span>
            <span>{t("xuLy", { value: vnDate(resolvedAt) })}</span>
          </>
        )}
        {isRisk && canWrite && <ResolveButton resolved={resolved} busy={busy} onClick={onToggleResolved} />}
        {isDecision && note.status && canWrite && onDecisionStatus && (
          <DecisionActions status={note.status} busy={busy} onChange={onDecisionStatus} />
        )}
      </footer>
    </article>
  );
}
