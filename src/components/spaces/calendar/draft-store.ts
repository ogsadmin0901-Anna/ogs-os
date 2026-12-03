"use client";

import { useSyncExternalStore } from "react";
import type { Ymd } from "@/lib/calendar-time";
import type { CalendarWorkItemType } from "@/lib/time-block-types";

// Khối nháp (đang kéo tạo / đang kéo việc vào / đang mở form tạo) — giữ NGOÀI state React của lưới:
// chỉ lớp phủ nháp đăng ký store này → kéo chuột không render lại cả lưới.

export interface DraftRange {
  day: Ymd;
  startMin: number;
  endMin: number;
}

/** Đang kéo 1 việc vào lịch → nháp vẽ như khối thật (màu loại việc + tên việc). */
export interface DraftPreview {
  title: string;
  userId: string;
  type: CalendarWorkItemType | null;
}

export type Draft = DraftRange & { preview?: DraftPreview };

export interface DraftStore {
  get: () => Draft | null;
  set: (draft: Draft | null) => void;
  subscribe: (listener: () => void) => () => void;
}

function sameDraft(a: Draft | null, b: Draft | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.day === b.day &&
    a.startMin === b.startMin &&
    a.endMin === b.endMin &&
    a.preview?.title === b.preview?.title &&
    a.preview?.userId === b.preview?.userId &&
    a.preview?.type === b.preview?.type
  );
}

export function createDraftStore(): DraftStore {
  let current: Draft | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set: (draft) => {
      if (sameDraft(current, draft)) return;
      current = draft;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const serverNull = () => null;

export function useDraft(store: DraftStore): Draft | null {
  return useSyncExternalStore(store.subscribe, store.get, serverNull);
}
