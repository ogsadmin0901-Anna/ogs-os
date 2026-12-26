"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  EMPTY_BACKLOG_FILTERS,
  backlogFilterKey,
  backlogFiltersToSearch,
  paramsFromSearch,
  parseBacklogFilters,
  type BacklogFilters,
} from "@/lib/backlog-filter";

/** Gom các lần gõ phím (ô tìm kiếm) trước khi ghi URL — tránh spam history.replaceState. */
const URL_SYNC_DELAY_MS = 250;

export interface BacklogFilterState {
  filters: BacklogFilters;
  setFilter: <K extends keyof BacklogFilters>(key: K, value: BacklogFilters[K]) => void;
  clearFilters: () => void;
}

/**
 * Bộ lọc Backlog: URL là nơi lưu (reload / chia sẻ link giữ nguyên bộ lọc), state React để bấm / gõ phản hồi ngay.
 * - Khởi tạo từ URL ĐANG CÓ trên trình duyệt (useSearchParams), KHÔNG từ prop server: Back / Forward có thể dựng lại
 *   trang từ RSC cũ trong cache của router (bộ lọc lúc trang được tải) — URL mới là bản đúng.
 * - state → URL bằng history.replaceState (không gọi lại server, không thêm bước lịch sử): ô tìm kiếm gom phím
 *   URL_SYNC_DELAY_MS, các bộ lọc bấm chọn ghi ngay.
 * - URL đổi từ BÊN NGOÀI mà trang không mount lại (bấm tab Backlog / link sidebar về /spaces/A, Back / Forward giữa 2 bước
 *   lịch sử của cùng trang) → đọc lại bộ lọc từ URL.
 * `initial` (bộ lọc server đọc sẵn) chỉ dùng khi không đọc được URL (render ngoài App Router).
 * `enabled` = false: không đọc / ghi URL (màn dùng chung component nhưng không có bộ lọc này — vd Bảng của CRM / HR & FIN, OGS-284).
 */
export function useBacklogFilters(initial: BacklogFilters | undefined, currentUserId: string | null, enabled = true): BacklogFilterState {
  const searchParams = useSearchParams();
  // Bộ lọc trên URL ở dạng chuẩn (chỉ tham số lọc) — đổi khi điều hướng hoặc khi chính hook ghi URL.
  const urlKey = searchParams ? backlogFilterKey(searchParams, currentUserId) : null;
  const [filters, setFilters] = useState<BacklogFilters>(() =>
    searchParams ? parseBacklogFilters(paramsFromSearch(searchParams), currentUserId) : (initial ?? EMPTY_BACKLOG_FILTERS),
  );
  /** Bộ lọc (dạng chuẩn) mà URL đang mang theo hiểu biết của hook: lúc mount + mỗi lần hook tự ghi URL. */
  const syncedKeyRef = useRef(urlKey);
  /** Lần ghi URL kế tiếp: 0 = ngay (bấm chọn), URL_SYNC_DELAY_MS = gom phím (ô tìm kiếm). */
  const writeDelayRef = useRef(URL_SYNC_DELAY_MS);

  // URL → state, chỉ khi URL đổi KHÔNG do hook ghi.
  useEffect(() => {
    if (!enabled || urlKey === null || urlKey === syncedKeyRef.current) return;
    // Render trễ của 1 URL cũ (useSearchParams cập nhật trong transition) trong khi trình duyệt đã ở URL mới hơn → bỏ qua.
    if (backlogFilterKey(window.location.search, currentUserId) !== urlKey) return;
    syncedKeyRef.current = urlKey;
    setFilters(parseBacklogFilters(paramsFromSearch(window.location.search), currentUserId));
  }, [urlKey, currentUserId, enabled]);

  // state → URL.
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => {
      const { pathname, search, hash } = window.location;
      const next = backlogFiltersToSearch(search, filters, currentUserId);
      syncedKeyRef.current = backlogFiltersToSearch("", filters, currentUserId);
      if (next !== search) window.history.replaceState(null, "", `${pathname}${next}${hash}`);
    }, writeDelayRef.current);
    return () => window.clearTimeout(timer);
  }, [filters, currentUserId, enabled]);

  const setFilter = useCallback(<K extends keyof BacklogFilters>(key: K, value: BacklogFilters[K]) => {
    writeDelayRef.current = key === "query" ? URL_SYNC_DELAY_MS : 0;
    setFilters((prev) => ({ ...prev, [key]: value }));
  }, []);
  const clearFilters = useCallback(() => {
    writeDelayRef.current = 0;
    setFilters(EMPTY_BACKLOG_FILTERS);
  }, []);

  return { filters, setFilter, clearFilters };
}
