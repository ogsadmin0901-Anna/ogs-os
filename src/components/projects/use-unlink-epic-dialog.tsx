"use client";

import { useState } from "react";
import { toast } from "sonner";
import { unlinkProjectEpic } from "@/actions/projects";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { toastActionError } from "@/lib/toast-helpers";

// Hộp "Bỏ epic khỏi dự án?" dùng chung cho chỗ không có sẵn ProjectDetail (menu ⋯ của epic trên Timeline dự án — owner 2026-11-27).
// Cùng câu với Kế hoạch / danh sách Projects (plan/group-section.tsx, project-row-tasks.tsx). Server vẫn kiểm quyền (unlinkProjectEpic).

interface UnlinkTarget {
  id: string;
  title: string;
}

/** request(epic) mở hộp xác nhận; `dialog` đặt 1 lần trong cây. Bỏ xong → onDone (vd router.refresh). */
export function useUnlinkEpicDialog(projectId: string | null, onDone: () => void) {
  const [target, setTarget] = useState<UnlinkTarget | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    if (!projectId || !target) return;
    setBusy(true);
    try {
      await unlinkProjectEpic({ projectId, epicId: target.id });
      toast.success(`Đã bỏ epic “${target.title}” khỏi dự án`);
      setTarget(null);
      onDone();
    } catch (err) {
      toastActionError(err, "Không bỏ được epic khỏi dự án");
    } finally {
      setBusy(false);
    }
  }

  const dialog = (
    <ConfirmDialog
      open={target !== null}
      variant="danger"
      title={`Bỏ epic “${target?.title ?? ""}” khỏi dự án?`}
      description="Epic và các việc bên trong vẫn giữ nguyên ở Backlog và Timeline, chỉ không còn hiện trong dự án này."
      confirmLabel="Bỏ khỏi dự án"
      cancelLabel="Huỷ"
      busy={busy}
      busyLabel="Đang bỏ…"
      onConfirm={() => void confirm()}
      onCancel={() => setTarget(null)}
    />
  );

  return { request: (epic: UnlinkTarget) => setTarget(epic), dialog };
}
