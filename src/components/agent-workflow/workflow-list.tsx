"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { getWorkflowList } from "@/actions/agent-workflow";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import { WORKFLOW_PATH } from "@/lib/agent-training/hub";
import { WORKFLOW_TYPE_LABEL } from "@/lib/agent/workflow-model";
import type { WorkflowListView, WorkflowSummaryView } from "@/lib/agent/workflow-view";
import { clockLabel } from "@/lib/agent/live-model";
import { FOCUS, PRIMARY_BUTTON } from "@/components/agent-training/training-ui";
import { WorkflowActions } from "./workflow-actions";
import { WorkflowMetaEditor } from "./workflow-meta-editor";

// Tab "Quy trình" (Users → Agent AI): danh sách quy trình có tên — tên, Dùng khi, mặc định cho loại việc nào, số việc đang chạy. Bấm tên
// → sơ đồ bước của quy trình đó (?id=…). Tạo / Nhân bản / Sửa thông tin / Lưu trữ. Tự làm mới ~30 giây. Dữ liệu: actions/agent-workflow.ts.

const REFRESH_MS = 30_000;

export const workflowHref = (id: string) => `${WORKFLOW_PATH}?id=${encodeURIComponent(id)}`;

export function WorkflowList({ initial }: { initial: WorkflowListView }) {
  const router = useRouter();
  const [list, setList] = useState(initial);
  const [editing, setEditing] = useState<WorkflowSummaryView | "new" | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setList(await getWorkflowList());
      setRefreshError(null);
    } catch (err) {
      setRefreshError(actionErrorMessage(err, "Không làm mới được — số liệu có thể đã cũ"));
    }
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && editing === null) void refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh, editing]);

  const active = list.workflows.filter((w) => !w.archived);
  const archived = list.workflows.filter((w) => w.archived);
  const now = new Date(list.now);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-2xl text-[13px] text-slate-600">
          Mỗi việc chạy theo 1 quy trình: người chọn trên việc (ô “Quy trình”), không thì agent chọn theo “Dùng khi”, không nữa thì tự áp
          quy trình mặc định của loại việc. Quy trình nào cũng chọn được cho mọi loại việc — cột “Tự áp khi chưa chọn” chỉ là mặc định.
        </p>
        {list.canEdit && (
          <button type="button" onClick={() => setEditing("new")} className={PRIMARY_BUTTON}>
            Tạo quy trình
          </button>
        )}
      </div>
      {refreshError && (
        <p role="status" className="text-[12px] text-amber-700">
          {refreshError}
        </p>
      )}

      <WorkflowTable rows={active} canEdit={list.canEdit} now={now} onEdit={setEditing} onDuplicated={(id) => router.push(workflowHref(id))} onChanged={refresh} />

      {list.builtinRunning > 0 && (
        <p className="text-[12px] text-slate-500">
          <span className="tabular-nums">{list.builtinRunning}</span> việc đang theo quy trình dựng sẵn (loại việc chưa có quy trình mặc định
          nào) — đủ các bước như trước khi có quy trình.
        </p>
      )}

      {archived.length > 0 && (
        <details className="group rounded-xl border border-slate-200 bg-white">
          <summary className={cn("cursor-pointer select-none px-4 py-2.5 text-[13px] font-semibold text-slate-700", FOCUS)}>
            Đã lưu trữ <span className="ml-1 rounded-full bg-slate-100 px-1.5 text-[11px] tabular-nums text-slate-600">{archived.length}</span>
          </summary>
          <div className="border-t border-slate-100 p-2">
            <WorkflowTable rows={archived} canEdit={list.canEdit} now={now} onEdit={setEditing} onDuplicated={(id) => router.push(workflowHref(id))} onChanged={refresh} />
          </div>
        </details>
      )}

      <WorkflowMetaEditor
        target={editing}
        defaultOwners={list.defaultOwners}
        onClose={() => setEditing(null)}
        onSaved={(id) => {
          if (editing === "new") router.push(workflowHref(id));
          else void refresh();
        }}
      />
    </div>
  );
}

interface WorkflowTableProps {
  rows: WorkflowSummaryView[];
  canEdit: boolean;
  now: Date;
  onEdit: (w: WorkflowSummaryView) => void;
  onDuplicated: (id: string) => void;
  onChanged: () => void;
}

function WorkflowTable({ rows, canEdit, now, onEdit, onDuplicated, onChanged }: WorkflowTableProps) {
  if (rows.length === 0) {
    return <p className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-[13px] text-slate-500">Chưa có quy trình nào.</p>;
  }
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[720px] text-left text-[13px]">
        <thead className="border-b border-slate-100 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          <tr>
            <th scope="col" className="px-4 py-2">Quy trình</th>
            <th scope="col" className="px-3 py-2">Dùng khi</th>
            <th scope="col" className="px-3 py-2" title="Việc thuộc loại này chưa ai chọn quy trình thì tự theo quy trình này. Quy trình nào cũng chọn được cho mọi loại việc.">Tự áp khi chưa chọn</th>
            <th scope="col" className="px-3 py-2 text-right">Đang chạy</th>
            {canEdit && <th scope="col" className="px-4 py-2 text-right"><span className="sr-only">Thao tác</span></th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((w) => (
            <tr key={w.id} className="align-top hover:bg-slate-50/60">
              <td className="px-4 py-2.5">
                <Link href={workflowHref(w.id)} className={cn("rounded font-semibold text-slate-900 hover:text-blue-700 hover:underline", FOCUS)}>
                  {w.name}
                </Link>
                <p className="text-[12px] text-slate-500">{w.summary}</p>
                {w.updatedBy && (
                  <p className="text-[11px] text-slate-400">
                    {w.updatedBy} sửa · <span className="tabular-nums">{clockLabel(w.updatedAt, now)}</span>
                  </p>
                )}
              </td>
              <td className="max-w-[320px] px-3 py-2.5 text-slate-600">{w.whenToUse || <span className="text-slate-400">Chưa viết</span>}</td>
              <td className="px-3 py-2.5">
                {w.defaultFor.length === 0 ? (
                  <span className="text-slate-400">—</span>
                ) : (
                  <span className="flex flex-wrap gap-1">
                    {w.defaultFor.map((t) => (
                      <span key={t} className="rounded-md border border-blue-200 bg-blue-50 px-1.5 py-px text-[11px] font-semibold text-blue-700">
                        {WORKFLOW_TYPE_LABEL[t]}
                      </span>
                    ))}
                  </span>
                )}
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums">
                <Link href={workflowHref(w.id)} className={cn("rounded font-medium text-slate-700 hover:text-blue-700 hover:underline", FOCUS)}>
                  {w.running} việc
                </Link>
              </td>
              {canEdit && (
                <td className="whitespace-nowrap px-4 py-2.5 text-right">
                  <WorkflowActions workflow={w} onEdit={() => onEdit(w)} onDuplicated={onDuplicated} onChanged={onChanged} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
