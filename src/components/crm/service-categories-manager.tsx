"use client";

import { useState } from "react";
import { Eye, EyeOff, Trash2 } from "lucide-react";
import { RowActionsMenu } from "@/components/os/row-actions-menu";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  createServiceCategory,
  deleteServiceCategory,
  reorderServiceCategories,
  updateServiceCategory,
  type ServiceCategoryRow,
} from "@/actions/crm-service-categories";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { isSubmitEnter } from "@/lib/submit-enter";
import { useTranslations } from "next-intl";

// Cài đặt CRM → Service Category (OGS-60): thêm / đổi tên / sắp xếp / ngừng dùng / xoá (chưa có deal dùng).

export function ServiceCategoriesManager({ rows, spaceId, canManage }: { rows: ServiceCategoryRow[]; spaceId: string; canManage: boolean }) {
  const t = useTranslations("components.crm.serviceCategoriesManager");
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ServiceCategoryRow | null>(null);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try { await fn(); toast.success(ok); router.refresh(); return true; }
    catch (err) { toast.error(actionErrorMessage(err, t("khongLuuDuoc"))); return false; }
    finally { setBusy(false); }
  }

  function closeForm() { setAdding(false); setEditingId(null); }

  async function save() {
    if (!name.trim()) { toast.error(t("nhapTenServiceCategory")); return; }
    const ok = editingId
      ? await run(() => updateServiceCategory(editingId, { name: name.trim() }), t("daLuu"))
      : await run(() => createServiceCategory({ spaceId, name: name.trim() }), t("daThem"));
    if (ok) closeForm();
  }

  function move(idx: number, dir: -1 | 1) {
    const ids = rows.map((s) => s.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    void run(() => reorderServiceCategories(spaceId, ids), t("daDoiThuTu"));
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-slate-500">{t("muc", { length: rows.length })}</span>
        {canManage && (
          <button type="button" onClick={() => { setAdding(true); setEditingId(null); setName(""); }}
            className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700">
            {t("themServiceCategory")}
          </button>
        )}
      </div>

      {(adding || editingId) && (
        <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/30 p-4">
          <label htmlFor="sc-name" className="block text-[12px] font-medium text-slate-600">{editingId ? t("doiTen") : t("tenServiceCategory")}</label>
          <input id="sc-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoFocus
            onKeyDown={(e) => { if (isSubmitEnter(e)) void save(); }}
            className="w-full max-w-sm rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
          <div className="flex items-center gap-2">
            <button type="button" disabled={busy} onClick={save} className="rounded-md bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
              {editingId ? t("luu") : t("them")}
            </button>
            <button type="button" onClick={closeForm} className="rounded-md border border-slate-200 px-4 py-1.5 text-[12px] font-medium text-slate-600 hover:bg-slate-50">{t("huy")}</button>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        {rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-[13px] text-slate-500">{t("chuaCoServiceCategory")}</p>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="w-[70px] px-4 py-2.5">{t("thuTu")}</th>
                <th className="px-4 py-2.5">{t("serviceCategory")}</th>
                <th className="w-[90px] px-4 py-2.5 text-center">{t("deal")}</th>
                <th className="w-[110px] px-4 py-2.5 text-center">{t("trangThai")}</th>
                {canManage && <th className="w-px whitespace-nowrap px-4 py-2.5 text-right">{t("thaoTac")}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((s, idx) => (
                <tr key={s.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-2.5">
                    {canManage ? (
                      <div className="flex gap-0.5 text-slate-500">
                        <button type="button" disabled={busy || idx === 0} onClick={() => move(idx, -1)} className="rounded px-1 hover:bg-slate-100 disabled:opacity-30" aria-label={t("duaLen", { name: s.name })}>↑</button>
                        <button type="button" disabled={busy || idx === rows.length - 1} onClick={() => move(idx, 1)} className="rounded px-1 hover:bg-slate-100 disabled:opacity-30" aria-label={t("duaXuong", { name: s.name })}>↓</button>
                      </div>
                    ) : <span className="text-[12px] tabular-nums text-slate-500">{idx + 1}</span>}
                  </td>
                  <td className={`px-4 py-2.5 text-[13px] font-medium ${s.active ? "text-slate-800" : "text-slate-400 line-through"}`}>{s.name}</td>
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
                        onEdit={() => { setEditingId(s.id); setAdding(false); setName(s.name); }}
                        items={[
                          {
                            key: "toggle",
                            label: s.active ? t("ngungDung") : t("dungLai"),
                            icon: s.active ? <EyeOff size={15} /> : <Eye size={15} />,
                            disabled: busy,
                            onSelect: () => void run(() => updateServiceCategory(s.id, { active: !s.active }), s.active ? t("daNgungDung") : t("daDungLai")),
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
        title={t("xoaServiceCategory")}
        description={confirm ? t("xoaMucDangCoDeal", { name: confirm.name }) : undefined}
        confirmLabel={t("xoa")}
        variant="danger"
        onConfirm={() => { const s = confirm; setConfirm(null); if (s) void run(() => deleteServiceCategory(s.id), t("daXoa")); }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
