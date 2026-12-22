import { useTranslations } from "next-intl";

// Trang chủ Manager / Staff (OGS-196) — đang tải cả trang (lúc máy chủ kiểm vai): khung tiêu đề + ô Check IN / OUT + 4 khung thẻ, không có số.
export default function Loading() {
  const t = useTranslations("components.home");
  return (
    <div role="status" aria-busy="true" data-screen-state="loading" className="min-w-0 space-y-[var(--os-block-gap)]">
      <span className="sr-only">{t("dangTai")}</span>
      <div className="h-9 w-40 animate-pulse rounded-md bg-slate-200/70 motion-reduce:animate-none" />
      <div className="h-24 animate-pulse rounded-xl border border-os-line bg-os-surface motion-reduce:animate-none" />
      <div className="grid gap-[var(--os-block-gap)] md:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="space-y-3 rounded-xl border border-os-line bg-os-surface p-5">
            <div className="h-4 w-36 animate-pulse rounded bg-slate-200/70 motion-reduce:animate-none" />
            {[0, 1, 2].map((r) => (
              <div key={r} className="h-3.5 w-2/3 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
