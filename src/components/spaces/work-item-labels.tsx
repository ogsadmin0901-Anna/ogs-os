"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { addLabelToStory, removeLabelFromStory, createLabel } from "@/actions/labels";
import { Input } from "@/components/ui/input";
import { actionErrorMessage } from "@/lib/action-error";
import { isAiLabelName } from "@/lib/agent/pipeline";

interface LabelItem { id: string; name: string; color: string }

const PRESET_COLORS = ["#3b82f6", "#22c55e", "#ef4444", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4", "#64748b"];

export function WorkItemLabels({ workItemId, assigned, available, spaceId }: { workItemId: string; assigned: LabelItem[]; available: LabelItem[]; spaceId: string }) {
  const router = useRouter();
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState("#3b82f6");
  const [creating, setCreating] = useState(false);

  // Nhãn "ai:*" (trạng thái AI) không gắn tay được — server cũng chặn (src/actions/labels.ts).
  const unassigned = available.filter((l) => !isAiLabelName(l.name) && !assigned.some((a) => a.id === l.id));

  async function handleAdd(labelId: string) {
    try { await addLabelToStory(workItemId, labelId); toast.success("Label added"); router.refresh(); }
    catch (err) { toast.error(actionErrorMessage(err, "Failed")); }
  }

  async function handleRemove(labelId: string) {
    try { await removeLabelFromStory(workItemId, labelId); router.refresh(); }
    catch (err) { toast.error(actionErrorMessage(err, "Failed")); }
  }

  async function handleCreate() {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const label = await createLabel({ name: newName.trim(), color: newColor, spaceId });
      await addLabelToStory(workItemId, label.id);
      toast.success("Label created"); setNewName(""); setShowAdd(false); router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, "Failed")); }
    finally { setCreating(false); }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-semibold text-slate-800">Labels</h3>
        {!showAdd && (
          <button onClick={() => setShowAdd(true)} className="flex items-center gap-1 text-[11px] font-medium text-blue-600 hover:text-blue-700 transition-colors">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
            Add
          </button>
        )}
      </div>

      {/* Assigned labels */}
      <div className="flex flex-wrap gap-2">
        {assigned.map((label) => (
          <span key={label.id} className="group inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold text-white shadow-sm" style={{ background: label.color }}>
            {label.name}
            {/* Nhãn "ai:*" (trạng thái AI) không gỡ tay được — server cũng chặn. */}
            {!isAiLabelName(label.name) && (
              <button onClick={() => handleRemove(label.id)} className="opacity-0 group-hover:opacity-100 transition-opacity duration-150 ml-0.5 hover:text-white/80">×</button>
            )}
          </span>
        ))}
        {assigned.length === 0 && !showAdd && (
          <span className="inline-flex items-center gap-1.5 text-[12px] text-slate-300 italic">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z" /><circle cx="7" cy="7" r="1" /></svg>
            No labels
          </span>
        )}
      </div>

      {showAdd && (
        <div className="animate-in fade-in slide-in-from-top-1 duration-200 rounded-lg border border-slate-200 bg-white p-3 space-y-3 shadow-sm">
          {/* Existing labels */}
          {unassigned.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {unassigned.map((label) => (
                <button key={label.id} onClick={() => handleAdd(label.id)}
                  className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-sm hover:opacity-80 hover:shadow-md transition-all duration-150" style={{ background: label.color }}>
                  + {label.name}
                </button>
              ))}
            </div>
          )}
          {/* Create new */}
          <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
            <Input placeholder="New label" value={newName} onChange={(e) => setNewName(e.target.value)} className="h-7 flex-1 text-[12px] px-2.5" />
            <div className="flex gap-1">
              {PRESET_COLORS.map((c) => (
                <button key={c} onClick={() => setNewColor(c)} className={`h-5 w-5 rounded-full border-[2.5px] transition-all duration-150 hover:scale-110 ${newColor === c ? "border-slate-800 ring-1 ring-slate-800/20" : "border-transparent"}`} style={{ background: c }} />
              ))}
            </div>
            <button onClick={handleCreate} disabled={creating} className="rounded-md bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 transition-colors disabled:opacity-50">{creating ? "..." : "Create"}</button>
          </div>
          <button onClick={() => setShowAdd(false)} className="text-[11px] text-slate-400 hover:text-slate-600 transition-colors">Close</button>
        </div>
      )}
    </div>
  );
}
