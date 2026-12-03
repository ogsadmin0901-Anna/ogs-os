"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { LoaderCircle, Video } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { disconnectGoogle, getGoogleStatus } from "@/actions/google-account";
import { actionErrorMessage } from "@/lib/action-error";
import { GOOGLE_CONNECT_MESSAGE } from "@/lib/google/connect-page";
import type { GoogleStatus } from "@/lib/time-block-types";

// "Google Meet" trong form sự kiện (owner 2026-10-31: link Meet phải TỰ ĐỘNG, không copy dán).
// Chưa kết nối → "Kết nối Google" mở popup OAuth (/api/google/connect), form giữ nguyên nội dung đang nhập;
// popup báo kết quả bằng postMessage, đóng popup cũng tự đọc lại trạng thái. Đã kết nối → công tắc bật / tắt Meet.
// Máy chủ chưa cấu hình Google (context.google thiếu / configured false) → không hiện gì.

const POPUP_FEATURES = "popup,width=520,height=680";
const POPUP_POLL_MS = 600;

interface GoogleMeetFieldProps {
  status: GoogleStatus | undefined;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Link Meet hiện có (form sửa). */
  meetUrl: string | null;
}

function useGoogleStatus(initial: GoogleStatus | undefined) {
  const [status, setStatus] = useState(initial);
  const refresh = useCallback(async () => {
    try {
      const next = await getGoogleStatus();
      setStatus(next);
      return next;
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không đọc được trạng thái kết nối Google"));
      return null;
    }
  }, []);
  // Context có thể cũ (vừa kết nối ở form khác) → đọc lại 1 lần khi mở form.
  const configured = initial?.configured ?? false;
  useEffect(() => {
    if (configured) void refresh();
  }, [configured, refresh]);
  return { status, setStatus, refresh };
}

export function GoogleMeetField({ status: initial, checked, onChange, meetUrl }: GoogleMeetFieldProps) {
  const labelId = useId();
  const hintId = useId();
  const { status, setStatus, refresh } = useGoogleStatus(initial);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const pollRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) window.clearInterval(pollRef.current);
    pollRef.current = null;
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data as { type?: unknown; ok?: unknown; email?: unknown; error?: unknown } | null;
      if (data?.type !== GOOGLE_CONNECT_MESSAGE) return;
      stopPolling();
      setConnecting(false);
      if (data.ok === true && typeof data.email === "string") {
        setStatus({ configured: true, email: data.email });
        onChange(true);
        toast.success(`Đã kết nối Google: ${data.email}`);
      } else {
        toast.error(typeof data.error === "string" ? data.error : "Chưa kết nối được Google");
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      stopPolling();
    };
  }, [onChange, setStatus, stopPolling]);

  if (!status?.configured) return null;

  const connect = () => {
    const returnTo = `${window.location.pathname}${window.location.search}`;
    const popup = window.open(`/api/google/connect?returnTo=${encodeURIComponent(returnTo)}`, "arena-google-connect", POPUP_FEATURES);
    if (!popup) {
      toast.error("Trình duyệt đang chặn cửa sổ bật lên — cho phép popup cho trang này rồi bấm lại");
      return;
    }
    setConnecting(true);
    stopPolling();
    // Popup đóng mà không có postMessage (huỷ giữa chừng / khác origin) → đọc lại trạng thái từ server.
    pollRef.current = window.setInterval(() => {
      if (!popup.closed) return;
      stopPolling();
      void refresh().then((next) => {
        setConnecting(false);
        if (next?.email) onChange(true);
      });
    }, POPUP_POLL_MS);
  };

  const disconnect = async () => {
    setDisconnecting(true);
    try {
      setStatus(await disconnectGoogle());
      if (!meetUrl) onChange(false);
      toast.success("Đã ngắt kết nối Google");
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không ngắt được kết nối Google"));
    } finally {
      setDisconnecting(false);
    }
  };

  const connected = status.email !== null;
  // Tạo Meet mới cần đã kết nối; Meet đã có (có thể do người khác tạo) thì tắt / bật lại (= giữ) được không cần kết nối.
  const canToggle = connected || Boolean(meetUrl);
  const hint =
    !checked && meetUrl
      ? "Lưu → bỏ link Meet và xoá sự kiện trên Google Calendar (người được mời nhận mail huỷ)."
      : checked && meetUrl
        ? "Link Meet giữ nguyên; dời giờ / đổi người tham gia sẽ tự cập nhật bên Google."
        : !connected
          ? "Kết nối tài khoản Google 1 lần để QMS tự tạo link Meet (sự kiện cũng lên Google Calendar của bạn)."
          : checked
            ? `Lưu → tạo link Meet trên Google Calendar của ${status.email}. Người tham gia nhận lời mời qua email Google.`
            : `Đang dùng Google: ${status.email}`;

  return (
    <div className="space-y-1.5" data-google-meet-field>
      <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2.5">
        <Video size={16} aria-hidden className={checked ? "text-blue-600" : "text-slate-400"} />
        <span id={labelId} className="flex-1 text-[13px] font-medium text-slate-800">
          Google Meet
        </span>
        {canToggle ? (
          <Switch checked={checked} onChange={onChange} aria-labelledby={labelId} aria-describedby={hintId} />
        ) : (
          <button
            type="button"
            onClick={connect}
            disabled={connecting}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-[12px] font-semibold text-slate-700 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-60"
          >
            {connecting && <LoaderCircle size={13} aria-hidden className="animate-spin" />}
            Kết nối Google
          </button>
        )}
      </div>
      <p id={hintId} className="flex flex-wrap items-center gap-x-2 text-[12px] text-slate-500">
        <span>{hint}</span>
        {connected && (
          <button
            type="button"
            onClick={disconnect}
            disabled={disconnecting}
            className="rounded font-medium text-slate-600 underline-offset-2 hover:text-red-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          >
            Ngắt kết nối
          </button>
        )}
      </p>
    </div>
  );
}
