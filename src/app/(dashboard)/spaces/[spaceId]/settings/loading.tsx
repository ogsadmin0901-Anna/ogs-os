export default function Loading() {
  return (
    <div className="w-full space-y-6">
      {/* Back link */}
      <div className="h-4 w-28 animate-pulse rounded bg-slate-100" />

      {/* Page title */}
      <div className="space-y-2">
        <div className="h-7 w-44 animate-pulse rounded bg-slate-200" />
        <div className="h-4 w-56 animate-pulse rounded bg-slate-100" />
      </div>

      {/* Settings cards */}
      {Array.from({ length: 3 }).map((_, i) => (
        <div key={i} className="space-y-4 rounded-xl bg-white p-5 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
          <div className="h-5 w-32 animate-pulse rounded bg-slate-200" />
          <div className="h-10 w-full animate-pulse rounded-lg bg-slate-50" />
          <div className="h-10 w-full animate-pulse rounded-lg bg-slate-50" />
        </div>
      ))}
    </div>
  );
}
