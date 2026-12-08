"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { canonicalSearch, mergeSearch, toParams, type UrlCodec } from "@/lib/url-state-model";

/** Gom các lần gõ / bấm liên tục trước khi ghi URL. */
const DEFAULT_DELAY_MS = 0;

/**
 * Bộ lọc / sắp xếp / trang của 1 danh sách nằm trên URL (OGS-63 phần B; tách từ src/components/crm/use-url-params.ts và
 * src/hooks/use-backlog-filters.ts). Dùng chung cho CRM, Dự án, Việc của tôi.
 * - Khởi tạo từ URL ĐANG CÓ trên trình duyệt (useSearchParams), không từ prop server: Back / Forward có thể dựng lại trang từ RSC cũ
 *   trong cache của router (bộ lọc lúc trang được tải lần đầu) — URL mới là bản đúng.
 * - state → URL bằng history.replaceState: không gọi lại server, KHÔNG thêm bước lịch sử cho mỗi lần đổi.
 * - URL đổi từ bên ngoài mà trang không mount lại (Back / Forward, bấm link cùng trang) → đọc lại.
 * `codec` phải ổn định (hằng của module hoặc useMemo).
 */
export function useUrlState<T>(codec: UrlCodec<T>, delayMs = DEFAULT_DELAY_MS): [T, (next: T | ((prev: T) => T)) => void] {
  const searchParams = useSearchParams();
  const urlKey = canonicalSearch(codec, searchParams);
  const [state, setState] = useState<T>(() => codec.parse(toParams(searchParams)));
  /** Bộ lọc (dạng chuẩn) mà URL đang mang theo hiểu biết của hook: lúc mount + mỗi lần hook tự ghi URL. */
  const syncedRef = useRef(urlKey);
  const writtenRef = useRef(false);

  // URL → state, chỉ khi URL đổi KHÔNG do hook ghi.
  useEffect(() => {
    if (urlKey === syncedRef.current) return;
    // Render trễ của 1 URL cũ trong khi trình duyệt đã ở URL mới hơn → bỏ qua.
    if (canonicalSearch(codec, window.location.search) !== urlKey) return;
    syncedRef.current = urlKey;
    setState(codec.parse(toParams(window.location.search)));
  }, [urlKey, codec]);

  // state → URL (bỏ lần đầu: URL đã đúng; ghi dạng chuẩn để link gọn).
  useEffect(() => {
    if (!writtenRef.current) {
      writtenRef.current = true;
      return;
    }
    const write = () => {
      const { pathname, search, hash } = window.location;
      const next = mergeSearch(search, codec, state);
      syncedRef.current = canonicalSearch(codec, next);
      if (next !== search) window.history.replaceState(null, "", `${pathname}${next}${hash}`);
    };
    if (delayMs <= 0) {
      write();
      return;
    }
    const timer = window.setTimeout(write, delayMs);
    return () => window.clearTimeout(timer);
  }, [state, codec, delayMs]);

  const update = useCallback((next: T | ((prev: T) => T)) => setState(next), []);
  return [state, update];
}
