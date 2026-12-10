import { useTranslations } from "next-intl";
const DAYS = 7;
const HOUR_ROWS = 10;

// Khung chờ của Calendar cá nhân: cùng bố cục với lịch thật (thanh công cụ · lưới tuần toàn bề rộng) → không nhảy.
// Thanh công cụ 1 hàng khi khung rộng (≥ 62rem), 2 hàng khi hẹp — như calendar-toolbar.
export default function CalendarLoading() {
  const t = useTranslations("app.dashboard.calendar.loading");
  return (
    <div
      className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white h-[calc(100dvh-236px)] min-h-[480px] md:h-[calc(100dvh-196px)] md:min-h-[560px]"
      aria-busy="true"
      aria-label={t("dangTaiLich")}
    >
      {/* Thanh công cụ */}
      <div className="@container shrink-0 border-b border-slate-200">
        <div className="flex flex-wrap items-center gap-2 px-2 py-2 @min-md:px-3">
          <div className="flex items-center gap-1 @max-[62rem]:basis-full">
            <div className="mr-1 h-9 w-[84px] animate-pulse rounded-full bg-slate-100" />
            <div className="h-7 w-16 animate-pulse rounded bg-slate-100" />
            <div className="ml-1 h-7 w-40 animate-pulse rounded bg-slate-100 @max-md:w-28" />
          </div>
          <div className="ml-auto flex gap-1.5">
            <div className="h-9 w-9 animate-pulse rounded-full bg-slate-100" />
            <div className="h-9 w-9 animate-pulse rounded-full bg-slate-100" />
            <div className="h-9 w-20 animate-pulse rounded-full bg-slate-100 @max-[40rem]:w-9" />
          </div>
        </div>
      </div>

      {/* Lưới tuần */}
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
        <div className="flex border-b border-slate-200">
          <div className="w-[60px] shrink-0" />
          {Array.from({ length: DAYS }).map((_, i) => (
            <div key={i} className="flex flex-1 flex-col items-center gap-1.5 border-l border-slate-200 py-2">
              <div className="h-3 w-8 animate-pulse rounded bg-slate-100" />
              <div className="h-10 w-10 animate-pulse rounded-full bg-slate-100" />
            </div>
          ))}
        </div>
        <div className="flex">
          <div className="w-[60px] shrink-0" />
          {Array.from({ length: DAYS }).map((_, i) => (
            <div key={i} className="flex-1 border-l border-slate-200">
              {Array.from({ length: HOUR_ROWS }).map((__, h) => (
                <div key={h} className="h-12 border-b border-slate-100" />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
