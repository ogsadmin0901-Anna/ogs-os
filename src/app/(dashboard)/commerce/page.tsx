import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { OsTabs } from "@/components/os/os-ui";
import { ScreenErrorRefresh, ScreenForbidden } from "@/components/screen-state";
import { CommerceLocaleProvider, CommerceLocaleToggle } from "@/components/commerce/commerce-locale";
import { CommerceOpsFilterBar } from "@/components/commerce/commerce-ops-filter-bar";
import { CommerceOpsTab } from "@/components/commerce/commerce-ops-tab";
import { listCommerceOps } from "@/actions/commerce-ops";
import { commerceViewerOf } from "@/lib/commerce/commerce-access";
import { COMMERCE_TABS, parseCommerceTab } from "@/lib/commerce/commerce-catalog";
import { ct } from "@/lib/commerce/commerce-i18n";
import { COMMERCE_LOCALE_COOKIE, parseCommerceLocale } from "@/lib/commerce/commerce-locale";
import { isFiltered, opsFilterQuery, parseOpsFilter } from "@/lib/commerce/commerce-ops-model";
import { requireAuth } from "@/lib/require-auth";

// 04 · Commerce Operations (OGS-80): thư viện quy trình 3 tab E-commerce / Social Commerce-DTC / Cross-border (?tab=…) + lọc Khách ·
// Dự án · PIC (?customer=&project=&pic=&archived=1). Máy chủ kiểm commerce.view TRƯỚC khi đọc gì; không có quyền → "Không có quyền".
// Nút Tạo / Sửa / Lưu trữ chỉ khi có commerce.manage (action kiểm lại). Tiến độ việc KHÔNG hiện ở đây — xem ở Dự án & Công việc.
// Song ngữ tạm: cookie + nút VI | EN (commerce-locale.ts) — chuyển sang bộ chung khi OGS-73 gộp.

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function CommercePage({ searchParams }: { searchParams: SearchParams }) {
  const [params, cookieStore, session] = await Promise.all([searchParams, cookies(), requireAuth()]);
  const locale = parseCommerceLocale(cookieStore.get(COMMERCE_LOCALE_COOKIE)?.value);
  const viewer = await commerceViewerOf(session.user.id);
  if (!viewer.canView) return <ScreenForbidden title={ct("page.forbiddenTitle", undefined, locale)} message={ct("page.forbiddenHint", undefined, locale)} />;

  const tab = parseCommerceTab(params.tab);
  const filter = parseOpsFilter(params);
  const tabs = COMMERCE_TABS.map((x) => ({ key: x.key, label: ct(x.labelKey, undefined, locale), href: `/commerce?${opsFilterQuery(x.key, filter)}` }));
  const clearFiltersHref = `/commerce?${opsFilterQuery(tab, { customerId: "", projectId: "", picUserId: "", archived: filter.archived })}`;

  let body: ReactNode;
  try {
    const list = await listCommerceOps(tab, filter);
    body = (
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
  } catch (err) {
    unstable_rethrow(err);
    console.error("[commerce] tải tab lỗi", err);
    body = <ScreenErrorRefresh message={ct("page.loadError", undefined, locale)} />;
  }

  return (
    <CommerceLocaleProvider locale={locale}>
      <div className="min-w-0" data-commerce-page={tab}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] text-slate-500">{ct("page.libraryNote", undefined, locale)}</p>
          <CommerceLocaleToggle />
        </div>
        <OsTabs tabs={tabs} active={tab} ariaLabel={ct("page.title", undefined, locale)} />
        {body}
      </div>
    </CommerceLocaleProvider>
  );
}
