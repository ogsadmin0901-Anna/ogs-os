// Khung chờ của màn Agent Control (tông sáng như mọi trang): tiêu đề + 5 ô số + làn agent cạnh trung tâm "Ogs OS".
export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Đang tải các agent">
      <div className="space-y-2">
        <div className="h-7 w-48 animate-pulse rounded bg-slate-200" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded bg-slate-100" />
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 lg:gap-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-[74px] animate-pulse rounded-xl border border-slate-200 bg-white" />
        ))}
      </div>
      <div className="flex gap-8">
        <div className="min-w-0 flex-1 space-y-2.5">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-[112px] animate-pulse rounded-xl border border-l-4 border-slate-200 border-l-slate-300 bg-white" />
          ))}
        </div>
        <div className="hidden w-[188px] shrink-0 justify-center pt-8 lg:flex">
          <div className="size-[148px] animate-pulse rounded-full border border-blue-100 bg-white ring-[10px] ring-blue-50" />
        </div>
      </div>
    </div>
  );
}
