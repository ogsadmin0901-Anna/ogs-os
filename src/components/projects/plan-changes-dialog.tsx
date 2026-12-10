"use client";

import { useId, useState } from "react";
import { requestProjectPlanChanges } from "@/actions/project-plan";
import { GoalModal } from "@/components/goals/goal-modal";
import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import { PLAN_NOTE_MAX } from "@/lib/projects/plan";
import { FIELD_LABEL } from "./project-fields";
import { SECONDARY_BUTTON, SUBMIT_BUTTON, TEXTAREA } from "./project-ui";
import { useProjectAction } from "./use-project-action";
import { useTranslations } from "next-intl";

// Hộp ghi góp ý cho Agent PO (bắt buộc nhập): "Góp ý" 1 việc PO đề xuất (plan/plan-review-controls.tsx) và "Nhờ PO đề xuất thêm / sửa" cả
// dự án (PlanChangesDialog). Mở qua GoalModal (createPortal ra document.body).

export interface PlanNoteDialogProps {
  title: string;
  subtitle: string;
  placeholder: string;
  submitLabel: string;
  /** Gửi góp ý; true = xong (đóng hộp). */
  onSubmit: (note: string) => Promise<boolean>;
  busy: boolean;
  onClose: () => void;
}

export function PlanNoteDialog({ title, subtitle, placeholder, submitLabel, onSubmit, busy, onClose }: PlanNoteDialogProps) {
  const t = useTranslations("components.projects.planChangesDialog");
  const formId = useId();
  const noteId = useId();
  const errorId = useId();
  const [note, setNote] = useState("");
  const [showError, setShowError] = useState(false);
  const empty = note.trim().length === 0;

  const close = () => {
    if (!busy) onClose();
  };
  const send = async () => {
    if (busy) return;
    if (empty) {
      setShowError(true);
      return;
    }
    if (await onSubmit(note.trim())) onClose();
  };

  return (
    <GoalModal
      open
      title={title}
      subtitle={subtitle}
      onClose={close}
      footer={
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={close} className={SECONDARY_BUTTON}>
            {t("huy")}
          </button>
          <button type="submit" form={formId} disabled={busy} className={SUBMIT_BUTTON}>
            {busy ? t("dangGui") : submitLabel}
          </button>
        </div>
      }
    >
      <form
        id={formId}
        data-plan-changes-form
        className="space-y-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label htmlFor={noteId} className={FIELD_LABEL}>
          {t("gopYChoAgentPO")}
        </label>
        <AutoGrowTextarea
          id={noteId}
          autoFocus
          minRows={5}
          maxLength={PLAN_NOTE_MAX}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            if (showError) setShowError(false);
          }}
          aria-invalid={(showError && empty) || undefined}
          aria-describedby={showError && empty ? errorId : undefined}
          placeholder={placeholder}
          className={TEXTAREA}
        />
        {showError && empty && (
          <p id={errorId} role="alert" className="text-[12px] font-medium text-rose-700">
            {t("nhapGopYDeAgent")}
          </p>
        )}
      </form>
    </GoalModal>
  );
}

/** "Nhờ PO đề xuất thêm / sửa": góp ý cho cả dự án → Agent PO lên lượt đề xuất mới (việc đã có giữ nguyên). */
export function PlanChangesDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const t = useTranslations("components.projects.planChangesDialog");
  const { busy, run } = useProjectAction();
  return (
    <PlanNoteDialog
      title={t("nhoPODeXuatThem")}
      subtitle={t("agentPODocGopY")}
      placeholder={t("vDChiTieuDoanhThu")}
      submitLabel={t("guiChoAgentPO")}
      busy={busy}
      onClose={onClose}
      onSubmit={(note) =>
        run(() => requestProjectPlanChanges({ projectId, note }), {
          ok: t("daGuiGopYCho"),
          fail: t("khongGuiDuocGopY"),
        })
      }
    />
  );
}
