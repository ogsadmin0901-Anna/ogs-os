"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { getWorkflowBoard } from "@/actions/agent-workflow";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import { WORKFLOW_PATH } from "@/lib/agent-training/hub";
import { WORKFLOW_TYPE_LABEL, stepTitleOf } from "@/lib/agent/workflow-model";
import type { WorkflowBoardView, WorkflowSummaryView } from "@/lib/agent/workflow-view";
import { clockLabel } from "@/lib/agent/live-model";
import { FOCUS } from "@/components/agent-training/training-ui";
import { NEEDS_HUMAN_SELECTION, WorkflowDiagram, type DiagramSelection } from "./workflow-diagram";
import { StepEditor, type EditorTarget } from "./step-editor";
import { StepItems } from "./step-items";
import { WorkflowHistory } from "./workflow-history";
import { WorkflowActions } from "./workflow-actions";
import { WorkflowMetaEditor } from "./workflow-meta-editor";
import { workflowHref } from "./workflow-list";

// Sơ đồ 1 quy trình (Users → Agent AI → Quy trình → bấm tên): thông tin quy trình (Dùng khi, mặc định cho), sơ đồ các bước (trực tiếp,
// chỉ việc đang chạy theo quy trình này, tự làm mới ~30 giây), bấm thẻ bước để sửa, bấm số việc để xem việc ở bước đó, lịch sử lưu +
// khôi phục. Dữ liệu: actions/agent-workflow.ts.

const REFRESH_MS = 30_000;

export function WorkflowBoard({ initial }: { initial: WorkflowBoardView }) {
  const router = useRouter();
  const [board, setBoard] = useState(initial);
  const [editing, setEditing] = useState<EditorTarget | null>(null);
  const [editingMeta, setEditingMeta] = useState<WorkflowSummaryView | null>(null);
  const [listing, setListing] = useState<DiagramSelection | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const busyRef = useRef(false);
  useEffect(() => {
    busyRef.current = editing !== null || editingMeta !== null;
  }, [editing, editingMeta]);

  const workflowId = initial.workflow.id;
  const refresh = useCallback(async () => {
    try {
      setBoard(await getWorkflowBoard(workflowId));
      setRefreshError(null);
    } catch (err) {
      setRefreshError(actionErrorMessage(err, "Không làm mới được — số liệu có thể đã cũ"));
    }
  }, [workflowId]);

  // Tự làm mới khi tab đang mở; không làm mới lúc đang sửa (panel giữ bản người đang sửa).
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && !busyRef.current) void refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const listedStep = listing && listing !== NEEDS_HUMAN_SELECTION ? board.steps.list.find((e) => e.id === listing) : undefined;
  const listTitle = listing === NEEDS_HUMAN_SELECTION ? "Việc đang cần người" : listedStep ? `Việc đang ở bước ${stepTitleOf(listedStep)}` : "";
  const listItems = listing === NEEDS_HUMAN_SELECTION ? board.needsHuman : listing ? (board.live[listing] ?? null) : null;
  const wf = board.workflow;
  const now = new Date(board.now);

  return (
    <div className="space-y-4">
      <nav aria-label="Đường dẫn" className="text-[12px] text-slate-500">
        <Link href={WORKFLOW_PATH} className={cn("rounded font-medium text-blue-700 hover:underline", FOCUS)}>
          Quy trình
        </Link>
        <span aria-hidden className="mx-1.5 text-slate-300">/</span>
        <span className="text-slate-700">{wf.name}</span>
      </nav>

      <header className="rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <h2 className="flex flex-wrap items-center gap-2 text-[17px] font-semibold text-slate-900">
              {wf.name}
              {wf.archived && (
                <span className="rounded-full border border-slate-200 bg-slate-100 px-1.5 py-px text-[11px] font-semibold text-slate-600">Đã lưu trữ</span>
              )}
            </h2>
            <p className="text-[13px] text-slate-600">
              <span className="font-medium text-slate-700">Dùng khi:</span> {wf.whenToUse || <span className="text-slate-400">chưa viết</span>}
            </p>
            <p className="text-[12px] text-slate-500">
              Tự áp khi chưa chọn: {wf.defaultFor.length > 0 ? wf.defaultFor.map((t) => WORKFLOW_TYPE_LABEL[t]).join(", ") : "không loại nào"} ·{" "}
              <span className="tabular-nums">{wf.running}</span> việc đang chạy
              {wf.updatedBy && (
                <>
                  {" "}· {wf.updatedBy} sửa lúc <span className="tabular-nums">{clockLabel(wf.updatedAt, now)}</span>
                </>
              )}
              {" "}· cập nhật <span className="tabular-nums">{clockLabel(board.now, now)}</span>
            </p>
          </div>
          {board.canEdit && (
            <WorkflowActions
              workflow={wf}
              onEdit={() => setEditingMeta(wf)}
              onDuplicated={(id) => router.push(workflowHref(id))}
              onChanged={refresh}
            />
          )}
        </div>
      </header>
      {refreshError && (
        <p role="status" className="text-[12px] text-amber-700">
          {refreshError}
        </p>
      )}

      <WorkflowDiagram
        board={board}
        selected={listing}
        onEdit={(id) => setEditing({ mode: "edit", id })}
        onAdd={(after) => setEditing({ mode: "add", after })}
        onShowItems={(key) => setListing((cur) => (cur === key ? null : key))}
      />

      {listing && listItems && (
        <StepItems title={listTitle} count={listItems.count} items={listItems.items} now={board.now} onClose={() => setListing(null)} />
      )}

      <WorkflowHistory board={board} onRestored={refresh} />

      <StepEditor board={board} target={editing} onClose={() => setEditing(null)} onSaved={refresh} />
      <WorkflowMetaEditor target={editingMeta} defaultOwners={board.defaultOwners} onClose={() => setEditingMeta(null)} onSaved={() => void refresh()} />
    </div>
  );
}
