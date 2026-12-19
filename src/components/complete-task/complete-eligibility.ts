"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { getCompleteEligibility } from "@/actions/complete-task";
import { COMPLETE_ELIGIBILITY_MAX, completeRefKey, type CompleteMode, type CompleteTaskRef } from "@/lib/complete-task-model";

// Ai được bấm nút "Hoàn thành" trên từng thẻ (OGS-136): mỗi nút đăng ký việc của mình, store gom các việc trong ~1 khung hình
// thành 1 lần gọi getCompleteEligibility (1 danh sách 50 thẻ = 1 request) rồi nhớ kết quả 60 giây. Không cần sửa dữ liệu của
// từng màn (Việc của tôi, Lịch, Kanban, chi tiết) — server tính quyền + kiểu nút (Hoàn thành / Gửi duyệt).

const TTL_MS = 60_000;
const BATCH_DELAY_MS = 30;

type Entry = { mode: CompleteMode | null; at: number };

const cache = new Map<string, Entry>();
const queue = new Map<string, CompleteTaskRef>();
const inflight = new Set<string>();
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

function notify() {
  for (const listener of listeners) listener();
}

async function flush() {
  timer = null;
  const refs = [...queue.values()];
  queue.clear();
  for (let start = 0; start < refs.length; start += COMPLETE_ELIGIBILITY_MAX) {
    const chunk = refs.slice(start, start + COMPLETE_ELIGIBILITY_MAX);
    try {
      const allowed = await getCompleteEligibility(chunk);
      const modes = new Map(allowed.map((row) => [completeRefKey(row), row.mode]));
      const now = Date.now();
      for (const ref of chunk) cache.set(completeRefKey(ref), { mode: modes.get(completeRefKey(ref)) ?? null, at: now });
    } catch {
      // Lỗi mạng / server → không hiện nút (lần đăng ký sau thử lại).
    } finally {
      for (const ref of chunk) inflight.delete(completeRefKey(ref));
      notify();
    }
  }
}

function request(ref: CompleteTaskRef) {
  const key = completeRefKey(ref);
  const hit = cache.get(key);
  if ((hit && Date.now() - hit.at < TTL_MS) || inflight.has(key)) return;
  inflight.add(key);
  queue.set(key, ref);
  if (!timer) timer = setTimeout(() => void flush(), BATCH_DELAY_MS);
}

/** Hỏi lại kiểu nút của 1 việc ngay (vd vừa đổi Người duyệt ở chi tiết việc — OGS-153), bỏ kết quả đang nhớ. */
export function refreshCompleteMode(ref: CompleteTaskRef) {
  cache.delete(completeRefKey(ref));
  request(ref);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Kiểu nút của việc: "complete" / "review"; null = không được bấm; undefined = đang hỏi server. */
export function useCompleteMode(ref: CompleteTaskRef | null): CompleteMode | null | undefined {
  const kind = ref?.kind;
  const id = ref?.id;
  useEffect(() => {
    if (kind && id) request({ kind, id });
  }, [kind, id]);
  const snapshot = useCallback(() => (kind && id ? cache.get(completeRefKey({ kind, id }))?.mode : null), [kind, id]);
  return useSyncExternalStore(subscribe, snapshot, () => undefined);
}
