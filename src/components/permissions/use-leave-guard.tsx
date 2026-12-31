"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useTranslations } from "next-intl";

/** Link nội bộ (cùng origin, mở trong tab này) dẫn sang trang khác → href cần hỏi lại; null = để trình duyệt / Next tự xử lý. */
function internalHref(event: MouseEvent): string | null {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if ((anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download")) return null;
  const url = new URL(anchor.href, window.location.href);
  if (url.origin !== window.location.origin) return null;
  if (url.pathname === window.location.pathname && url.search === window.location.search) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Còn thay đổi chưa lưu → hỏi lại trước khi rời trang: tải lại / đóng tab (beforeunload của trình duyệt) và bấm link trong
 * app (chặn ở pha capture, trước Next Link, rồi hiện hộp xác nhận). Trả về hộp xác nhận để nơi gọi render. `description` = lời nhắc riêng
 * của màn (mặc định: thay đổi phân quyền).
 */
export function useLeaveGuard(dirty: boolean, description?: string): ReactNode {
  const t = useTranslations("components.permissions.useLeaveGuard");
  const router = useRouter();
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const intercept = (e: MouseEvent) => {
      const href = internalHref(e);
      if (!href) return;
      e.preventDefault();
      e.stopPropagation();
      setPendingHref(href);
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", intercept, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", intercept, true);
    };
  }, [dirty]);

  return (
    <ConfirmDialog
      open={pendingHref !== null}
      title={t("roiTrangKhiChuaLuu")}
      description={description ?? t("cacThayDoiPhanQuyen")}
      confirmLabel={t("roiTrang")}
      cancelLabel={t("oLai")}
      variant="danger"
      onConfirm={() => {
        const href = pendingHref;
        setPendingHref(null);
        if (href) router.push(href);
      }}
      onCancel={() => setPendingHref(null)}
    />
  );
}
