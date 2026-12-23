"use client";

import { useState } from "react";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { minutesSince, type GoogleCalendarRead } from "@/lib/calendar-w14/calendar-w14-model";
import { BTN_OUTLINE, BTN_PRIMARY } from "@/components/spaces/calendar/calendar-modal";

// OGS-208 — thẻ Google Calendar ở đầu trang Lịch (W14): chưa kết nối → nút Kết nối; đã kết nối → email · cập nhật x phút trước, nút "Mở
// Google Calendar ↗" + "Ngắt kết nối" (hộp xác nhận nói rõ mất luôn kết nối tạo Google Meet). Chỉ đọc lịch của CHÍNH người đăng nhập.
// Lỗi gọi Google → báo trong thẻ, các mục OS vẫn hiện (trang tự lo).
// OGS-217: tiêu đề "đồng bộ 2 chiều" — việc có hạn + ca Live của người đã kết nối tự đẩy sang Google (src/lib/google/os-push.ts).

export type GoogleCardState = GoogleCalendarRead | { status: "loading"; email: string };

const GOOGLE_CALENDAR_URL = "https://calendar.google.com/";

export function GoogleCard({
  state,
  now,
  connecting,
  disconnecting,
  onConnect,
  onDisconnect,
  onRetry,
}: {
  state: GoogleCardState;
  now: number;
  connecting: boolean;
  disconnecting: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onRetry: () => void;
}) {
  const t = useTranslations("components.calendar.w14.google");
  const [confirming, setConfirming] = useState(false);
  const connected = state.status === "ok" || state.status === "loading" || state.status === "error";

  let line: string;
  if (state.status === "ok") line = t("daKetNoi", { email: state.email, minutes: minutesSince(state.fetchedAt, now) });
  else if (state.status === "loading") line = t("dangTai", { email: state.email });
  else if (state.status === "error") line = t("daKetNoiNgan", { email: state.email });
  else if (state.status === "reconnect") line = t("canKetNoiLai");
  else line = t("chuaKetNoi");

  return (
    <section
      aria-labelledby="calendar-google-title"
      data-google-card={state.status}
      className="rounded-xl border border-slate-200 bg-white px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <h2 id="calendar-google-title" className="flex items-center gap-2 text-[14px] font-semibold text-slate-900">
            <span aria-hidden className="inline-flex h-5 w-5 items-center justify-center rounded bg-slate-700 text-[11px] font-bold text-white">
              G
            </span>
            {t("tieuDe")}
          </h2>
          <p className="mt-0.5 break-words text-[13px] text-slate-600" data-google-line>
            {state.status === "loading" && <LoaderCircle size={13} aria-hidden className="mr-1 inline animate-spin motion-reduce:animate-none" />}
            {line}
          </p>
          {state.status === "not-configured" && <p className="mt-0.5 text-[12px] text-slate-500">{t("chuaCauHinh")}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {connected ? (
            <>
              <a href={GOOGLE_CALENDAR_URL} target="_blank" rel="noopener noreferrer" className={BTN_OUTLINE} data-google-open>
                {t("moGoogle")}
              </a>
              <button type="button" className={BTN_OUTLINE} onClick={() => setConfirming(true)} disabled={disconnecting} data-google-disconnect>
                {disconnecting ? t("dangNgat") : t("ngatKetNoi")}
              </button>
            </>
          ) : (
            <button
              type="button"
              className={BTN_PRIMARY}
              onClick={onConnect}
              disabled={connecting || state.status === "not-configured"}
              data-google-connect
            >
              {connecting && <LoaderCircle size={14} aria-hidden className="animate-spin motion-reduce:animate-none" />}
              {state.status === "reconnect" ? t("ketNoiLai") : t("ketNoi")}
            </button>
          )}
        </div>
      </div>
      {state.status === "error" && (
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800" data-google-error>
          <span className="min-w-0 flex-1">{state.message}</span>
          <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 font-semibold text-amber-900 underline-offset-2 hover:underline">
            <RefreshCw size={13} aria-hidden />
            {t("thuLai")}
          </button>
        </div>
      )}
      {connected && <p className="mt-2 text-[12px] text-slate-500">{t("ghiChu")}</p>}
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
