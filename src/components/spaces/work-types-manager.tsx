"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { createWorkItemType, updateWorkItemType, deleteWorkItemType } from "@/actions/spaces";
import { actionErrorMessage } from "@/lib/action-error";

const PRESET_COLORS = [
  "#3b82f6", "#6366f1", "#8b5cf6", "#a855f7",
  "#ec4899", "#ef4444", "#f97316", "#eab308",
  "#22c55e", "#14b8a6", "#06b6d4", "#64748b",
];

const PRESET_ICONS = [
  "📋", "📖", "✅", "🐛", "🔧", "💡", "🎯", "🚀",
  "📦", "🔬", "🛡️", "⚡", "📝", "🎨", "🏗️", "📊",
];

interface WorkItemType {
  id: string;
  name: string;
  icon: string;
  color: string;
  sortOrder: number;
  workflowStatuses?: string | null;
  requireEvidence?: boolean;
}

export function WorkTypesManager({ workItemTypes, spaceId }: {
  workItemTypes: WorkItemType[];
  spaceId: string;
}) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<{ id: string; name: string } | null>(null);

  // Form state
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("📋");
  const [color, setColor] = useState("#3b82f6");
  const [statuses, setStatuses] = useState("TODO, IN_PROGRESS, DONE");
  const [requireEvidence, setRequireEvidence] = useState(false);

  function resetForm() {
    setName(""); setIcon("📋"); setColor("#3b82f6"); setStatuses("TODO, IN_PROGRESS, DONE"); setRequireEvidence(false);
  }

  function startEdit(wt: WorkItemType) {
    setEditingId(wt.id);
    setName(wt.name);
    setIcon(wt.icon);
    setColor(wt.color);
    const parsed = wt.workflowStatuses ? (() => { try { return JSON.parse(wt.workflowStatuses); } catch { return null; } })() : null;
    setStatuses(Array.isArray(parsed) ? parsed.join(", ") : "TODO, IN_PROGRESS, DONE");
    setRequireEvidence(wt.requireEvidence ?? false);
    setAdding(false);
  }

  function startAdd() {
    resetForm();
    setAdding(true);
    setEditingId(null);
  }

  async function handleSave() {
    if (!name.trim()) { toast.error("Name is required"); return; }
    const statusList = statuses.split(",").map((s) => s.trim()).filter(Boolean);
    const workflowStatuses = statusList.length > 0 ? JSON.stringify(statusList) : null;

    try {
      if (editingId) {
        await updateWorkItemType(editingId, { name: name.trim(), icon, color, workflowStatuses, requireEvidence });
        toast.success("Work type updated");
      } else {
        await createWorkItemType({ spaceId, name: name.trim(), icon, color, workflowStatuses, requireEvidence });
        toast.success("Work type created");
      }
      setAdding(false); setEditingId(null); resetForm();
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, "Không lưu được loại việc")); }
  }

  async function handleDelete(id: string) {
    setConfirmTarget(null);
    try {
      await deleteWorkItemType(id);
      toast.success("Work type deleted");
      router.refresh();
    } catch { toast.error("Failed to delete"); }
  }

  const isEditing = adding || editingId;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-slate-400">{workItemTypes.length} work types</span>
        <button onClick={startAdd}
          className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
          Add work type
        </button>
      </div>

      {/* Add/Edit form */}
      {isEditing && (
        <div className="rounded-lg border border-blue-200 bg-blue-50/30 p-4 space-y-3">
          <h4 className="text-[13px] font-semibold text-slate-800">{editingId ? "Edit Work Type" : "New Work Type"}</h4>

          {/* Name */}
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full max-w-xs rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400"
              placeholder="e.g. Story, Task, Bug, Epic" />
          </div>

          {/* Icon picker */}
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">Icon</label>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {PRESET_ICONS.map((ic) => (
                <button key={ic} onClick={() => setIcon(ic)}
                  className={`flex h-8 w-8 items-center justify-center rounded-md border text-[16px] transition-colors ${
                    icon === ic ? "border-blue-400 bg-blue-50 ring-1 ring-blue-400" : "border-slate-200 hover:bg-slate-50"
                  }`}>
                  {ic}
                </button>
              ))}
            </div>
          </div>

          {/* Color picker */}
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">Color</label>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {PRESET_COLORS.map((c) => (
                <button key={c} onClick={() => setColor(c)}
                  className={`h-7 w-7 rounded-full border-2 transition-all ${
                    color === c ? "border-slate-800 scale-110" : "border-transparent hover:scale-105"
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          {/* Workflow statuses */}
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">Workflow statuses (comma separated)</label>
            <input value={statuses} onChange={(e) => setStatuses(e.target.value)}
              placeholder="TODO, IN_PROGRESS, DONE"
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px] font-mono focus:outline-none focus:ring-1 focus:ring-blue-400" />
            <p className="mt-1 text-[10px] text-slate-400">Define transitions in order. Example Deal: LEAD, QUALIFIED, PROPOSAL, NEGOTIATION, WON, LOST</p>
          </div>

          {/* Bắt buộc minh chứng (OGS-35) */}
          <label className="flex items-start gap-2 text-[13px] text-slate-700">
            <input type="checkbox" checked={requireEvidence} onChange={(e) => setRequireEvidence(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-blue-600" />
            <span>
              <span className="font-medium">Bắt buộc minh chứng</span>
              <span className="block text-[11px] text-slate-500">Việc loại này chỉ chuyển sang “Xong” khi có link kết quả hoặc file đính kèm.</span>
            </span>
          </label>

          {/* Preview */}
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">Preview</label>
            <div className="mt-1 flex items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-[13px]"
                style={{ borderColor: color + "40", backgroundColor: color + "10", color }}>
                <span>{icon}</span>
                <span className="font-medium">{name || "Work Type"}</span>
              </div>
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 pt-1">
            <button onClick={handleSave}
              className="rounded-md bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700">
              {editingId ? "Save changes" : "Create"}
            </button>
            <button onClick={() => { setAdding(false); setEditingId(null); resetForm(); }}
              className="rounded-md border border-slate-200 px-4 py-1.5 text-[12px] font-medium text-slate-600 hover:bg-slate-50">
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Work types list */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        {workItemTypes.length === 0 ? (
          <p className="px-4 py-8 text-center text-[13px] text-slate-400">
            No work types yet. Click &quot;Add work type&quot; to create one.
          </p>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80">
                <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Type</th>
                <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Icon</th>
                <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Color</th>
                <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Minh chứng</th>
                <th className="px-4 py-2.5 text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Actions</th>
              </tr>
            </thead>
            <tbody>
              {workItemTypes.map((wt) => (
                <tr key={wt.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50 transition-colors">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[13px] font-medium"
                        style={{ borderColor: wt.color + "40", backgroundColor: wt.color + "10", color: wt.color }}>
                        <span>{wt.icon}</span>
                        <span>{wt.name}</span>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-[16px]">{wt.icon}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <div className="h-5 w-5 rounded-full border border-slate-200" style={{ backgroundColor: wt.color }} />
                      <span className="text-[12px] text-slate-500 font-mono">{wt.color}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-[12px]">
                    {wt.requireEvidence
                      ? <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-700">Bắt buộc</span>
                      : <span className="text-slate-400">Không</span>}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <button onClick={() => startEdit(wt)} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" title="Edit">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
                      </button>
                      <button onClick={() => setConfirmTarget({ id: wt.id, name: wt.name })} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-500" title="Delete">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2" /></svg>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmDialog
        open={confirmTarget !== null}
        title="Delete work type?"
        description={
          confirmTarget
            ? `Work items using "${confirmTarget.name}" will become untyped.`
            : undefined
        }
        confirmLabel="Delete"
        variant="danger"
        onConfirm={() => {
          if (confirmTarget) handleDelete(confirmTarget.id);
        }}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
