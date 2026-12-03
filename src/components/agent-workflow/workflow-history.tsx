"use client";

import { useState } from "react";
import { restoreWorkflow } from "@/actions/agent-workflow";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import { clockLabel } from "@/lib/agent/live-model";
import type { WorkflowBoardView, WorkflowHistoryView } from "@/lib/agent/workflow-view";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { RoleSection } from "@/components/agent-training/role-ui";
import { FOCUS } from "@/components/agent-training/training-ui";

// Lịch sử lưu quy trình của loại đang xem (ai, lúc nào, ghi chú, tóm tắt) + "Khôi phục bản này" (lưu lại bản đó, ghi thêm 1 dòng lịch sử).

interface WorkflowHistoryProps {
  board: WorkflowBoardView;
  onRestored: () => void;
}

export function WorkflowHistory({ board, onRestored }: WorkflowHistoryProps) {
  const [target, setTarget] = useState<WorkflowHistoryView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const now = new Date(board.now);

  async function restore() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await restoreWorkflow({ historyId: target.id, expectedUpdatedAt: board.updatedAt });
      setTarget(null);
      onRestored();
    } catch (err) {
      setTarget(null);
      setError(actionErrorMessage(err, "Không khôi phục được, thử lại"));
    } finally {
      setBusy(false);
    }
  }

  const restoresNoApprover = target?.summary.includes("Người duyệt code") ?? false;

  return (
    <RoleSection title={`Lịch sử sửa · ${board.workflow.name}`}>
      {error && (
        <p role="alert" className="mb-2 text-[13px] text-red-600">
          {error}
        </p>
      )}
      {board.history.length === 0 ? (
        <p className="text-[13px] text-slate-500">Chưa ai sửa quy trình này.</p>
      ) : (
        <ol className="divide-y divide-slate-100">
          {board.history.map((h, i) => (
            <li key={h.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2 text-[13px]">
              <div className="min-w-0 flex-1">
                <p className="text-slate-800">
                  <span className="font-medium">{h.createdBy}</span>{" "}
                  <span className="text-[12px] tabular-nums text-slate-500">· {clockLabel(h.createdAt, now)}</span>
                  {i === 0 && (
                    <span className="ml-2 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-px text-[11px] font-semibold text-emerald-700">
                      Đang dùng
                    </span>
                  )}
                </p>
                {h.note && <p className="text-slate-700">{h.note}</p>}
                <p className="text-[12px] text-slate-500">{h.summary}</p>
              </div>
              {board.canEdit && !h.current && (
                <button
                  type="button"
                  onClick={() => setTarget(h)}
                  className={cn("shrink-0 rounded text-[12px] font-medium text-blue-700 hover:underline", FOCUS)}
                >
                  Khôi phục bản này
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      <ConfirmDialog
        open={target !== null}
        title="Khôi phục bản này?"
        description={
          target
            ? `Quy trình “${board.workflow.name}” sẽ thành: ${target.summary}.` +
              (restoresNoApprover ? "\nBản này tắt bước người duyệt — agent sẽ tự gộp code vào nhánh dev mà không ai duyệt." : "")
            : undefined
        }
        confirmLabel="Khôi phục"
        cancelLabel="Huỷ"
        variant={restoresNoApprover ? "danger" : "default"}
        busy={busy}
        busyLabel="Đang khôi phục…"
        onConfirm={() => void restore()}
        onCancel={() => setTarget(null)}
      />
    </RoleSection>
  );
}
