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

const ADD_BTN = "flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700";
const INPUT = "mt-1 w-full rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400";

export function CrmPartnerManager({ items, spaceId, canManage }: { items: CrmPartnerRow[]; spaceId: string; canManage: boolean }) {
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
      toast.error(actionErrorMessage(err, "Không lưu được — thử lại sau"));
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
    if (!name.trim()) { toast.error("Nhập tên đối tác"); return; }
    const data = { name: name.trim(), relation: relation.trim() || null };
    const ok = editingId
      ? await run(() => updateCrmPartner(editingId, data), "Đã lưu")
      : await run(() => createCrmPartner({ spaceId, ...data }), "Đã thêm đối tác");
    if (ok) closeForm();
  }

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (isSubmitEnter(e)) void save();
    if (e.key === "Escape") closeForm();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-slate-500">{items.length} đối tác</span>
        {canManage && items.length > 0 && <button type="button" onClick={startAdd} className={ADD_BTN}>+ Thêm đối tác</button>}
      </div>

      {(adding || editingId) && (
        <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/30 p-4">
          <h4 className="text-[13px] font-semibold text-slate-800">{editingId ? "Sửa đối tác" : "Thêm đối tác"}</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="partner-name" className="text-[11px] font-medium uppercase text-slate-500">Tên đối tác *</label>
              <input id="partner-name" value={name} maxLength={200} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={onKey}
                className={INPUT} placeholder="VD Agency ABC" />
            </div>
            <div>
              <label htmlFor="partner-relation" className="text-[11px] font-medium uppercase text-slate-500">Quan hệ</label>
              <input id="partner-relation" value={relation} maxLength={200} onChange={(e) => setRelation(e.target.value)} onKeyDown={onKey}
                className={INPUT} placeholder="VD Agency, khách cũ, người quen" />
            </div>
          </div>
          <div className="flex items-center gap-2 pt-1">
            <button type="button" disabled={busy} onClick={() => void save()} className="rounded-md bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
              {editingId ? "Lưu" : "Thêm"}
            </button>
            <button type="button" onClick={closeForm} className="rounded-md border border-slate-200 px-4 py-1.5 text-[12px] font-medium text-slate-600 hover:bg-slate-50">Huỷ</button>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
            <p className="text-[13px] text-slate-500">Chưa có đối tác nào</p>
            {canManage && !adding && <button type="button" onClick={startAdd} className={ADD_BTN}>Thêm đối tác</button>}
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-4 py-2.5 text-left">Đối tác</th>
                <th className="px-4 py-2.5 text-left">Quan hệ</th>
                <th className="w-[90px] px-4 py-2.5 text-center">Khách</th>
                {canManage && <th className="w-[140px] px-4 py-2.5 text-right">Thao tác</th>}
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
                        <button type="button" onClick={() => startEdit(p)} className="text-blue-600 hover:underline" aria-label={`Sửa đối tác ${p.name}`}>Sửa</button>
                        <button type="button" onClick={() => setConfirm(p)} className="text-red-600 hover:underline" aria-label={`Xoá đối tác ${p.name}`}>Xoá</button>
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
        title="Xoá đối tác?"
        description={
          confirm
            ? confirm.customers > 0
              ? `"${confirm.name}" đang được ${confirm.customers} khách dùng — không xoá được. Đổi đối tác giới thiệu của các khách đó trước.`
              : `Xoá "${confirm.name}" khỏi danh mục đối tác?`
            : undefined
        }
        confirmLabel="Xoá"
        cancelLabel="Huỷ"
        variant="danger"
        onConfirm={() => { const p = confirm; setConfirm(null); if (p) void run(() => deleteCrmPartner(p.id), "Đã xoá đối tác"); }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
