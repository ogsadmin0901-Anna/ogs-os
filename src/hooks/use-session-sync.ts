"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import { actionErrorMessage, isActionError } from "@/lib/action-error";
import { classifyLoadFailure, initialSyncState, syncReducer, type SyncAction, type SyncState } from "@/lib/screen-state-model";
import { useTranslations } from "next-intl";

/** Gọi hàm tải, báo kết quả vào reducer (bỏ qua nếu `alive()` = false — người xem đã đổi sang lần tải khác). */
function runLoad<T>(load: () => Promise<T>, dispatch: (a: SyncAction<T>) => void, fallbackMessage: string, alive: () => boolean) {
  dispatch({ type: "start" });
  load().then(
    (data) => {
      if (alive()) dispatch({ type: "success", data, at: Date.now() });
    },
    (err: unknown) => {
      if (!alive()) return;
      const message = actionErrorMessage(err, fallbackMessage);
      dispatch({ type: "failure", kind: classifyLoadFailure(isActionError(err), message), message });
    },
  );
}

/**
 * Tải dữ liệu ở client cho 5 trạng thái màn hình (OGS-63): nhớ lần tải thành công cuối TRONG PHIÊN (bộ nhớ trang, không lưu xuống máy).
 * Tải lại lỗi mạng → giữ số cũ + `failed` (StaleDataNotice); máy chủ từ chối vì quyền → bỏ dữ liệu, `forbidden` = câu báo; máy chủ báo
 * lỗi nghiệp vụ (bản ghi không còn…) → bỏ dữ liệu, `failed` + `errorMessage`.
 * `deps` đổi → tải lại (như useEffect). `retry()` cho nút Thử lại.
 */
export function useSessionSync<T>(
  load: () => Promise<T>,
  deps: readonly unknown[],
  fallbackMessageArg?: string,
): SyncState<T> & { retry: () => void } {
  const t = useTranslations("hooks.useSessionSync");
  const fallbackMessage = fallbackMessageArg ?? t("khongTaiDuocDuLieu");
  const [state, dispatch] = useReducer(syncReducer<T>, undefined, () => initialSyncState<T>());
  const loadRef = useRef(load);
  const [attempt, bump] = useReducer((n: number) => n + 1, 0);
  // Giữ hàm tải mới nhất (chạy trước effect tải bên dưới — effect chạy theo thứ tự khai báo).
  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    let alive = true;
    runLoad(loadRef.current, dispatch, fallbackMessage, () => alive);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deps do nơi gọi quyết định (như useEffect).
  }, [...deps, attempt, fallbackMessage]);

  const retry = useCallback(() => bump(), []);
  return { ...state, retry };
}

/**
 * Như useSessionSync nhưng dữ liệu lần đầu do máy chủ dựng sẵn (`seed` — trang Server Component): không tải lại khi mở trang;
 * `refresh()` (nút Làm mới / Thử lại) tải lại bằng server action ở client — mất mạng thì giữ số cũ + cờ "Số liệu cũ – cập nhật lúc hh:mm"
 * thay vì router.refresh (mất mạng → trình duyệt tải lại cả trang, hiện trang lỗi của trình duyệt).
 * `seed` đổi (router.refresh sau khi thêm / sửa / xoá) → nhận làm dữ liệu mới. `seed` phải ổn định giữa các lần render (prop server / useMemo).
 */
export function useSeededSync<T>(
  seed: T,
  load: () => Promise<T>,
  fallbackMessageArg?: string,
): SyncState<T> & { refresh: () => void } {
  const t = useTranslations("hooks.useSessionSync");
  const fallbackMessage = fallbackMessageArg ?? t("khongTaiDuocDuLieu");
  // Mốc của dữ liệu máy chủ dựng: lúc trang mở trên máy người xem (chỉ hiện khi có lỗi tải lại, nên không lệch khi hydrate).
  const [state, dispatch] = useReducer(syncReducer<T>, undefined, () => initialSyncState<T>(seed, Date.now()));
  const loadRef = useRef(load);
  const seedRef = useRef(seed);
  // Mỗi lần tải mang 1 số thứ tự — kết quả của lần tải cũ (về sau lần mới / sau khi máy chủ gửi seed mới) bị bỏ.
  const ticket = useRef(0);
  useEffect(() => {
    loadRef.current = load;
  });

  useEffect(() => {
    if (seedRef.current === seed) return;
    seedRef.current = seed;
    ticket.current += 1;
    dispatch({ type: "success", data: seed, at: Date.now() });
  }, [seed]);

  useEffect(
    () => () => {
      ticket.current += 1;
    },
    [],
  );

  const refresh = useCallback(() => {
    const mine = ++ticket.current;
    runLoad(loadRef.current, dispatch, fallbackMessage, () => ticket.current === mine);
  }, [fallbackMessage]);

  return { ...state, refresh };
}
