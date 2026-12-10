import { useTranslations } from "next-intl";
const GROUPS = 3;

export default function SpaceProjectLoading() {
  const t = useTranslations("app.dashboard.spaces.spaceId.projects.projectId.loading");
  return (
    <div className="space-y-5" aria-busy="true" aria-label={t("dangTaiDuAn")}>
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="h-4 w-20 animate-pulse rounded bg-slate-100" />
        <div className="mt-3 h-6 w-1/2 animate-pulse rounded bg-slate-100" />
        <div className="mt-3 h-4 w-2/3 animate-pulse rounded bg-slate-50" />
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="h-5 w-28 animate-pulse rounded bg-slate-100" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-50" />
          ))}
        </div>
      </div>
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="h-5 w-28 animate-pulse rounded bg-slate-100" />
        {Array.from({ length: GROUPS }).map((_, i) => (
          <div key={i} className="h-32 animate-pulse rounded-xl bg-slate-50" />
        ))}
      </div>
    </div>
  );
}
