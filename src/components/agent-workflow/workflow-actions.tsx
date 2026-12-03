"use client";

import { useState } from "react";
import { duplicateWorkflow, setWorkflowArchived } from "@/actions/agent-workflow";
import { cn } from "@/lib/utils";
import { defaultForText } from "@/lib/agent/workflow-choice-model";
import type { WorkflowSummaryView } from "@/lib/agent/workflow-view";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FOCUS } from "@/components/agent-training/training-ui";
import { toastActionError } from "@/lib/toast-helpers";

// Nút Sửa thông tin · Nhân bản · Lưu trữ / Bỏ lưu trữ của 1 quy trình (dòng danh sách + đầu sơ đồ). Lưu trữ hỏi lại: thôi làm mặc định,
// không chọn được nữa — việc đã chọn vẫn chạy theo.

const LINK = cn("rounded px-1 text-[12px] font-medium text-blue-700 hover:underline disabled:cursor-not-allowed disabled:opacity-50", FOCUS);

interface WorkflowActionsProps {
  workflow: WorkflowSummaryView;
  onEdit: () => void;
  onDuplicated: (id: string) => void;
  onChanged: () => void;
}

export function WorkflowActions({ workflow, onEdit, onDuplicated, onChanged }: WorkflowActionsProps) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function duplicate() {
    setBusy(true);
    try {
      onDuplicated(await duplicateWorkflow({ workflowId: workflow.id }));
    } catch (err) {
      toastActionError(err, "Không nhân bản được");
    } finally {
      setBusy(false);
    }
  }

  async function archive(archived: boolean) {
    setBusy(true);
    try {
      await setWorkflowArchived({ workflowId: workflow.id, archived, expectedUpdatedAt: workflow.updatedAt });
      setConfirming(false);
      onChanged();
    } catch (err) {
      setConfirming(false);
      toastActionError(err, "Không lưu được, thử lại");
    } finally {
      setBusy(false);
    }
  }

  const archiveNote =
    `Quy trình “${workflow.name}” sẽ không chọn được nữa` +
    (workflow.defaultFor.length > 0 ? ` và thôi là mặc định cho ${defaultForText(workflow.defaultFor)} (việc loại đó theo quy trình mặc định khác, hoặc quy trình dựng sẵn)` : "") +
    `.\n${workflow.running > 0 ? `${workflow.running} việc đang chạy theo quy trình này vẫn chạy tiếp như cũ.` : "Không có việc nào đang chạy theo quy trình này."}`;

  return (
    <span className="inline-flex flex-wrap items-center gap-x-1.5">
      <button type="button" onClick={onEdit} disabled={busy} className={LINK}>
        Sửa thông tin
      </button>
      <span aria-hidden className="text-slate-300">·</span>
      <button type="button" onClick={() => void duplicate()} disabled={busy} className={LINK}>
        Nhân bản
      </button>
      <span aria-hidden className="text-slate-300">·</span>
      {workflow.archived ? (
        <button type="button" onClick={() => void archive(false)} disabled={busy} className={LINK}>
          Bỏ lưu trữ
        </button>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} disabled={busy} className={cn(LINK, "text-slate-600")}>
          Lưu trữ
        </button>
      )}
      <ConfirmDialog
        open={confirming}
        title="Lưu trữ quy trình?"
        description={archiveNote}
        confirmLabel="Lưu trữ"
        cancelLabel="Huỷ"
        variant="default"
        busy={busy}
        busyLabel="Đang lưu…"
        onConfirm={() => void archive(true)}
        onCancel={() => setConfirming(false)}
      />
    </span>
  );
}
