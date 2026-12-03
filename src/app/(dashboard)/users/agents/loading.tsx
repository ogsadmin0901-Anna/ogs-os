export default function Loading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Đang tải">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2">
          <div className="h-7 w-32 animate-pulse rounded bg-slate-200" />
          <div className="h-4 w-96 max-w-full animate-pulse rounded bg-slate-100" />
        </div>
        <div className="h-9 w-44 animate-pulse rounded-lg bg-slate-100" />
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-[76px] animate-pulse rounded-xl bg-slate-100" />
        ))}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
        <div className="h-9 animate-pulse rounded-lg bg-slate-100 lg:h-64" />
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-2 px-4 py-3">
              <div className="h-3 w-40 animate-pulse rounded bg-slate-100" />
              <div className="h-4 w-72 max-w-full animate-pulse rounded bg-slate-100" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
