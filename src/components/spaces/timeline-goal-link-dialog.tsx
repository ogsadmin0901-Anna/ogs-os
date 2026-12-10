"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { setEpicGoal } from "@/actions/goal-epics";
import { GoalModal } from "@/components/goals/goal-modal";
import { GoalPickerMenu } from "@/components/goals/goal-picker-menu";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";

export interface GoalLinkEpic {
  id: string;
  title: string;
  goal?: { id: string; title: string } | null;
}

/** Popup "Gắn goal" cho 1 epic trên Timeline (mở từ menu "…" của epic). Chọn → setEpicGoal → refresh. */
export function TimelineGoalLinkDialog({ epic, onClose }: { epic: GoalLinkEpic; onClose: () => void }) {
  const t = useTranslations("components.spaces.timelineGoalLinkDialog");
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const currentId = epic.goal?.id ?? null;

  async function pick(goalId: string | null) {
    if (goalId === currentId) { onClose(); return; }
    setSaving(true);
    try {
      await setEpicGoal(epic.id, goalId);
      toast.success(goalId ? t("daGanGoalChoEpic") : t("daGoGoalKhoiEpic"));
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongDoiDuocGoalCua")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal open title={t("ganGoal")} subtitle={t("epic", { title: epic.title })} onClose={onClose} width="max-w-md">
      {/* Tràn sát mép popup như một dropdown lớn */}
      <div className="-mx-5 -my-4">
        <GoalPickerMenu currentId={currentId} onPick={pick} onClose={onClose} disabled={saving} />
      </div>
    </GoalModal>
  );
}
