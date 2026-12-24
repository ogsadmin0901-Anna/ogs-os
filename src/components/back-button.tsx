"use client";

import { useCallback, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { pickBackTarget } from "@/actions/back-nav";
import { HOME_PATH, backFallbacks, hasBackButton } from "@/lib/back-nav-model";
import { backAction, restartTrail } from "@/lib/nav-trail-model";
import { getContextParents, getNavTrail, setNavTrail } from "@/lib/nav-trail-store";
import { cn } from "@/lib/utils";

// Nút "← Quay lại" DÙNG CHUNG (OGS-241, mở rộng nút của OGS-63) — 1 thành phần, 1 logic, 1 chỗ: góc trên trái, cạnh breadcrumb
// (Mockup V6.3 — như màn chi tiết việc): src/components/breadcrumb.tsx; Chat (khung riêng) đặt cùng chỗ ở src/components/main-content.tsx.
// Có ở MỌI trang, kể cả trang gốc của menu và mọi tab (hasBackButton — src/lib/back-nav-model.ts).
// Bấm: trong phiên có trang trước → quay lại đúng trang đó (giữ bộ lọc, tab, thẻ trên URL); chưa có trang trước → trang gốc menu / tab về
// Trang chủ; trang con về trang cha theo breadcrumb mà người xem được vào (máy chủ chọn — pickBackTarget), không có thì Trang chủ. Trang
// về thay chỗ trang này trong lịch sử và thành trang đầu của phiên → bấm tiếp lại lên cấp trên nữa.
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
    // Chỉ còn Trang chủ (trang gốc menu / tab) → không cần hỏi máy chủ.
    const pick = candidates.length === 1 && candidates[0] === HOME_PATH ? Promise.resolve(HOME_PATH) : pickBackTarget(candidates);
    pick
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
  return { show: hasBackButton(pathname), goBack };
}

/** Cao 44px trên điện thoại (dễ bấm), 28px trên máy tính — như nút OGS-63 ở màn chi tiết việc. */
const BUTTON_CLASS =
  "inline-flex h-11 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 md:h-7 md:px-2 md:text-[11px]";

export function BackButton({ className }: { className?: string }) {
  const t = useTranslations("components.backButton");
  const { show, goBack } = useBackNavigation();
  if (!show) return null;
  return (
    <button
      type="button"
      data-back-button=""
      data-breadcrumb-back=""
      title={t("dieuHuong")}
      onClick={goBack}
      className={cn("no-print", BUTTON_CLASS, className)}
    >
      <ArrowLeft size={13} aria-hidden />
      {t("quayLai")}
    </button>
  );
}
