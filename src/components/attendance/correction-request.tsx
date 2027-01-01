"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { SectionCard, OS_INPUT_CLASS } from "@/components/os/os-ui";
import { ScreenEmpty, ScreenError, ScreenLoading } from "@/components/screen-state";
import { formatWorkDate } from "@/components/attendance/attendance-today";
import { OT_BTN_PRIMARY, OT_BTN_SECONDARY, OtAlert, OtModal, otCall, useOtErrorText } from "@/components/attendance/ot-shared";
import { ApprovalHistory, EvidenceList, EvidencePicker, type UploadedEvidence } from "@/components/attendance/attendance-evidence";
import { CorrectionStatusChip, CorrectionTimes } from "@/components/attendance/correction-approve-panel";
import { CORRECTION_PENDING, CORRECTION_REASON_MAX, type CorrectionApi } from "@/lib/attendance/attendance-correction-model";
import { parseClock } from "@/lib/attendance/ot-model";
import { cn } from "@/lib/utils";

// OGS-423 — đề nghị chỉnh công ở «Chấm công của tôi» (menu trái): hộp gửi (ngày đã qua, giờ vào / ra đề nghị, lý do, 1–5 file bằng chứng
// — thiếu thì nút Gửi mờ, máy chủ chặn lại lần nữa) + khối «Đề nghị chỉnh công của tôi» (trạng thái, lý do từ chối, lịch sử).

export const CORRECTIONS_URL = "/api/v1/attendance/corrections";

export function useMyCorrections() {
  const [items, setItems] = useState<CorrectionApi[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    const r = await otCall<{ items: CorrectionApi[] }>(CORRECTIONS_URL);
    if (r.ok) {
      setItems(r.data.items);
      setLoadFailed(false);
    } else setLoadFailed(true);
    setLoading(false);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  /** Ngày ("YYYY-MM-DD") đang có đề nghị chờ duyệt — nút trên dòng đó mờ. */
  const pendingDates = new Set((items ?? []).filter((c) => (CORRECTION_PENDING as readonly string[]).includes(c.status)).map((c) => c.work_date));
  return { items, loading, loadFailed, reload: load, pendingDates };
}

export interface CorrectionTarget {
  /** "YYYY-MM-DD" hoặc "" (chọn ngày trong hộp). */
  date: string;
  checkIn: string;
  checkOut: string;
}

export function CorrectionRequestDialog({
  target,
  today,
  onClose,
  onSaved,
}: {
  target: CorrectionTarget | null;
  /** Hôm nay "YYYY-MM-DD" (giờ VN, theo máy chủ) — chỉ chọn được ngày trước đó. */
  today: string;
  onClose: () => void;
  onSaved: (row: CorrectionApi) => void;
}) {
  const t = useTranslations("components.attendance.correction");
  const errorText = useOtErrorText();
  const [date, setDate] = useState(target?.date ?? "");
  const [checkIn, setCheckIn] = useState(target?.checkIn ?? "");
  const [checkOut, setCheckOut] = useState(target?.checkOut ?? "");
  const [reason, setReason] = useState("");
  const [evidence, setEvidence] = useState<UploadedEvidence[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const inMin = parseClock(checkIn);
  const outMin = parseClock(checkOut);
  const timeWrong = inMin !== null && outMin !== null && outMin <= inMin;
  const dateWrong = !!date && date >= today;
  const ready = !!date && !dateWrong && inMin !== null && outMin !== null && !timeWrong && reason.trim().length > 0 && evidence.length > 0;
  const maxDate = (() => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  })();

  const submit = async () => {
    if (!ready || busy || uploading) return;
    setBusy(true);
    setError(null);
    const r = await otCall<CorrectionApi>(CORRECTIONS_URL, {
      method: "POST",
      body: { work_date: date, check_in: checkIn, check_out: checkOut, reason, evidence: evidence.map((e) => e.key) },
    });
    setBusy(false);
    if (r.ok) onSaved(r.data);
    else setError(errorText(r));
  };

  return (
    <OtModal
      open={target !== null}
      title={t("formTitle")}
      busy={busy}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={OT_BTN_SECONDARY}>
            {t("cancel")}
          </button>
          <button
            type="button"
            data-correction-submit
            onClick={() => void submit()}
            disabled={!ready || busy || uploading}
            aria-busy={busy || undefined}
            className={OT_BTN_PRIMARY}
          >
            {busy ? t("sending") : t("send")}
          </button>
        </>
      }
    >
      <p className="text-[12px] text-slate-500">{t("formHint")}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block min-w-0">
          <span className="mb-1 block text-[12px] font-medium text-slate-600">
            {t("date")} <span className="text-red-600">*</span>
          </span>
          <input
            type="date"
            required
            max={maxDate}
            value={date}
            aria-invalid={dateWrong || undefined}
            onChange={(e) => setDate(e.target.value)}
            className={OS_INPUT_CLASS}
          />
        </label>
        <label className="block min-w-0">
          <span className="mb-1 block text-[12px] font-medium text-slate-600">
            {t("checkIn")} <span className="text-red-600">*</span>
          </span>
          <input type="time" required value={checkIn} onChange={(e) => setCheckIn(e.target.value)} className={OS_INPUT_CLASS} />
        </label>
        <label className="block min-w-0">
          <span className="mb-1 block text-[12px] font-medium text-slate-600">
            {t("checkOut")} <span className="text-red-600">*</span>
          </span>
          <input
            type="time"
            required
            value={checkOut}
            aria-invalid={timeWrong || undefined}
            onChange={(e) => setCheckOut(e.target.value)}
            className={OS_INPUT_CLASS}
          />
        </label>
      </div>
      {dateWrong && <p className="text-[12px] text-os-danger">{t("datePastOnly")}</p>}
      {timeWrong && <p className="text-[12px] text-os-danger">{t("outAfterIn")}</p>}
      <label className="block">
        <span className="mb-1 block text-[12px] font-medium text-slate-600">
          {t("reason")} <span className="text-red-600">*</span>
        </span>
        <textarea
          required
          rows={3}
          maxLength={CORRECTION_REASON_MAX}
          value={reason}
          placeholder={t("reasonPlaceholder")}
          onChange={(e) => setReason(e.target.value)}
          className={cn(OS_INPUT_CLASS, "h-auto py-2")}
        />
      </label>
      <EvidencePicker value={evidence} onChange={setEvidence} required disabled={busy} onBusyChange={setUploading} />
      {error && <OtAlert>{error}</OtAlert>}
    </OtModal>
  );
}

export function MyCorrectionsSection({ state }: { state: ReturnType<typeof useMyCorrections> }) {
  const t = useTranslations("components.attendance.correction");
  const locale = useLocale();
  const [open, setOpen] = useState<string | null>(null);
  const { items, loading, loadFailed, reload } = state;
  return (
    <SectionCard title={t("mineTitle")} subtitle={t("mineSubtitle")}>
      {items ? (
        items.length === 0 ? (
          <ScreenEmpty title={t("mineEmpty")} hint={t("mineEmptyHint")} />
        ) : (
          <ul className="space-y-2" data-my-corrections>
            {items.map((c) => (
              <li key={c.id} className="min-w-0 rounded-xl border border-os-line p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[14px] font-semibold capitalize text-os-ink">{formatWorkDate(c.work_date, locale, "short")}</p>
                  <CorrectionStatusChip status={c.status} />
                </div>
                <div className="mt-2">
                  <CorrectionTimes c={c} />
                </div>
                {c.reject_reason && (
                  <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[13px] text-rose-800">
                    <span className="font-semibold">{t("rejectReason")}: </span>
                    {c.reject_reason}
                  </p>
                )}
                <button
                  type="button"
                  aria-expanded={open === c.id}
                  onClick={() => setOpen(open === c.id ? null : c.id)}
                  className="mt-2 text-[12px] font-medium text-os-accent hover:underline"
                >
                  {open === c.id ? t("hideDetail") : t("showDetail")}
                </button>
                {open === c.id && (
                  <div className="mt-2 space-y-2">
                    <p className="whitespace-pre-wrap break-words text-[13px] text-os-ink">{c.reason}</p>
                    <EvidenceList items={c.evidence} />
                    <ApprovalHistory events={c.history} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )
      ) : loading ? (
        <ScreenLoading rows={2} />
      ) : loadFailed ? (
        <ScreenError title={t("loadError")} onRetry={() => void reload()} />
      ) : null}
    </SectionCard>
  );
}
