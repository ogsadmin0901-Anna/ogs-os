"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { GOOGLE_CONNECT_MESSAGE } from "@/lib/google/connect-page";

// Nút "Kết nối Google Calendar" (OGS-208 — tách từ trang Lịch W14 để trang Công việc V3 dùng chung, OGS-350): mở cửa sổ nhỏ
// /api/google/connect; cửa sổ báo kết quả bằng postMessage (cùng nguồn). Cửa sổ bị chặn → mở cả trang rồi quay lại trang đang xem.
// Đóng cửa sổ mà không có tin báo → onPopupClosed (trang tự hỏi lại máy chủ qua lần đọc sự kiện).

const POPUP_FEATURES = "popup,width=520,height=680";
const POPUP_POLL_MS = 600;

export function useGoogleConnect({
  onConnected,
  onPopupClosed,
  failText,
}: {
  /** Kết nối xong (email Google). */
  onConnected: (email: string) => void;
  /** Cửa sổ đóng mà không có tin báo. */
  onPopupClosed?: () => void;
  /** Câu báo khi kết nối không thành công mà cửa sổ không gửi lý do. */
  failText: string;
}): { connecting: boolean; connect: () => void } {
  const [connecting, setConnecting] = useState(false);
  const pollRef = useRef<number | null>(null);
  const handlers = useRef({ onConnected, onPopupClosed, failText });
  useEffect(() => {
    handlers.current = { onConnected, onPopupClosed, failText };
  });
  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) window.clearInterval(pollRef.current);
    pollRef.current = null;
  }, []);
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      const msg = event.data as { type?: unknown; ok?: unknown; email?: unknown; error?: unknown } | null;
      if (msg?.type !== GOOGLE_CONNECT_MESSAGE) return;
      stopPolling();
      setConnecting(false);
      if (msg.ok === true && typeof msg.email === "string") handlers.current.onConnected(msg.email);
      else toast.error(typeof msg.error === "string" ? msg.error : handlers.current.failText);
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      stopPolling();
    };
  }, [stopPolling]);
  const connect = useCallback(() => {
    const returnTo = `${window.location.pathname}${window.location.search}`;
    const url = `/api/google/connect?returnTo=${encodeURIComponent(returnTo)}`;
    const popup = window.open(url, "arena-google-connect", POPUP_FEATURES);
    if (!popup) {
      // Cửa sổ bị chặn → mở cả trang; xong quay lại trang đang xem.
      window.location.assign(url);
      return;
    }
    setConnecting(true);
    stopPolling();
    pollRef.current = window.setInterval(() => {
      if (!popup.closed) return;
      stopPolling();
      setConnecting(false);
      handlers.current.onPopupClosed?.();
    }, POPUP_POLL_MS);
  }, [stopPolling]);
  return { connecting, connect };
}
