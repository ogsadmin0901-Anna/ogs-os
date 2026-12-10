"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Check, ChevronDown } from "lucide-react";
import { useBranding } from "@/components/branding/branding-provider";
import { PageBanner } from "@/components/os/os-ui";
import { bannerFor, spaceIdOfPath, spacesFor, switchSpaceHref, type ShellSpace } from "@/lib/app-shell/app-nav-model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Banner tiêu đề của mọi trang trong khung (OGS-71): tính từ URL (mục 01–09 hoặc tên trang cũ). Trang trong 1 space của 01 / 02:
// người có ≥ 2 space đúng loại thấy chip chọn space ở góc phải; space đang chọn nằm trên URL (/spaces/<id>/…).

export function RouteBanner({ spaces }: { spaces: readonly ShellSpace[] }) {
  const pathname = usePathname();
  const search = useSearchParams()?.toString() ?? "";
  const { appName } = useBranding();
  const tNav = useTranslations("common.nav");
  const info = bannerFor(pathname, search, spaces, appName, tNav);
  const spaceId = spaceIdOfPath(pathname);
  const key = info.key === "crm" || info.key === "projects" ? info.key : null;
  const choices = key ? spacesFor(key, spaces) : [];
  const current = choices.find((s) => s.id === spaceId);
  const chip =
    key && current && choices.length >= 2 ? (
      <SpaceChip current={current} choices={choices} hrefFor={(id) => switchSpaceHref(pathname, key, id)} />
    ) : null;
  return <PageBanner eyebrow={info.eyebrow} title={info.title} right={chip} />;
}

function SpaceChip({ current, choices, hrefFor }: { current: ShellSpace; choices: readonly ShellSpace[]; hrefFor: (id: string) => string }) {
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
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpenAt(open ? null : pathname)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={t("doiSpace")}
        className="inline-flex h-7 max-w-[160px] items-center gap-1 rounded-full border border-white/40 px-2.5 text-[11px] font-medium text-white transition-colors hover:bg-white/10 sm:max-w-[220px]"
      >
        <span className="text-white/60">{t("space")}</span>
        <span className="truncate">{current.name}</span>
        <ChevronDown size={12} className="shrink-0" aria-hidden />
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label={t("chonSpace")}
          className="absolute right-0 top-full z-40 mt-1 max-h-72 w-60 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-slate-200 bg-white p-1 shadow-lg"
        >
          {choices.map((s) => {
            const on = s.id === current.id;
            return (
              <li key={s.id} role="option" aria-selected={on}>
                <Link
                  href={hrefFor(s.id)}
                  className={cn(
                    "flex h-8 items-center gap-2 rounded-md px-2 text-[12px]",
                    on ? "bg-[#E8F0EA] font-semibold text-[#1E3A2B]" : "text-slate-700 hover:bg-slate-50",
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
