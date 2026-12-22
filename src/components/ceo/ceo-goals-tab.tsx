import type { AuthzSession } from "@/lib/permissions";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { loadYearGoalCards } from "@/lib/ceo/goal-business-server";
import { CEO_GOALS_YEAR } from "@/lib/ceo/ceo-goal-cards-model";
import { CeoGoalsView } from "@/components/ceo/ceo-goals-view";

// Tab "Mục tiêu kinh doanh" của Tổng quan CEO (OGS-188, V6.3 CEO · 01): nạp 4 thẻ năm 2027 + Insight nổi bật (loadYearGoalCards — chọn
// mục tiêu theo năm đang xem) rồi hiển thị bằng CeoGoalsView. Server component — trang đã kiểm quyền (ceo.overview | ceo.view) trước
// khi render. Đang tải: CeoGoalsTabSkeleton trong Suspense · Lỗi: ceo/error.tsx.

export async function CeoGoalsTab({ session, locale }: { session: AuthzSession; locale: BizLocale }) {
  const data = await loadYearGoalCards(session, CEO_GOALS_YEAR);
  return <CeoGoalsView data={data} locale={locale} />;
}

/** Đang tải tab (Suspense): khung 4 thẻ + khối insight, không có số. */
export function CeoGoalsTabSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-6">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 min-[1180px]:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-[168px] animate-pulse rounded-xl bg-os-soft" />
        ))}
      </div>
      <div className="h-40 animate-pulse rounded-xl bg-os-soft" />
    </div>
  );
}
