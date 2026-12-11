"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createCampaignReason, deleteCampaignReason, updateCampaignReason } from "@/actions/crm-campaign";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";

// Danh mục lý do thất bại của chiến dịch: thêm, đổi tên, ngừng dùng, xoá (chỉ khi chưa khách nào dùng).

interface Reason {
  id: string;
  name: string;
  active: boolean;
  usage: number;
}

export function CampaignReasonsManager({ spaceId, reasons, canManage }: { spaceId: string; reasons: Reason[]; canManage: boolean }) {
  const t = useTranslations("components.crm.campaign.campaignReasonsManager");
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
      toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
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
            if (name.trim() && (await run(() => createCampaignReason(spaceId, name.trim()), t("daThemLyDo")))) setName("");
          }}
        >
          <input aria-label={t("tenLyDoMoi")} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} placeholder={t("vDGiaCao")} className="h-8 w-64 max-w-full rounded-md border border-slate-200 px-2.5 text-[13px] outline-none focus:border-blue-500" />
          <button type="submit" disabled={busy || !name.trim()} className="h-8 rounded-md bg-blue-600 px-3 text-[12px] font-semibold text-white disabled:opacity-50">{t("themLyDo")}</button>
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
                  if (await run(() => updateCampaignReason(r.id, { name: editName }), t("daLuu"))) setEditingId(null);
                }}
              >
                <input autoFocus aria-label={t("tenLyDo")} value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={100} className="h-8 w-64 rounded-md border border-slate-200 px-2.5 text-[13px] outline-none focus:border-blue-500" />
                <button type="submit" disabled={busy || !editName.trim()} className="h-8 rounded-md bg-blue-600 px-3 text-[12px] font-semibold text-white disabled:opacity-50">{t("luu")}</button>
                <button type="button" onClick={() => setEditingId(null)} className="h-8 rounded-md px-2 text-[12px] text-slate-600 hover:bg-slate-100">{t("huy")}</button>
              </form>
            ) : (
              <>
                <span className={`min-w-0 flex-1 truncate text-[13px] font-medium ${r.active ? "text-slate-800" : "text-slate-400 line-through"}`}>{r.name}</span>
                <span className="text-[12px] tabular-nums text-slate-500">{t("khach", { usage: r.usage })}</span>
                {canManage && (
                  <span className="flex items-center gap-3 text-[12px] font-medium">
                    <button type="button" onClick={() => { setEditingId(r.id); setEditName(r.name); }} className="text-blue-600 hover:underline">{t("sua")}</button>
                    <button type="button" disabled={busy} onClick={() => run(() => updateCampaignReason(r.id, { active: !r.active }), r.active ? t("daNgungDung") : t("daDungLai"))} className="text-slate-600 hover:underline">{r.active ? t("ngungDung") : t("dungLai")}</button>
                    <button type="button" onClick={() => setConfirm(r)} className="text-red-600 hover:underline">{t("xoa")}</button>
                  </span>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={confirm !== null}
        title={t("xoaLyDo")}
        description={confirm ? t("xoaLyDoDangDung", { name: confirm.name }) : undefined}
        confirmLabel={t("xoa")}
        cancelLabel={t("huy")}
        variant="danger"
        onConfirm={() => {
          const r = confirm;
          setConfirm(null);
          if (r) void run(() => deleteCampaignReason(r.id), t("daXoa"));
        }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
