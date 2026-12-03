const COLUMNS = 4;

export default function SpaceRoadmapLoading() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Đang tải roadmap">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/60 bg-white p-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-8 w-28 animate-pulse rounded-md bg-slate-100" />
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white p-2">
        <div className="grid min-w-[1080px] grid-cols-4 gap-2">
          {Array.from({ length: COLUMNS }).map((_, col) => (
            <div key={col} className="space-y-1.5 rounded-md bg-slate-100 p-1.5">
              <div className="h-10 animate-pulse rounded bg-slate-200/70" />
              {Array.from({ length: 3 - (col % 2) }).map((__, i) => (
                <div key={i} className="h-28 animate-pulse rounded-md bg-white" />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
