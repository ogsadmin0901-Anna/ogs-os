export default function GoalsLoading() {
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="h-7 w-32 animate-pulse rounded bg-slate-100" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded bg-slate-100" />
      </div>
      <div className="flex gap-3 rounded-xl border border-slate-200/60 bg-white p-3">
        <div className="h-8 w-[220px] animate-pulse rounded bg-slate-100" />
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-8 w-24 animate-pulse rounded bg-slate-100" />
        ))}
      </div>
      <div className="space-y-1.5 rounded-xl border border-slate-200/60 bg-white p-4">
        {Array.from({ length: 9 }).map((_, i) => (
          <div key={i} className="h-9 animate-pulse rounded bg-slate-50" />
        ))}
      </div>
    </div>
  );
}
