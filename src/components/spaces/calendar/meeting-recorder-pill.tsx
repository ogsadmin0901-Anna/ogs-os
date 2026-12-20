"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { LoaderCircle, Square, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { formatElapsed } from "@/lib/meeting-minutes/panel-model";
import { recorderStore, retryUpload, setRecorderMessages, stopAndUpload } from "./meeting-recorder";

// Thanh nổi "Đang ghi họp" (OGS-165) — gắn ở layout dashboard: đóng hộp chi tiết sự kiện hay sang trang khác vẫn thấy đồng hồ và nút
// Dừng / Tải lại của bộ ghi âm (meeting-recorder.ts). Không ghi gì → không hiện. Cũng là nơi đặt câu báo đã dịch cho bộ ghi.

export function MeetingRecorderPill() {
  const t = useTranslations("components.spaces.calendar.meetingMinutes");
  const recorder = useSyncExternalStore(recorderStore.subscribe, recorderStore.getSnapshot, recorderStore.getServerSnapshot);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRecorderMessages({
      uploaded: t("daTaiLenDangXuLy"),
      uploadFailed: t("khongTaiLenDuoc"),
      emptyRecording: t("banGhiRong"),
      autoStopped: t("tuDungDuBaGio"),
    });
  }, [t]);

  useEffect(() => {
    if (recorder.phase !== "recording") return;
    const id = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(id);
  }, [recorder.phase]);

  if (recorder.phase === "idle") return null;

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="status"
      data-meeting-recorder-pill
      className="no-print fixed bottom-20 left-1/2 z-[55] flex -translate-x-1/2 items-center gap-2 rounded-full border border-slate-200 bg-white py-1.5 pl-3 pr-1.5 text-[13px] shadow-lg md:bottom-6"
    >
      {recorder.phase === "recording" && (
        <>
          <span aria-hidden className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-600" />
          <span className="font-semibold text-red-700">{recorder.external ? t("dangGhiCoKhachNgoai") : t("dangGhiHop")}</span>
          <span className="font-mono tabular-nums text-slate-700">{formatElapsed((now - recorder.startedAt) / 1000)}</span>
          <button
            type="button"
            onClick={() => void act(stopAndUpload)}
            disabled={busy}
            className="inline-flex h-7 items-center gap-1 rounded-full bg-slate-900 px-3 text-[12px] font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
          >
            <Square size={11} aria-hidden />
            {t("dung")}
          </button>
        </>
      )}
      {recorder.phase === "uploading" && (
        <span className="flex items-center gap-2 pr-2 text-slate-700">
          <LoaderCircle size={14} aria-hidden className="animate-spin" />
          {t("dangTaiFileGhiAm")}
        </span>
      )}
      {recorder.phase === "upload-failed" && (
        <>
          <span className="font-medium text-red-700">{t("taiGhiAmLoi")}</span>
          <button
            type="button"
            onClick={() => void act(retryUpload)}
            disabled={busy}
            className="inline-flex h-7 items-center gap-1 rounded-full bg-blue-600 px-3 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Upload size={12} aria-hidden />
            {t("taiLai")}
          </button>
        </>
      )}
    </div>
  );
}
