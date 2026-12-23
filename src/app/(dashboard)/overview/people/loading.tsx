import { useTranslations } from "next-intl";

// Trang chủ People (OGS-198) — đang tải cả trang (lúc máy chủ kiểm vai): khung tiêu đề + ô Check IN / OUT + 4 ô số + 2 biểu đồ + 3 thẻ,
// không có số.
export default function Loading() {
  const t = useTranslations("components.peopleHome");
  const bone = "animate-pulse rounded-xl border border-os-line bg-os-surface motion-reduce:animate-none";
  return (
    <div role="status" aria-busy="true" data-screen-state="loading" className="min-w-0 space-y-[var(--os-block-gap)]">
      <span className="sr-only">{t("dangTai")}</span>
      <div className="h-9 w-48 animate-pulse rounded-md bg-slate-200/70 motion-reduce:animate-none" />
      <div className={`h-24 ${bone}`} />
      <div className="grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 min-[1180px]:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-28 ${bone}`} />
        ))}
      </div>
      <div className="grid gap-[var(--os-block-gap)] md:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className={`h-56 ${bone}`} />
        ))}
      </div>
      <div className="grid gap-[var(--os-block-gap)] md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`h-56 ${bone}`} />
        ))}
      </div>
    </div>
  );
}
