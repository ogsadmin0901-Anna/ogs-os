"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  attendanceErrorCodeOf,
  msUntilNextVnDay,
  type AttendanceErrorCode,
  type AttendanceMeApi,
  type AttendanceTodayApi,
} from "@/lib/attendance/attendance-model";

// Dữ liệu chấm công của người đang đăng nhập (OGS-194) — đọc / ghi qua API /api/v1/attendance/* (cùng API App dùng). Giờ do máy chủ
// ghi; màn hình chỉ gửi lệnh, KHÔNG gửi giờ hay vị trí. Tự tải lại khi quay lại tab và lúc sang ngày mới (00:00 giờ VN).

export type AttendanceActionError = AttendanceErrorCode | "unauthorized" | "generic";
export type AttendanceKind = "in" | "out";

const ME_URL = "/api/v1/attendance/me";
const ACTION_URL: Record<AttendanceKind, string> = {
  in: "/api/v1/attendance/check-in",
  out: "/api/v1/attendance/check-out",
};
/** Đệm sau 00:00 để chắc máy chủ đã sang ngày mới. */
const MIDNIGHT_PAD_MS = 5_000;

export function useAttendance(month: string | null) {
  const [data, setData] = useState<AttendanceMeApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState<AttendanceKind | null>(null);
  const [actionError, setActionError] = useState<AttendanceActionError | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const res = await fetch(month ? `${ME_URL}?month=${encodeURIComponent(month)}` : ME_URL, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as { data: AttendanceMeApi };
      if (mine !== seq.current) return;
      setData(body.data);
      setLoadFailed(false);
    } catch {
      if (mine === seq.current) setLoadFailed(true);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  // Quay lại tab → tải lại (có thể đã qua 0h hoặc đã chấm ở máy khác).
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load]);

  // Sang ngày mới (00:00 giờ VN, theo giờ máy chủ của lần tải gần nhất) → tải lại: hôm nay về Chưa chấm.
  const serverNow = data?.now;
  useEffect(() => {
    if (!serverNow) return;
    const timer = window.setTimeout(() => void load(), msUntilNextVnDay(new Date(serverNow)) + MIDNIGHT_PAD_MS);
    return () => window.clearTimeout(timer);
  }, [serverNow, load]);

  const act = useCallback(
    async (kind: AttendanceKind) => {
      setBusy(kind);
      setActionError(null);
      try {
        const res = await fetch(ACTION_URL[kind], { method: "POST", cache: "no-store" });
        const body = (await res.json().catch(() => null)) as { data?: { today?: AttendanceTodayApi } | null; error?: unknown } | null;
        const today = body?.data?.today;
        if (today) setData((prev) => (prev ? { ...prev, today } : prev));
        if (!res.ok) setActionError(res.status === 401 ? "unauthorized" : (attendanceErrorCodeOf(body?.error) ?? "generic"));
      } catch {
        setActionError("generic");
      } finally {
        setBusy(null);
      }
      // Lịch sử tháng đang xem có thể đổi (dòng hôm nay) → tải lại.
      await load();
    },
    [load],
  );

  return { data, loading, loadFailed, busy, actionError, reload: load, act };
}
