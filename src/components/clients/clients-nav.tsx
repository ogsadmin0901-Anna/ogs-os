"use client";

import Link from "next/link";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useTranslations } from "next-intl";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";
import { OS_TAB_BAR_CLASS, osTabClass } from "@/components/os/os-ui";
import { hasPreviousPage } from "@/components/breadcrumb";
import type { ClientsTab } from "@/lib/crm/clients-screen-model";
import { cn } from "@/lib/utils";

// Thanh tab + nút "← Quay lại" của màn Khách hàng V6.3 (OGS-247, Mockup Phần 0).
//  - Tab chữ gạch chân (tab đang chọn chữ đậm, gạch xanh); màn hẹp cuộn ngang, không xuống dòng (ScrollTabsNav).
//  - Nút Quay lại ở cuối trang: chỉ hiện khi đã đi từ màn khác tới hoặc đã đổi tab trong phiên (lịch sử điều hướng trong app); bấm về đúng
//    màn / tab trước đó (lịch sử trình duyệt). Mở thẳng link, chưa đi đâu → không hiện.

/** Số lần đổi tab / khách ngay trên màn này (cùng đường dẫn — đường đi của breadcrumb coi là "thay", không phải trang mới). */
let movesOnScreen = 0;

/** Ghi 1 lần chuyển trong màn (bấm tab, đổi khách) — để nút Quay lại hiện và quay về đúng tab trước. */
export function markClientsMove(): void {
  movesOnScreen += 1;
}

export function ClientsTabsBar({ tabs, active }: { tabs: readonly { key: ClientsTab; href: string }[]; active: ClientsTab }) {
  const t = useTranslations("components.clients.screen");
  return (
    <ScrollTabsNav ariaLabel={t("cacTab")} activeKey={active} className={cn(OS_TAB_BAR_CLASS, "mb-[var(--os-block-gap)]")}>
      {tabs.map((tab) => {
        const on = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={on ? "page" : undefined}
            onClick={() => !on && markClientsMove()}
            className={cn(osTabClass(on), "min-h-11 text-[14px] md:min-h-10")}
          >
            {t(`tab.${tab.key}`)}
          </Link>
        );
      })}
    </ScrollTabsNav>
  );
}

/** Nút "← Quay lại" cuối trang (Mockup): không có lịch sử trong app → không hiện. */
export function ClientsBackButton({ className }: { className?: string }) {
  const t = useTranslations("components.clients.screen");
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams()?.toString() ?? "";
  const [show, setShow] = useState(false);
  useEffect(() => {
    // Đường đi trong app do breadcrumb ghi trong effect của nó — đọc sau 1 nhịp để có lượt vừa ghi.
    const id = setTimeout(() => setShow(movesOnScreen > 0 || hasPreviousPage()), 0);
    return () => clearTimeout(id);
  }, [pathname, search]);
  if (!show) return null;
  return (
    <button
      type="button"
      data-clients-back
      onClick={() => {
        if (movesOnScreen > 0) movesOnScreen -= 1;
        router.back();
      }}
      className={cn(
        "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-medium text-os-ink transition-colors hover:bg-os-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40",
        className,
      )}
    >
      <ArrowLeft size={14} aria-hidden />
      {t("quayLai")}
    </button>
  );
}
