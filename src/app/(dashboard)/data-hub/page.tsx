import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { unstable_rethrow } from "next/navigation";
import { OsTabs } from "@/components/os/os-ui";
import { ScreenErrorRefresh, ScreenForbidden } from "@/components/screen-state";
import { DataHubLocaleProvider, DataHubLocaleToggle } from "@/components/data-hub/data-hub-locale";
import { AgentDetailPanel, AgentListPanel, AgentNotFound, AgentRuleBanner } from "@/components/data-hub/agent-control";
import { ComputedFieldsCard, KpiDetailPanel, KpiListPanel, KpiNotFound } from "@/components/data-hub/kpi-dictionary";
import { ActionError, actionErrorMessage } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import { requireDataHubView, type DataHubViewer } from "@/lib/data-hub/data-hub-access";
import { loadAgentDetail, loadAgentList, loadPicOptions } from "@/lib/data-hub/agent-control-queries";
import { computedFieldsFor, loadKpiDetail, loadKpiList } from "@/lib/data-hub/kpi-queries";
import { DATA_HUB_LOCALE_COOKIE, dt, parseDataHubLocale } from "@/lib/data-hub/data-hub-i18n";
import { DATA_HUB_TABS, parseDataHubTab } from "@/lib/data-hub/data-hub-types";
import type { AuthSession } from "@/lib/require-auth";

// 07 · Data Hub (OGS-83 · DATA-03/04): 2 tab trên URL — ?tab=agents (Agent Control, &bot=<id> mở 1 bot) · ?tab=kpi (Từ điển KPI &
// Công thức, &kpi=<id> mở 1 KPI). Xem: mọi người dùng đăng nhập (như trước); sửa theo quyền datahub.* (CEO / Admin) — action kiểm lại.
// Công thức nội bộ không gửi xuống khi thiếu datahub.formula.view. Song ngữ tạm: cookie + nút VI | EN (data-hub-i18n.ts).

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function DataHubPage({ searchParams }: { searchParams: SearchParams }) {
  const [params, cookieStore] = await Promise.all([searchParams, cookies()]);
  const locale = parseDataHubLocale(cookieStore.get(DATA_HUB_LOCALE_COOKIE)?.value);
  let access: { session: AuthSession; viewer: DataHubViewer };
  try {
    access = await requireDataHubView();
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof ActionError) return <ScreenForbidden title={dt("page.title", undefined, locale)} message={actionErrorMessage(err, err.message)} />;
    throw err;
  }

  const tab = parseDataHubTab(params.tab);
  const tabs = DATA_HUB_TABS.map((key) => ({ key, label: dt(key === "agents" ? "tab.agents" : "tab.kpi", undefined, locale), href: `/data-hub?tab=${key}` }));

  let body: ReactNode;
  try {
    body = tab === "agents" ? await renderAgents(access, one(params.bot)) : await renderKpi(access.viewer, one(params.kpi));
  } catch (err) {
    unstable_rethrow(err);
    console.error("[data-hub] tải tab lỗi", err);
    body = <ScreenErrorRefresh message={dt("page.loadError", undefined, locale)} />;
  }

  return (
    <DataHubLocaleProvider locale={locale}>
      <div className="min-w-0" data-data-hub-page={tab}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[12px] text-slate-500">{dt("page.note", undefined, locale)}</p>
          <DataHubLocaleToggle />
        </div>
        <OsTabs tabs={tabs} active={tab} ariaLabel={dt("page.title", undefined, locale)} />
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
        {detail ? <AgentDetailPanel key={detail.bot.id} detail={detail} people={people} canManage={viewer.canManageAgents} /> : <AgentNotFound />}
      </>
    );
  }
  return (
    <>
      <AgentRuleBanner />
      <AgentListPanel rows={await loadAgentList()} />
    </>
  );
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
