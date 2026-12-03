"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarRange, PackageOpen } from "lucide-react";
import { addDays, calendarWeekStart, vnToday, type Ymd } from "@/lib/calendar-time";
import { ALL_PRODUCTS, type ProductWeekView } from "@/lib/product-week/types";
import { ALL_PEOPLE, buildEventLines, buildGanttGroups, buildPersonRows, filterPeople, hasWeekContent, viewForPerson } from "./product-week-model";
import { ProductWeekSprintGoals } from "./product-week-sprint-goals";
import { useBlockPopup } from "./product-week-block-popup";
import type { CreateBlock, OpenBlock, OpenItem } from "./product-week-gantt";
import { useRoadmapPanel } from "@/components/roadmap/roadmap-panel-host";
import { ProductWeekHeader } from "./product-week-header";
import { ProductWeekSummaryStrip } from "./product-week-summary";
import { ProductWeekGantt } from "./product-week-gantt";
import { EmptyState, ErrorCard, LoadingSkeleton } from "./product-week-ui";
import { useProductWeek } from "./use-product-week";

// Calendar → tab "Theo sản phẩm" (owner 2026-10-27): tổng quan 1 sản phẩm trong 1 tuần — tiến độ chung (% TB, xong / quá
// hạn) + 1 bảng duy nhất: nhóm theo người làm, mỗi việc 1 dòng (%, trạng thái, hạn) với lịch đã xếp theo 7 ngày. Bấm chip giờ xem / sửa; bấm chỗ trống trong ô ngày để tạo khối.
// URL: ?view=product&product=<id>&date=<T2 của tuần> (bỏ date khi là tuần này) — replaceState, chia sẻ link được.

export interface ProductWeekBoardProps {
  initialView: ProductWeekView | null;
  initialError?: string | null;
  /** Dùng khi initialView = null (lỗi tải lần đầu) — mặc định lấy từ initialView. */
  initialProductId?: string | null;
  initialWeekStart?: Ymd;
  /** ?person= — lọc theo người (giữ khi đổi tuần / sản phẩm). */
  initialPerson?: string | null;
}

export function ProductWeekBoard({ initialView, initialError = null, initialProductId = null, initialWeekStart, initialPerson = null }: ProductWeekBoardProps) {
  const [fallbackToday] = useState<Ymd>(() => initialView?.today ?? vnToday());
  const [chosenProduct, setChosenProduct] = useState<string | null>(initialView?.product?.id ?? initialProductId);
  const [weekStart, setWeekStart] = useState<Ymd>(initialView?.weekStart ?? initialWeekStart ?? calendarWeekStart(fallbackToday));
  // productId: sản phẩm đã chọn, chưa chọn → sản phẩm server tự chọn trong bản đã tải.
  const { view, error, loading, retry, productId, applyRiskFlag } = useProductWeek({ chosenProductId: chosenProduct, weekStart, initialView, initialError });
  const [person, setPerson] = useState<string>(initialPerson || ALL_PEOPLE);
  const popup = useBlockPopup({ onChanged: retry });
  // Bấm tên việc → side panel chi tiết (owner 2026-10-30: "popup chứ không mở detail"); đóng panel → tải lại số tuần.
  const itemPanel = useRoadmapPanel({ onClose: retry, onRiskFlagChange: applyRiskFlag });

  const today = view?.today ?? fallbackToday;
  const currentWeek = calendarWeekStart(today);

  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.set("view", "product");
    if (productId) url.searchParams.set("product", productId);
    else url.searchParams.delete("product");
    if (weekStart === currentWeek) url.searchParams.delete("date");
    else url.searchParams.set("date", weekStart);
    if (person === ALL_PEOPLE) url.searchParams.delete("person");
    else url.searchParams.set("person", person);
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [productId, weekStart, currentWeek, person]);

  const people = useMemo(() => (view ? filterPeople(view) : []), [view]);
  // Lọc theo người: việc người đó là PIC + sự kiện người đó là chủ / tham gia; số tổng tính lại trên phần đã lọc.
  const shownView = useMemo(() => (view ? viewForPerson(view, person) : null), [view, person]);
  const rows = useMemo(() => (shownView ? buildPersonRows(shownView) : []), [shownView]);
  const groups = useMemo(() => (shownView ? buildGanttGroups(shownView) : []), [shownView]);
  const events = useMemo(() => (shownView ? buildEventLines({ ...shownView, people }) : []), [shownView, people]);
  const filtered = person === ALL_PEOPLE ? null : (people.find((p) => p.id === person) ?? { id: person, name: "Người đã chọn" });
  // Đang tải tuần / sản phẩm khác: vẫn hiện bản cũ (mờ) tới khi có số mới.
  const stale = !!view && (view.weekStart !== weekStart || (productId !== null && view.product?.id !== productId));
  const allProducts = view?.product?.id === ALL_PRODUCTS;

  return (
    <div className="min-w-0 space-y-3" data-product-week>
      <ProductWeekHeader
        weekStart={weekStart}
        isCurrentWeek={weekStart === currentWeek}
        loading={loading}
        onShift={(n) => setWeekStart((w) => addDays(w, n * 7))}
        onToday={() => setWeekStart(currentWeek)}
        products={view?.products ?? []}
        productId={productId}
        onProduct={setChosenProduct}
        people={people}
        person={person}
        onPerson={setPerson}
      />
      {error && !loading && <ErrorCard message={error} onRetry={retry} />}
      <div
        className={`min-w-0 space-y-3 transition-opacity motion-reduce:transition-none ${stale ? "pointer-events-none opacity-60" : ""} ${popup.pending ? "cursor-progress" : ""}`}
        aria-busy={loading || popup.pending !== null}
      >
        {/* Goal sprint là của 1 sản phẩm → ẩn khi xem "Tất cả sản phẩm". */}
        {view?.product && !allProducts && (
          <ProductWeekSprintGoals key={`${view.product.id}:${view.weekStart}`} goals={view.sprintGoals} productId={view.product.id} productName={view.product.name} />
        )}
        {view && shownView ? (
          <BoardBody
            view={view}
            shown={shownView}
            rows={rows}
            groups={groups}
            events={events}
            today={today}
            filtered={filtered}
            onOpenBlock={(id) => void popup.open(id)}
            onOpenItem={(id) => void itemPanel.openItem(id)}
            onCreate={popup.canCreate ? (task, day) => void popup.openCreate(task, day) : undefined}
          />
        ) : loading ? (
          <LoadingSkeleton />
        ) : null}
      </div>
      {popup.element}
      {itemPanel.element}
    </div>
  );
}

interface BoardBodyProps {
  view: ProductWeekView;
  /** View sau khi lọc người (= view khi "Tất cả"). */
  shown: ProductWeekView;
  rows: ReturnType<typeof buildPersonRows>;
  groups: ReturnType<typeof buildGanttGroups>;
  events: ReturnType<typeof buildEventLines>;
  today: Ymd;
  filtered: { id: string; name: string } | null;
  onOpenBlock: OpenBlock;
  onOpenItem: OpenItem;
  onCreate?: CreateBlock;
}

function BoardBody({ view, shown, rows, groups, events, today, filtered, onOpenBlock, onOpenItem, onCreate }: BoardBodyProps) {
  if (view.products.length === 0) {
    return (
      <EmptyState icon={<PackageOpen size={22} />} title="Chưa có sản phẩm nào">
        Tạo sản phẩm và gắn việc vào sản phẩm để xem ai đang làm gì theo từng tuần.
      </EmptyState>
    );
  }
  if (!view.product) {
    return (
      <EmptyState icon={<PackageOpen size={22} />} title="Chọn một sản phẩm">
        Chọn sản phẩm ở góc trên để xem công việc, người làm và tiến độ trong tuần.
      </EmptyState>
    );
  }
  if (!hasWeekContent(view)) {
    return (
      <EmptyState icon={<CalendarRange size={22} />} title="Tuần này sản phẩm chưa có việc nào">
        Tuần này sản phẩm chưa có việc nào trong sprint — chỉ việc thuộc sprint của tuần mới hiện ở đây. Thử chuyển sang tuần khác.
      </EmptyState>
    );
  }
  return (
    <>
      <ProductWeekSummaryStrip
        productName={view.product.name}
        summary={shown.summary}
        peopleCount={rows.filter((r) => r.person).length}
        personName={filtered?.name ?? null}
      />
      <ProductWeekGantt
        groups={groups}
        events={events}
        days={view.days}
        today={today}
        productName={view.product.name}
        onOpenBlock={onOpenBlock}
        onOpenItem={onOpenItem}
        onCreate={onCreate}
        filteredName={filtered?.name ?? null}
        showProduct={view.product.id === ALL_PRODUCTS}
      />
    </>
  );
}
