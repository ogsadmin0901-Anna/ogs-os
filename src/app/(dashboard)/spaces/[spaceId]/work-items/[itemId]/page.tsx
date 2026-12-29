import Link from "next/link";
import { notFound } from "next/navigation";
import { getWorkItem } from "@/actions/work-items";
import { getSpaceMembers, getWorkItemTypes, getSpace } from "@/actions/spaces";
import { withAgentsForSpace } from "@/lib/system-users-server";
import { humansOnly } from "@/lib/people-options";
import { getEpics } from "@/actions/epics";
import { getSprints } from "@/actions/sprints";
import { getReleases } from "@/actions/releases";
import { getPipelineStages, getCustomers } from "@/actions/crm";
import { sortDealStages } from "@/lib/crm/deal-model";
import type { WorkItemDetailPanel } from "@/components/spaces/work-item-detail-panel";
import { WorkItemDetailView } from "@/components/spaces/work-item-detail-view";
import { isCompactWorkItem } from "@/lib/work-item-compact-form-model";
import { requireAuth } from "@/lib/require-auth";
import { myProjectItemIds } from "@/lib/projects/project-item-access";
import { getTranslations } from "next-intl/server";
import { db } from "@/lib/db";
import { isClientsSpace, MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { displayCode } from "@/lib/work-item-task-code";
import { finCreatorPeople, isFinCreatorSpace } from "@/lib/tasks/fin-creator-server";
import { loadDeletedWorkItemNotice } from "@/lib/trash/trash-server";
import { DeletedNoticeView } from "@/components/trash/deleted-notice";
import { FINANCE_TASKS_HREF, spaceFrameOf } from "@/lib/spaces/space-frame-model";
import { routeGateAllows } from "@/lib/rbac/forbidden";

/**
 * OGS-235: nhóm Tài chính mở việc Finance mình tạo ở space HR & FIN mình không là thành viên (layout đã chỉ mở đúng trang này) — không đọc
 * dữ liệu space (thành viên mới đọc được): người làm = thành viên + chính mình, loại việc của space, không Epic / sprint / release / khách.
 */
async function loadFinCreatorPage(spaceId: string, itemId: string, session: Awaited<ReturnType<typeof requireAuth>>) {
  const [item, members, workItemTypes, space] = await Promise.all([
    getWorkItem(itemId),
    finCreatorPeople(session, spaceId).then((people) => people.map((p) => ({ ...p, isAgent: false }))),
    db.workItemType.findMany({ where: { spaceId }, orderBy: { sortOrder: "asc" } }),
    db.space.findUnique({ where: { id: spaceId }, select: { name: true, key: true, type: true } }),
  ]);
  return { item, members, epics: [], workItemTypes, space, sprints: [], releases: [], stages: [], customers: [] };
}

async function loadSpacePage(spaceId: string, itemId: string) {
  // stages / customers cho item loại Deal (sys:stage, sys:customer) — space không phải CRM: danh sách rỗng.
  const [item, members, epics, workItemTypes, space, sprints, releases, stages, customers] = await Promise.all([
    getWorkItem(itemId),
    // OGS-145: Agent chỉ chọn được ở space OGS; Agent đang gán vẫn hiện (withCurrentPerson ở panel).
    getSpaceMembers(spaceId).then((people) => withAgentsForSpace(spaceId, people)),
    // Ô chọn Epic của panel việc mở thẳng: gồm Epic PO đề xuất chưa duyệt (việc có thể đang nằm trong đó).
    getEpics({ spaceId, includeProposals: true }),
    getWorkItemTypes(spaceId),
    getSpace(spaceId),
    getSprints(spaceId),
    getReleases(spaceId),
    getPipelineStages(spaceId).then((s) => sortDealStages(s)).catch(() => []),
    getCustomers(spaceId).catch(() => []),
  ]);
  return { item, members, epics, workItemTypes, space, sprints, releases, stages, customers };
}

export default async function WorkItemDetailPage({ params }: { params: Promise<{ spaceId: string; itemId: string }> }) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.workItems.itemId.page");
  const tNav = await getTranslations("common.nav");
  const { spaceId, itemId } = await params;
  const session = await requireAuth();
  const creatorOnly = await isFinCreatorSpace(session, spaceId);
  const { item, members, epics, workItemTypes, space, sprints, releases, stages, customers } = creatorOnly
    ? await loadFinCreatorPage(spaceId, itemId, session)
    : await loadSpacePage(spaceId, itemId);

  if (!item) {
    // OGS-374: việc đã xoá mềm — CEO V6.3 thấy dải "Đã xoá" + nút Khôi phục; người khác: không tìm thấy như cũ.
    const deleted = await loadDeletedWorkItemNotice(session, itemId);
    return deleted ? <DeletedNoticeView notice={deleted} /> : notFound();
  }
  if (creatorOnly && item.spaceId !== spaceId) return notFound();
  // Việc thuộc dự án người xem là PIC / người tạo / người tham gia → mở ô sửa như việc của mình (server vẫn kiểm — workItemDeniedReason).
  const projectEditor = (await myProjectItemIds(session.user.id, [{ id: item.id, parentId: item.parentId }])).has(item.id);

  const spaceKey = space?.key ?? "";
  // Ô người làm có nhóm "Agent" (bot AI, isAgent) dưới người thật — trừ space CRM (deal: chỉ người thật).
  const memberList = (space?.type === "CRM" ? humansOnly(members) : members).map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl ?? null, isAgent: m.isAgent }));
  const epicList = epics.map((e: { id: string; title: string }) => ({ id: e.id, title: e.title }));
  const sprintList = sprints.map((s: { id: string; name: string }) => ({ id: s.id, name: s.name }));
  const releaseList = releases.map((r: { id: string; name: string }) => ({ id: r.id, name: r.name }));
  const stageList = stages.map((s: { id: string; name: string; color: string }) => ({ id: s.id, name: s.name, color: s.color }));
  const customerList = customers.map((c: { id: string; name: string; company: string | null }) => ({ id: c.id, name: c.name, company: c.company }));
  const specHtml = (item as unknown as { specHtml: string | null }).specHtml ?? null;
  // OGS-262: breadcrumb ghi mã chính TASK-#### (cùng mã với chip đầu panel). OGS-331: chưa đánh số TASK → không ghi mã (không KEY-n).
  const itemKey = displayCode({ taskCode: (item as unknown as { taskCode?: string | null }).taskCode }) || null;
  // OGS-262: space Clients (mã CRM — G2) thuộc mục "Khách hàng" (thanh trên, tiêu đề trang) → breadcrumb ghi tên mục, không ghi tên space
  // "Clients". Space loại CRM khác giữ tên riêng. Link vẫn về trang đầu của space như cũ (không đổi quyền / đích đến).
  // OGS-381: việc của space FIN nằm trong khung Báo cáo & Tài chính → link về tab Công việc của Báo cáo & Tài chính; người không vào được
  // Báo cáo & Tài chính (vd Staff được giao việc FIN) → về Công việc của mình. Không đổi quyền xem việc.
  const finance = spaceFrameOf(space) === "finance";
  const financeBack = finance && !creatorOnly && (await routeGateAllows(session.user.id, FINANCE_TASKS_HREF));
  const crumbLabel = finance
    ? tNav(financeBack ? "label.finance" : "label.my-work")
    : isClientsSpace(space) ? tNav("label.crm") : (space?.name ?? t("space"));
  const crumbHref = creatorOnly || (finance && !financeBack) ? MY_WORK_HREF : finance ? FINANCE_TASKS_HREF : `/spaces/${spaceId}`;
  // OGS-132: Task của staff → form gọn (ẩn cả Interactive Spec); panel tự đổi khi đổi người làm / Admin bấm "Hiện trường nâng cao".
  const initialCompact = isCompactWorkItem(
    { typeName: item.workItemType?.name },
    { type: item.compactContext.spaceType, key: item.compactContext.spaceKey },
    item.assignee ? { isAgent: item.compactContext.assigneeIsAgent } : null,
  );

  return (
    <div className="space-y-4">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[14px] text-slate-600 md:text-[13px]">
        <Link
          href={crumbHref}
          className="inline-flex min-h-11 items-center gap-1.5 font-medium text-slate-600 transition-colors hover:text-blue-600 md:min-h-0"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M19 12H5M12 19l-7-7 7-7" />
          </svg>
          <span>{crumbLabel}</span>
        </Link>
        {itemKey && (
          <>
            <span className="text-slate-300">/</span>
            <span className="font-mono text-[13px] font-semibold text-slate-500 md:text-[11px]">{itemKey}</span>
          </>
        )}
      </div>
      <WorkItemDetailView
        initialCompact={initialCompact}
        panel={{
          item: item as unknown as Parameters<typeof WorkItemDetailPanel>[0]["item"],
          members: memberList,
          epics: epicList,
          workItemTypes,
          sprints: sprintList,
          releases: releaseList,
          stages: stageList,
          customers: customerList,
          spaceId,
          spaceKey,
          projectEditor,
        }}
        spec={{ workItemId: itemId, spaceId, initialHtml: specHtml }}
      />
    </div>
  );
}
