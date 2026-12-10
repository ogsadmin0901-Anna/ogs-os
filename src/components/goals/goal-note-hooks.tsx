"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { GoalDecisionStatus, GoalNoteKind } from "@prisma/client";
import { createGoalNote, deleteGoalNote, updateGoalNote } from "@/actions/goal-notes";
import { GOAL_NOTE_KIND_META, type NoteApi, type NoteValues, type NoteViewItem } from "@/components/goals/goal-note-kinds";
import { useBizT } from "@/components/ceo/biz-locale";
import type { GoalNoteFormValues } from "@/components/goals/goal-note-form";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";

// State + thao tác của tab Learnings / Risks / Decisions: server action → toast → router.refresh()
// (danh sách mục đến từ server props của trang goal).

/** Server action Learnings / Risks / Decisions của 1 goal. */
export function goalNoteApi(goalId: string, kind: GoalNoteKind): NoteApi {
  // Decision (OGS-78): gửi kèm người quyết / hạn / lý do.
  const decision = (values: NoteValues) =>
    kind === "DECISION" && values.decision
      ? { deciderId: values.decision.deciderId, dueDate: values.decision.dueDate, reason: values.decision.reason || null }
      : {};
  return {
    create: (values) => createGoalNote({ goalId, kind, title: values.title, body: values.body || null, ...decision(values) }),
    update: (id, values) => updateGoalNote(id, { title: values.title, body: values.body || null, ...decision(values) }),
    remove: (id) => deleteGoalNote(id),
    setResolved: (id, resolved) => updateGoalNote(id, { resolved }),
    ...(kind === "DECISION" ? { setDecisionStatus: (id: string, status: GoalDecisionStatus) => updateGoalNote(id, { status }) } : {}),
  };
}

type RunMutation = (action: () => Promise<unknown>, success: string, fallbackError: string) => Promise<boolean>;

function useNoteMutation(): RunMutation {
  const router = useRouter();
  return async (action, success, fallbackError) => {
    try {
      await action();
      toast.success(success);
      router.refresh();
      return true;
    } catch (err) {
      toast.error(actionErrorMessage(err, fallbackError));
      return false;
    }
  };
}

/** Form thêm mới ở đầu tab. Đóng (lưu / huỷ / Esc) → trả focus về nút "Thêm". */
export function useAddNote(api: NoteApi, kind: GoalNoteKind) {
  const tGoalNoteKinds = useTranslations("components.goals.goalNoteKinds");
  const t = useTranslations("components.goals.goalNoteHooks");
  const run = useNoteMutation();
  const noun = GOAL_NOTE_KIND_META(tGoalNoteKinds)[kind].noun;
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (wasOpen.current && !open) buttonRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  async function submit(values: GoalNoteFormValues) {
    setSaving(true);
    const ok = await run(
      () => api.create(values),
      t("daThem", { noun }),
      t("khongThemDuoc", { noun }),
    );
    setSaving(false);
    if (ok) setOpen(false);
  }

  return { open, saving, buttonRef, start: () => setOpen(true), cancel: () => setOpen(false), submit };
}

/**
 * Sửa inline 1 mục. Chỉ đóng form của đúng mục vừa lưu (người dùng có thể đã chuyển sang sửa mục khác),
 * rồi trả focus về nút "Sửa" của mục đó.
 */
export function useEditNote(api: NoteApi) {
  const t = useTranslations("components.goals.goalNoteHooks");
  const run = useNoteMutation();
  const [state, setState] = useState<{ id: string | null; restoreFocusId: string | null }>({
    id: null,
    restoreFocusId: null,
  });
  const [savingId, setSavingId] = useState<string | null>(null);

  const start = (id: string) => setState({ id, restoreFocusId: null });
  const close = (id: string) => setState((cur) => (cur.id === id ? { id: null, restoreFocusId: id } : cur));

  async function submit(id: string, values: GoalNoteFormValues) {
    setSavingId(id);
    const ok = await run(
      () => api.update(id, values),
      t("daLuuThayDoi"),
      t("khongLuuDuocThayDoi"),
    );
    setSavingId(null);
    if (ok) close(id);
  }

  return { editingId: state.id, restoreFocusId: state.restoreFocusId, savingId, start, cancel: close, submit };
}

/** Đánh dấu đã xử lý / mở lại rủi ro, và xoá mục (sau ConfirmDialog). */
export function useNoteRowActions(api: NoteApi, kind: GoalNoteKind) {
  const tGoalNoteKinds = useTranslations("components.goals.goalNoteKinds");
  const t = useTranslations("components.goals.goalNoteHooks");
  const run = useNoteMutation();
  const { t: bt } = useBizT();
  const noun = GOAL_NOTE_KIND_META(tGoalNoteKinds)[kind].noun;
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NoteViewItem | null>(null);

  async function toggleResolved(note: NoteViewItem) {
    const resolve = note.resolvedAt == null;
    const setResolved = api.setResolved;
    if (!setResolved) return;
    setBusyId(note.id);
    await run(
      () => setResolved(note.id, resolve),
      resolve ? t("daDanhDauRuiRo") : t("daMoLaiRuiRo"),
      t("khongCapNhatDuocRui"),
    );
    setBusyId(null);
  }

  async function setDecisionStatus(note: NoteViewItem, status: GoalDecisionStatus) {
    const apply = api.setDecisionStatus;
    if (!apply) return;
    setBusyId(note.id);
    await run(() => apply(note.id, status), bt.decisionActions.changed, bt.decisionActions.failed);
    setBusyId(null);
  }

  async function confirmDelete() {
    const target = deleteTarget;
    if (!target) return;
    setDeleteTarget(null);
    setBusyId(target.id);
    await run(() => api.remove(target.id), t("daXoa", { noun }), t("khongXoaDuoc", { noun }));
    setBusyId(null);
  }

  return {
    busyId,
    deleteTarget,
    askDelete: (note: NoteViewItem) => setDeleteTarget(note),
    cancelDelete: () => setDeleteTarget(null),
    toggleResolved,
    setDecisionStatus,
    confirmDelete,
  };
}
