"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { listFreelancers } from "@/actions/freelancers";
import { upsertFreelancer, type FreelancerView } from "@/lib/freelancers/freelancer-model";

// Danh bạ Freelancer (OGS-145) phía trình duyệt: nạp 1 lần cho cả trang (mọi ô Người phối hợp dùng chung), thêm / sửa ở 1 ô thì ô khác
// thấy ngay. Lỗi tải → thử lại ở lần mở ô sau.

type State = { status: "idle" | "loading" | "ready" | "error"; list: FreelancerView[] };

let state: State = { status: "idle", list: [] };
const listeners = new Set<() => void>();

function emit(next: State) {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const snapshot = () => state;
const SERVER_STATE: State = { status: "idle", list: [] };
const serverSnapshot = () => SERVER_STATE;

function load() {
  if (state.status === "loading" || state.status === "ready") return;
  emit({ ...state, status: "loading" });
  listFreelancers()
    .then((list) => emit({ status: "ready", list }))
    .catch(() => emit({ ...state, status: "error" }));
}

/** Danh bạ freelancer (cả đã ẩn) + hàm cập nhật sau khi thêm / sửa. `enabled = false` → không nạp. */
export function useFreelancerDirectory(enabled = true) {
  const current = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  useEffect(() => {
    if (enabled) load();
  }, [enabled]);
  const upsert = useCallback((next: FreelancerView) => emit({ ...state, list: upsertFreelancer(state.list, next) }), []);
  const retry = useCallback(() => {
    if (state.status === "error") emit({ ...state, status: "idle" });
    load();
  }, []);
  return { list: current.list, status: current.status, upsert, retry };
}
