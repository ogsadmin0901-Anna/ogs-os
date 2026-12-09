"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { Breadcrumb as BreadcrumbInner } from "@/components/breadcrumb";
import { useBranding } from "@/components/branding/branding-provider";
import { PageFooter } from "@/components/os/os-ui";
import { RouteBanner } from "@/components/os/route-banner";
import { bannerFor, type ShellSpace } from "@/lib/app-shell/app-nav-model";

/** Breadcrumb đọc useSearchParams (?from=, bộ lọc danh sách — OGS-63) → bọc Suspense để trang tĩnh không bị kéo sang render ở client. */
function Breadcrumb() {
  return (
    <Suspense fallback={null}>
      <BreadcrumbInner />
    </Suspense>
  );
}

/** Banner theo URL (OGS-71); fallback khi chưa đọc được ?view= — cùng banner, chỉ không có chip. */
function Banner({ spaces }: { spaces: readonly ShellSpace[] }) {
  const pathname = usePathname();
  const { appName } = useBranding();
  const info = bannerFor(pathname, "", spaces, appName);
  return (
    <Suspense fallback={<StaticBanner eyebrow={info.eyebrow} title={info.title} />}>
      <RouteBanner spaces={spaces} />
    </Suspense>
  );
}

function StaticBanner({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <section className="mb-4 flex min-h-[72px] items-center rounded-[10px] bg-[#1E3A2B] px-4 py-3 md:px-5">
      <div className="min-w-0">
        <p className="truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-white/60">{eyebrow}</p>
        <p className="mt-0.5 truncate text-[18px] font-bold leading-tight text-white md:text-[22px]">{title}</p>
      </div>
    </section>
  );
}

// Trang bảng rộng (tab Feedback của space): bỏ giới hạn max-w-7xl để bảng nhiều cột bung hết màn hình.
const FULL_WIDTH = /^\/spaces\/[^/]+\/feedback\/?$/;

/**
 * Vùng nội dung của khung (Mockup V3 — OGS-71): nền xám xanh, lề 24px, breadcrumb "OGS OS › …" cách header 12px, banner xanh
 * của trang, nội dung, chân trang nhỏ. 09 Chat: cao bằng phần còn lại của màn hình (danh sách tin tự cuộn bên trong).
 */
export function MainContent({ children, spaces }: { children: React.ReactNode; spaces: readonly ShellSpace[] }) {
  const pathname = usePathname();
  const { appName } = useBranding();

  if (pathname === "/chat" || pathname.startsWith("/chat/")) {
    return (
      <div className="flex h-full min-h-0 flex-col px-3 pt-3 pb-3 md:px-6 md:pb-4">
        <ChatCrumb appName={appName} />
        <Banner spaces={spaces} />
        <div className="flex min-h-[360px] flex-1 flex-col">{children}</div>
      </div>
    );
  }
  return (
    <div className={FULL_WIDTH.test(pathname) ? "px-4 pt-3 md:px-6" : "mx-auto max-w-7xl px-4 pt-3 md:px-6"}>
      <Breadcrumb />
      <Banner spaces={spaces} />
      {children}
      <PageFooter appName={appName} />
    </div>
  );
}

/** Chat: breadcrumb tĩnh (breadcrumb theo đường đi ẩn ở /chat — tên kênh đã có trên đầu khung chat). */
function ChatCrumb({ appName }: { appName: string }) {
  return (
    <nav aria-label="Breadcrumb" className="mb-3 text-[11px] text-[#6B7A70]">
      {appName} <span aria-hidden>›</span> <span className="font-medium text-slate-700">Chat</span>
    </nav>
  );
}
