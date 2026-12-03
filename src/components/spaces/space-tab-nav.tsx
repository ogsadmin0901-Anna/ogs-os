"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { DISCOVERY_SPACE_TYPE } from "@/lib/intake";

/** Tab Discovery (đề xuất US — src/components/spaces/intake) chỉ có ở space Scrum thật. */
const DISCOVERY_SUFFIX = "/discovery";
/** Tab Roadmap (epic + việc theo sản phẩm — src/components/roadmap) chỉ có ở space Scrum thật. */
const ROADMAP_SUFFIX = "/roadmap";
/** Tab Dự án (gom vài Epic thành 1 dự án có mục tiêu — docs/superpowers/specs/2026-11-05-space-projects-design.md) chỉ có ở space Scrum thật. */
const PROJECTS_SUFFIX = "/projects";
const FEEDBACK_SUFFIX = "/feedback";
const SCRUM_ONLY_TABS = [DISCOVERY_SUFFIX, ROADMAP_SUFFIX, PROJECTS_SUFFIX];

// Space DISCOVERY cũ (đã ngừng — docs/discovery-removal.md) không có bộ tab riêng → dùng tab SCRUM.
const TABS_BY_TYPE: Record<string, { label: string; suffix: string }[]> = {
  SCRUM: [
    { label: "Backlog", suffix: "" },
    { label: "Discovery", suffix: DISCOVERY_SUFFIX },
    { label: "Timeline", suffix: "/timeline" },
    { label: "Roadmap", suffix: ROADMAP_SUFFIX },
    // Dự án = vài Epic (nhóm việc) + chỉ tiêu, thay mục Truyền thông cũ (docs/superpowers/specs/2026-11-05-space-projects-design.md).
    { label: "Projects", suffix: PROJECTS_SUFFIX },
    // Calendar đã ra menu trái (/calendar — lịch cá nhân cho mọi space, QMSDEV-1/7); /spaces/<id>/calendar chuyển hướng sang đó.
    { label: "Sprints", suffix: "/sprints" },
    { label: "Releases", suffix: "/releases" },
    { label: "Search", suffix: "/search" },
    // Chỉ hiện ở space phát triển phần mềm (layout ẩn ở space khác).
    { label: "Feedback", suffix: FEEDBACK_SUFFIX },
    { label: "Settings", suffix: "/settings" },
  ],
};

interface SpaceTabNavProps {
  spaceId: string;
  spaceType: string;
  /** @deprecated View kiểu Discovery đã gỡ (docs/discovery-removal.md) — bị bỏ qua; layout space thôi truyền thì xoá prop này. */
  views?: unknown;
  /** Suffix các tab bị ẩn — tính ở layout phía server. */
  hiddenTabs?: string[];
  /** Số nhỏ cạnh tên tab theo suffix, vd { "/discovery": số đề xuất đang chờ quyết định }. 0 → không hiện. */
  badges?: Record<string, number>;
  /** Space có bảng Feedback (QMSDEV, Execution…): tab Discovery mở trang Feedback (/feedback), bỏ tab Discovery đề xuất US và tab Feedback riêng. */
  feedbackAsDiscovery?: boolean;
}

export function SpaceTabNav({ spaceId, spaceType, hiddenTabs = [], badges = {}, feedbackAsDiscovery = false }: SpaceTabNavProps) {
  const pathname = usePathname();
  const base = `/spaces/${spaceId}`;
  // Loại space khác dùng chung bộ tab SCRUM (fallback) nhưng không có Discovery / Roadmap / Dự án.
  const hidden = spaceType === DISCOVERY_SPACE_TYPE ? hiddenTabs : [...hiddenTabs, ...SCRUM_ONLY_TABS];
  let tabs = TABS_BY_TYPE[spaceType] ?? TABS_BY_TYPE.SCRUM;
  if (feedbackAsDiscovery) {
    tabs = tabs
      .filter((t) => t.suffix !== FEEDBACK_SUFFIX)
      .map((t) => (t.suffix === DISCOVERY_SUFFIX ? { label: "Discovery", suffix: FEEDBACK_SUFFIX } : t));
  }
  tabs = tabs.filter((t) => !hidden.includes(t.suffix));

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
          <Link key={tab.label} href={href}
            className={`shrink-0 rounded-md px-3 py-1.5 min-h-[40px] sm:min-h-0 flex items-center text-[13px] font-medium transition-all ${
              isActive ? "bg-white text-blue-700 shadow-sm" : "text-slate-500 hover:text-slate-700 hover:bg-white/50"
            }`}>
            {tab.label}
            {(badges[tab.suffix] ?? 0) > 0 && (
              <>
                <span aria-hidden className="ml-1.5 rounded-full bg-violet-100 px-1.5 text-[10px] font-bold leading-4 tabular-nums text-violet-700">
                  {badges[tab.suffix]}
                </span>
                <span className="sr-only"> ({badges[tab.suffix]} đang chờ quyết định)</span>
              </>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
