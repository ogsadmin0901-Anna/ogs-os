"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { createPipelineStage, updatePipelineStage, deletePipelineStage } from "@/actions/crm";
import { CustomSelect } from "@/components/custom-select";
import { actionErrorMessage } from "@/lib/action-error";
import { LEAD_PHASES, LEAD_PHASE_COLOR, LEAD_PHASE_LABEL, type LeadPhase } from "@/lib/crm/lead-phase";
import { STATUS_COLOR_PRESETS } from "@/lib/crm/status-color-model";
import { useTranslations } from "next-intl";

const PHASE_OPTIONS = LEAD_PHASES.map((p) => ({ value: p, label: LEAD_PHASE_LABEL[p] }));

// Cùng bộ màu với Cài đặt → Trạng thái hồ sơ (OGS-124): 7 màu trạng thái chuẩn trước.
const PRESET_COLORS = STATUS_COLOR_PRESETS;

interface Stage { id: string; name: string; color: string; order: number; phase: LeadPhase; _count: { workItems: number } }

/** `canManage` = "pipeline.manage" (server kiểm lại) — thiếu quyền: chỉ xem danh sách, không có nút thêm / sửa / xoá. */
export function PipelineStagesManager({ stages, spaceId, canManage }: { stages: Stage[]; spaceId: string; canManage: boolean }) {
  const t = useTranslations("components.spaces.pipelineStagesManager");
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [color, setColor] = useState("#3b82f6");
  const [confirmTarget, setConfirmTarget] = useState<{ id: string; name: string; dealCount: number } | null>(null);

  function startEdit(s: Stage) {
    setEditingId(s.id); setName(s.name); setColor(s.color); setAdding(false);
  }

  async function handleSave() {
    if (!name.trim()) { toast.error(t("nameIsRequired")); return; }
    try {
      if (editingId) {
        await updatePipelineStage(editingId, { name: name.trim(), color });
        toast.success(t("updated"));
      } else {
        await createPipelineStage({ name: name.trim(), color, spaceId });
        toast.success(t("created"));
      }
      setAdding(false); setEditingId(null); setName(""); setColor("#3b82f6"); router.refresh();
    } catch { toast.error(t("failed")); }
  }

  async function handleDelete(id: string) {
    setConfirmTarget(null);
    try { await deletePipelineStage(id); toast.success(t("deleted")); router.refresh(); }
    catch { toast.error(t("failed")); }
  }

  // Phase quyết định Q-lead rate / Win rate trên dashboard Khai thác KH (docs/specs/CRM-lead-dashboard.md mục 5).
  async function handlePhase(stage: Stage, phase: string) {
    if (phase === stage.phase) return;
    try { await updatePipelineStage(stage.id, { phase }); toast.success(`"${stage.name}" → ${LEAD_PHASE_LABEL[phase as LeadPhase]}`); router.refresh(); }
    catch (err) { toast.error(actionErrorMessage(err, t("khongDoiDuocPhase"))); }
  }
  const missingPhases = (["WON", "LOST"] as const).filter((p) => stages.length > 0 && !stages.some((s) => s.phase === p));

  const isEditing = adding || editingId;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-slate-400">{t("stages", { length: stages.length })}</span>
        {!canManage && <span className="text-[12px] text-slate-500">{t("chiXemCanQuyenCau")}</span>}
        {canManage && <button onClick={() => { setAdding(true); setEditingId(null); setName(""); setColor("#3b82f6"); }}
          className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
          {t("addStage")}
        </button>}
      </div>

      {missingPhases.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-[12px] text-amber-800">
          {t("chuaCoStagePhaseDashboard", { value: missingPhases.map((p) => LEAD_PHASE_LABEL[p]).join(" / ") })}
        </div>
      )}

      {isEditing && canManage && (
        <div className="rounded-lg border border-blue-200 bg-blue-50/30 p-4 space-y-3">
          <h4 className="text-[13px] font-semibold text-slate-800">{editingId ? t("editStage") : t("newStage")}</h4>
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">{t("name")}</label>
            <input value={name} onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full max-w-xs rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400"
              placeholder={t("eGFollowUpDeposit")} />
          </div>
          <div>
            <label className="text-[11px] font-medium text-slate-500 uppercase">{t("color")}</label>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {PRESET_COLORS.map((c) => (
                <button key={c} onClick={() => setColor(c)}
                  className={`h-7 w-7 rounded-full border-2 transition-all ${color === c ? "border-slate-800 scale-110" : "border-transparent hover:scale-105"}`}
                  style={{ backgroundColor: c }} />
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button onClick={handleSave} className="rounded-md bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700">
              {editingId ? t("save") : t("create")}
            </button>
            <button onClick={() => { setAdding(false); setEditingId(null); }}
              className="rounded-md border border-slate-200 px-4 py-1.5 text-[12px] font-medium text-slate-600 hover:bg-slate-50">{t("cancel")}</button>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        {stages.length === 0 ? (
          <p className="px-4 py-8 text-center text-[13px] text-slate-400">{t("noPipelineStagesYet")}</p>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80">
                <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-[40px]">{t("order")}</th>
                <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{t("stage")}</th>
                <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-[150px]" title={t("leadQualifiedWonLostDung")}>{t("phase")}</th>
                <th className="px-4 py-2.5 text-left text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-[80px]">{t("color")}</th>
                <th className="px-4 py-2.5 text-center text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-[60px]">{t("deals")}</th>
                <th className="px-4 py-2.5 text-right text-[11px] font-semibold text-slate-500 uppercase tracking-wide w-[80px]">{t("actions")}</th>
              </tr>
            </thead>
            <tbody>
              {stages.map((stage, idx) => (
                <tr key={stage.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50 transition-colors">
                  <td className="px-4 py-2.5 text-[12px] text-slate-400 font-mono">{idx + 1}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <div className="h-3 w-3 rounded-full" style={{ backgroundColor: stage.color }} />
                      <span className="text-[13px] font-medium text-slate-800">{stage.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: LEAD_PHASE_COLOR[stage.phase] }} />
                      <CustomSelect size="sm" value={stage.phase} onChange={(v) => handlePhase(stage, v)} options={PHASE_OPTIONS} />
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="text-[11px] text-slate-500 font-mono">{stage.color}</span>
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-slate-100 px-1 text-[11px] font-bold text-slate-500">
                      {stage._count.workItems}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    {canManage && <div className="flex items-center justify-end gap-1">
                      <button onClick={() => startEdit(stage)} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" title={t("edit")}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
                      </button>
                      <button onClick={() => setConfirmTarget({ id: stage.id, name: stage.name, dealCount: stage._count.workItems })} className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-500" title={t("delete")}>
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2" /></svg>
                      </button>
                    </div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmDialog
        open={confirmTarget !== null}
        title={t("deleteStage")}
        description={
          confirmTarget
            ? t("deleteStageB", { name: confirmTarget.name, value: confirmTarget.dealCount > 0 ? ` ${confirmTarget.dealCount} deals will be unassigned.` : "" })
            : undefined
        }
        confirmLabel={t("delete")}
        variant="danger"
        onConfirm={() => {
          if (confirmTarget) handleDelete(confirmTarget.id);
        }}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
