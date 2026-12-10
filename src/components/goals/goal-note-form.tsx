"use client";

import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { GoalNoteKind } from "@prisma/client";
import { BTN_PRIMARY, BTN_SECONDARY, MODAL_INPUT, MODAL_TEXTAREA, ModalField } from "@/components/goals/goal-modal";
import { GOAL_NOTE_KIND_META, NOTE_BODY_MAX, NOTE_FOCUS_RING, NOTE_TITLE_MAX } from "@/components/goals/goal-note-kinds";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import { CustomSelect } from "@/components/custom-select";
import { personOption } from "@/components/ui/person-option";
import { useBizT } from "@/components/ceo/biz-locale";
import type { NoteValues } from "@/components/goals/goal-note-kinds";

export type GoalNoteFormValues = NoteValues;

interface GoalNoteFormProps {
  kind: GoalNoteKind;
  /** Có → form sửa (điền sẵn); không có → form thêm mới. */
  initial?: GoalNoteFormValues;
  /** Danh sách người cho ô "Người quyết" — có (và kind = DECISION) thì hiện thêm người quyết / hạn / lý do (OGS-78). */
  people?: { id: string; name: string; avatarUrl?: string | null }[];
  saving: boolean;
  onSubmit: (values: GoalNoteFormValues) => void;
  onCancel: () => void;
}

/** Bộ đếm ký tự — chỉ hiện khi đã dùng ≥ 80% giới hạn. */
function CharCount({ length, max }: { length: number; max: number }) {
  const fmt = useFormat();
  if (length < max * 0.8) return null;
  return (
    <p className={cn("text-right text-[12px] tabular-nums", length >= max ? "font-medium text-red-600" : "text-slate-500")}>
      {fmt.number(length)}/{fmt.number(max)}
    </p>
  );
}

/** Ô chữ cao vừa nội dung cũ khi sửa (3–12 dòng), kéo giãn được. */
function initialRows(body: string | undefined): number {
  const lines = body ? body.split("\n").length + 1 : 3;
  return Math.min(12, Math.max(3, lines));
}

/**
 * Form inline thêm / sửa learning · rủi ro · quyết định.
 * Enter ở tiêu đề → xuống ô nội dung; Cmd/Ctrl+Enter lưu; Esc huỷ.
 */
export function GoalNoteForm({ kind, initial, people, saving, onSubmit, onCancel }: GoalNoteFormProps) {
  const tGoalNoteKinds = useTranslations("components.goals.goalNoteKinds");
  const t = useTranslations("components.goals.goalNoteForm");
  const { t: bt } = useBizT();
  const withDecision = kind === "DECISION" && people != null;
  const [deciderId, setDeciderId] = useState(initial?.decision?.deciderId ?? "");
  const [dueDate, setDueDate] = useState(initial?.decision?.dueDate ?? "");
  const [reason, setReason] = useState(initial?.decision?.reason ?? "");
  const meta = GOAL_NOTE_KIND_META(tGoalNoteKinds)[kind];
  const uid = useId();
  const titleRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [error, setError] = useState<string | null>(null);
  const isEdit = initial != null;

  function submit() {
    if (saving) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setError(t("nhapTieuDe"));
      titleRef.current?.focus();
      return;
    }
    onSubmit({
      title: trimmed,
      body,
      ...(withDecision ? { decision: { deciderId: deciderId || null, dueDate: dueDate || null, reason } } : {}),
    });
  }

  function handleFormKeyDown(e: KeyboardEvent<HTMLFormElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (!saving) onCancel();
    }
  }

  function handleTitleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter" || e.metaKey || e.ctrlKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    bodyRef.current?.focus();
  }

  return (
    <form
      aria-label={isEdit ? t("sua", { noun: meta.noun }) : t("them", { noun: meta.noun })}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={handleFormKeyDown}
      className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3"
    >
      <ModalField label={t("tieuDe")} htmlFor={`${uid}-title`} required>
        <input
          id={`${uid}-title`}
          ref={titleRef}
          autoFocus
          value={title}
          maxLength={NOTE_TITLE_MAX}
          readOnly={saving}
          onChange={(e) => {
            setTitle(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={handleTitleKeyDown}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${uid}-error` : undefined}
          placeholder={meta.titlePlaceholder}
          className={cn(MODAL_INPUT, error && "border-red-400")}
        />
        {error && (
          <p id={`${uid}-error`} role="alert" className="text-[12px] font-medium text-red-600">
            {error}
          </p>
        )}
        <CharCount length={title.length} max={NOTE_TITLE_MAX} />
      </ModalField>

      <ModalField label={t("noiDung")} htmlFor={`${uid}-body`}>
        <textarea
          id={`${uid}-body`}
          ref={bodyRef}
          rows={initialRows(initial?.body)}
          value={body}
          maxLength={NOTE_BODY_MAX}
          readOnly={saving}
          onChange={(e) => setBody(e.target.value)}
          placeholder={meta.bodyPlaceholder}
          className={MODAL_TEXTAREA}
        />
        <CharCount length={body.length} max={NOTE_BODY_MAX} />
      </ModalField>

      {withDecision && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <ModalField label={bt.decisionForm.decider} labelId={`${uid}-decider`}>
              <CustomSelect
                aria-labelledby={`${uid}-decider`}
                value={deciderId}
                onChange={setDeciderId}
                disabled={saving}
                options={[{ value: "", label: bt.decisionForm.noDecider }, ...people.map((p) => personOption(p))]}
              />
            </ModalField>
            <ModalField label={bt.decisionForm.due} htmlFor={`${uid}-due`}>
              <input
                id={`${uid}-due`}
                type="date"
                value={dueDate}
                readOnly={saving}
                onChange={(e) => setDueDate(e.target.value)}
                className={MODAL_INPUT}
              />
            </ModalField>
          </div>
          <ModalField label={bt.decisionForm.reason} htmlFor={`${uid}-reason`}>
            <textarea
              id={`${uid}-reason`}
              rows={2}
              value={reason}
              maxLength={NOTE_BODY_MAX}
              readOnly={saving}
              onChange={(e) => setReason(e.target.value)}
              placeholder={bt.decisionForm.reasonPlaceholder}
              className={MODAL_TEXTAREA}
            />
          </ModalField>
        </>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="hidden text-[12px] text-slate-500 sm:inline">{t("ctrlEnterDeLuuEsc")}</span>
        <button type="button" onClick={onCancel} disabled={saving} className={cn(BTN_SECONDARY, "ml-auto", NOTE_FOCUS_RING)}>
          {t("huy")}
        </button>
        <button type="submit" disabled={saving} className={cn(BTN_PRIMARY, NOTE_FOCUS_RING)}>
          {saving ? t("dangLuu") : t("luu")}
        </button>
      </div>
    </form>
  );
}
