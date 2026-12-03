export default function Loading() {
  return (
    <div className="space-y-4">
      {/* Backlog toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="h-9 w-56 animate-pulse rounded-lg bg-slate-100" />
        <div className="flex gap-2">
          <div className="h-9 w-24 animate-pulse rounded-lg bg-slate-100" />
          <div className="h-9 w-28 animate-pulse rounded-lg bg-slate-100" />
        </div>
      </div>

      {/* Backlog rows */}
      <div className="space-y-1.5 rounded-xl border border-slate-200/60 bg-white p-4">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="h-10 animate-pulse rounded bg-slate-50" />
        ))}
      </div>
    </div>
  );
}
