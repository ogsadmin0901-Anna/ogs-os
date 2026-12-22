import { useTranslations } from "next-intl";

// Trang chủ Finance (OGS-197) — đang tải cả trang (lúc máy chủ kiểm vai): khung tiêu đề, hàng nút, 4 ô và 3 thẻ màu xám, không có số.
export default function Loading() {
  const t = useTranslations("components.financeHome");
  const bone = "animate-pulse rounded-md bg-slate-200/70 motion-reduce:animate-none";
  return (
    <div role="status" aria-busy="true" data-screen-state="loading" className="min-w-0 space-y-[var(--os-block-gap)]">
      <span className="sr-only">{t("dangTai")}</span>
      <div className={`h-9 w-48 ${bone}`} />
      <div className="flex gap-2">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`h-9 w-32 ${bone}`} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 min-[1180px]:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="space-y-3 rounded-xl border border-os-line bg-os-surface p-5">
            <div className={`h-3.5 w-24 ${bone}`} />
            <div className={`ml-auto h-7 w-36 ${bone}`} />
          </div>
        ))}
      </div>
      <div className="grid gap-[var(--os-block-gap)] md:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="space-y-3 rounded-xl border border-os-line bg-os-surface p-5">
            <div className={`h-4 w-36 ${bone}`} />
            {[0, 1, 2].map((r) => (
              <div key={r} className="h-3.5 w-2/3 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
