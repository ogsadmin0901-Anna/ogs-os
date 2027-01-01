"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { toast } from "sonner";
import { useLocale, useTranslations } from "next-intl";
import { SectionCard, StatusChip, OS_INPUT_CLASS, type StatusTone } from "@/components/os/os-ui";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { formatWorkDate } from "@/components/attendance/attendance-today";
import { OT_BTN_PRIMARY, OT_BTN_SECONDARY, OtAlert, OtModal, otCall, useOtErrorText } from "@/components/attendance/ot-shared";
import { ApprovalHistory, EvidenceList } from "@/components/attendance/attendance-evidence";
import { CORRECTION_REASON_MAX, type CorrectionApi, type CorrectionLevel, type CorrectionStatus } from "@/lib/attendance/attendance-correction-model";
import { cn } from "@/lib/utils";

// OGS-423 — khối «Đề nghị chỉnh công chờ bạn duyệt» ở mục Duyệt OT: quản lý trực tiếp (theo hồ sơ) thấy đề nghị Chờ quản lý của người mình
// quản lý; Nhân sự thấy đề nghị Chờ HR (máy chủ lọc). Mỗi thẻ: giờ gốc → giờ đề nghị, lý do, bằng chứng, lịch sử; Duyệt / Từ chối (lý do
// bắt buộc). Không có cấp duyệt nào → không hiện khối.

const PENDING_URL = "/api/v1/attendance/corrections/pending";
const decideUrl = (id: string) => `/api/v1/attendance/corrections/${encodeURIComponent(id)}/decide`;

const STATUS_TONE: Record<CorrectionStatus, StatusTone> = { pending_mgr: "yellow", pending_hr: "yellow", approved: "green", rejected: "red" };

export function CorrectionStatusChip({ status }: { status: CorrectionStatus }) {
  const t = useTranslations("components.attendance.correction.status");
  return <StatusChip label={t(status)} tone={STATUS_TONE[status]} />;
}

/** "09:40–— → 09:00–18:00" — giờ gốc (lúc gửi) → giờ đề nghị. */
export function CorrectionTimes({ c }: { c: CorrectionApi }) {
  const t = useTranslations("components.attendance.correction");
  const empty = t("noTime");
  return (
    <div className="grid grid-cols-2 gap-2 text-[13px]">
      <div className="min-w-0 rounded-lg border border-os-line px-2.5 py-1.5">
        <p className="text-[11px] text-slate-500">{t("original")}</p>
        <p className="tabular-nums text-slate-700">
          {c.original_check_in || c.original_check_out ? `${c.original_check_in ?? empty} – ${c.original_check_out ?? empty}` : t("noRecord")}
        </p>
      </div>
      <div className="min-w-0 rounded-lg border border-os-accent/40 bg-os-soft px-2.5 py-1.5">
        <p className="text-[11px] text-slate-500">{t("proposed")}</p>
        <p className="font-semibold tabular-nums text-os-ink">{`${c.proposed_check_in} – ${c.proposed_check_out}`}</p>
      </div>
    </div>
  );
}

export function CorrectionApprovePanel() {
  const t = useTranslations("components.attendance.correction");
  const locale = useLocale();
  const errorText = useOtErrorText();
  const [data, setData] = useState<{ levels: CorrectionLevel[]; items: CorrectionApi[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const [rejecting, setRejecting] = useState<CorrectionApi | null>(null);
  const [reason, setReason] = useState("");
  const [openHistory, setOpenHistory] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setLoading(true);
    const r = await otCall<{ levels: CorrectionLevel[]; items: CorrectionApi[] }>(PENDING_URL);
    if (r.ok) {
      setData(r.data);
      setLoadFailed(false);
    } else setLoadFailed(true);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const decide = async (c: CorrectionApi, decision: "approve" | "reject") => {
    if (busy) return;
    setBusy(c.id);
    setError(null);
    const r = await otCall<CorrectionApi>(decideUrl(c.id), { method: "POST", body: { decision, reason: decision === "reject" ? reason : undefined } });
    setBusy(null);
    if (!r.ok) {
      setError({ id: c.id, text: errorText(r) });
      setRejecting(null);
      return;
    }
    const date = formatWorkDate(c.work_date, locale, "short");
    toast.success(decision === "approve" ? t("approvedToast", { date }) : t("rejectedToast", { date }));
    setRejecting(null);
    setReason("");
    await load();
  };

  if (data && data.levels.length === 0) return null;
  if (!data && !loading && !loadFailed) return null;

  return (
    <div data-correction-panel="approve">
      <SectionCard title={t("approveTitle")} subtitle={data ? data.levels.map((l) => t(`approveSubtitle.${l}`)).join(" ") : undefined}>
        {data ? (
          data.items.length === 0 ? (
            <ScreenEmpty title={t("approveEmpty")} hint={t("approveEmptyHint")} />
          ) : (
            <ul className="space-y-3">
              {data.items.map((c) => {
                const historyOpen = openHistory.has(c.id);
                return (
                  <li key={c.id} className="min-w-0 rounded-xl border border-os-line bg-os-surface p-3" data-correction-item={c.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="min-w-0 text-[14px] font-semibold text-os-ink">
                        <span className="break-words">{c.user_name ?? t("noTime")}</span>
                        <span className="font-normal text-slate-500"> · </span>
                        <span className="capitalize">{formatWorkDate(c.work_date, locale, "short")}</span>
                      </p>
                      <CorrectionStatusChip status={c.status} />
                    </div>
                    <div className="mt-2">
                      <CorrectionTimes c={c} />
                    </div>
                    <p className="mt-2 text-[12px] font-semibold text-slate-600">{t("reason")}</p>
                    <p className="whitespace-pre-wrap break-words text-[13px] text-os-ink">{c.reason}</p>
                    <p className="mt-2 text-[12px] font-semibold text-slate-600">{t("evidence")}</p>
                    <EvidenceList items={c.evidence} />
                    <button
                      type="button"
                      aria-expanded={historyOpen}
                      onClick={() =>
                        setOpenHistory((prev) => {
                          const next = new Set(prev);
                          if (next.has(c.id)) next.delete(c.id);
                          else next.add(c.id);
                          return next;
                        })
                      }
                      className="mt-2 text-[12px] font-medium text-os-accent hover:underline"
                    >
                      {historyOpen ? t("hideHistory") : t("showHistory")}
                    </button>
                    {historyOpen && (
                      <div className="mt-2">
                        <ApprovalHistory events={c.history} />
                      </div>
                    )}
                    {error?.id === c.id && (
                      <div className="mt-2">
                        <OtAlert>{error.text}</OtAlert>
                      </div>
                    )}
                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        data-correction-reject={c.id}
                        disabled={busy !== null}
                        onClick={() => {
                          setError(null);
                          setReason("");
                          setRejecting(c);
                        }}
                        className={OT_BTN_SECONDARY}
                      >
                        <X size={16} aria-hidden />
                        {t("reject")}
                      </button>
                      <button
                        type="button"
                        data-correction-approve={c.id}
                        disabled={busy !== null}
                        aria-busy={busy === c.id || undefined}
                        onClick={() => void decide(c, "approve")}
                        className={OT_BTN_PRIMARY}
                      >
                        <Check size={16} aria-hidden />
                        {busy === c.id && !rejecting ? t("working") : t("approve")}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )
        ) : loading ? (
          <ScreenLoading rows={2} />
        ) : (
          <ScreenError title={t("loadError")} onRetry={() => void load()} />
        )}
      </SectionCard>

      <OtModal
        open={rejecting !== null}
        title={rejecting ? t("rejectTitle", { date: formatWorkDate(rejecting.work_date, locale, "short") }) : ""}
        busy={busy !== null}
        onClose={() => setRejecting(null)}
        footer={
          <>
            <button type="button" onClick={() => setRejecting(null)} disabled={busy !== null} className={OT_BTN_SECONDARY}>
              {t("cancel")}
            </button>
            <button
              type="button"
              data-correction-reject-confirm
              disabled={!reason.trim() || busy !== null}
              aria-busy={busy !== null || undefined}
              onClick={() => rejecting && void decide(rejecting, "reject")}
              className={cn(OT_BTN_PRIMARY, "bg-red-600 hover:bg-red-700")}
            >
              {busy !== null ? t("working") : t("reject")}
            </button>
          </>
        }
      >
        <label className="block">
          <span className="mb-1 block text-[12px] font-medium text-slate-600">
            {t("rejectReason")} <span className="text-red-600">*</span>
          </span>
          <textarea
            rows={3}
            required
            maxLength={CORRECTION_REASON_MAX}
            value={reason}
            placeholder={t("rejectPlaceholder")}
            onChange={(e) => setReason(e.target.value)}
            className={cn(OS_INPUT_CLASS, "h-auto py-2")}
          />
        </label>
      </OtModal>
    </div>
  );
}
