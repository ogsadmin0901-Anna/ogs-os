"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Check, ChevronDown } from "lucide-react";
import { useBranding } from "@/components/branding/branding-provider";
import { PageBanner } from "@/components/os/os-ui";
import { bannerFor, spaceIdOfPath, spacesFor, switchSpaceHref, type ShellSpace } from "@/lib/app-shell/app-nav-model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Banner tiêu đề của mọi trang trong khung (OGS-71): tính từ URL (mục 01–09 hoặc tên trang cũ). Trang trong 1 space của 01 / 02:
// người có ≥ 2 space đúng loại thấy chip chọn space ở góc phải; space đang chọn nằm trên URL (/spaces/<id>/…). OGS-238: chỉ còn ở 02.

export function RouteBanner({ spaces }: { spaces: readonly ShellSpace[] }) {
  const pathname = usePathname();
  const search = useSearchParams()?.toString() ?? "";
  const { appName } = useBranding();
  const tNav = useTranslations("common.nav");
  const info = bannerFor(pathname, search, spaces, appName, tNav);
  const sw = spaceSwitchFor(pathname, info.key, spaces);
  const chip = sw && sw.choices.length >= 2 ? <SpaceChip {...sw} /> : null;
  return <PageBanner eyebrow={info.eyebrow} title={info.title} right={chip} />;
}

export interface SpaceSwitch {
  current: ShellSpace;
  choices: readonly ShellSpace[];
  hrefFor: (id: string) => string;
}

/**
 * Space đang mở (trang trong 1 space của mục 02 Dự án & Công việc) + các space của mục người xem có (Scrum + CRM — OGS-149) — null khi
 * không ở trong space đó hoặc ở trang Khách hàng (OGS-238: bỏ ô chọn space). Đổi sang space khác loại → trang danh sách mặc định của mục.
 */
export function spaceSwitchFor(pathname: string, navKey: string | null, spaces: readonly ShellSpace[]): SpaceSwitch | null {
  const spaceId = spaceIdOfPath(pathname);
  // OGS-238: chỉ trang Dự án & Công việc còn ô "Không gian: …"; trang Khách hàng luôn mở space Clients (không đổi space ở đây).
  const key = navKey === "projects" ? navKey : null;
  if (!key || !spaceId) return null;
  const choices = spacesFor(key, spaces);
  const current = choices.find((s) => s.id === spaceId);
  if (!current) return null;
  const sameType = (id: string) => choices.find((s) => s.id === id)?.type === current.type;
  return { current, choices, hrefFor: (id) => switchSpaceHref(pathname, key, id, sameType(id)) };
}

/**
 * Chip chọn space. `trigger` có → nút là nội dung đó (thanh trên điện thoại — OGS-100: tiêu đề trang + tên space ▾, cả khối là
 * vùng bấm ≥ 44px); không có → chip viền mảnh cạnh tiêu đề trang.
 */
export function SpaceChip({
  current,
  choices,
  hrefFor,
  trigger,
  triggerClassName,
  className,
}: SpaceSwitch & { trigger?: ReactNode; triggerClassName?: string; className?: string }) {
  const t = useTranslations("components.os.routeBanner");
  const pathname = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpenAt(null);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenAt(null);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setOpenAt(open ? null : pathname)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={t("doiSpace")}
        className={
          triggerClassName ??
          "inline-flex h-8 max-w-[160px] items-center gap-1 rounded-lg border border-os-line bg-os-surface px-2.5 text-[12px] font-medium text-os-ink transition-colors hover:bg-os-page sm:max-w-[220px]"
        }
      >
        {trigger ?? (
          <>
            <span className="text-os-muted">{t("space")}</span>
            <span className="truncate">{current.name}</span>
            <ChevronDown size={12} className="shrink-0" aria-hidden />
          </>
        )}
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label={t("chonSpace")}
          className={cn(
            "absolute top-full z-40 mt-1",
            trigger ? "left-0" : "right-0",
            "max-h-72 w-60 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg",
          )}
        >
          {choices.map((s) => {
            const on = s.id === current.id;
            return (
              <li key={s.id} role="option" aria-selected={on}>
                <Link
                  href={hrefFor(s.id)}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-md px-2 text-[14px] md:min-h-8 md:text-[12px]",
                    on ? "bg-os-accent-soft font-semibold text-os-accent-ink" : "text-slate-700 hover:bg-slate-50",
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  {on && <Check size={14} className="shrink-0" aria-hidden />}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
