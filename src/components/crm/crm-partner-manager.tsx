"use client";

// Cài đặt CRM → Đối tác (OGS-59): thêm / sửa / xoá đối tác giới thiệu khách (tên + quan hệ). Cùng cách làm với Ngành / Nhóm
// khách. Sửa cần quản trị space CRM ("pipeline.manage"); thiếu → chỉ xem. Đối tác đang có khách dùng thì server chặn xoá
// và báo số khách.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createCrmPartner, deleteCrmPartner, updateCrmPartner, type CrmPartnerRow } from "@/actions/crm-partners";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { isSubmitEnter } from "@/lib/submit-enter";
import { useTranslations } from "next-intl";

const ADD_BTN = "flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700";
const INPUT = "mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400";

export function CrmPartnerManager({ items, spaceId, canManage }: { items: CrmPartnerRow[]; spaceId: string; canManage: boolean }) {
  const t = useTranslations("components.crm.crmPartnerManager");
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [relation, setRelation] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<CrmPartnerRow | null>(null);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      router.refresh();
      return true;
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuocThuLai")));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function startAdd() { setAdding(true); setEditingId(null); setName(""); setRelation(""); }
  function startEdit(p: CrmPartnerRow) { setEditingId(p.id); setAdding(false); setName(p.name); setRelation(p.relation ?? ""); }
  function closeForm() { setAdding(false); setEditingId(null); }

  async function save() {
    if (busy) return;
    if (!name.trim()) { toast.error(t("nhapTenDoiTac")); return; }
    const data = { name: name.trim(), relation: relation.trim() || null };
    const ok = editingId
      ? await run(() => updateCrmPartner(editingId, data), t("daLuu"))
      : await run(() => createCrmPartner({ spaceId, ...data }), t("daThemDoiTac"));
    if (ok) closeForm();
  }

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isSubmitEnter(e)) void save();
    if (e.key === "Escape") closeForm();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-slate-500">{t("doiTac", { length: items.length })}</span>
        {canManage && items.length > 0 && <button type="button" onClick={startAdd} className={ADD_BTN}>{t("themDoiTac")}</button>}
      </div>

      {(adding || editingId) && (
        <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/30 p-4">
          <h4 className="text-[13px] font-semibold text-slate-800">{editingId ? t("suaDoiTac") : t("themDoiTacB")}</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="partner-name" className="text-[11px] font-medium uppercase text-slate-500">{t("tenDoiTac")}</label>
              <input id="partner-name" value={name} maxLength={200} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={onKey}
                className={INPUT} placeholder={t("vDAgencyABC")} />
            </div>
            <div>
              <label htmlFor="partner-relation" className="text-[11px] font-medium uppercase text-slate-500">{t("quanHe")}</label>
              <input id="partner-relation" value={relation} maxLength={200} onChange={(e) => setRelation(e.target.value)} onKeyDown={onKey}
                className={INPUT} placeholder={t("vDAgencyKhachCuNguoi")} />
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button type="button" disabled={busy} onClick={() => void save()} className="rounded-md bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
              {editingId ? t("luu") : t("them")}
            </button>
            <button type="button" onClick={closeForm} className="rounded-md border border-slate-200 px-4 py-1.5 text-[12px] font-medium text-slate-600 hover:bg-slate-50">{t("huy")}</button>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
            <p className="text-[13px] text-slate-500">{t("chuaCoDoiTacNao")}</p>
            {canManage && !adding && <button type="button" onClick={startAdd} className={ADD_BTN}>{t("themDoiTacB")}</button>}
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-4 py-2.5 text-left">{t("doiTacB")}</th>
                <th className="px-4 py-2.5 text-left">{t("quanHe")}</th>
                <th className="w-[90px] px-4 py-2.5 text-center">{t("khach")}</th>
                {canManage && <th className="w-[140px] px-4 py-2.5 text-right">{t("thaoTac")}</th>}
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50">
                  <td className="px-4 py-2.5 text-[13px] font-medium text-slate-800">{p.name}</td>
                  <td className="px-4 py-2.5 text-[13px] text-slate-600">{p.relation || <span className="text-slate-400">—</span>}</td>
                  <td className="px-4 py-2.5 text-center text-[12px] tabular-nums text-slate-600">{p.customers}</td>
                  {canManage && (
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-end gap-3 text-[12px] font-medium">
                        <button type="button" onClick={() => startEdit(p)} className="text-blue-600 hover:underline" aria-label={t("suaDoiTacB", { name: p.name })}>{t("sua")}</button>
                        <button type="button" onClick={() => setConfirm(p)} className="text-red-600 hover:underline" aria-label={t("xoaDoiTac", { name: p.name })}>{t("xoa")}</button>
                      </div>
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
        title={t("xoaDoiTacB")}
        description={
          confirm
            ? confirm.customers > 0
              ? t("dangDuocKhachDungKhong", { name: confirm.name, customers: confirm.customers })
              : t("xoaKhoiDanhMucDoi", { name: confirm.name })
            : undefined
        }
        confirmLabel={t("xoa")}
        cancelLabel={t("huy")}
        variant="danger"
        onConfirm={() => { const p = confirm; setConfirm(null); if (p) void run(() => deleteCrmPartner(p.id), t("daXoaDoiTac")); }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
