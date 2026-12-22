import type { CustomerTab } from "@/components/sales/customer/customer-tabs";
import { useTranslations } from "next-intl";

// Khung xương khi tải: cả trang (loading.tsx) và nội dung từng tab (Suspense theo ?tab=). Không "use client".

const CARD = "rounded-xl border border-slate-200/80 bg-white shadow-none";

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
  const t = useTranslations("components.sales.customer.customerSkeletons");
  return (
    <div className="space-y-3" aria-busy="true" aria-label={t("dangTai")}>
      {tab === "overview" ? (
        <div className="grid gap-3 xl:grid-cols-2">
          {/* Khối Brief khách hàng (OGS-134) — trên cùng. */}
          <div className={`${CARD} space-y-3 p-4 xl:col-span-2`}>
            <div className="flex justify-between">
              <Bone className="h-4 w-36" />
              <Bone className="h-4 w-16" />
            </div>
            <Bone className="h-3 w-56" />
            <Bone className="h-24 rounded-lg" />
          </div>
          {[false, false, true, true].map((wide, i) => (
            <div key={i} className={`${CARD} space-y-3 p-4 ${wide ? "xl:col-span-2" : ""}`}>
              <div className="flex justify-between">
                <Bone className="h-4 w-28" />
                <Bone className="h-4 w-24" />
              </div>
              <div className={`grid gap-2 ${wide ? "sm:grid-cols-2 lg:grid-cols-4" : ""}`}>
                {Array.from({ length: wide ? 4 : 1 }, (_, j) => <Bone key={j} className="h-[86px] rounded-lg" />)}
              </div>
            </div>
          ))}
        </div>
      ) : tab === "info" ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {Array.from({ length: 2 }, (_, i) => (
            <div key={i} className={`${CARD} space-y-3 p-4`}>
              <Bone className="h-4 w-40" />
              {Array.from({ length: 5 }, (_, j) => (
                <div key={j} className="space-y-1.5">
                  <Bone className="h-3 w-20" />
                  <Bone className="h-3.5 w-3/4" />
                </div>
              ))}
            </div>
          ))}
        </div>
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

/** 1 khối của phần Hoạt động (tab Thông tin & Đầu mối — OGS-210) đang tải. */
export function CustomerFeedSkeleton() {
  const t = useTranslations("components.sales.customer.customerSkeletons");
  return (
    <div aria-busy="true" aria-label={t("dangTai")}>
      <FeedSkeleton />
    </div>
  );
}

/** Cả trang khách (loading.tsx). */
export function CustomerPageSkeleton() {
  const t = useTranslations("components.sales.customer.customerSkeletons");
  return (
    <div className="space-y-4" aria-busy="true" aria-label={t("dangTaiKhachHang")}>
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
      <div className="min-w-0 space-y-3">
        <Bone className="h-11 w-full rounded-xl" />
        <CustomerTabSkeleton tab="overview" />
      </div>
    </div>
  );
}
