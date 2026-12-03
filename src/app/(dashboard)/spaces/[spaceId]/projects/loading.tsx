const ROWS = 4;

export default function SpaceProjectsLoading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Đang tải dự án">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-5 w-32 animate-pulse rounded bg-slate-100" />
          <div className="h-4 w-72 animate-pulse rounded bg-slate-100" />
        </div>
        <div className="h-9 w-28 animate-pulse rounded-lg bg-slate-100" />
      </div>
      {/* Thanh lọc / nhóm (EXC-1401). */}
      <div className="flex flex-wrap gap-2">
        <div className="h-8 w-36 max-w-full animate-pulse rounded-md bg-slate-100" />
        <div className="h-8 w-28 max-w-full animate-pulse rounded-md bg-slate-100" />
        <div className="h-8 w-48 max-w-full animate-pulse rounded-md bg-slate-100" />
      </div>
      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3">
          <div className="h-5 w-36 animate-pulse rounded bg-slate-100" />
        </div>
        <div className="divide-y divide-slate-100">
          {Array.from({ length: ROWS }).map((_, i) => (
            <div key={i} className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_150px_230px_170px]">
              <div className="space-y-2">
                <div className="h-4 w-2/3 animate-pulse rounded bg-slate-100" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-slate-50" />
              </div>
              <div className="h-8 animate-pulse rounded bg-slate-50" />
              <div className="h-8 animate-pulse rounded bg-slate-50" />
              <div className="h-6 animate-pulse rounded bg-slate-50" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
