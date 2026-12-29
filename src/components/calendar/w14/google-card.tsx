"use client";

import { useState } from "react";
import { ExternalLink, LoaderCircle, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import { minutesSince, type GoogleCalendarRead } from "@/lib/calendar-w14/calendar-w14-model";

// OGS-208 — Google Calendar ở đầu trang Lịch (W14). Chỉ đọc lịch của CHÍNH người đăng nhập.
// OGS-217: việc có hạn + ca Live của người đã kết nối tự đẩy sang Google (src/lib/google/os-push.ts).
// OGS-229: thu thành 1 dòng nhỏ đúng chỗ khối cũ — chữ G · trạng thái ngắn (cắt "…" khi hẹp) · nút nhỏ:
//  - Máy chủ chưa bật Google: chỉ CEO / Admin (`canSeeSetup`) thấy dòng kỹ thuật; người khác không thấy dòng Google.
//  - Đã kết nối: "Google · email" + nút mở Google ↗ + "Ngắt kết nối" (giữ hộp xác nhận cũ).
//  - Chưa kết nối / hết hạn: nút "Kết nối Google" / "Kết nối lại".
//  - Lỗi đọc Google: chữ lỗi ngắn + Thử lại; các mục OS vẫn hiện (trang tự lo).
//  - OGS-372: đã kết nối nhưng thiếu quyền lịch "OGS Meeting" → nút "Kết nối lại" (chữ đầy đủ ở tooltip / dòng trạng thái).

export type GoogleCardState = GoogleCalendarRead | { status: "loading"; email: string };

const GOOGLE_CALENDAR_URL = "https://calendar.google.com/";
const SMALL_BTN =
  "inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-60";
const BTN_LIGHT = `${SMALL_BTN} border-slate-200 bg-white text-slate-700 hover:bg-slate-50`;
const BTN_MAIN = `${SMALL_BTN} border-blue-600 bg-blue-600 text-white hover:bg-blue-700`;

export function GoogleCard({
  state,
  now,
  canSeeSetup,
  connecting,
  disconnecting,
  onConnect,
  onDisconnect,
  onRetry,
}: {
  state: GoogleCardState;
  now: number;
  /** Người xem là CEO / Admin — thấy dòng "máy chủ chưa bật Google". */
  canSeeSetup: boolean;
  connecting: boolean;
  disconnecting: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onRetry: () => void;
}) {
  const t = useTranslations("components.calendar.w14.google");
  const [confirming, setConfirming] = useState(false);
  if (state.status === "not-configured" && !canSeeSetup) return null;
  const connected = state.status === "ok" || state.status === "loading" || state.status === "error";
  const meetingReconnect = (state.status === "ok" || state.status === "error") && state.meetingReconnect === true;

  let line: string;
  if (state.status === "ok" || state.status === "loading" || state.status === "error") line = t("dongEmail", { email: state.email });
  else if (state.status === "reconnect") line = t("dongKetNoiLai");
  else if (state.status === "not-configured") line = t("chuaCauHinh");
  else line = t("dongChuaKetNoi");

  return (
    <section
      aria-label={t("tieuDe")}
      title={connected ? t("ghiChu") : undefined}
      data-google-card={state.status}
      className="flex h-10 min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3"
    >
      <span aria-hidden className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-slate-700 text-[11px] font-bold text-white">
        G
      </span>
      <p className={cn("min-w-0 flex-1 truncate text-[13px]", state.status === "not-configured" ? "text-slate-500" : "text-slate-700")} data-google-line>
        {state.status === "loading" && <LoaderCircle size={13} aria-hidden className="mr-1 inline animate-spin align-[-2px] motion-reduce:animate-none" />}
        {line}
        {state.status === "ok" && (
          <span className="text-slate-500 max-sm:hidden"> · {t("capNhat", { minutes: minutesSince(state.fetchedAt, now) })}</span>
        )}
        {meetingReconnect && <span className="text-amber-800 max-md:hidden"> · {t("canKetNoiLaiOgs")}</span>}
      </p>
      {meetingReconnect && (
        <button type="button" className={BTN_MAIN} onClick={onConnect} disabled={connecting} title={t("canKetNoiLaiOgs")} data-google-meeting-reconnect>
          {connecting && <LoaderCircle size={13} aria-hidden className="animate-spin motion-reduce:animate-none" />}
          {t("ketNoiLaiNgan")}
        </button>
      )}
      {state.status === "error" && (
        <span role="alert" title={state.message} className="inline-flex min-w-0 shrink items-center gap-1 text-[12px] text-amber-800" data-google-error>
          <span className="truncate max-[480px]:sr-only">{t("loiNgan")}</span>
          <button type="button" onClick={onRetry} className="inline-flex shrink-0 items-center gap-1 font-semibold text-amber-900 underline-offset-2 hover:underline">
            <RefreshCw size={12} aria-hidden />
            {t("thuLai")}
          </button>
        </span>
      )}
      {connected ? (
        <>
          <a
            href={GOOGLE_CALENDAR_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(BTN_LIGHT, "w-7 justify-center px-0")}
            aria-label={t("moGoogle")}
            title={t("moGoogle")}
            data-google-open
          >
            <ExternalLink size={13} aria-hidden />
          </a>
          <button type="button" className={BTN_LIGHT} onClick={() => setConfirming(true)} disabled={disconnecting} data-google-disconnect>
            {disconnecting ? t("dangNgat") : t("ngatKetNoi")}
          </button>
        </>
      ) : state.status !== "not-configured" ? (
        <button type="button" className={BTN_MAIN} onClick={onConnect} disabled={connecting} data-google-connect>
          {connecting && <LoaderCircle size={13} aria-hidden className="animate-spin motion-reduce:animate-none" />}
          {state.status === "reconnect" ? t("ketNoiLaiNgan") : t("ketNoiNgan")}
        </button>
      ) : null}
      <ConfirmDialog
        open={confirming}
        title={t("xacNhanTieuDe")}
        description={t("xacNhanMoTa")}
        confirmLabel={t("ngatKetNoi")}
        variant="danger"
        busy={disconnecting}
        busyLabel={t("dangNgat")}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          onDisconnect();
        }}
      />
    </section>
  );
}
