"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { visibleAgentTabs } from "@/lib/agent-training/hub";
import { cn } from "@/lib/utils";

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
    <nav aria-label="Agent AI" className="inline-flex rounded-lg border border-slate-200 bg-slate-100/70 p-0.5">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={active === t.href ? "page" : undefined}
          className={cn(
            "rounded-md px-4 py-1.5 text-[13px] font-semibold transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:ring-offset-1",
            active === t.href ? "bg-white text-blue-700 shadow-sm" : "text-slate-600 hover:text-slate-900",
          )}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
