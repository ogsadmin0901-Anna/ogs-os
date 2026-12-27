"use client";

import { useState } from "react";
import { CheckCheck, Hourglass, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { clearWorkItemWaiting, setWorkItemWaiting } from "@/actions/work-item-waiting";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import { vnToday } from "@/lib/calendar-time";
import { followUpFull, hasWaiting, type WorkWaiting } from "@/lib/work-waiting-model";
import { WaitingTags } from "./waiting-tags";
import {
  WaitingFields,
  sameWaitingForm,
  waitingFormInvalid,
  waitingFormOf,
  waitingPayload,
  type WaitingFormValue,
} from "./waiting-fields";

// OGS-311 — khối "Đang chờ" ở trang chi tiết việc (panel chi tiết trong không gian + màn việc gọn của Việc của tôi): 3 ô + nút Lưu (khi có
// thay đổi) + "Đã nhận" (khi đang chờ — xoá cả 3 ô). Không sửa được việc → chỉ hiện nhãn. Lưu xong gọi onChanged (màn tải lại lịch sử).

const BTN =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

export function WaitingSection({
  workItemId,
  status,
  waiting,
  canEdit,
  onChanged,
  compact = false,
  className,
}: {
  workItemId: string;
  status: Parameters<typeof WaitingTags>[0]["status"];
  waiting: WorkWaiting | null;
  canEdit: boolean;
  onChanged?: () => void;
  compact?: boolean;
  className?: string;
}) {
  const t = useTranslations("components.workWaiting");
  const [saved, setSaved] = useState<WorkWaiting | null>(waiting);
  const [form, setForm] = useState<WaitingFormValue>(() => waitingFormOf(waiting));
  const [busy, setBusy] = useState<"save" | "clear" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Máy chủ trả bản mới (router.refresh) → ô theo giá trị mới (mẫu "adjust state on prop change"). So theo GIÁ TRỊ (màn cha dựng object mới
  // mỗi lần vẽ).
  const incoming = JSON.stringify(waiting);
  const [synced, setSynced] = useState(incoming);
  if (synced !== incoming) {
    setSynced(incoming);
    setSaved(waiting);
    setForm(waitingFormOf(waiting));
  }
  const today = vnToday();
  const dirty = !sameWaitingForm(form, waitingFormOf(saved));
  const invalid = waitingFormInvalid(form);
  const active = hasWaiting(saved);

  const save = async () => {
    if (busy || !dirty || invalid) return;
    setError(null);
    setBusy("save");
    try {
      const next = await setWorkItemWaiting(workItemId, waitingPayload(form));
      setSaved(next);
      setForm(waitingFormOf(next));
      toast.success(next ? t("daLuuCho") : t("daXoaCho"));
      onChanged?.();
    } catch (err) {
      setError(actionErrorMessage(err, t("chuaLuuDuoc")));
    } finally {
      setBusy(null);
    }
  };

  const received = async () => {
    if (busy) return;
    setError(null);
    setBusy("clear");
    try {
      await clearWorkItemWaiting(workItemId);
      setSaved(null);
      setForm(waitingFormOf(null));
      toast.success(t("daNhanXong"));
      onChanged?.();
    } catch (err) {
      setError(actionErrorMessage(err, t("chuaLuuDuoc")));
    } finally {
      setBusy(null);
    }
  };

  if (!canEdit) {
    if (!active) return null;
    return (
      <section aria-label={t("tieuDe")} className={cn("space-y-1.5", className)} data-waiting-section="readonly">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
          <Hourglass size={14} aria-hidden />
          {t("tieuDe")}
        </h3>
        <WaitingTags waiting={saved} status={status} today={today} />
        {saved?.what && <p className="text-[13px] text-slate-700">{t("choGiHint", { what: saved.what })}</p>}
        {saved?.followUpDate && <p className="text-[12px] text-slate-500">{t("ngayFollowUpHint", { date: followUpFull(saved.followUpDate) ?? "" })}</p>}
      </section>
    );
  }

  return (
    <section aria-label={t("tieuDe")} className={cn("space-y-2.5", className)} data-waiting-section>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
          <Hourglass size={14} aria-hidden />
          {t("tieuDe")}
        </h3>
        <WaitingTags waiting={saved} status={status} today={today} className="min-w-0" />
        {active && (
          <button
            type="button"
            onClick={() => void received()}
            disabled={busy !== null}
            className={cn(BTN, "ml-auto border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100")}
            data-waiting-received
          >
            {busy === "clear" ? <LoaderCircle size={14} aria-hidden className="animate-spin" /> : <CheckCheck size={14} aria-hidden />}
            {t("daNhan")}
          </button>
        )}
      </div>
      <WaitingFields value={form} onChange={setForm} disabled={busy !== null} compact={compact} />
      {(dirty || error) && (
        <div className="flex flex-wrap items-center gap-2">
          {dirty && (
            <>
              <button type="button" onClick={() => void save()} disabled={busy !== null || invalid} className={cn(BTN, "bg-blue-600 text-white hover:bg-blue-700")} data-waiting-save>
                {busy === "save" && <LoaderCircle size={14} aria-hidden className="animate-spin" />}
                {t("luu")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setForm(waitingFormOf(saved));
                  setError(null);
                }}
                disabled={busy !== null}
                className={cn(BTN, "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50")}
              >
                {t("huy")}
              </button>
            </>
          )}
          {error && (
            <p role="alert" className="w-full rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700">
              {error}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
