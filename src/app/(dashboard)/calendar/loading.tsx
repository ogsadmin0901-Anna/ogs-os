import { useTranslations } from "next-intl";

const WEEKS = 5;
const DAYS = 7;

// Khung chờ của trang Lịch (OGS-208 — màn W14): dòng Google Calendar · hàng lọc · lưới tháng T2 → CN. Cùng bố cục với màn thật → không nhảy.
export default function CalendarLoading() {
  const t = useTranslations("app.dashboard.calendar.loading");
  return (
    <div className="space-y-3" aria-busy="true" aria-label={t("dangTaiLich")}>
      {/* OGS-229: dòng Google 1 dòng · hàng lọc Năm · Tháng · PIC · Tuỳ chọn 1 hàng (không xuống dòng, không tràn trang). */}
      <div className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3">
        <div className="h-5 w-5 shrink-0 animate-pulse rounded bg-slate-100" />
        <div className="h-3 w-48 max-w-full animate-pulse rounded bg-slate-100" />
        <div className="ml-auto h-7 w-24 shrink-0 animate-pulse rounded-md bg-slate-100" />
      </div>
      <div className="flex gap-2 overflow-hidden rounded-xl border border-slate-200 bg-white px-3 py-2">
        {[84, 108, 176, 96].map((w, i) => (
          <div key={i} className="h-8 shrink-0 animate-pulse rounded-md bg-slate-100" style={{ width: w }} />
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
