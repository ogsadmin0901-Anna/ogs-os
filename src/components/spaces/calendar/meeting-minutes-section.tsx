"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, FileText, LoaderCircle, Mic, RotateCcw, Square, TriangleAlert, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { getMeetingPanel, cancelMeetingRecording, retryMeetingRecording, startMeetingRecording } from "@/actions/meeting-recordings";
import { actionErrorMessage } from "@/lib/action-error";
import { formatMinutes, vnMinuteOfDay } from "@/lib/calendar-time";
import { formatElapsed, mandatoryView, type MeetingPanel } from "@/lib/meeting-minutes/panel-model";
import { isProcessing } from "@/lib/meeting-minutes/status-model";
import type { TimeBlockItem } from "@/lib/time-block-types";
import { BTN_PRIMARY, BTN_SECONDARY, BTN_DANGER_GHOST } from "./calendar-modal";
import {
  beginRecording,
  cancelRecording,
  MicrophoneDeniedError,
  recorderStore,
  releaseMicrophone,
  requestMicrophone,
  retryUpload,
  stopAndUpload,
} from "./meeting-recorder";

// Khối "Biên bản họp" trong chi tiết sự kiện Lịch thuộc space (OGS-165): Ghi âm cuộc họp → Dừng (tải file lên) → Đang chép lời… →
// Đang viết biên bản… → Xem biên bản (file trong Bộ nhớ) | Lỗi + Xử lý lại. Có khách ngoài OGS → hộp nhắc trước khi ghi + nhãn trong
// lúc ghi. Space "Bắt buộc ghi biên bản AI" + sự kiện có Meet: trong giờ họp khối tự mở, nút ghi nổi bật, không thu gọn được; hết
// giờ mà chưa ghi → nhãn "Chưa có biên bản". Bộ ghi âm: meeting-recorder.ts (ghi tiếp khi đóng hộp). Server: actions/meeting-recordings.ts.

const POLL_MS = 5_000;

function useNow(active: boolean, everyMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [active, everyMs]);
  return now;
}

export function MeetingMinutesSection({ block }: { block: TimeBlockItem }) {
  const t = useTranslations("components.spaces.calendar.meetingMinutes");
  const blockId = block.id;
  const [panel, setPanel] = useState<MeetingPanel | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [micDenied, setMicDenied] = useState(false);
  const [confirmGuests, setConfirmGuests] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const recorder = useSyncExternalStore(recorderStore.subscribe, recorderStore.getSnapshot, recorderStore.getServerSnapshot);
  const mine = recorder.phase !== "idle" && recorder.blockId === blockId;
  const busyElsewhere = recorder.phase !== "idle" && recorder.blockId !== blockId;

  const load = useCallback(async () => {
    try {
      setPanel(await getMeetingPanel(blockId));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongTaiDuocBienBan")));
    } finally {
      setLoaded(true);
    }
  }, [blockId, t]);

  useEffect(() => {
    void load();
  }, [load]);

  // Máy này vừa tải xong → dùng khối server trả về.
  useEffect(() => {
    if (recorder.phase === "idle" && recorder.lastPanel?.blockId === blockId) setPanel(recorder.lastPanel);
  }, [recorder, blockId]);

  const latest = panel?.latest ?? null;
  const processing = latest !== null && isProcessing(latest.status);
  const remoteRecording = latest?.status === "RECORDING" && !mine;
  // Đang chép lời / viết biên bản, hoặc máy khác đang ghi → hỏi lại định kỳ.
  useEffect(() => {
    if (!processing && !remoteRecording) return;
    const id = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(id);
  }, [processing, remoteRecording, load]);

  const now = useNow(true, recorder.phase === "recording" && mine ? 1_000 : 60_000);
  if (!block.spaceId || !loaded || !panel) return null;

  const view = mandatoryView(
    { required: panel.required, startAt: new Date(block.startAt), endAt: new Date(block.endAt), hasRecording: panel.hasRecording || mine },
    new Date(now),
  );
  const hasActivity = mine || (latest !== null && latest.status !== "CANCELED");
  const open = view.autoOpen || expanded || hasActivity;
  const guests = panel.externalGuests;

  const start = async () => {
    setConfirmGuests(false);
    setMicDenied(false);
    setBusy(true);
    let stream: MediaStream | null = null;
    try {
      stream = await requestMicrophone();
    } catch (err) {
      setBusy(false);
      if (err instanceof MicrophoneDeniedError) setMicDenied(true);
      else toast.error(t("trinhDuyetKhongGhiDuoc"));
      return;
    }
    try {
      const result = await startMeetingRecording(blockId);
      beginRecording(stream, { blockId, recordingId: result.recordingId, maxSec: result.maxSec, external: guests.length > 0 });
      if (result.panel) setPanel(result.panel);
    } catch (err) {
      releaseMicrophone(stream);
      toast.error(actionErrorMessage(err, t("khongBatDauGhiDuoc")));
      void load();
    } finally {
      setBusy(false);
    }
  };

  const onRecordClick = () => {
    if (guests.length > 0) setConfirmGuests(true);
    else void start();
  };

  const run = async (action: () => Promise<MeetingPanel | null>, fallback: string) => {
    setBusy(true);
    try {
      const next = await action();
      if (next) setPanel(next);
      else void load();
    } catch (err) {
      toast.error(actionErrorMessage(err, fallback));
      void load();
    } finally {
      setBusy(false);
    }
  };

  const recordButton = panel.canRecord && !mine && !remoteRecording && (
    <button
      type="button"
      onClick={onRecordClick}
      disabled={busy || busyElsewhere}
      data-meeting-record
      className={view.autoOpen ? `${BTN_PRIMARY} h-10 bg-red-600 px-5 hover:bg-red-700 active:bg-red-800` : BTN_PRIMARY}
    >
      {busy ? <LoaderCircle size={14} aria-hidden className="animate-spin" /> : <Mic size={14} aria-hidden />}
      {t("ghiAmCuocHop")}
    </button>
  );

  return (
    <section
      aria-label={t("bienBanHop")}
      data-meeting-minutes
      className={`mt-3 rounded-lg border px-3 py-2.5 ${view.autoOpen ? "border-red-200 bg-red-50/50" : "border-slate-200 bg-slate-50/60"}`}
    >
      <div className="flex items-center gap-2">
        {view.autoOpen || hasActivity ? (
          <h3 className="flex flex-1 items-center gap-1.5 text-[13px] font-semibold text-slate-800">
            <FileText size={14} aria-hidden className="text-slate-500" />
            {t("bienBanHop")}
          </h3>
        ) : (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={open}
            className="flex flex-1 items-center gap-1.5 rounded text-left text-[13px] font-semibold text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          >
            {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
            {t("bienBanHop")}
          </button>
        )}
        {view.missing && (
          <span data-meeting-missing className="rounded-full border border-amber-200 bg-amber-50 px-2 text-[11px] font-semibold leading-5 text-amber-800">
            {t("chuaCoBienBanBatBuoc")}
          </span>
        )}
      </div>

      {open && (
        <div className="mt-2 space-y-2 text-[13px] text-slate-700">
          {view.autoOpen && !hasActivity && <p className="text-[12px] text-red-800">{t("spaceBatBuocGhi")}</p>}

          {mine && recorder.phase === "recording" && (
            <div className="space-y-2" data-meeting-recording>
              <div className="flex flex-wrap items-center gap-2">
                <span aria-hidden className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" />
                <span className="font-semibold text-red-700">{t("dangGhi")}</span>
                <span className="font-mono tabular-nums text-slate-700" aria-live="off">
                  {formatElapsed((now - recorder.startedAt) / 1000)}
                </span>
                {recorder.external && (
                  <span data-meeting-external className="rounded-full border border-amber-300 bg-amber-50 px-2 text-[11px] font-semibold leading-5 text-amber-800">
                    {t("dangGhiCoKhachNgoai")}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void run(stopAndUpload, t("khongTaiLenDuoc"))} disabled={busy} className={BTN_PRIMARY}>
                  <Square size={13} aria-hidden />
                  {t("dung")}
                </button>
                <button type="button" onClick={() => void run(cancelRecording, t("khongHuyDuoc"))} disabled={busy} className={BTN_DANGER_GHOST}>
                  <X size={14} aria-hidden />
                  {t("huy")}
                </button>
              </div>
              <p className="text-[12px] text-slate-500">{t("dongHopVanGhi")}</p>
            </div>
          )}

          {mine && recorder.phase === "uploading" && (
            <p className="flex items-center gap-2 text-slate-600">
              <LoaderCircle size={14} aria-hidden className="animate-spin" />
              {t("dangTaiFileGhiAm")}
            </p>
          )}

          {mine && recorder.phase === "upload-failed" && (
            <div className="space-y-2">
              <p className="flex items-start gap-1.5 text-red-700">
                <TriangleAlert size={14} aria-hidden className="mt-0.5 shrink-0" />
                {recorder.message}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void run(retryUpload, t("khongTaiLenDuoc"))} disabled={busy} className={BTN_PRIMARY}>
                  <Upload size={14} aria-hidden />
                  {t("taiLai")}
                </button>
                <button type="button" onClick={() => void run(cancelRecording, t("khongHuyDuoc"))} disabled={busy} className={BTN_DANGER_GHOST}>
                  {t("boBanGhi")}
                </button>
              </div>
            </div>
          )}

          {!mine && remoteRecording && latest && (
            <div className="flex flex-wrap items-center gap-2">
              <span aria-hidden className="h-2 w-2 rounded-full bg-red-500" />
              <span>
                {t("nguoiKhacDangGhi", { name: latest.startedByName, time: formatMinutes(vnMinuteOfDay(new Date(latest.startedAt))) })}
              </span>
              {panel.canRecord && (
                <button
                  type="button"
                  onClick={() => void run(() => cancelMeetingRecording(latest.id), t("khongHuyDuoc"))}
                  disabled={busy}
                  className={BTN_DANGER_GHOST}
                >
                  {t("huyLanGhiNay")}
                </button>
              )}
            </div>
          )}

          {!mine && processing && latest && (
            <p className="flex items-center gap-2 text-slate-600" data-meeting-status={latest.status}>
              <LoaderCircle size={14} aria-hidden className="animate-spin" />
              {latest.status === "SUMMARIZING" ? t("dangVietBienBan") : t("dangChepLoi")}
            </p>
          )}

          {!mine && latest?.status === "DONE" && (
            <p className="flex flex-wrap items-center gap-2" data-meeting-status="DONE">
              {latest.minutesHref ? (
                <Link href={latest.minutesHref} className="inline-flex items-center gap-1.5 font-semibold text-blue-700 hover:underline">
                  <FileText size={14} aria-hidden />
                  {t("xemBienBan")}
                </Link>
              ) : (
                <span className="text-slate-500">{t("bienBanDaBiXoa")}</span>
              )}
            </p>
          )}

          {!mine && latest?.status === "FAILED" && (
            <div className="space-y-2" data-meeting-status="FAILED">
              <p className="flex items-start gap-1.5 text-red-700">
                <TriangleAlert size={14} aria-hidden className="mt-0.5 shrink-0" />
                {latest.error ?? t("loiKhongRo")}
              </p>
              {latest.canRetry && (
                <button
                  type="button"
                  onClick={() => void run(() => retryMeetingRecording(latest.id), t("khongXuLyLaiDuoc"))}
                  disabled={busy}
                  className={BTN_SECONDARY}
                >
                  <RotateCcw size={14} aria-hidden />
                  {t("xuLyLai")}
                </button>
              )}
            </div>
          )}

          {!mine && processing && latest?.canRetry && (
            <button
              type="button"
              onClick={() => void run(() => retryMeetingRecording(latest.id), t("khongXuLyLaiDuoc"))}
              disabled={busy}
              className={BTN_SECONDARY}
            >
              <RotateCcw size={14} aria-hidden />
              {t("xuLyLai")}
            </button>
          )}

          {recordButton && !processing && (
            <div className="flex flex-wrap items-center gap-2">
              {recordButton}
              {busyElsewhere && <span className="text-[12px] text-slate-500">{t("dangGhiCuocHopKhac")}</span>}
            </div>
          )}

          {micDenied && (
            <p role="alert" className="text-[12px] font-medium text-red-700">
              {t("canChoPhepMicro")}
            </p>
          )}

          {!panel.canRecord && !hasActivity && <p className="text-[12px] text-slate-500">{t("chiNguoiThamGiaGhi")}</p>}
        </div>
      )}

      <ConfirmDialog
        open={confirmGuests}
        title={t("coKhachNgoaiOgs")}
        description={t("baoMoiNguoiDangGhi", { emails: guests.join(", ") })}
        confirmLabel={t("dongYBatDauGhi")}
        cancelLabel={t("deSau")}
        onCancel={() => setConfirmGuests(false)}
        onConfirm={() => void start()}
      />
    </section>
  );
}
