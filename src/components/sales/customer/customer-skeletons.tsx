import type { CustomerTab } from "@/components/sales/customer/customer-tabs";

// Khung xương khi tải: cả trang (loading.tsx) và nội dung từng tab (Suspense theo ?tab=). Không "use client".

const CARD = "rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)]";

function Bone({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-md bg-slate-200/70 ${className}`} />;
}

export function FeedSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex gap-3">
          <Bone className="h-8 w-8 shrink-0 rounded-full" />
          <div className={`${CARD} flex-1 space-y-2 p-3`}>
            <Bone className="h-3 w-32" />
            <Bone className="h-3.5 w-3/4" />
            <Bone className="h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  );
}

function ListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className={`${CARD} divide-y divide-slate-100`}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <Bone className="h-4 w-4 shrink-0" />
          <div className="flex-1 space-y-1.5">
            <Bone className="h-3.5 w-2/3" />
            <Bone className="h-3 w-1/3" />
          </div>
          <Bone className="h-3.5 w-20" />
        </div>
      ))}
    </div>
  );
}

/** Nội dung tab đang tải. */
export function CustomerTabSkeleton({ tab }: { tab: CustomerTab }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Đang tải">
      {tab === "overview" ? (
        <>
          <div className={`${CARD} space-y-3 p-4`}>
            <div className="flex gap-2">
              <Bone className="h-6 w-24" />
              <Bone className="h-6 w-24" />
              <Bone className="h-6 w-28" />
            </div>
            <Bone className="h-10 w-full" />
          </div>
          <Bone className="h-11 w-full rounded-xl" />
          <FeedSkeleton />
        </>
      ) : (
        <>
          <div className="flex items-center justify-between">
            <Bone className="h-4 w-48" />
            <Bone className="h-9 w-28" />
          </div>
          <ListSkeleton />
        </>
      )}
    </div>
  );
}

/** Cả trang khách (loading.tsx). */
export function CustomerPageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Đang tải khách hàng">
      <Bone className="h-4 w-40" />
      <div className={`${CARD} flex gap-4 p-5`}>
        <Bone className="h-14 w-14 shrink-0 rounded-2xl" />
        <div className="flex-1 space-y-2.5">
          <Bone className="h-6 w-64" />
          <Bone className="h-3.5 w-96 max-w-full" />
          <div className="flex gap-2">
            <Bone className="h-7 w-32 rounded-full" />
            <Bone className="h-7 w-44 rounded-full" />
          </div>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)]">
        <div className="space-y-3">
          <div className={`${CARD} space-y-3 p-4`}>
            <Bone className="h-4 w-24" />
            <div className="grid grid-cols-2 gap-2">
              {Array.from({ length: 6 }, (_, i) => <Bone key={i} className="h-[70px] rounded-lg" />)}
            </div>
          </div>
          <div className={`${CARD} space-y-3 p-4`}>
            <Bone className="h-4 w-40" />
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="space-y-1.5">
                <Bone className="h-3 w-20" />
                <Bone className="h-3.5 w-3/4" />
              </div>
            ))}
          </div>
        </div>
        <div className="min-w-0 space-y-3">
          <Bone className="h-11 w-full rounded-xl" />
          <CustomerTabSkeleton tab="overview" />
        </div>
      </div>
    </div>
  );
}
