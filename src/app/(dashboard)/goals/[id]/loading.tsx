export default function GoalDetailLoading() {
  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <div className="mt-1 h-6 w-6 animate-pulse rounded-full bg-slate-100" />
        <div className="flex-1 space-y-2">
          <div className="h-7 w-96 max-w-full animate-pulse rounded bg-slate-200" />
          <div className="h-5 w-80 max-w-full animate-pulse rounded bg-slate-100" />
        </div>
      </div>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-5">
          <div className="h-20 animate-pulse rounded-lg bg-slate-100" />
          <div className="h-72 animate-pulse rounded-xl bg-slate-100" />
        </div>
        <div className="h-96 animate-pulse rounded-xl bg-slate-100" />
      </div>
    </div>
  );
}
