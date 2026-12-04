import type { ComposerMode } from "@/components/sales/customer/customer-tabs";

// Kênh nhỏ để nút ở đầu thẻ (menu "•••") mở khung soạn trên Dòng thời gian khi khung đang hiển thị;
// không có khung (đang ở tab khác) → nơi gọi chuyển trang sang ?compose=<mode>.

type Handler = (mode: ComposerMode) => void;
let handler: Handler | null = null;

export function registerComposer(h: Handler): () => void {
  handler = h;
  return () => {
    if (handler === h) handler = null;
  };
}

/** true = khung soạn đang mở trên trang và đã nhận yêu cầu. */
export function requestCompose(mode: ComposerMode): boolean {
  if (!handler) return false;
  handler(mode);
  return true;
}
