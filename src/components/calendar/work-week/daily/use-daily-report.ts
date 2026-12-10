"use client";

import { useCallback, useEffect, useState } from "react";
import { getDailyReport, listDailyReports } from "@/actions/work-week";
import { actionErrorMessage } from "@/lib/action-error";
import type { Ymd } from "@/lib/calendar-time";
import type { DailyReport, DailyReportListItem } from "@/lib/work-week/types";
import { useTranslations } from "next-intl";

// Tải dữ liệu Daily Report. Kết quả gắn "khoá" (người + ngày + lần tải) → đổi ngày không hiện nhầm số của ngày cũ.

interface Loaded<T> {
  key: string;
  data: T | null;
  error: string | null;
}

/** Tải 1 lần theo `key`; `reload()` tải lại. `enabled = false` → không gọi server. */
function useKeyedLoad<T>(key: string, enabled: boolean, load: () => Promise<T>, fallbackError: string) {
  const [nonce, setNonce] = useState(0);
  const fullKey = `${key}#${nonce}`;
  const [state, setState] = useState<Loaded<T>>({ key: "", data: null, error: null });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    load()
      .then((data) => {
        if (!cancelled) setState({ key: fullKey, data, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) setState({ key: fullKey, data: null, error: actionErrorMessage(err, fallbackError) });
      });
    return () => {
      cancelled = true;
    };
    // load đổi theo key — chỉ tải lại khi khoá đổi.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullKey, enabled]);

  const current = state.key === fullKey;
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  /** Ghi đè dữ liệu đang hiện (sau khi lưu) — không tải lại. */
  const replace = useCallback((data: T) => setState((s) => ({ ...s, data })), []);
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: enabled && !current,
    reload,
    replace,
  };
}

/** Báo cáo ngày của 1 người (chưa nộp → bản tự tổng hợp). */
export function useDailyReport(personId: string, date: Ymd, enabled = true) {
  const t = useTranslations("components.calendar.workWeek.daily.useDailyReport");
  const { data, error, loading, reload, replace } = useKeyedLoad<DailyReport>(
    `${personId}|${date}`,
    enabled,
    () => getDailyReport({ person: personId, date }),
    t("khongTaiDuocBaoCao"),
  );
  return { report: data, error, loading, reload, replace };
}

/** Báo cáo ngày của mọi người. `refreshKey` đổi → tải lại (sau khi tôi nộp). */
export function useDailyReportList(date: Ymd, refreshKey: number) {
  const t = useTranslations("components.calendar.workWeek.daily.useDailyReport");
  const { data, error, loading, reload } = useKeyedLoad<DailyReportListItem[]>(
    `${date}|${refreshKey}`,
    true,
    () => listDailyReports({ date }),
    t("khongTaiDuocBaoCao2"),
  );
  return { items: data, error, loading, reload };
}
