import { useTranslations } from "next-intl";
// Danh sách chung Tổng quan CEO — đang tải (OGS-36).
export default function Loading() {
  const t = useTranslations("app.dashboard.ceo.list.loading");
  return (
    <div className="space-y-5" aria-busy="true" aria-label={t("dangTaiDanhSach")}>
      <div className="h-7 w-56 animate-pulse rounded bg-slate-200" />
      <div className="h-16 animate-pulse rounded-xl bg-slate-100" />
      <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-6 animate-pulse rounded bg-slate-100" />
        ))}
      </div>
    </div>
  );
}
