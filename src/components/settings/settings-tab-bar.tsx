"use client";

import { useState } from "react";
import Link from "next/link";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";
import { SETTINGS_TABPANEL_ID, settingsTabHref, settingsTabId, type SettingsTabKey } from "@/lib/settings/settings-tabs-model";
import { useTranslations } from "next-intl";

// Thanh tab trang Cài đặt (OGS-18): tab đổi qua URL (?tab=) → server render phần thân; tải lại trang vẫn đúng tab.
// Tab vừa bấm được tô ngay (không chờ server); server trả tab mới thì tự bỏ.

export function SettingsTabBar({ tabs, active }: { tabs: SettingsTabKey[]; active: SettingsTabKey }) {
  const tr = useTranslations("components.settings.settingsTabBar");
  const [clicked, setClicked] = useState<{ key: SettingsTabKey; from: SettingsTabKey } | null>(null);
  const current = clicked && clicked.from === active ? clicked.key : active;

  return (
    <ScrollTabsNav as="div" role="tablist" ariaLabel={tr("caiDat")} activeKey={current} className="flex gap-1 border-b border-slate-200">
      {tabs.map((key) => {
        const on = key === current;
        return (
          <Link
            key={key}
            id={settingsTabId(key)}
            href={settingsTabHref(key)}
            role="tab"
            aria-selected={on}
            aria-controls={SETTINGS_TABPANEL_ID}
            onClick={() => setClicked({ key, from: active })}
            className={`-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/50 ${
              on ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-800"
            }`}
          >
            {tr(`tabs.${key}`)}
          </Link>
        );
      })}
    </ScrollTabsNav>
  );
}
