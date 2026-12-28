"use client";

// Kéo xuống để làm mới (điện thoại — OGS-74 / UX-05): đang ở đầu trang mà kéo xuống quá ngưỡng rồi thả tay → tải lại dữ liệu trang
// (router.refresh) + báo PULL_REFRESH_EVENT cho màn tự tải ở trình duyệt (Việc của tôi). Chỉ màn cảm ứng < 768px; không chặn cuộn.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { PULL_REFRESH_EVENT, PULL_REFRESH_THRESHOLD, pullDistance } from "@/lib/app-shell/shell-ux-model";

export function PullToRefresh() {
  const t = useTranslations("components.os.pullToRefresh");
  const router = useRouter();
  const [dist, setDist] = useState(0);
  const [busy, setBusy] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const main = anchor.current?.closest("main");
    if (!main || !window.matchMedia("(max-width: 767px) and (pointer: coarse)").matches) return;
    let startY: number | null = null;
    let current = 0;
    const onStart = (e: TouchEvent) => {
      // OGS-334: chạm vào tay nắm kéo đổi thứ tự (src/components/sortable) là kéo dòng, không phải kéo làm mới.
      const onHandle = e.target instanceof Element && e.target.closest("[data-sortable-handle]") !== null;
      // Chỉ khi đã ở đầu trang và không đang mở hộp thoại / menu.
      startY = !onHandle && main.scrollTop <= 0 && e.touches.length === 1 && !document.querySelector('[aria-modal="true"]') ? e.touches[0].clientY : null;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      if (main.scrollTop > 0) {
        startY = null;
        current = 0;
        setDist(0);
        return;
      }
      current = pullDistance(e.touches[0].clientY - startY);
      setDist(current);
    };
    const onEnd = () => {
      if (startY !== null && current >= PULL_REFRESH_THRESHOLD) {
        setBusy(true);
        window.dispatchEvent(new Event(PULL_REFRESH_EVENT));
        router.refresh();
        window.setTimeout(() => setBusy(false), 900);
      }
      startY = null;
      current = 0;
      setDist(0);
    };
    main.addEventListener("touchstart", onStart, { passive: true });
    main.addEventListener("touchmove", onMove, { passive: true });
    main.addEventListener("touchend", onEnd);
    main.addEventListener("touchcancel", onEnd);
    return () => {
      main.removeEventListener("touchstart", onStart);
      main.removeEventListener("touchmove", onMove);
      main.removeEventListener("touchend", onEnd);
      main.removeEventListener("touchcancel", onEnd);
    };
  }, [router]);

  const shown = busy ? PULL_REFRESH_THRESHOLD : dist;
  return (
    <div ref={anchor} aria-hidden={!busy} className="pointer-events-none relative h-0 md:hidden">
      {shown > 0 && (
        <div className="absolute inset-x-0 top-0 z-20 flex justify-center" style={{ transform: `translateY(${shown - 36}px)` }}>
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[var(--os-dark)] shadow-md">
            <RefreshCw
              size={18}
              className={busy ? "animate-spin" : undefined}
              style={busy ? undefined : { transform: `rotate(${(shown / PULL_REFRESH_THRESHOLD) * 270}deg)`, opacity: Math.min(1, shown / PULL_REFRESH_THRESHOLD) }}
            />
            {busy && <span className="sr-only">{t("dangLamMoi")}</span>}
          </span>
        </div>
      )}
    </div>
  );
}
