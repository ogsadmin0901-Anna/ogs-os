export default function Loading() {
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <div className="h-7 w-32 animate-pulse rounded bg-slate-200" />
        <div className="h-4 w-72 animate-pulse rounded bg-slate-100" />
      </div>
      <div className="space-y-2 rounded-xl border border-slate-200/60 bg-white p-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 py-2">
            <div className="h-8 w-8 animate-pulse rounded-full bg-slate-100" />
            <div className="h-4 w-48 animate-pulse rounded bg-slate-100" />
            <div className="ml-auto h-4 w-24 animate-pulse rounded bg-slate-50" />
          </div>
        ))}
      </div>
    </div>
  );
}
