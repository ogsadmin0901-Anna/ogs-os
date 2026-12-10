"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { Breadcrumb as BreadcrumbInner } from "@/components/breadcrumb";
import { useBranding } from "@/components/branding/branding-provider";
import { PageFooter } from "@/components/os/os-ui";
import { RouteBanner } from "@/components/os/route-banner";
import { bannerFor, type ShellSpace } from "@/lib/app-shell/app-nav-model";
import { useTranslations } from "next-intl";
import { InstallAppCard } from "@/components/pwa/pwa-client";
import { cn } from "@/lib/utils";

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
  const tNav = useTranslations("common.nav");
  const info = bannerFor(pathname, "", spaces, appName, tNav);
  return (
    <Suspense fallback={<StaticBanner eyebrow={info.eyebrow} title={info.title} />}>
      <RouteBanner spaces={spaces} />
    </Suspense>
  );
}

function StaticBanner({ eyebrow, title }: { eyebrow: string; title: string }) {
  return (
    <section className="mb-4 hidden min-h-[72px] items-center rounded-[10px] bg-[var(--os-dark)] px-4 py-3 md:flex md:px-5">
      <div className="min-w-0">
        <p className="truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-white/60">{eyebrow}</p>
        <p className="mt-0.5 truncate text-[18px] font-bold leading-tight text-white md:text-[22px]">{title}</p>
      </div>
    </section>
  );
}

// Trang bảng rộng (tab Feedback của space): bỏ giới hạn chiều rộng để bảng nhiều cột bung hết màn hình.
const FULL_WIDTH = /^\/spaces\/[^/]+\/feedback\/?$/;

// Lề: đáy trang chừa --os-page-bottom (globals.css — OGS-100) = chiều cao nút nổi + khoảng cách: điện thoại là nút tròn "+" (56px,
// cách thanh đáy 16px — OGS-74), máy tính là nút Gửi phản hồi (48px, cách đáy 24px — OGS-96). Cuộn hết trang thì nút không đè thẻ /
// nút cuối cùng. Chiều rộng tối đa --os-content-max: màn ≥ 1600px nội dung không dàn trải hết ngang.
const PAD = "px-4 pt-3 pb-[var(--os-page-bottom)] md:px-6";

/**
 * Vùng nội dung của khung (Mockup V3 — OGS-71): nền xám xanh, lề 24px, breadcrumb "OGS OS › …" cách header 12px, banner xanh
 * của trang, nội dung, chân trang nhỏ. 09 Chat: cao bằng phần còn lại của màn hình (danh sách tin tự cuộn bên trong).
 * Điện thoại (< 768px — OGS-100): không có banner và chuỗi breadcrumb (thanh trên đã có tên trang + tên space); chỉ giữ nút Quay lại.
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
    <div className={cn(PAD, !FULL_WIDTH.test(pathname) && "mx-auto max-w-[var(--os-content-max)]")}>
      <InstallAppCard />
      <Breadcrumb />
      <Banner spaces={spaces} />
      {children}
      <PageFooter appName={appName} />
    </div>
  );
}

/** Chat: breadcrumb tĩnh (breadcrumb theo đường đi ẩn ở /chat — tên kênh đã có trên đầu khung chat). */
function ChatCrumb({ appName }: { appName: string }) {
  const t = useTranslations("components.mainContent");
  return (
    <nav aria-label={t("breadcrumb")} className="mb-3 hidden text-[11px] text-[var(--os-muted)] md:block">
      {appName} <span aria-hidden>›</span> <span className="font-medium text-slate-700">{t("chat")}</span>
    </nav>
  );
}
