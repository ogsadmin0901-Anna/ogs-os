"use client";

import { useState } from "react";
import { Eye, EyeOff, Trash2 } from "lucide-react";
import { RowActionsMenu } from "@/components/os/row-actions-menu";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createLeadSource, deleteLeadSource, reorderLeadSources, updateLeadSource } from "@/actions/crm-leads";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { LEAD_SOURCE_PALETTE } from "@/lib/crm/lead-sources";
import { isSubmitEnter } from "@/lib/submit-enter";
import { useTranslations } from "next-intl";

interface Source {
  id: string;
  name: string;
  color: string;
  active: boolean;
  customers: number;
  deals: number;
}

export function LeadSourcesManager({ sources, spaceId, canManage }: { sources: Source[]; spaceId: string; canManage: boolean }) {
  const t = useTranslations("components.crm.leadSourcesManager");
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(LEAD_SOURCE_PALETTE[0]);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Source | null>(null);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try { await fn(); toast.success(ok); router.refresh(); return true; }
    catch (err) { toast.error(actionErrorMessage(err, t("khongLuuDuoc"))); return false; }
    finally { setBusy(false); }
  }

  function startAdd() {
    setAdding(true); setEditingId(null); setName("");
    setColor(LEAD_SOURCE_PALETTE[sources.length % LEAD_SOURCE_PALETTE.length]);
  }
  function startEdit(s: Source) { setEditingId(s.id); setAdding(false); setName(s.name); setColor(s.color); }
  function closeForm() { setAdding(false); setEditingId(null); }

  async function save() {
    if (!name.trim()) { toast.error(t("nhapTenNguon")); return; }
    const ok = editingId
      ? await run(() => updateLeadSource(editingId, { name: name.trim(), color }), t("daLuu"))
      : await run(() => createLeadSource({ spaceId, name: name.trim(), color }), t("daThemNguon"));
    if (ok) closeForm();
  }

  function move(idx: number, dir: -1 | 1) {
    const ids = sources.map((s) => s.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    void run(() => reorderLeadSources(spaceId, ids), t("daDoiThuTu"));
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-slate-400">{t("nguon", { length: sources.length })}</span>
        {canManage && (
          <button onClick={startAdd} className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700">
            {t("themNguon")}
          </button>
        )}
      </div>

      {(adding || editingId) && (
        <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/30 p-4">
          <h4 className="text-[13px] font-semibold text-slate-800">{editingId ? t("suaNguon") : t("nguonMoi")}</h4>
          <div>
            <label className="text-[11px] font-medium uppercase text-slate-500">{t("ten")}</label>
            <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoFocus
              onKeyDown={(e) => { if (isSubmitEnter(e)) void save(); }}
              className="mt-1 w-full max-w-xs rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400"
              placeholder={t("vdZaloTikTokHoiCho")} />
          </div>
          <div>
            <label className="text-[11px] font-medium uppercase text-slate-500">{t("mauTrenBieuDo")}</label>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {LEAD_SOURCE_PALETTE.map((c) => (
                <button key={c} type="button" onClick={() => setColor(c)} aria-label={c}
                  className={`h-7 w-7 rounded-full border-2 transition-all ${color === c ? "scale-110 border-slate-800" : "border-transparent hover:scale-105"}`}
                  style={{ backgroundColor: c }} />
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button disabled={busy} onClick={save} className="rounded-md bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
              {editingId ? t("luu") : t("them")}
            </button>
            <button onClick={closeForm} className="rounded-md border border-slate-200 px-4 py-1.5 text-[12px] font-medium text-slate-600 hover:bg-slate-50">{t("huy")}</button>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        {sources.length === 0 ? (
          <p className="px-4 py-8 text-center text-[13px] text-slate-400">{t("chuaCoNguonLead")}</p>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="w-[70px] px-4 py-2.5 text-left">{t("thuTu")}</th>
                <th className="px-4 py-2.5 text-left">{t("nguonB")}</th>
                <th className="w-[90px] px-4 py-2.5 text-center">{t("khach")}</th>
                <th className="w-[90px] px-4 py-2.5 text-center">{t("deal")}</th>
                <th className="w-[110px] px-4 py-2.5 text-center">{t("trangThai")}</th>
                {canManage && <th className="w-px whitespace-nowrap px-4 py-2.5 text-right">{t("thaoTac")}</th>}
              </tr>
            </thead>
            <tbody>
              {sources.map((s, idx) => (
                <tr key={s.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50">
                  <td className="px-4 py-2.5">
                    {canManage ? (
                      <div className="flex gap-0.5 text-slate-400">
                        <button disabled={busy || idx === 0} onClick={() => move(idx, -1)} className="rounded px-1 hover:bg-slate-100 disabled:opacity-30" aria-label={t("len")}>↑</button>
                        <button disabled={busy || idx === sources.length - 1} onClick={() => move(idx, 1)} className="rounded px-1 hover:bg-slate-100 disabled:opacity-30" aria-label={t("xuong")}>↓</button>
                      </div>
                    ) : <span className="font-mono text-[12px] text-slate-400">{idx + 1}</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="h-3 w-3 rounded-full" style={{ backgroundColor: s.color }} />
                      <span className={`text-[13px] font-medium ${s.active ? "text-slate-800" : "text-slate-400 line-through"}`}>{s.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-center text-[12px] tabular-nums text-slate-600">{s.customers}</td>
                  <td className="px-4 py-2.5 text-center text-[12px] tabular-nums text-slate-600">{s.deals}</td>
                  <td className="px-4 py-2.5 text-center">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${s.active ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-500"}`}>
                      {s.active ? t("dangDung") : t("ngungDung")}
                    </span>
                  </td>
                  {canManage && (
                    <td className="px-4 py-2.5 text-right">
                      {/* OGS-251: "Sửa" + menu "⋯" (Ngừng dùng / Dùng lại, Xoá cuối) — 1 dòng. */}
                      <RowActionsMenu
                        name={s.name}
                        editLabel={t("sua")}
                        onEdit={() => startEdit(s)}
                        items={[
                          {
                            key: "toggle",
                            label: s.active ? t("ngungDung") : t("dungLai"),
                            icon: s.active ? <EyeOff size={15} /> : <Eye size={15} />,
                            disabled: busy,
                            onSelect: () => void run(() => updateLeadSource(s.id, { active: !s.active }), s.active ? t("daNgungDung") : t("daDungLai")),
                          },
                          { key: "delete", label: t("xoa"), icon: <Trash2 size={15} />, danger: true, onSelect: () => setConfirm(s) },
                        ]}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={t("xoaNguonLead")}
        description={confirm ? t("xoaNguonNguonDangCo", { name: confirm.name }) : undefined}
        confirmLabel={t("xoa")}
        variant="danger"
        onConfirm={() => { const s = confirm; setConfirm(null); if (s) void run(() => deleteLeadSource(s.id), t("daXoa")); }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
