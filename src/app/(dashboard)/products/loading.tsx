export default function Loading() {
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="space-y-2">
        <div className="h-7 w-36 animate-pulse rounded bg-slate-200" />
        <div className="h-4 w-56 animate-pulse rounded bg-slate-100" />
      </div>

      {/* Products list */}
      <div className="space-y-1.5 rounded-xl border border-slate-200/60 bg-white p-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-2 py-2.5">
            <div className="h-4 w-48 animate-pulse rounded bg-slate-100" />
            <div className="ml-auto h-7 w-16 animate-pulse rounded-lg bg-slate-50" />
          </div>
        ))}
      </div>
    </div>
  );
}
