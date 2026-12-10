import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { Radio } from "lucide-react";
import { OsTabs } from "@/components/os/os-ui";
import { ScreenEmpty, ScreenErrorRefresh, ScreenForbidden } from "@/components/screen-state";
import { CommerceLocaleProvider, CommerceLocaleToggle } from "@/components/commerce/commerce-locale";
import { CommerceOpsFilterBar } from "@/components/commerce/commerce-ops-filter-bar";
import { CommerceOpsTab } from "@/components/commerce/commerce-ops-tab";
import { CommerceFilterBar } from "@/components/commerce/commerce-filter-bar";
import { AdsTab } from "@/components/commerce/ads-tab";
import { KolTab } from "@/components/commerce/kol-tab";
import { VideoTab } from "@/components/commerce/video-tab";
import { listCommerceOps } from "@/actions/commerce-ops";
import { listCreatorBookings } from "@/actions/commerce-creator";
import { listVideoBookings } from "@/actions/commerce-video";
import { commerceViewerOf, type CommerceViewer } from "@/lib/commerce/commerce-access";
import { COMMERCE_PAGE_TABS, isBookingTab, isOpsTab, parseCommercePageTab, type BookingTab, type CommercePageTab, type CommerceTab } from "@/lib/commerce/commerce-catalog";
import { bookingClearHref, isBookingFiltered, parseBookingFilter, type BookingFilterValue } from "@/lib/commerce/booking-form";
import { CREATOR_STATUSES } from "@/lib/commerce/creator-booking-model";
import { VIDEO_STATUSES } from "@/lib/commerce/video-booking-model";
import { ct, type CommerceLocale, type CommerceMsgKey } from "@/lib/commerce/commerce-i18n";
import { COMMERCE_LOCALE_COOKIE, parseCommerceLocale } from "@/lib/commerce/commerce-locale";
import { isFiltered, opsFilterQuery, parseOpsFilter, type OpsFilter } from "@/lib/commerce/commerce-ops-model";
import { currentVnMonth, loadAdsFormOptions, loadAdsList, parseCommerceFilter } from "@/lib/commerce/commerce-queries";
import type { CommerceFilter } from "@/lib/commerce/commerce-types";
import { requireAuth } from "@/lib/require-auth";

// 04 · Commerce Operations: 7 tab trên URL (?tab=…)
//  - OGS-80: thư viện quy trình E-commerce / Social Commerce-DTC / Cross-border — lọc Khách · Dự án · PIC (?customer=&project=&pic=&archived=1).
//  - OGS-81: Media Ads (?tab=ads) và Livestream (?tab=live) — lọc Khách · PIC · Kỳ tháng (?month=&customer=&pic=&archived=1).
//  - OGS-82: Affiliate / KOL / UGC (?tab=kol, kanban) và Video Booking (?tab=video) — lọc Khách · Dự án · PIC · Trạng thái
//    (?customer=&project=&pic=&status=&archived=1). Phí creator bỏ ở server khi người xem không có quyền.
// Máy chủ kiểm commerce.view TRƯỚC khi đọc gì; không có quyền → "Không có quyền". Nút Tạo / Sửa chỉ khi có commerce.manage (action kiểm
// lại). Tiến độ việc KHÔNG hiện ở đây — xem ở Dự án & Công việc. Song ngữ tạm: cookie + nút VI | EN (commerce-locale.ts).
// Tab Livestream: chờ Check-in ca live (OGS-64) vào develop mới làm (spec OGS-81 mục 2 — PR2).

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Link 1 tab, giữ bộ lọc chung (khách, PIC, lưu trữ) khi đổi tab; tháng giữ khi khác tháng hiện tại. */
function tabHref(tab: CommercePageTab, ops: OpsFilter, ads: CommerceFilter, defaultMonth: string): string {
  if (isOpsTab(tab) || isBookingTab(tab)) {
    const qs = new URLSearchParams(opsFilterQuery(tab, ops));
    if (ads.month !== defaultMonth) qs.set("month", ads.month);
    return `/commerce?${qs}`;
  }
  const qs = new URLSearchParams({ tab });
  if (ads.month !== defaultMonth) qs.set("month", ads.month);
  if (ads.customerId) qs.set("customer", ads.customerId);
  if (ads.picUserId) qs.set("pic", ads.picUserId);
  if (ads.archived) qs.set("archived", "1");
  return `/commerce?${qs}`;
}

export default async function CommercePage({ searchParams }: { searchParams: SearchParams }) {
  const [params, cookieStore, session] = await Promise.all([searchParams, cookies(), requireAuth()]);
  const locale = parseCommerceLocale(cookieStore.get(COMMERCE_LOCALE_COOKIE)?.value);
  const viewer = await commerceViewerOf(session.user.id);
  if (!viewer.canView) return <ScreenForbidden title={ct("page.forbiddenTitle", undefined, locale)} message={ct("page.forbiddenHint", undefined, locale)} />;

  const tab = parseCommercePageTab(params.tab);
  const opsFilter = parseOpsFilter(params);
  const adsFilter = parseCommerceFilter(params);
  const defaultMonth = currentVnMonth();
  const tabs = COMMERCE_PAGE_TABS.map((x) => ({ key: x.key, label: ct(x.labelKey, undefined, locale), href: tabHref(x.key, opsFilter, adsFilter, defaultMonth) }));

  let body: ReactNode;
  try {
    body = isOpsTab(tab)
      ? await renderOpsTab(tab, viewer, opsFilter)
      : isBookingTab(tab)
        ? await renderBookingTab(tab, viewer, params, locale)
        : await renderOgs81Tab(tab, viewer, adsFilter, defaultMonth, locale);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[commerce] tải tab lỗi", err);
    body = <ScreenErrorRefresh message={ct("page.loadError", undefined, locale)} />;
  }

  return (
    <CommerceLocaleProvider locale={locale}>
      <div className="min-w-0" data-commerce-page={tab}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {isOpsTab(tab) || isBookingTab(tab) ? <p className="text-[12px] text-slate-500">{ct("page.libraryNote", undefined, locale)}</p> : <span />}
          <CommerceLocaleToggle />
        </div>
        <OsTabs tabs={tabs} active={tab} ariaLabel={ct("page.title", undefined, locale)} />
        {body}
      </div>
    </CommerceLocaleProvider>
  );
}

/** 3 tab hồ sơ vận hành (OGS-80). */
async function renderOpsTab(tab: CommerceTab, viewer: CommerceViewer, filter: OpsFilter) {
  const list = await listCommerceOps(tab, filter);
  const clearFiltersHref = `/commerce?${opsFilterQuery(tab, { customerId: "", projectId: "", picUserId: "", archived: filter.archived })}`;
  return (
    <>
      <CommerceOpsFilterBar filter={filter} options={list.options} />
      <CommerceOpsTab
        key={tab}
        tab={tab}
        rows={list.rows}
        canManage={viewer.canManage}
        filtered={isFiltered(filter) && list.totalUnfiltered > 0}
        clearFiltersHref={clearFiltersHref}
      />
    </>
  );
}

/** Affiliate / KOL / UGC + Video Booking (OGS-82). */
async function renderBookingTab(tab: BookingTab, viewer: CommerceViewer, params: Record<string, string | string[] | undefined>, locale: CommerceLocale) {
  const statuses: readonly string[] = tab === "kol" ? CREATOR_STATUSES : VIDEO_STATUSES;
  const filter: BookingFilterValue = parseBookingFilter(params, statuses);
  const statusOptions = statuses.map((s) => ({ value: s, label: ct(`${tab}.status.${s}` as CommerceMsgKey, undefined, locale) }));
  const clear = bookingClearHref(tab, filter);
  if (tab === "kol") {
    const list = await listCreatorBookings(filter);
    return (
      <>
        <CommerceOpsFilterBar filter={filter} options={list.options} status={{ value: filter.status, options: statusOptions }} />
        <KolTab
          cards={list.cards}
          summary={list.summary}
          canManage={viewer.canManage}
          filtered={isBookingFiltered(filter) && list.totalUnfiltered > 0}
          clearFiltersHref={clear}
        />
      </>
    );
  }
  const list = await listVideoBookings(filter);
  return (
    <>
      <CommerceOpsFilterBar filter={filter} options={list.options} status={{ value: filter.status, options: statusOptions }} />
      <VideoTab
        rows={list.rows}
        summary={list.summary}
        canManage={viewer.canManage}
        viewerId={viewer.userId}
        filtered={isBookingFiltered(filter) && list.totalUnfiltered > 0}
        clearFiltersHref={clear}
      />
    </>
  );
}

/** Media Ads + Livestream (OGS-81). */
async function renderOgs81Tab(tab: "ads" | "live", viewer: CommerceViewer, filter: CommerceFilter, defaultMonth: string, locale: CommerceLocale) {
  if (tab === "live") {
    return <ScreenEmpty icon={<Radio size={22} />} title={ct("live.waitingTitle", undefined, locale)} hint={ct("live.waitingHint", undefined, locale)} />;
  }
  const [list, formOptions] = await Promise.all([loadAdsList(filter), viewer.canManage ? loadAdsFormOptions() : Promise.resolve(null)]);
  const clear = new URLSearchParams({ tab: "ads" });
  if (filter.month !== defaultMonth) clear.set("month", filter.month);
  return (
    <>
      <CommerceFilterBar filter={filter} options={list.options} defaultMonth={defaultMonth} />
      <AdsTab
        rows={list.rows}
        canManage={viewer.canManage}
        formOptions={formOptions}
        filtered={!!(filter.customerId || filter.picUserId) && list.totalInMonth > 0}
        clearFiltersHref={`/commerce?${clear}`}
      />
    </>
  );
}
