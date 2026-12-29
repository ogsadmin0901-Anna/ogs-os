"use client";

import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { Breadcrumb as BreadcrumbInner } from "@/components/breadcrumb";
import { BackButton } from "@/components/back-button";
import { useBranding } from "@/components/branding/branding-provider";
import { PageFooter } from "@/components/os/os-ui";
import { RouteBanner } from "@/components/os/route-banner";
import { bannerFor, isWorkItemDetailPath, type ShellSpace } from "@/lib/app-shell/app-nav-model";
import { useTranslations } from "next-intl";
import { InstallAppCard } from "@/components/pwa/pwa-client";
import { cn } from "@/lib/utils";
import { isWideContentPath } from "@/lib/app-shell/shell-ux-model";
import { isClientsStudioPath } from "@/lib/crm/clients-screen-model";

/** Breadcrumb đọc useSearchParams (?from=, bộ lọc danh sách — OGS-63) → bọc Suspense để trang tĩnh không bị kéo sang render ở client. */
function Breadcrumb({ spaces, canOpenFinance }: { spaces: readonly ShellSpace[]; canOpenFinance: boolean }) {
  return (
    <Suspense fallback={null}>
      <BreadcrumbInner spaces={spaces} canOpenFinance={canOpenFinance} />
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
    <Suspense fallback={<StaticBanner title={info.title} />}>
      <RouteBanner spaces={spaces} />
    </Suspense>
  );
}

/** Cùng dáng PageBanner (theme tối giản — OGS-183): chỉ tiêu đề, không nền. */
function StaticBanner({ title }: { title: string }) {
  return (
    <section className="mb-[var(--os-block-gap)] flex min-h-10 items-center">
      <p className="min-w-0 truncate text-[length:var(--os-title-size-mobile)] font-semibold leading-tight text-os-ink md:text-[length:var(--os-title-size)]">{title}</p>
    </section>
  );
}

// Lề: đáy trang chừa --os-page-bottom (globals.css — OGS-100) = chiều cao nút nổi + khoảng cách: điện thoại là nút tròn "+" (56px,
// cách thanh đáy 16px — OGS-74), máy tính là nút Gửi phản hồi (48px, cách đáy 24px — OGS-96). Cuộn hết trang thì nút không đè thẻ /
// nút cuối cùng. Theme tối giản (OGS-183, số đo bản dựng thử): lề 28px 32px (điện thoại 16px), rộng tối đa --os-content-max (1160px);
// trang bảng / kanban / lịch nhiều cột bỏ giới hạn rộng (isWideContentPath).
const PAD = "px-[var(--os-content-px-mobile)] pt-[var(--os-content-px-mobile)] pb-[var(--os-page-bottom)] md:px-[var(--os-content-px)] md:pt-[var(--os-content-py)]";

/**
 * Vùng nội dung của khung (Mockup V3 — OGS-71; theme tối giản — OGS-183): nền trang, lề 24px, breadcrumb "OGS OS › …" cách header
 * 12px, tiêu đề trang, nội dung, chân trang nhỏ. 09 Chat: cao bằng phần còn lại của màn hình (danh sách tin tự cuộn bên trong).
 * Nút Quay lại (OGS-241) ở MỌI trang, 1 chỗ: góc trên trái, cạnh breadcrumb (Chat: cùng chỗ, trong ChatCrumb).
 * Điện thoại (< 768px): không có chuỗi breadcrumb, chỉ giữ nút Quay lại (OGS-100); tiêu đề trang 26px hiện ở đầu nội dung (OGS-183 —
 * thanh trên chỉ còn logo / tên space). Riêng Chat ẩn tiêu đề trên điện thoại để khung tin nhắn đủ cao.
 */
export function MainContent({
  children,
  spaces,
  canOpenFinance = false,
}: {
  children: React.ReactNode;
  spaces: readonly ShellSpace[];
  /** OGS-381: người xem mở được Báo cáo & Tài chính (breadcrumb chi tiết việc FIN có link hay chỉ là chữ). */
  canOpenFinance?: boolean;
}) {
  const pathname = usePathname();
  const { appName } = useBranding();

  if (pathname === "/chat" || pathname.startsWith("/chat/")) {
    return (
      <div className="flex h-full min-h-0 flex-col px-3 pt-3 pb-3 md:px-[var(--os-content-px)] md:pt-[var(--os-content-py)] md:pb-4">
        <ChatCrumb appName={appName} />
        <div className="hidden md:block">
          <Banner spaces={spaces} />
        </div>
        <div className="flex min-h-[360px] flex-1 flex-col">{children}</div>
      </div>
    );
  }
  return (
    <div className={cn(PAD, !isWideContentPath(pathname) && "mx-auto max-w-[var(--os-content-max)]")}>
      <InstallAppCard />
      <Breadcrumb spaces={spaces} canOpenFinance={canOpenFinance} />
      {/* OGS-262: trang chi tiết việc trên điện thoại chỉ giữ thanh trên + breadcrumb của trang — ẩn tiêu đề lớn (lặp tên trang).
          OGS-356: màn Client Studio tự in phần đầu theo mockup (CLIENT MANAGEMENT · Khách hàng Studio · dòng phụ · nút chính) → khung không in. */}
      {!isClientsStudioPath(pathname) && (
        <div className={cn(isWorkItemDetailPath(pathname) && "hidden md:block")}>
          <Banner spaces={spaces} />
        </div>
      )}
      {children}
      <PageFooter appName={appName} />
    </div>
  );
}

/**
 * Chat: breadcrumb tĩnh (breadcrumb theo đường đi ẩn ở /chat — tên kênh đã có trên đầu khung chat) + nút Quay lại cùng chỗ, cùng kiểu
 * như mọi trang (OGS-241). Điện thoại chỉ có nút.
 */
function ChatCrumb({ appName }: { appName: string }) {
  const t = useTranslations("components.mainContent");
  return (
    <nav aria-label={t("breadcrumb")} className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--os-muted)]">
      <Suspense fallback={null}>
        <BackButton />
      </Suspense>
      <span className="hidden md:inline">
        {appName} <span aria-hidden>›</span> <span className="font-medium text-slate-700">{t("chat")}</span>
      </span>
    </nav>
  );
}
