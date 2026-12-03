"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { editGoalUpdate } from "@/actions/goal-updates";
import { GoalStatusLozenge, PersonAvatar } from "@/components/goals/goal-ui";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { BTN_PRIMARY, BTN_SECONDARY, MODAL_TEXTAREA } from "@/components/goals/goal-modal";
import { CharCounter, UPDATE_MAX_CHARS } from "@/components/goals/goal-update-counter";
import { LinkifiedText, fmtDateTimeVN } from "@/components/goals/goal-update-text";
import { fmtDateVN, fmtRelativeVi, toYmd } from "@/lib/date-range";
import { formatKrNumber } from "@/lib/kr-metric";
import type { GoalUpdateItem } from "@/lib/goal-types";
import { cn } from "@/lib/utils";
import { actionErrorMessage } from "@/lib/action-error";

// 1 dòng trong lịch sử update: người viết + thời gian, đổi trạng thái/điểm, đổi ngày mục tiêu, đổi Current (KR), nội dung.
// Người viết hoặc Admin: "Sửa" (sửa chữ tại chỗ) / "Xoá" (feed hỏi xác nhận).

export interface GoalUpdateEntryProps {
  update: GoalUpdateItem;
  canModify: boolean;
  /** Đã lưu nội dung mới ở server. */
  onEdited: (id: string, body: string) => void;
  onRequestDelete: (update: GoalUpdateItem) => void;
}

const ACTION_BTN =
  "rounded px-1.5 py-0.5 text-[12px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";

export function GoalUpdateEntry({ update, canModify, onEdited, onRequestDelete }: GoalUpdateEntryProps) {
  const [editing, setEditing] = useState(false);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);

  // Đóng ô sửa (lưu/huỷ) → trả focus về nút "Sửa" thay vì rơi về <body>.
  useEffect(() => {
    if (wasEditing.current && !editing) editButtonRef.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  const actions =
    canModify && !editing ? (
      <EntryActions
        createdAt={update.createdAt}
        editButtonRef={editButtonRef}
        onEdit={() => setEditing(true)}
        onDelete={() => onRequestDelete(update)}
      />
    ) : null;

  return (
    <li className="flex gap-3 py-4 first:pt-1 last:pb-1">
      <UserCardTrigger userId={update.author.id} name={update.author.name} className="mt-0.5 shrink-0 self-start">
        <PersonAvatar person={update.author} size={28} />
      </UserCardTrigger>
      <div className="min-w-0 flex-1">
        <EntryMeta update={update} actions={actions} />
        <StatusChange update={update} />
        <TargetDateChange update={update} />
        <CurrentValueChange update={update} />
        {editing ? (
          <EntryEditForm
            update={update}
            onCancel={() => setEditing(false)}
            onSaved={(body) => {
              setEditing(false);
              onEdited(update.id, body);
            }}
          />
        ) : (
          <p className="mt-1.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-700 [overflow-wrap:anywhere]">
            <LinkifiedText text={update.body} />
          </p>
        )}
      </div>
    </li>
  );
}

function EntryMeta({ update, actions }: { update: GoalUpdateItem; actions: ReactNode }) {
  const created = new Date(update.createdAt);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <UserCardTrigger userId={update.author.id} name={update.author.name} className="max-w-full rounded">
        <span className="truncate text-[13px] font-semibold text-slate-800 hover:underline">{update.author.name}</span>
      </UserCardTrigger>
      <time
        dateTime={created.toISOString()}
        title={fmtDateTimeVN(created)}
        suppressHydrationWarning
        className="text-[12px] text-slate-500"
      >
        {fmtRelativeVi(created)}
      </time>
      {update.editedAt ? (
        <span title={`Sửa lúc ${fmtDateTimeVN(update.editedAt)}`} className="text-[12px] text-slate-500">
          (đã sửa)
        </span>
      ) : null}
      {actions}
    </div>
  );
}

function EntryActions({
  createdAt,
  editButtonRef,
  onEdit,
  onDelete,
}: {
  createdAt: Date;
  editButtonRef: RefObject<HTMLButtonElement | null>;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const stamp = fmtDateTimeVN(createdAt);
  return (
    <span className="ml-auto flex shrink-0 items-center">
      <button ref={editButtonRef} type="button" onClick={onEdit} aria-label={`Sửa cập nhật lúc ${stamp}`} className={ACTION_BTN}>
        Sửa
      </button>
      <button
        type="button"
        onClick={onDelete}
        aria-label={`Xoá cập nhật lúc ${stamp}`}
        className={cn(ACTION_BTN, "hover:bg-red-50 hover:text-red-600")}
      >
        Xoá
      </button>
    </span>
  );
}

/** [trạng thái cũ] → [trạng thái mới] khi trạng thái/điểm đổi; không đổi thì chỉ 1 lozenge. */
function StatusChange({ update: u }: { update: GoalUpdateItem }) {
  const previous = u.previousStatus;
  const changed = previous != null && (previous !== u.status || (u.previousScore ?? null) !== (u.score ?? null));
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {changed && previous ? (
        <>
          <GoalStatusLozenge status={previous} score={u.previousScore} />
          <ArrowRight size={13} className="shrink-0 text-slate-500" aria-hidden />
          <span className="sr-only">chuyển sang</span>
        </>
      ) : null}
      <GoalStatusLozenge status={u.status} score={u.score} />
    </div>
  );
}

function TargetDateChange({ update: u }: { update: GoalUpdateItem }) {
  if (toYmd(u.previousTargetDate) === toYmd(u.targetDate)) return null;
  return (
    <p className="mt-1 text-[12px] text-slate-500">
      Ngày mục tiêu: <span className="tabular-nums text-slate-600">{fmtDateVN(u.previousTargetDate) ?? "chưa đặt"}</span>
      <span aria-hidden> → </span>
      <span className="sr-only"> chuyển sang </span>
      <span className="font-medium tabular-nums text-slate-700">{fmtDateVN(u.targetDate) ?? "chưa đặt"}</span>
    </p>
  );
}

/** KR: "Current: 80 → 120" khi update đổi số đã đạt. */
function CurrentValueChange({ update: u }: { update: GoalUpdateItem }) {
  if ((u.previousCurrentValue ?? null) === (u.currentValue ?? null)) return null;
  const show = (v: number | null) => (v == null ? "chưa có" : formatKrNumber(v));
  return (
    <p className="mt-1 text-[12px] text-slate-500">
      Current: <span className="tabular-nums text-slate-600">{show(u.previousCurrentValue)}</span>
      <span aria-hidden> → </span>
      <span className="sr-only"> chuyển sang </span>
      <span className="font-medium tabular-nums text-slate-700">{show(u.currentValue)}</span>
    </p>
  );
}

/** Sửa chữ tại chỗ (≤280). Ctrl/⌘+Enter lưu, Esc huỷ (preventDefault → popup KR không đóng theo). */
function EntryEditForm({
  update,
  onCancel,
  onSaved,
}: {
  update: GoalUpdateItem;
  onCancel: () => void;
  onSaved: (body: string) => void;
}) {
  const [text, setText] = useState(update.body);
  const [saving, setSaving] = useState(false);
  const counterId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const trimmed = text.trim();
  const canSave = !saving && trimmed.length > 0 && trimmed !== update.body.trim();

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  async function save() {
    if (!canSave) return;
    setSaving(true);
    try {
      await editGoalUpdate(update.id, { body: trimmed });
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không sửa được cập nhật"));
      setSaving(false);
      return;
    }
    toast.success("Đã sửa cập nhật");
    onSaved(trimmed);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      if (!saving) onCancel();
    } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void save();
    }
  }

  return (
    <form
      aria-label="Sửa cập nhật"
      onKeyDown={handleKeyDown}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="mt-2"
    >
      <textarea
        ref={textareaRef}
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={UPDATE_MAX_CHARS}
        rows={3}
        readOnly={saving}
        aria-label="Nội dung cập nhật"
        aria-describedby={counterId}
        className={cn(MODAL_TEXTAREA, "block min-h-[76px] leading-relaxed")}
      />
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <button type="submit" disabled={!canSave} className={cn(BTN_PRIMARY, "h-8 px-3")}>
          {saving ? "Đang lưu…" : "Lưu"}
        </button>
        <button type="button" onClick={onCancel} disabled={saving} className={cn(BTN_SECONDARY, "h-8")}>
          Huỷ
        </button>
        <CharCounter id={counterId} count={text.length} className="ml-auto" />
      </div>
    </form>
  );
}
