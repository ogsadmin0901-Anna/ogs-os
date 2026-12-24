"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";
import { OS_TAB_BAR_CLASS, osTabClass } from "@/components/os/os-ui";
import type { ClientsTab } from "@/lib/crm/clients-screen-model";
import { cn } from "@/lib/utils";

// Thanh tab của màn Khách hàng V6.3 (OGS-247, Mockup Phần 0): tab chữ gạch chân (tab đang chọn chữ đậm, gạch xanh); màn hẹp cuộn ngang, không
// xuống dòng (ScrollTabsNav). Nút "← Quay lại" dùng nút chung của mọi trang (OGS-241 — src/components/back-button.tsx, cạnh breadcrumb).
// Dùng cả cho thanh tab con theo nguồn tăng trưởng của tab Vận hành thương mại.

export function ClientsTabsBar<K extends string>({
  tabs,
  active,
  ariaLabel,
  small = false,
}: {
  tabs: readonly { key: K; href: string; label: ReactNode }[];
  active: K;
  ariaLabel: string;
  small?: boolean;
}) {
  return (
    <ScrollTabsNav ariaLabel={ariaLabel} activeKey={active} className={cn(OS_TAB_BAR_CLASS, "mb-[var(--os-block-gap)]")}>
      {tabs.map((tab) => {
        const on = tab.key === active;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={on ? "page" : undefined}
            className={cn(osTabClass(on), small ? "min-h-10 text-[13px]" : "min-h-11 text-[14px] md:min-h-10")}
          >
            {tab.label}
          </Link>
        );
      })}
    </ScrollTabsNav>
  );
}

/** Thanh 6 tab của màn Khách hàng (chữ tab theo ngôn ngữ). */
export function ClientsMainTabs({ tabs, active }: { tabs: readonly { key: ClientsTab; href: string }[]; active: ClientsTab }) {
  const t = useTranslations("components.clients.screen");
  return <ClientsTabsBar ariaLabel={t("cacTab")} active={active} tabs={tabs.map((tab) => ({ ...tab, label: t(`tab.${tab.key}`) }))} />;
}
