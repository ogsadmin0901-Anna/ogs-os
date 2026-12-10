"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { SpaceMenuItem } from "@/lib/space-menu-model";
import { useTranslations } from "next-intl";

/**
 * Bộ tab mặc định của space CRM (trước cấu hình Cài đặt → Menu) — bản đối chiếu với menu CRM của app: src/lib/crm/crm-tabs.test.ts
 * đọc khối này. Thanh tab hiển thị lấy từ src/lib/space-menu-model.ts (baseSpaceMenu); space-menu-model.test.ts kiểm hai
 * bản luôn khớp. Kanban khách hàng không có tab riêng (OGS-16: đã bỏ hẳn, /customer-kanban chuyển về /customers).
 */
// i18n-ignore — bản đối chiếu cho menu app (khớp baseSpaceMenu, test space-menu-model.test.ts), không hiển thị.
export const CRM_DEFAULT_TABS = {
  CRM: [
    { label: "Backlog", suffix: "" },
    { label: "Board", suffix: "/board" },
    { label: "Khách hàng", suffix: "/customers" },
    { label: "Chiến dịch", suffix: "/campaigns" },
    { label: "Pipeline", suffix: "/pipeline" },
    { label: "Sheets", suffix: "/sheets" },
    { label: "Timeline", suffix: "/timeline" },
    { label: "Dashboard", suffix: "/dashboard" },
    { label: "Search", suffix: "/search" },
    { label: "Settings", suffix: "/settings" },
  ],
} as const;

interface SpaceTabNavProps {
  spaceId: string;
  /**
   * Các mục menu đã tính ở layout phía server (src/lib/space-menu-model.ts): luật loại space (Scrum mới có Discovery /
   * Roadmap / Projects; space có bảng Feedback thì Discovery mở /feedback) rồi cấu hình Cài đặt → Menu (ẩn + thứ tự).
   */
  tabs: SpaceMenuItem[];
  /** Số nhỏ cạnh tên tab theo suffix, vd { "/discovery": số đề xuất đang chờ quyết định }. 0 → không hiện. */
  badges?: Record<string, number>;
}

export function SpaceTabNav({ spaceId, tabs, badges = {} }: SpaceTabNavProps) {
  const tr = useTranslations("components.spaces.spaceTabNav");
  const tm = useTranslations("common.spaceMenu");
  const pathname = usePathname();
  const base = `/spaces/${spaceId}`;

  return (
    <nav className="flex gap-1 rounded-lg bg-slate-100/70 p-1 overflow-x-auto scrollbar-hide [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab) => {
        const href = `${base}${tab.suffix}`;
        // Tab lồng nhau (vd /a và /a/b): chỉ tab khớp dài nhất sáng.
        const matches = (suffix: string) => pathname === `${base}${suffix}` || pathname.startsWith(`${base}${suffix}/`);
        const isActive = tab.suffix === ""
          ? pathname === base || pathname === `${base}/`
          : matches(tab.suffix) && !tabs.some((t) => t.suffix.length > tab.suffix.length && t.suffix.startsWith(tab.suffix) && matches(t.suffix));
        return (
          <Link key={tab.code} href={href}
            className={`shrink-0 rounded-md px-3 py-1.5 min-h-[40px] sm:min-h-0 flex items-center text-[13px] font-medium transition-all ${
              isActive ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-slate-700 hover:bg-white/50"
            }`}>
            {tm.has(tab.code) ? tm(tab.code) : tab.label}
            {(badges[tab.suffix] ?? 0) > 0 && (
              <>
                <span aria-hidden className="ml-1.5 rounded-full bg-violet-100 px-1.5 text-[10px] font-bold leading-4 tabular-nums text-violet-700">
                  {badges[tab.suffix]}
                </span>
                <span className="sr-only"> {tr("dangChoQuyetDinh", { value: badges[tab.suffix] })}</span>
              </>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
