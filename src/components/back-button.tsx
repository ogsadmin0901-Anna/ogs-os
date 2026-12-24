"use client";

import { useCallback, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { pickBackTarget } from "@/actions/back-nav";
import { HOME_PATH, backFallbacks, isSubPage } from "@/lib/back-nav-model";
import { backAction, restartTrail } from "@/lib/nav-trail-model";
import { getContextParents, getNavTrail, setNavTrail } from "@/lib/nav-trail-store";
import { cn } from "@/lib/utils";

// Nút "← Quay lại" DÙNG CHUNG (OGS-241, mở rộng nút của OGS-63) — 1 thành phần, 1 logic cho:
//  - nút ở hàng breadcrumb đầu trang (src/components/breadcrumb.tsx, placement "top");
//  - nút cuối trang theo Mockup V6.3 (khung src/components/main-content.tsx, placement "bottom").
// Hiện ở mọi trang con (isSubPage — src/lib/back-nav-model.ts), không hiện ở trang gốc của menu.
// Bấm: trong phiên có trang trước → quay lại đúng trang đó (giữ bộ lọc, tab, thẻ trên URL); mở thẳng bằng link → trang cha theo
// breadcrumb mà người xem được vào (máy chủ chọn — pickBackTarget), không có thì Trang chủ; trang cha thay chỗ trang này trong lịch sử
// và thành trang đầu của phiên → bấm tiếp lại lên cấp trên nữa.
// Cần đọc useSearchParams → nơi dùng phải bọc <Suspense>.

export interface BackNavigation {
  show: boolean;
  goBack: () => void;
}

export function useBackNavigation(): BackNavigation {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const search = searchParams?.toString() ?? "";
  const busy = useRef(false);
  const goBack = useCallback(() => {
    if (backAction(getNavTrail(), HOME_PATH).kind === "back") {
      router.back();
      return;
    }
    if (busy.current) return;
    busy.current = true;
    const url = search ? `${pathname}?${search}` : pathname;
    const candidates = backFallbacks(pathname, search, getContextParents(url));
    pickBackTarget(candidates)
      .catch(() => candidates[0] ?? HOME_PATH)
      .then((href) => {
        // Trang cha thành trang đầu của phiên (restartTrail + replace) — nếu push, trang cha (cũng là trang con) bấm Quay lại sẽ
        // router.back() về đây, lặp mãi.
        setNavTrail(restartTrail(getNavTrail()));
        router.replace(href);
      })
      .finally(() => {
        busy.current = false;
      });
  }, [router, pathname, search]);
  return { show: isSubPage(pathname, search), goBack };
}

const BASE =
  "inline-flex h-11 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40";

/**
 * "top": cạnh breadcrumb (cao 44px trên điện thoại, 28px trên máy tính — như OGS-63). "bottom": dưới nội dung chính, căn trái; điện thoại
 * rộng hết bề ngang — đáy trang đã chừa chỗ cho thanh menu dưới + nút nổi (--os-page-bottom) nên nút không bị che.
 */
export function BackButton({ placement }: { placement: "top" | "bottom" }) {
  const t = useTranslations("components.backButton");
  const { show, goBack } = useBackNavigation();
  if (!show) return null;
  const button = (
    <button
      type="button"
      data-back-button={placement}
      data-breadcrumb-back={placement === "top" ? "" : undefined}
      onClick={goBack}
      className={cn(BASE, placement === "top" ? "md:h-7 md:px-2 md:text-[11px]" : "w-full justify-center md:h-8 md:w-auto md:justify-start md:text-[12px]")}
    >
      <ArrowLeft size={13} aria-hidden />
      {t("quayLai")}
    </button>
  );
  if (placement === "top") return button;
  return (
    <nav aria-label={t("dieuHuong")} className="no-print mt-[var(--os-block-gap)] flex">
      {button}
    </nav>
  );
}
