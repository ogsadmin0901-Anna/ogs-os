export default function Loading() {
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="space-y-2">
          <div className="h-7 w-52 animate-pulse rounded bg-slate-200" />
          <div className="h-4 w-64 animate-pulse rounded bg-slate-100" />
        </div>
        <div className="h-9 w-28 animate-pulse rounded-lg bg-slate-100" />
      </div>

      {/* Scorecard table */}
      <div className="space-y-1.5 rounded-xl border border-slate-200/60 bg-white p-4">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="h-10 animate-pulse rounded bg-slate-50" />
        ))}
      </div>
    </div>
  );
}
