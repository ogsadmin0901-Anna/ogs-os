"use client";

import { useId, useMemo, type ReactNode, type Ref } from "react";
import { Plus } from "lucide-react";
import type { GoalNoteKind } from "@prisma/client";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { GoalNoteCard } from "@/components/goals/goal-note-card";
import { GoalNoteForm } from "@/components/goals/goal-note-form";
import { goalNoteApi, useAddNote, useEditNote, useNoteRowActions } from "@/components/goals/goal-note-hooks";
import { GOAL_NOTE_KIND_META, NOTE_FOCUS_RING, type NoteApi, type NoteCopy, type NoteViewItem } from "@/components/goals/goal-note-kinds";
import { cn } from "@/lib/utils";
import { canModifyGoalNote } from "@/lib/goal-rules";

// Tab Learnings / Risks / Decisions ở trang chi tiết goal (như Atlassian Goals). Trang dự án dùng lại cho tab Learnings
// (EXC-1401): truyền `api` (server action của dự án) + `copy` (chữ của dự án) thay cho goalId.
export interface GoalNotesTabProps {
  /** Goal của tab — dùng server action của goal. Không cần khi truyền `api`. */
  goalId?: string;
  /** Server action riêng (vd Learnings của dự án). Có → bỏ qua goalId. */
  api?: NoteApi;
  /** Chữ riêng (mô tả, trống, câu khi không có quyền thêm). */
  copy?: NoteCopy;
  kind: GoalNoteKind;
  /** Chỉ các mục đúng `kind`, mới nhất trước. */
  notes: NoteViewItem[];
  /** Sửa được goal, hoặc PIC của KR trong goal (goals.edit_own): được THÊM mục. */
  canWrite: boolean;
  currentUserId: string;
  /** Sửa được goal: sửa, xoá, đánh dấu xử lý MỌI mục. Người khác chỉ mục của mình (goal-rules.ts canModifyGoalNote). */
  canModerate?: boolean;
  /** Luật sửa / xoá riêng cho từng mục (thay canModifyGoalNote) — vd Learning dự án: tác giả hoặc admin space. */
  canModify?: (note: NoteViewItem) => boolean;
  /** Người cho ô "Người quyết" của Decision (OGS-78). Không truyền → form Decision chỉ có tiêu đề + nội dung. */
  people?: { id: string; name: string; avatarUrl?: string | null }[];
}

/** "YYYY-MM-DD" của cột @db.Date (UTC-midnight). */
const dateYmd = (d: Date | null | undefined): string | null => (d ? new Date(d).toISOString().slice(0, 10) : null);

export function GoalNotesTab({ goalId, api, copy, kind, notes, canWrite, currentUserId, canModerate = false, canModify, people }: GoalNotesTabProps) {
  const meta = GOAL_NOTE_KIND_META[kind];
  const noteApi = useMemo(() => api ?? goalNoteApi(goalId ?? "", kind), [api, goalId, kind]);
  const add = useAddNote(noteApi, kind);
  const edit = useEditNote(noteApi);
  const rows = useNoteRowActions(noteApi, kind);
  const description = copy?.description ?? meta.description;

  if (notes.length === 0 && !add.open) {
    return <NotesEmpty kind={kind} copy={copy} canWrite={canWrite} addRef={add.buttonRef} onAdd={add.start} />;
  }

  const renderNote = (note: NoteViewItem) => (
    <li key={note.id}>
      {edit.editingId === note.id ? (
        <GoalNoteForm
          kind={kind}
          people={people}
          initial={{
            title: note.title,
            body: note.body ?? "",
            decision: { deciderId: note.decider?.id ?? null, dueDate: dateYmd(note.dueDate), reason: note.reason ?? "" },
          }}
          saving={edit.savingId === note.id}
          onSubmit={(values) => edit.submit(note.id, values)}
          onCancel={() => edit.cancel(note.id)}
        />
      ) : (
        <GoalNoteCard
          note={note}
          canWrite={canModify ? canModify(note) : canModifyGoalNote(canModerate, canWrite, note.author.id === currentUserId)}
          busy={rows.busyId === note.id}
          restoreFocus={edit.restoreFocusId === note.id}
          onEdit={() => edit.start(note.id)}
          onDelete={() => rows.askDelete(note)}
          onToggleResolved={() => rows.toggleResolved(note)}
          onDecisionStatus={noteApi.setDecisionStatus ? (status) => rows.setDecisionStatus(note, status) : undefined}
        />
      )}
    </li>
  );

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 flex-1 basis-60 text-[12px] text-slate-500">{description}</p>
        {canWrite && !add.open && <AddNoteButton ref={add.buttonRef} noun={meta.noun} onClick={add.start} />}
      </div>

      {add.open && <GoalNoteForm kind={kind} people={people} saving={add.saving} onSubmit={add.submit} onCancel={add.cancel} />}

      {notes.length > 0 &&
        (kind === "RISK" ? (
          <RiskGroups notes={notes} renderNote={renderNote} />
        ) : (
          <ul aria-label={`Danh sách ${meta.noun}`} className="space-y-2">
            {notes.map(renderNote)}
          </ul>
        ))}

      <ConfirmDialog
        open={rows.deleteTarget != null}
        title={`Xoá ${meta.noun} này?`}
        description={rows.deleteTarget ? `“${rows.deleteTarget.title}” sẽ bị xoá vĩnh viễn.` : undefined}
        confirmLabel="Xoá"
        cancelLabel="Huỷ"
        variant="danger"
        onConfirm={rows.confirmDelete}
        onCancel={rows.cancelDelete}
      />
    </div>
  );
}

function AddNoteButton({
  ref,
  noun,
  primary = false,
  className,
  onClick,
}: {
  ref?: Ref<HTMLButtonElement>;
  noun: string;
  primary?: boolean;
  className?: string;
  onClick: () => void;
}) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors",
        primary
          ? "bg-blue-600 text-white shadow-sm hover:bg-blue-700"
          : "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50",
        NOTE_FOCUS_RING,
        className,
      )}
    >
      <Plus size={14} strokeWidth={2.4} aria-hidden />
      Thêm {noun}
    </button>
  );
}

function NotesEmpty({
  kind,
  copy,
  canWrite,
  addRef,
  onAdd,
}: {
  kind: GoalNoteKind;
  copy?: NoteCopy;
  canWrite: boolean;
  addRef: Ref<HTMLButtonElement>;
  onAdd: () => void;
}) {
  const meta = GOAL_NOTE_KIND_META[kind];
  const Icon = meta.Icon;
  return (
    <div className="flex flex-col items-center px-4 py-10 text-center">
      <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-500">
        <Icon size={18} />
      </span>
      <p className="mt-3 text-[13px] font-semibold text-slate-800">{copy?.emptyTitle ?? meta.emptyTitle}</p>
      <p className="mx-auto mt-1 max-w-md text-[13px] text-slate-500">{copy?.description ?? meta.description}</p>
      {canWrite ? (
        <AddNoteButton ref={addRef} noun={meta.noun} primary className="mt-4" onClick={onAdd} />
      ) : (
        <p className="mt-3 text-[12px] text-slate-500">{copy?.noWriteHint ?? "Admin, PIC goal hoặc PIC Key Result của goal mới thêm được."}</p>
      )}
    </div>
  );
}

/** Rủi ro đang mở trước; đã xử lý xếp sau (làm mờ). Mỗi nhóm giữ thứ tự mới nhất trước. */
function RiskGroups({ notes, renderNote }: { notes: NoteViewItem[]; renderNote: (note: NoteViewItem) => ReactNode }) {
  const headingId = useId();
  const open = notes.filter((n) => n.resolvedAt == null);
  const resolved = notes.filter((n) => n.resolvedAt != null);
  if (resolved.length === 0) {
    return (
      <ul aria-label="Rủi ro đang mở" className="space-y-2">
        {open.map(renderNote)}
      </ul>
    );
  }
  return (
    <div className="space-y-4">
      <section aria-labelledby={`${headingId}-open`} className="space-y-2">
        <h3 id={`${headingId}-open`} className="text-[12px] font-medium text-slate-500">
          Đang mở ({open.length})
        </h3>
        {open.length > 0 ? (
          <ul className="space-y-2">{open.map(renderNote)}</ul>
        ) : (
          <p className="rounded-lg border border-dashed border-slate-200 px-4 py-3 text-[13px] text-slate-600">
            Không còn rủi ro nào đang mở.
          </p>
        )}
      </section>
      <section aria-labelledby={`${headingId}-resolved`} className="space-y-2">
        <h3 id={`${headingId}-resolved`} className="text-[12px] font-medium text-slate-500">
          Đã xử lý ({resolved.length})
        </h3>
        <ul className="space-y-2">{resolved.map(renderNote)}</ul>
      </section>
    </div>
  );
}
