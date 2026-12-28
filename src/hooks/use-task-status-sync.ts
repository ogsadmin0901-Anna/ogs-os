"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import {
  EMPTY_TASK_SYNC_WATCH,
  createReloadBatcher,
  shouldReloadOn,
  taskSyncWatch,
  type ReloadBatcher,
  type TaskSyncWatch,
} from "@/lib/task-sync/task-status-sync-model";

// OGS-314 — hook dùng chung: màn đang hiện việc tự tải lại khi việc đổi trạng thái ở máy khác (PC / iPhone). Luật thuần:
// src/lib/task-sync/task-status-sync-model.ts. Dùng ở Việc của tôi, dòng việc OGS-306 (trang Khách / Nhãn / Dự án), chi tiết việc; trang mới
// (OGS-318) chỉ cần gọi hook với các mã việc đang hiện + hàm tải lại, không phải nối lại sự kiện:
//   useTaskStatusSync({ itemIds: rows.map((r) => r.id), reload: () => refetch({ quiet: true }) });
//  - Sự kiện `work_item_status` của việc đang hiện (hoặc việc con / việc cha của nó, space theo dõi) → tải lại ngầm; các lần trong ~1 giây gộp 1.
//  - Luồng nối lại sau khi đứt (`resync`) → tải lại (có thể đã lỡ sự kiện).
//  - Trang hiện lại (quay lại tab, mở lại app trên iPhone — luồng thời gian thực có thể đã đứt lúc chạy nền) → tải lại 1 lần.
//  - Tab đang ẩn: bỏ qua sự kiện, quay lại tab mới tải (không tải ngầm khi không ai xem).
// `reload` phải tải NGẦM (giữ danh sách đang hiện, không hiện màn tải) và tự bỏ phản hồi cũ (yêu cầu sau thắng). Tải theo quyền người đang
// đăng nhập — sự kiện chỉ mang mã nên không lộ việc người đó không được xem.

export interface TaskStatusSyncOptions {
  /** Id việc / việc con đang hiện (rỗng / trùng tự bỏ). */
  itemIds: Iterable<string | null | undefined>;
  /** Space đang hiện: việc bất kỳ trong space này đổi trạng thái cũng tải lại (vd danh sách có thể có việc mới chen vào). */
  spaceIds?: Iterable<string | null | undefined>;
  /** Tải lại ngầm. */
  reload: () => void;
  /** false = tạm tắt (vd đang có thao tác chưa lưu). Mặc định bật. */
  enabled?: boolean;
  /**
   * Các hook cùng khoá dùng CHUNG 1 lần gom — chỉ cho hàm tải lại giống hệt nhau (vd nhiều danh sách trên cùng trang cùng gọi router.refresh
   * → tải 1 lần thay vì mỗi danh sách 1 lần).
   */
  shareKey?: string;
}

const sharedBatchers = new Map<string, ReloadBatcher>();

function sharedBatcher(key: string): ReloadBatcher {
  let batcher = sharedBatchers.get(key);
  if (!batcher) {
    batcher = createReloadBatcher();
    sharedBatchers.set(key, batcher);
  }
  return batcher;
}

export function useTaskStatusSync({ itemIds, spaceIds = [], reload, enabled = true, shareKey }: TaskStatusSyncOptions): void {
  const watch = taskSyncWatch(itemIds, spaceIds);
  const watchRef = useRef<TaskSyncWatch>(EMPTY_TASK_SYNC_WATCH);
  const reloadRef = useRef(reload);
  const enabledRef = useRef(enabled);
  useEffect(() => {
    watchRef.current = watch;
    reloadRef.current = reload;
    enabledRef.current = enabled;
  });

  const [batcher] = useState(() => (shareKey ? sharedBatcher(shareKey) : createReloadBatcher()));
  useEffect(() => {
    // Lần gom dùng chung có thể thuộc danh sách khác còn trên trang — chỉ huỷ lần gom riêng.
    if (shareKey) return;
    return () => batcher.cancel();
  }, [batcher, shareKey]);

  const request = useCallback(() => {
    batcher.request(() => {
      if (enabledRef.current) reloadRef.current();
    });
  }, [batcher]);

  useRealtimeEvents((event) => {
    if (!enabledRef.current || document.visibilityState === "hidden") return;
    if (shouldReloadOn(event, watchRef.current)) request();
  });

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && enabledRef.current) request();
    };
    // Safari / iPhone: quay lại trang từ bộ nhớ đệm (bfcache) không bắn visibilitychange.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && enabledRef.current) request();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [request]);
}
