import { useTranslations } from "next-intl";
export default function Loading() {
  const t = useTranslations("app.dashboard.hr.org.loading");
  return (
    <div className="space-y-5" aria-busy="true" aria-label={t("dangTaiSoDoTo")}>
      <div className="space-y-2">
        <div className="h-7 w-32 animate-pulse rounded bg-slate-200" />
        <div className="h-4 w-72 animate-pulse rounded bg-slate-100" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-2 rounded-xl border border-slate-200/60 bg-white p-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-12 animate-pulse rounded-lg bg-slate-100" style={{ marginLeft: (i % 3) * 20 }} />
          ))}
        </div>
        <div className="h-40 animate-pulse rounded-xl border border-slate-200/60 bg-white" />
      </div>
    </div>
  );
}
