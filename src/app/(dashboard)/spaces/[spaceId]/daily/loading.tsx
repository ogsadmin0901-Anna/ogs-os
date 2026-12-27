// Khung chờ tab Daily (OGS-20). OGS-283: trang chỉ còn chuyển hướng về Backlog — giữ file để bật lại tab sau.
export default function Loading() {
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 rounded-lg border border-slate-200/60 bg-white px-3 py-2">
        <div className="h-8 w-40 animate-pulse rounded-md bg-slate-100" />
        <div className="h-8 w-20 animate-pulse rounded-md bg-slate-100" />
        <div className="ml-auto h-4 w-16 animate-pulse rounded bg-slate-100" />
      </div>
      <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3">
        <div className="h-7 animate-pulse rounded bg-slate-100" />
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-9 animate-pulse rounded bg-slate-50" />
        ))}
      </div>
    </div>
  );
}
