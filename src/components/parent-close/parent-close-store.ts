"use client";

import { useEffect, useRef } from "react";
import type { ParentCloseOffer } from "@/lib/parent-close-model";

// OGS-239 — hộp "Đóng luôn việc cha?" dùng chung mọi lối tick (chi tiết việc, Lịch, Việc của tôi, Tuần). Lệnh tick trả `parentReadyToClose`
// → màn gọi offerParentClose; 1 hộp duy nhất (ParentClosePrompt, gắn ở layout) hiện kể cả khi thẻ / popup vừa tick đã gỡ khỏi màn.
// Đóng xong → phát sự kiện để màn đang giữ dữ liệu riêng (Lịch, Việc của tôi…) tự tải lại.

const PARENT_CLOSED_EVENT = "ogs:parent-work-item-closed";

let current: ParentCloseOffer | null = null;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((listener) => listener());

/** Lệnh tick trả cờ việc cha có thể đóng → mở hộp hỏi. null / undefined = không làm gì. */
export function offerParentClose(offer: ParentCloseOffer | null | undefined): void {
  if (!offer) return;
  current = offer;
  emit();
}

export function dismissParentClose(): void {
  current = null;
  emit();
}

export function subscribeParentClose(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const parentCloseSnapshot = (): ParentCloseOffer | null => current;
export const parentCloseServerSnapshot = (): ParentCloseOffer | null => null;

/** Báo các màn: việc cha `id` vừa chuyển Hoàn thành. */
export function announceParentClosed(id: string): void {
  window.dispatchEvent(new CustomEvent<string>(PARENT_CLOSED_EVENT, { detail: id }));
}

/** Màn giữ dữ liệu riêng: tải lại khi người vừa bấm Có ở hộp "Đóng luôn việc cha?". */
export function useOnParentClosed(callback: (id: string) => void): void {
  const ref = useRef(callback);
  useEffect(() => {
    ref.current = callback;
  });
  useEffect(() => {
    const handler = (event: Event) => ref.current((event as CustomEvent<string>).detail);
    window.addEventListener(PARENT_CLOSED_EVENT, handler);
    return () => window.removeEventListener(PARENT_CLOSED_EVENT, handler);
  }, []);
}
