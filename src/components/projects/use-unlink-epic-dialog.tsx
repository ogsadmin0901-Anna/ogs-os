"use client";

import { useState } from "react";
import { toast } from "sonner";
import { unlinkProjectEpic } from "@/actions/projects";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toastActionError } from "@/lib/toast-helpers";
import { useTranslations } from "next-intl";

// Hộp "Bỏ epic khỏi dự án?" dùng chung cho chỗ không có sẵn ProjectDetail (menu ⋯ của epic trên Timeline dự án — owner 2026-11-27).
// Cùng câu với Kế hoạch / danh sách Projects (plan/group-section.tsx, project-row-tasks.tsx). Server vẫn kiểm quyền (unlinkProjectEpic).

interface UnlinkTarget {
  id: string;
  title: string;
}

/** request(epic) mở hộp xác nhận; `dialog` đặt 1 lần trong cây. Bỏ xong → onDone (vd router.refresh). */
export function useUnlinkEpicDialog(projectId: string | null, onDone: () => void) {
  const t = useTranslations("components.projects.useUnlinkEpicDialog");
  const [target, setTarget] = useState<UnlinkTarget | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (!projectId || !target) return;
    setBusy(true);
    try {
      await unlinkProjectEpic({ projectId, epicId: target.id });
      toast.success(t("daBoEpicKhoiDu", { title: target.title }));
      setTarget(null);
      onDone();
    } catch (err) {
      toastActionError(err, t("khongBoDuocEpicKhoi"));
    } finally {
      setBusy(false);
    }
  }

  const dialog = (
    <ConfirmDialog
      open={target !== null}
      variant="danger"
      title={t("boEpicKhoiDuAn", { value: target?.title ?? "" })}
      description={t("epicVaCacViecBen")}
      confirmLabel={t("boKhoiDuAn")}
      cancelLabel={t("huy")}
      busy={busy}
      busyLabel={t("dangBo")}
      onConfirm={() => void confirm()}
      onCancel={() => setTarget(null)}
    />
  );

  return { request: (epic: UnlinkTarget) => setTarget(epic), dialog };
}
