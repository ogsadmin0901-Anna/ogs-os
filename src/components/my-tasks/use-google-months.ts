"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getGoogleCalendarEvents } from "@/actions/calendar-w14";
import { actionErrorMessage } from "@/lib/action-error";
import type { Ymd } from "@/lib/calendar-time";
import { monthSpan, type GoogleMonthState } from "@/lib/my-work-google-model";

// OGS-350 — đọc họp Google Calendar của người xem theo TỪNG THÁNG cho trang Công việc V3 (máy tính). Dùng lại getGoogleCalendarEvents
// (phần đọc của Lịch W14: chỉ lịch của chính người đăng nhập, đã bỏ sự kiện OS tự đẩy sang, cache 5 phút ở máy chủ).
//  - Tháng chưa có trong bảng = đang tải (không đặt state đồng bộ trong effect).
//  - Tháng đã đọc giữ lại; đọc lại ngầm khi `refreshKey` đổi (việc vừa tải lại) và lần đọc trước đã quá 5 phút.
//  - retry(): đọc lại mọi tháng (Thử lại, vừa kết nối Google).

const STALE_MS = 5 * 60 * 1000;

export function useGoogleMonths(
  months: readonly Ymd[],
  opts: {
    enabled: boolean;
    refreshKey: string;
    errorText: string;
    /** Khung khớp truy vấn này thì không đọc (vd điện thoại — lần vẽ đầu chưa biết cỡ màn). */
    skipMedia?: string;
  },
): { states: ReadonlyMap<Ymd, GoogleMonthState>; retry: () => void } {
  const [states, setStates] = useState<ReadonlyMap<Ymd, GoogleMonthState>>(new Map());
  const [generation, setGeneration] = useState(0);
  const requestedAt = useRef(new Map<Ymd, number>());
  /** Tháng đang đọc → mã lần đọc (chỉ lần đọc mới nhất được xoá dấu "đang đọc"). */
  const inflight = useRef(new Map<Ymd, number>());
  const requestSeq = useRef(0);
  const generationRef = useRef(0);
  const errorText = useRef(opts.errorText);
  useEffect(() => {
    errorText.current = opts.errorText;
  });

  const monthsKey = months.join(",");
  useEffect(() => {
    if (!opts.enabled || (opts.skipMedia && window.matchMedia(opts.skipMedia).matches)) return;
    const now = Date.now();
    const gen = generationRef.current;
    for (const month of monthsKey.split(",").filter(Boolean)) {
      if (inflight.current.has(month)) continue;
      const at = requestedAt.current.get(month);
      if (at !== undefined && now - at < STALE_MS) continue;
      const request = ++requestSeq.current;
      inflight.current.set(month, request);
      requestedAt.current.set(month, now);
      const span = monthSpan(month);
      getGoogleCalendarEvents({ from: span.start, to: span.end })
        .then((read): GoogleMonthState => read)
        .catch((err: unknown): GoogleMonthState => ({ status: "error", email: "", message: actionErrorMessage(err, errorText.current) }))
        .then((next) => {
          if (inflight.current.get(month) === request) inflight.current.delete(month);
          // Bấm Thử lại / kết nối lại trong lúc đang đọc → bỏ kết quả cũ.
          if (gen !== generationRef.current) return;
          setStates((current) => new Map(current).set(month, next));
        });
    }
  }, [opts.enabled, opts.skipMedia, monthsKey, opts.refreshKey, generation]);

  const retry = useCallback(() => {
    generationRef.current += 1;
    requestedAt.current.clear();
    inflight.current.clear();
    setStates(new Map());
    setGeneration((g) => g + 1);
  }, []);

  return { states, retry };
}
