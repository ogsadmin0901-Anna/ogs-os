"use client";

// Cài đặt CRM → Nhóm khách hàng (EXC-2176): thêm / sửa / sắp xếp / ngừng dùng / xoá nhóm — cùng cách làm với trang Nguồn lead.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  createCustomerGroup,
  deleteCustomerGroup,
  reorderCustomerGroups,
  updateCustomerGroup,
  type CustomerGroupRow,
} from "@/actions/crm-customer-groups";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { isSubmitEnter } from "@/lib/submit-enter";
import { useTranslations } from "next-intl";

const ADD_BTN = "flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700";

export function CustomerGroupsManager({ groups, spaceId, canManage }: { groups: CustomerGroupRow[]; spaceId: string; canManage: boolean }) {
  const t = useTranslations("components.crm.customerGroupsManager");
  const tlCrm = useTranslations("common.crmLabels");
  const router = useRouter();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<CustomerGroupRow | null>(null);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try { await fn(); toast.success(ok); router.refresh(); return true; }
    catch (err) { toast.error(actionErrorMessage(err, t("khongLuuDuocThuLai"))); return false; }
    finally { setBusy(false); }
  }

  function startAdd() { setAdding(true); setEditingId(null); setName(""); }
  function startEdit(g: CustomerGroupRow) { setEditingId(g.id); setAdding(false); setName(g.name); }
  function closeForm() { setAdding(false); setEditingId(null); }

  async function save() {
    if (busy) return;
    if (!name.trim()) { toast.error(t("nhapTenNhom")); return; }
    const ok = editingId
      ? await run(() => updateCustomerGroup(editingId, { name: name.trim() }), t("daLuu"))
      : await run(() => createCustomerGroup({ spaceId, name: name.trim() }), t("daThemNhom"));
    if (ok) closeForm();
  }

  function move(idx: number, dir: -1 | 1) {
    const ids = groups.map((g) => g.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    void run(() => reorderCustomerGroups(spaceId, ids), t("daDoiThuTu"));
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-slate-500">{t("nhom", { length: groups.length })}</span>
        {canManage && groups.length > 0 && <button type="button" onClick={startAdd} className={ADD_BTN}>{t("themNhom")}</button>}
      </div>

      {(adding || editingId) && (
        <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/30 p-4">
          <h4 className="text-[13px] font-semibold text-slate-800">{editingId ? t("suaNhom") : t("nhomMoi")}</h4>
          <div>
            <label htmlFor="customer-group-name" className="text-[11px] font-medium uppercase text-slate-500">{t("tenNhom")}</label>
            <input id="customer-group-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoFocus
              onKeyDown={(e) => { if (isSubmitEnter(e)) void save(); if (e.key === "Escape") closeForm(); }}
              className="mt-1 w-full max-w-xs rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400"
              placeholder={t("vdKhachLonDaiLy")} />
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
        {groups.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
            <p className="text-[13px] text-slate-500">{tlCrm("emptyGroups")}</p>
            {canManage && !adding && <button type="button" onClick={startAdd} className={ADD_BTN}>{t("themNhomB")}</button>}
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="w-[70px] px-4 py-2.5 text-left">{t("thuTu")}</th>
                <th className="px-4 py-2.5 text-left">{t("nhomB")}</th>
                <th className="w-[90px] px-4 py-2.5 text-center">{t("khach")}</th>
                <th className="w-[110px] px-4 py-2.5 text-center">{t("trangThai")}</th>
                {canManage && <th className="w-[200px] px-4 py-2.5 text-right">{t("thaoTac")}</th>}
              </tr>
            </thead>
            <tbody>
              {groups.map((g, idx) => (
                <tr key={g.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50">
                  <td className="px-4 py-2.5">
                    {canManage ? (
                      <div className="flex gap-0.5 text-slate-500">
                        <button type="button" disabled={busy || idx === 0} onClick={() => move(idx, -1)} className="rounded px-1 hover:bg-slate-100 disabled:opacity-30" aria-label={t("duaLen", { name: g.name })}>↑</button>
                        <button type="button" disabled={busy || idx === groups.length - 1} onClick={() => move(idx, 1)} className="rounded px-1 hover:bg-slate-100 disabled:opacity-30" aria-label={t("duaXuong", { name: g.name })}>↓</button>
                      </div>
                    ) : <span className="font-mono text-[12px] text-slate-500">{idx + 1}</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className={`text-[13px] font-medium ${g.active ? "text-slate-800" : "text-slate-400 line-through"}`}>{g.name}</span>
                  </td>
                  <td className="px-4 py-2.5 text-center text-[12px] tabular-nums text-slate-600">{g.customers}</td>
                  <td className="px-4 py-2.5 text-center">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${g.active ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-500"}`}>
                      {g.active ? t("dangDung") : t("ngungDung")}
                    </span>
                  </td>
                  {canManage && (
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-end gap-3 text-[12px] font-medium">
                        <button type="button" onClick={() => startEdit(g)} className="text-blue-600 hover:underline">{t("sua")}</button>
                        <button type="button" disabled={busy} onClick={() => void run(() => updateCustomerGroup(g.id, { active: !g.active }), g.active ? t("daNgungDung") : t("daDungLai"))}
                          className="text-slate-600 hover:underline">{g.active ? t("ngungDung") : t("dungLai")}</button>
                        <button type="button" onClick={() => setConfirm(g)} className="text-red-600 hover:underline">{t("xoa")}</button>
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
        title={t("xoaNhomKhach")}
        description={confirm ? t("xoaNhomNhomDangCo", { name: confirm.name }) : undefined}
        confirmLabel={t("xoa")}
        cancelLabel={t("huy")}
        variant="danger"
        onConfirm={() => { const g = confirm; setConfirm(null); if (g) void run(() => deleteCustomerGroup(g.id), t("daXoa")); }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
