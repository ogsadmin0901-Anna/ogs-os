import type { ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { forbidden, unstable_rethrow } from "next/navigation";
import { OsTabs } from "@/components/os/os-ui";
import { ScreenErrorRefresh, ScreenForbidden } from "@/components/screen-state";
import { DataHubLocaleProvider } from "@/components/data-hub/data-hub-locale";
import { AgentDetailPanel, AgentNotFound, AgentRuleBanner } from "@/components/data-hub/agent-control";
import { AgentOverviewPanel } from "@/components/data-hub/agent-cost";
import { FirstImportPanel } from "@/components/data-hub/first-import";
import { ComputedFieldsCard, KpiDetailPanel, KpiListPanel, KpiNotFound } from "@/components/data-hub/kpi-dictionary";
import { RoleMatrixPanel } from "@/components/data-hub/role-matrix";
import { SystemSpacesPanel } from "@/components/data-hub/system-spaces";
import { ActionError, actionErrorMessage } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { requireDataHubView, type DataHubViewer } from "@/lib/data-hub/data-hub-access";
import { loadAgentDetail, loadAgentList, loadAgentOverview, loadPicOptions } from "@/lib/data-hub/agent-control-queries";
import { loadFirstImport } from "@/lib/import/first-import-db";
import { computedFieldsFor, loadKpiDetail, loadKpiList } from "@/lib/data-hub/kpi-queries";
import { dt, parseDataHubLocale } from "@/lib/data-hub/data-hub-i18n";
import { DATA_HUB_TABS, parseDataHubTab, type DataHubTab } from "@/lib/data-hub/data-hub-types";
import { loadSystemSpaces } from "@/lib/spaces/space-config-server";
import { loadV63RoleMatrix } from "@/lib/rbac/v63-role-matrix-server";
import type { AuthSession } from "@/lib/require-auth";
import { DATA_HUB_DENIED } from "@/lib/rbac/project-gate-model";

// 07 · Hệ thống (OGS-183 — trước là Data Hub, OGS-83 · DATA-03/04): 5 tab trên URL — ?tab=agents (Agent Control, &bot=<id> mở 1 bot) ·
// ?tab=kpi (Từ điển KPI & Công thức, &kpi=<id> mở 1 KPI) · ?tab=import (Nhập dữ liệu lần đầu — OGS-206, loại Khách hàng) · ?tab=roles
// (Quyền theo vai trò — bảng chỉ xem 5 vai × 8 cột theo quyền thật trong DB, OGS-186) · ?tab=spaces (Không gian — OGS-238: mọi space →
// cài đặt + thành viên & vai trò). OGS-257 (Anna chốt 24/12 "Khóa chỉ CEO"): mở / xem / sửa mọi tab CHỈ người có vai V6.3 = CEO
// (requireSystemCeo ở data-hub-access.ts — Admin không đi tắt); người khác → màn Không có quyền. Nút sửa trong trang theo quyền datahub.*
// của CEO — action kiểm lại. Công thức nội bộ không gửi xuống khi thiếu datahub.formula.view. Ngôn ngữ: VI | EN của người dùng (OGS-73).

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function DataHubPage({ searchParams }: { searchParams: SearchParams }) {
  const [params, appLocale, tHub] = await Promise.all([searchParams, getLocale(), getTranslations("components.dataHub")]);
  const locale = parseDataHubLocale(appLocale);
  let access: { session: AuthSession; viewer: DataHubViewer };
  try {
    access = await requireDataHubView();
  } catch (err) {
    unstable_rethrow(err);
    // OGS-257: không phải CEO V6.3 (kể cả Admin, quyền riêng datahub.view / modulemap.view, chưa có vai V6.3) gõ thẳng URL → màn Không có
    // quyền tại chỗ (không chuyển về Trang chủ), không nạp dữ liệu nào.
    if (err instanceof ActionError && err.message === DATA_HUB_DENIED) forbidden();
    if (err instanceof ActionError) return <ScreenForbidden title={tHub("title")} message={actionErrorMessage(err, err.message)} />;
    throw err;
  }

  const tab = parseDataHubTab(params.tab);
  // Thứ tự tab đúng Mockup V6.3 (W12): Điều khiển Agent · Từ điển KPI · Nhập dữ liệu lần đầu (OGS-206) · Quyền theo vai trò · Không gian.
  const tabLabel = (key: DataHubTab) =>
    key === "spaces"
      ? tHub("tabSpaces")
      : key === "roles"
        ? tHub("tabRoles")
        : key === "import"
          ? tHub("tabImport")
          : key === "agents"
            ? tHub("tabAgents")
            : dt("tab.kpi", undefined, locale);
  // OGS-257: chỉ CEO vào được trang → CEO thấy đủ 5 tab.
  const tabs = DATA_HUB_TABS.map((key) => ({ key, label: tabLabel(key), href: `/data-hub?tab=${key}` }));

  let body: ReactNode;
  try {
    body =
      tab === "spaces"
        ? <SystemSpacesPanel rows={await loadSystemSpaces()} />
        : tab === "roles"
        ? <RoleMatrixPanel matrix={await loadV63RoleMatrix()} />
        : tab === "import"
          ? <FirstImportPanel view={await loadFirstImport()} canManageCeo={access.viewer.canManageCeo} />
        : tab === "agents"
          ? await renderAgents(access, one(params.bot))
          : await renderKpi(access.viewer, one(params.kpi));
  } catch (err) {
    unstable_rethrow(err);
    console.error("[data-hub] tải tab lỗi", err);
    body = <ScreenErrorRefresh message={dt("page.loadError", undefined, locale)} />;
  }

  return (
    <DataHubLocaleProvider locale={locale}>
      <div className="min-w-0" data-data-hub-page={tab}>
        {/* OGS-231: tiêu đề "Hệ thống" do khung chung in — trang chỉ giữ dòng mô tả. */}
        <p data-page-subtitle className="mb-3 min-w-0 text-[12px] text-slate-500">
          {tHub("subtitle")}
        </p>
        <OsTabs tabs={tabs} active={tab} ariaLabel={tHub("title")} />
        {body}
      </div>
    </DataHubLocaleProvider>
  );
}

async function renderAgents({ session, viewer }: { session: AuthSession; viewer: DataHubViewer }, botId: string | undefined) {
  if (botId) {
    const [detail, people] = await Promise.all([
      isId(botId) ? loadAgentDetail(session, viewer, botId) : Promise.resolve(null),
      viewer.canManageAgents ? loadPicOptions() : Promise.resolve([]),
    ]);
    return (
      <>
        <AgentRuleBanner />
        {detail ? (
          <AgentDetailPanel key={detail.bot.id} detail={detail} people={people} canManage={viewer.canManageAgents} canManageCeo={viewer.canManageCeo} />
        ) : (
          <AgentNotFound />
        )}
      </>
    );
  }
  const rows = await loadAgentList();
  const overview = await loadAgentOverview(session, rows);
  return <AgentOverviewPanel overview={overview} rows={rows} canManage={viewer.canManageAgents} canManageCeo={viewer.canManageCeo} />;
}

async function renderKpi(viewer: DataHubViewer, kpiId: string | undefined) {
  if (kpiId) {
    const detail = isId(kpiId) ? await loadKpiDetail(viewer, kpiId) : null;
    return detail ? <KpiDetailPanel key={detail.id} detail={detail} canManage={viewer.canManageKpi} /> : <KpiNotFound />;
  }
  return (
    <>
      <KpiListPanel rows={await loadKpiList()} canManage={viewer.canManageKpi} />
      <ComputedFieldsCard fields={computedFieldsFor(viewer)} formulaHidden={!viewer.canViewFormula} />
    </>
  );
}
