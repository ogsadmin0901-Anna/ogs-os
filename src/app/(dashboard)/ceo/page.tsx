import { vnToday } from "@/lib/calendar-time";
import { ceoPageAccess } from "@/lib/ceo/ceo-access";
import { parseCeoQuery, periodLabel, vnClock, type RawParams } from "@/lib/ceo/ceo-overview-model";
import { loadFilterOptions, loadOverview, resolveFilters } from "@/lib/ceo/ceo-queries";
import { CeoBreadcrumb, CeoFilterError, CeoHeader, CeoNoAccess } from "@/components/ceo/ceo-ui";
import { CeoFilterBar } from "@/components/ceo/ceo-filter-bar";
import { CeoCards } from "@/components/ceo/ceo-cards";

// Tổng quan CEO – tab Điều hành (OGS-36, spec 03.1). Mục menu riêng theo quyền "Xem Tổng quan CEO" (trang chủ nhân viên giữ nguyên).
// Kỳ + Team + Khách đọc từ URL. Máy chủ kiểm quyền TRƯỚC khi nạp gì; không có quyền → màn "Không có quyền", không có dữ liệu.
// Đang tải: loading.tsx · Lỗi + Thử lại: error.tsx.

export default async function CeoOverviewPage({ searchParams }: { searchParams: Promise<RawParams> }) {
  const { session, allowed } = await ceoPageAccess();
  if (!allowed) return <CeoNoAccess />;

  const today = vnToday();
  const q = parseCeoQuery(await searchParams, today);
  const [options, overview] = await Promise.all([
    loadFilterOptions(session),
    q.error ? null : resolveFilters(q).then((f) => loadOverview(session, f, today, vnClock(new Date()))),
  ]);
  const allZero =
    overview !== null && Object.values(overview.cards).every((c) => !c.available || c.count === 0);

  return (
    <div className="space-y-5 animate-fade-in">
      <CeoBreadcrumb items={[{ label: "Tổng quan CEO" }]} />
      <CeoHeader subtitle="Tình hình điều hành theo kỳ — số tự đếm từ dữ liệu có sẵn, chỉ gồm những gì bạn được xem." />
      <CeoFilterBar
        key={`${q.from}|${q.to}`}
        from={q.from}
        to={q.to}
        team={q.team}
        customer={q.customer}
        error={q.error}
        today={today}
        options={options}
      />
      {q.error || !overview ? (
        <CeoFilterError message={q.error ?? "Kỳ không hợp lệ"} />
      ) : (
        <>
          <CeoCards overview={overview} q={q} />
          {allZero && (
            <p className="rounded-lg bg-slate-50 px-4 py-3 text-[13px] text-slate-500">
              Kỳ {periodLabel(q)} chưa có deal, dự án hay task nào cần chú ý với bộ lọc hiện tại.
            </p>
          )}
        </>
      )}
    </div>
  );
}
