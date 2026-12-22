import { useTranslations } from "next-intl";
// Tổng quan CEO — đang tải: khung tiêu đề + thanh lọc + hàng thẻ (không có số).
export default function Loading() {
  const t = useTranslations("app.dashboard.ceo.loading");
  return (
    <div className="space-y-5" aria-busy="true" aria-label={t("dangTaiTongQuanCEO")}>
      <div className="space-y-2">
        <div className="h-7 w-48 animate-pulse rounded bg-slate-200" />
        <div className="h-4 w-80 animate-pulse rounded bg-slate-100" />
      </div>
      <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-[176px] animate-pulse rounded-xl border border-slate-200 bg-white p-4">
            <div className="h-4 w-32 rounded bg-slate-100" />
            <div className="mt-4 h-8 w-16 rounded bg-slate-200" />
            <div className="mt-10 h-3 w-40 rounded bg-slate-100" />
          </div>
        ))}
      </div>
    </div>
  );
}
