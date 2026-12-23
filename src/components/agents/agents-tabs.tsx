"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { visibleAgentTabs } from "@/lib/agent-training/hub";
import { OS_TAB_BAR_CLASS, osTabClass } from "@/components/os/os-ui";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";

// Các tab của Users → Agent AI: "Kiến thức" (xem / dạy / duyệt kiến thức của các agent), "Bộ nhớ", "Cài đặt" (quyền theo space, Toàn
// quyền, bật / tắt), "Quy trình" (các bước agent làm theo loại việc), "Repo" (mã nguồn agent được làm), "Chờ phát hành" (việc đã gộp chưa
// lên production), "Group nhận demo" (group chat nhận video demo theo sản phẩm / repo) và "Mức dùng" (lượng dùng Claude của từng agent).
// Người không phải Admin chỉ thấy Kiến thức / Bộ nhớ / Quy trình (owner 2026-11-27 — lib/agent-training/hub.ts AGENT_TABS).

export function AgentsTabs({ isAdmin }: { isAdmin: boolean }) {
  const pathname = usePathname();
  const tabs = visibleAgentTabs(isAdmin);
  // Tab dài nhất khớp đầu đường dẫn là tab đang mở (/users/agents/settings/… → Cài đặt).
  const active = [...tabs].reverse().find((t) => pathname === t.href || pathname.startsWith(`${t.href}/`))?.href;
  return (
    <ScrollTabsNav ariaLabel="Agent AI" activeKey={active} className={OS_TAB_BAR_CLASS}>
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={active === t.href ? "page" : undefined}
          className={osTabClass(active === t.href)}
        >
          {t.label}
        </Link>
      ))}
    </ScrollTabsNav>
  );
}
