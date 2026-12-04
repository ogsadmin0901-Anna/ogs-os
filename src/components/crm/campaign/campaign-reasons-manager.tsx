"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createCampaignReason, deleteCampaignReason, updateCampaignReason } from "@/actions/crm-campaign";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";

// Danh mục lý do thất bại của chiến dịch: thêm, đổi tên, ngừng dùng, xoá (chỉ khi chưa khách nào dùng).

interface Reason {
  id: string;
  name: string;
  active: boolean;
  usage: number;
}

export function CampaignReasonsManager({ spaceId, reasons, canManage }: { spaceId: string; reasons: Reason[]; canManage: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<Reason | null>(null);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      router.refresh();
      return true;
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lưu được"));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      {canManage && (
        <form
          className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2.5"
          onSubmit={async (e) => {
            e.preventDefault();
            if (name.trim() && (await run(() => createCampaignReason(spaceId, name.trim()), "Đã thêm lý do"))) setName("");
          }}
        >
          <input aria-label="Tên lý do mới" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder="VD: Giá cao" className="h-8 w-64 max-w-full rounded-md border border-slate-200 px-2.5 text-[13px] outline-none focus:border-blue-500" />
          <button type="submit" disabled={busy || !name.trim()} className="h-8 rounded-md bg-blue-600 px-3 text-[12px] font-semibold text-white disabled:opacity-50">+ Thêm lý do</button>
        </form>
      )}
      <ul className="divide-y divide-slate-100">
        {reasons.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-4 py-2">
            {editingId === r.id ? (
              <form
                className="flex flex-1 items-center gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (await run(() => updateCampaignReason(r.id, { name: editName }), "Đã lưu")) setEditingId(null);
                }}
              >
                <input autoFocus aria-label="Tên lý do" value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={100} className="h-8 w-64 rounded-md border border-slate-200 px-2.5 text-[13px] outline-none focus:border-blue-500" />
                <button type="submit" disabled={busy || !editName.trim()} className="h-8 rounded-md bg-blue-600 px-3 text-[12px] font-semibold text-white disabled:opacity-50">Lưu</button>
                <button type="button" onClick={() => setEditingId(null)} className="h-8 rounded-md px-2 text-[12px] text-slate-600 hover:bg-slate-100">Huỷ</button>
              </form>
            ) : (
              <>
                <span className={`min-w-0 flex-1 truncate text-[13px] font-medium ${r.active ? "text-slate-800" : "text-slate-400 line-through"}`}>{r.name}</span>
                <span className="text-[12px] tabular-nums text-slate-500">{r.usage} khách</span>
                {canManage && (
                  <span className="flex items-center gap-3 text-[12px] font-medium">
                    <button type="button" onClick={() => { setEditingId(r.id); setEditName(r.name); }} className="text-blue-600 hover:underline">Sửa</button>
                    <button type="button" disabled={busy} onClick={() => run(() => updateCampaignReason(r.id, { active: !r.active }), r.active ? "Đã ngừng dùng" : "Đã dùng lại")} className="text-slate-600 hover:underline">{r.active ? "Ngừng dùng" : "Dùng lại"}</button>
                    <button type="button" onClick={() => setConfirm(r)} className="text-red-600 hover:underline">Xoá</button>
                  </span>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={confirm !== null}
        title="Xoá lý do?"
        description={confirm ? `Xoá "${confirm.name}"? Lý do đang dùng thì không xoá được — hãy Ngừng dùng.` : undefined}
        confirmLabel="Xoá"
        cancelLabel="Huỷ"
        variant="danger"
        onConfirm={() => {
          const r = confirm;
          setConfirm(null);
          if (r) void run(() => deleteCampaignReason(r.id), "Đã xoá");
        }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
