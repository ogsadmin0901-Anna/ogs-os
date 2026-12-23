import { useTranslations } from "next-intl";

const WEEKS = 5;
const DAYS = 7;

// Khung chờ của trang Lịch (OGS-208 — màn W14): thẻ Google Calendar · thanh lọc · lưới tháng T2 → CN. Cùng bố cục với màn thật → không nhảy.
export default function CalendarLoading() {
  const t = useTranslations("app.dashboard.calendar.loading");
  return (
    <div className="space-y-3" aria-busy="true" aria-label={t("dangTaiLich")}>
      <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="h-4 w-36 animate-pulse rounded bg-slate-100" />
          <div className="h-3 w-64 max-w-full animate-pulse rounded bg-slate-100" />
        </div>
        <div className="h-9 w-40 animate-pulse rounded-md bg-slate-100" />
      </div>
      <div className="flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5">
        {[120, 140, 140, 200].map((w, i) => (
          <div key={i} className="h-9 animate-pulse rounded-lg bg-slate-100" style={{ width: w }} />
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
          {Array.from({ length: DAYS }).map((_, i) => (
            <div key={i} className="flex justify-center py-2">
              <div className="h-3 w-6 animate-pulse rounded bg-slate-200" />
            </div>
          ))}
        </div>
        {Array.from({ length: WEEKS }).map((_, w) => (
          <div key={w} className="grid grid-cols-7 border-b border-slate-100 last:border-b-0">
            {Array.from({ length: DAYS }).map((__, d) => (
              <div key={d} className="min-h-[96px] border-l border-slate-100 p-1.5 first:border-l-0 max-[760px]:min-h-[56px]">
                <div className="ml-auto h-3 w-4 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
