import dynamic from "next/dynamic";
import { localizeServerError } from "@/i18n/server-errors.server";
import { getProjectMemoryTree } from "@/actions/corp-memory";
import { getEpics } from "@/actions/epics";
import { getProducts } from "@/actions/lookups";
import { getProjectDetail } from "@/actions/projects";
import { getProjectActivity } from "@/actions/project-activity";
import { getReleases } from "@/actions/releases";
import { getSpace, getSpaceMembers, getWorkItemTypes } from "@/actions/spaces";
import { getSprints } from "@/actions/sprints";
import { getWorkItems } from "@/actions/work-items";
import { parsePlanView } from "@/components/projects/plan/plan-view";
import { parsePlanListFilter } from "@/lib/projects/plan-list-filter";
import { planReviewRefs } from "@/lib/projects/plan-review-refs";
import { ProjectDetailView } from "@/components/projects/project-detail-view";
import { ClientProjectView } from "@/components/projects/client/client-project-view";
import { ProjectsNotice } from "@/components/projects/projects-notice";
import { PROJECT_PRIVATE_MESSAGE } from "@/lib/projects/project-visibility";
import { ActionError } from "@/lib/action-error";
import { vnToday } from "@/lib/calendar-time";
import {
  clientProjectTabHref,
  parseClientProjectTab,
  parseProjectTab,
  visibleClientProjectTabs,
  type ClientProjectTab,
} from "@/lib/projects/project-tabs";
import { projectAnnexAccessFor, type ProjectAnnexAccess } from "@/lib/annexes/annex-server";
import { isId } from "@/lib/ids";
import { projectIssuedFrom } from "@/lib/projects/project-tabs";
import {
  loadClientAnnexFiles,
  loadClientOverview,
  loadClientProjectHead,
  loadClientServices,
  loadClientTasks,
} from "@/lib/projects/client-project-server";
import { db } from "@/lib/db";
import { loadFeedbackBoardData } from "@/lib/feedback-board-data";
import { findProjectFeedbackBoardSpace } from "@/lib/feedback-space";
import { requireAuth } from "@/lib/require-auth";
import { withAgentsForSpace } from "@/lib/system-users-server";
import { getTranslations } from "next-intl/server";
import { SpaceUnavailable } from "@/components/spaces/space-unavailable";
import { findMovedProjectHref } from "@/lib/spaces/space-link-server";
import { loadDeletedProjectNotice } from "@/lib/trash/trash-server";
import { DeletedNoticeView } from "@/components/trash/deleted-notice";

// Trang 1 dự án: đầu trang + tab (?tab= — EXC-1401): Tổng quan (What / Why — EXC-1827, Mục tiêu, Kế hoạch — Timeline (mặc định: Timeline
// của space chỉ gồm epic của dự án + việc con) hoặc Danh sách (?view=list)) · Check-in · Learnings · Discovery. Quyền: action (layout
// space đã chặn người ngoài) · Bộ nhớ (thư mục dự án trong Bộ nhớ công ty — nạp sẵn để có số file trên tab).
// Space có bảng Feedback (vd Execution — EXC-1563): tab Discovery = bảng Feedback của space lọc theo dự án (nạp sẵn: đổi tab làm tại
// chỗ, số trên tab; ?selected= mở sẵn 1 feedback như /feedback). Space khác: tab Discovery cũ (EXC-1401).
// Dự án khách (OGS-216 khung + OGS-212 nội dung — PRJ cấp từ phụ lục / hợp đồng): 4 tab Tổng quan · Dịch vụ · Việc · Phụ lục & file (chỉ
// CEO / Finance) — chỉ nạp dữ liệu của tab đang mở; không nạp Check-in / Learnings / Bộ nhớ / bảng Feedback / Timeline (trang không dùng).

const SpaceTimeline = dynamic(() => import("@/components/spaces/space-timeline").then((m) => m.SpaceTimeline), {
  loading: () => <div className="h-96 animate-pulse rounded-xl bg-slate-100" />,
});

type Session = Awaited<ReturnType<typeof requireAuth>>;

/**
 * Thư mục dự án trong Bộ nhớ công ty cho tab Bộ nhớ. Không xem được (bot không dùng bộ nhớ trên giao diện → ActionError) → null (ẩn tab).
 * Lỗi khác: ghi log, ẩn tab — không làm hỏng cả trang dự án.
 */
async function loadProjectMemory(projectId: string) {
  try {
    return await getProjectMemoryTree(projectId);
  } catch (err) {
    if (!(err instanceof ActionError)) console.error("[project-page] không nạp được bộ nhớ dự án", err);
    return null;
  }
}

/** Bảng Feedback của dự án (space có bảng Feedback, hoặc dự án nhận phản hồi của nút góc — OGS-8), null → tab Discovery cũ. */
async function loadProjectFeedbackBoard(spaceId: string, projectId: string, session: Session) {
  const space = await findProjectFeedbackBoardSpace(spaceId, projectId);
  return space ? loadFeedbackBoardData(session, space, projectId) : null;
}

/** Dữ liệu Timeline như tab Timeline của space (src/app/(dashboard)/spaces/[spaceId]/timeline/page.tsx), chưa lọc theo dự án. */
async function loadTimelineData(spaceId: string, session: Session) {
  const [space, epics, workItems, sprints, releases, products, members, workItemTypes] = await Promise.all([
    getSpace(spaceId),
    // Trang dự án = nơi duyệt → gồm cả việc PO đề xuất chưa duyệt (các trang khác ẩn — lib/projects/plan-visibility.ts).
    getEpics({ spaceId, includeProposals: true }),
    getWorkItems({ spaceId, includeProposals: true }),
    getSprints(spaceId),
    getReleases(spaceId),
    getProducts(),
    // Ô người làm có nhóm "Agent" (bot AI, isAgent) dưới người thật.
    // OGS-145: Agent chỉ chọn được ở space OGS.
    getSpaceMembers(spaceId).then((people) => withAgentsForSpace(spaceId, people)),
    getWorkItemTypes(spaceId),
  ]);
  // Người giao được = thành viên space + ADMIN đang xem mà không là thành viên (như tab Timeline).
  let assignable = members;
  if (session.user.role === "ADMIN" && !members.some((m) => m.id === session.user.id)) {
    const me = await db.user.findUnique({ where: { id: session.user.id }, select: { id: true, name: true, role: true, avatarUrl: true } });
    if (me) assignable = [...members, { ...me, isAgent: false }];
  }
  return { spaceKey: space?.key ?? "", epics, workItems, sprints, releases, products, members: assignable, workItemTypes };
}

/**
 * Trang dự án khách (OGS-212): tab được thấy tính ở máy chủ — tab Phụ lục & file (CEO / Finance; OGS-368: + người sửa được Project) không có trên thanh tab, mở thẳng ?tab= →
 * Tổng quan, HTML không có nội dung tab đó. Chỉ nạp dữ liệu của tab đang mở (đổi tab = link ?tab=, máy chủ dựng lại).
 */
async function renderClientProject(input: {
  session: Session;
  spaceId: string;
  rawTab: string | string[] | undefined;
  detail: Awaited<ReturnType<typeof getProjectDetail>>;
  head: NonNullable<Awaited<ReturnType<typeof loadClientProjectHead>>>;
  annexAccess: ProjectAnnexAccess;
  labels: Record<ClientProjectTab, string>;
}) {
  const { session, spaceId, detail, head, labels } = input;
  // OGS-368: tab Phụ lục & file thấy được khi xem được phụ lục (CEO / Finance) HOẶC sửa được Project (chỉ nhóm Hợp đồng & Phụ lục).
  const visible = visibleClientProjectTabs(input.annexAccess.annexGroup);
  const active = parseClientProjectTab(input.rawTab, visible);
  const [overview, services, tasks, annexFiles] = await Promise.all([
    active === "overview" ? loadClientOverview(session, detail.id, head) : null,
    active === "services" ? loadClientServices(session, detail.id, head) : null,
    active === "tasks" ? loadClientTasks(session, detail.id, head) : null,
    active === "annex-files" ? loadClientAnnexFiles(session, detail.id, input.annexAccess) : null,
  ]);
  return (
    <ClientProjectView
      detail={detail}
      head={head}
      active={active}
      tabs={visible.map((key) => ({ key, label: labels[key], href: clientProjectTabHref(spaceId, detail.id, key) }))}
      overview={overview}
      services={services}
      tasks={tasks}
      annexFiles={annexFiles}
    />
  );
}

export default async function SpaceProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ spaceId: string; projectId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getTranslations("app.dashboard.spaces.spaceId.projects.projectId.page");
  const [{ spaceId, projectId }, sp, session] = await Promise.all([params, searchParams, requireAuth()]);
  const view = parsePlanView(sp.view);
  const tab = parseProjectTab(sp.tab);
  const filter = parsePlanListFilter(sp);

  /** Không xem được dự án → câu báo / chuyển space (không phải 404); lỗi khác ném tiếp. */
  const unavailable = async (err: unknown) => {
    // OGS-374: dự án đã xoá mềm — CEO V6.3 thấy dải "Đã xoá" + nút Khôi phục; người khác: trang báo chung như cũ.
    if (err instanceof ActionError) {
      const deleted = await loadDeletedProjectNotice(session, projectId);
      if (deleted) return <DeletedNoticeView notice={deleted} />;
    }
    // Dự án Riêng tư mà người xem không có tên (EXC-1788) → câu báo, không lộ tên / số liệu.
    if (err instanceof ActionError && err.message === PROJECT_PRIVATE_MESSAGE) {
      return <ProjectsNotice title={t("banChuaXemDuocDu")} message={await localizeServerError(PROJECT_PRIVATE_MESSAGE)} />;
    }
    // Không tìm thấy / không thuộc space / không xem được (OGS-149): dự án đã chuyển sang space người xem vào được → chuyển tới
    // trang dự án ở space mới; còn lại → trang báo chung (không phải 404).
    if (err instanceof ActionError) {
      const query = new URLSearchParams(
        Object.entries(sp).flatMap(([k, v]) => (v === undefined ? [] : (Array.isArray(v) ? v : [v]).map((x) => [k, x] as [string, string]))),
      ).toString();
      const movedHref = await findMovedProjectHref(session, spaceId, projectId, query);
      return <SpaceUnavailable spaceId={spaceId} movedHref={movedHref} />;
    }
    throw err;
  };

  // OGS-216 / OGS-212: dự án khách (PRJ cấp từ phụ lục / hợp đồng) → trang 4 tab riêng. Chỉ đọc 3 cột nguồn cấp để chọn trang (không lộ gì);
  // quyền xem dự án vẫn kiểm ở getProjectDetail như dự án thường.
  const source = isId(projectId)
    ? await db.spaceProject.findUnique({ where: { id: projectId }, select: { annexId: true, contractId: true, issuedAnnex: { select: { id: true } } } })
    : null;
  if (source && projectIssuedFrom({ annexId: source.annexId, contractId: source.contractId, issuedAnnexId: source.issuedAnnex?.id ?? null })) {
    let clientDetail: Awaited<ReturnType<typeof getProjectDetail>>;
    try {
      clientDetail = await getProjectDetail({ spaceId, id: projectId });
    } catch (err) {
      return unavailable(err);
    }
    const [head, annexAccess] = await Promise.all([loadClientProjectHead(session, clientDetail.id), projectAnnexAccessFor(session, clientDetail.id)]);
    if (head) {
      const labels = {
        overview: t("clientTab.overview"),
        services: t("clientTab.services"),
        tasks: t("clientTab.tasks"),
        "annex-files": t("clientTab.annexFiles"),
      };
      return renderClientProject({ session, spaceId, rawTab: sp.tab, detail: clientDetail, head, annexAccess, labels });
    }
  }

  let detail: Awaited<ReturnType<typeof getProjectDetail>>;
  let activity: Awaited<ReturnType<typeof getProjectActivity>>;
  let timelineData: Awaited<ReturnType<typeof loadTimelineData>> | null;
  let memory: Awaited<ReturnType<typeof loadProjectMemory>>;
  let feedbackBoard: Awaited<ReturnType<typeof loadProjectFeedbackBoard>>;
  try {
    // Chỉ nạp dữ liệu Timeline khi đang xem Timeline. Nạp cả khi mở thẳng tab khác: đổi tab làm tại chỗ (không tải lại trang).
    [detail, activity, timelineData, memory, feedbackBoard] = await Promise.all([
      getProjectDetail({ spaceId, id: projectId }),
      getProjectActivity({ projectId }),
      view === "timeline" ? loadTimelineData(spaceId, session) : Promise.resolve(null),
      loadProjectMemory(projectId),
      loadProjectFeedbackBoard(spaceId, projectId, session),
    ]);
  } catch (err) {
    return unavailable(err);
  }

  let timeline = null;
  if (timelineData) {
    // Chỉ epic của dự án + việc con của chúng. Epic tạo trên Timeline này → addProjectGroup (tự vào dự án).
    const epicIds = new Set(detail.groups.map((g) => g.id));
    const epics = timelineData.epics.filter((e) => epicIds.has(e.id));
    const workItems = timelineData.workItems.filter((w) => w.parentId !== null && epicIds.has(w.parentId));
    timeline = (
      <SpaceTimeline
        epics={epics}
        workItems={workItems}
        sprints={timelineData.sprints}
        releases={timelineData.releases}
        products={timelineData.products}
        members={timelineData.members}
        spaceKey={timelineData.spaceKey}
        spaceId={spaceId}
        workItemTypes={timelineData.workItemTypes}
        goals={[]}
        canViewGoals={false}
        currentUserId={session.user.id}
        projectId={detail.id}
        canEditProject={detail.canEdit}
        // Duyệt việc PO đề xuất ngay trên dòng (owner 2026-11-18).
        planReview={{ projectId: detail.id, canReview: detail.plan.canReview, items: planReviewRefs(detail.groups) }}
      />
    );
  }

  // "Hôm nay" theo giờ VN tính 1 lần ở server → tô quá hạn giống nhau giữa server và trình duyệt.
  return (
    <ProjectDetailView
      detail={detail}
      activity={activity}
      initialTab={tab}
      today={vnToday()}
      view={view}
      filter={filter}
      timeline={timeline}
      memory={memory}
      feedbackBoard={
        feedbackBoard && {
          ...feedbackBoard,
          initialSelectedId: tab === "discovery" && typeof sp.selected === "string" ? sp.selected : null,
        }
      }
    />
  );
}
