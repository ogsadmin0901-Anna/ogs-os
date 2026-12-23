"use client";

import { useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import type { Ymd } from "@/lib/calendar-time";
import type { FeedbackBoardData } from "@/lib/feedback-board-data";
import type { MemoryTreeNode } from "@/lib/corp-memory/model";
import type { PlanListFilter } from "@/lib/projects/plan-list-filter";
import type { ProjectActivityData, ProjectDetail } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { ProjectEditDialog, type EditFocus } from "./project-edit-dialog";
import { ProjectGoals } from "./project-goals";
import { ProjectHeader } from "./project-header";
import { ProjectBrief } from "./project-brief";
import { ProjectBusinessCard } from "./project-business-card";
import type { PlanView } from "./plan/plan-view";
import { ProjectPlan } from "./plan/project-plan";
import { TaskPanelProvider } from "./tasks/task-panel";
import { CARD } from "./project-ui";
import { isProjectTab, PROJECT_TABS, type ClientProjectTab, type ProjectTab } from "@/lib/projects/project-tabs";
import { OsTabs, type OsTab } from "@/components/os/os-ui";
import { DISCUSSION_PARAM } from "@/lib/discussion/ui-helpers";
import { DiscussionProposals } from "@/components/discussion/discussion-proposals";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Trang 1 dự án: đầu trang (tên, viên trạng thái check-in, ngày, phụ trách, sản phẩm) luôn trên cùng → thanh tab giống trang Goal
// (EXC-1401, ?tab= trên URL, mặc định Tổng quan):
//  - Tổng quan: Thông tin dự án (OGS-35 PRJ-01 — khách, deal nguồn, dịch vụ / kênh, KPI, NMV / ngân sách / kỳ đo, tiến độ theo task,
//    mốc tiếp theo — project-business-card.tsx) → What we're doing → Why we're doing it (EXC-1827) → Mục tiêu (ghi chú + chỉ tiêu, kèm Epic phục vụ từng chỉ tiêu)
//    → Kế hoạch (Timeline của dự án hoặc Danh sách theo epic). Khối Plan + File plan thôi hiện (EXC-1827, PO chốt G1: chỉ ẩn —
//    dữ liệu + chức năng agent giữ nguyên, file project-plan-review / project-plan-file giữ lại); việc PO đề xuất duyệt ở Kế hoạch → Danh sách;
//  - Tiến độ (OGS-66): Quá hạn / Hôm nay / Tuần này (giờ VN), lọc PIC, Bị chặn kèm lý do, Mốc chưa có người phụ trách (project-progress-tab.tsx);
//  - Check-in: check-in tuần 4 bước nối plan tuần sau (EXC-1758, người sửa được dự án) + "Check-in trước đây";
//  - Learnings: như Learnings của Goal;
//  - Discovery: space có bảng Feedback (vd Execution — EXC-1563) → bảng Feedback của space lọc theo dự án (đủ cột + thao tác, Add tự
//    gắn dự án); space khác → các mục Discovery gắn dự án (chỉ đọc — EXC-1401);
//  - Chat: nhóm chat của dự án (tối đa 1 — EXC-1561): Mở chat / Gỡ, chưa có thì Tạo nhóm chat / Gắn nhóm có sẵn (project-chat-tab.tsx).
//  - Bộ nhớ: thư mục của dự án trong Bộ nhớ công ty (check-in, bài học, file plan, ghi chú agent…) — xem + thêm / sửa như
//    trang Bộ nhớ (project-memory-tab.tsx). Không xem được thư mục (bot) → ẩn tab.
//  - File dự án: link Google Sheet của dự án (tên tự đặt) — xem + sửa Sheet nhúng ngay trong trang (EXC-2061, project-files-tab.tsx).
//    Tách hẳn File plan; agent không đọc.
// Dự án khách (OGS-216 — PRJ cấp từ phụ lục / hợp đồng): 4 tab Tổng quan (như trên) · Dịch vụ · Việc (màn Tiến độ) · Phụ lục & file (chỉ
// CEO / Finance) — xem ClientProjectTabsProp; tab chưa có nội dung hiện "Đang xây dựng".

const TabLoading = () => {
  const tr = useTranslations("components.projects.projectDetailView");
  return (
  <div className="space-y-3 p-4" aria-busy="true" aria-label={tr("dangTai")}>
    <div className="h-24 animate-pulse rounded-lg bg-slate-50" />
    <div className="h-16 animate-pulse rounded-lg bg-slate-50" />
  </div>
);
};
const ProjectCheckInTab = dynamic(() => import("./project-check-in-tab").then((m) => m.ProjectCheckInTab), { loading: TabLoading });
const ProjectLearningsTab = dynamic(() => import("./project-learnings-tab").then((m) => m.ProjectLearningsTab), { loading: TabLoading });
const ProjectDiscoveryTab = dynamic(() => import("./project-discovery-tab").then((m) => m.ProjectDiscoveryTab), { loading: TabLoading });
const ProjectChatTab = dynamic(() => import("./project-chat-tab").then((m) => m.ProjectChatTab), { loading: TabLoading });
const FeedbackBoard = dynamic(() => import("@/components/feedback/feedback-board").then((m) => m.FeedbackBoard), { loading: TabLoading });
const ProjectFilesTab = dynamic(() => import("./project-files-tab").then((m) => m.ProjectFilesTab), { loading: TabLoading });
const ProjectProgressTab = dynamic(() => import("./project-progress-tab").then((m) => m.ProjectProgressTab), { loading: TabLoading });
const ProjectMemoryTab = dynamic(() => import("./project-memory-tab").then((m) => m.ProjectMemoryTab), { loading: TabLoading });

const TAB_LABEL = (tr: Translate): Readonly<Record<ProjectTab, string>> => ({
  overview: tr("tongQuan"),
  progress: tr("tienDo"),
  checkins: tr("checkIn"),
  learnings: tr("baiHoc"),
  discovery: tr("khamPha"),
  chat: tr("chat"),
  memory: tr("boNho"),
  files: tr("fileDuAn"),
});

function ProjectTabBar({
  tabs,
  tab,
  counts,
  onSelect,
}: {
  tabs: readonly ProjectTab[];
  tab: ProjectTab;
  counts: Partial<Record<ProjectTab, number>>;
  onSelect: (t: ProjectTab) => void;
}) {
  const tr = useTranslations("components.projects.projectDetailView");
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-3 border-b border-slate-200">
      <div role="tablist" aria-label={tr("noiDungDuAn")} className="flex min-w-0 gap-1 overflow-x-auto overflow-y-hidden px-2">
        {tabs.map((key) => {
          const active = tab === key;
          const count = counts[key];
          return (
            <button
              key={key}
              type="button"
              role="tab"
              id={`project-tab-${key}`}
              data-project-tab={key}
              aria-selected={active}
              aria-controls={`project-panel-${key}`}
              onClick={() => onSelect(key)}
              className={cn(
                "relative shrink-0 px-3 py-2.5 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/60",
                active ? "text-blue-600" : "text-slate-600 hover:text-slate-900",
              )}
            >
              {TAB_LABEL(tr)[key]}
              {count != null && (
                <span
                  className={cn(
                    "ml-1.5 rounded-full px-1.5 py-px text-[11px] font-semibold tabular-nums",
                    active ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600",
                  )}
                >
                  {count}
                </span>
              )}
              {active && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-blue-600" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Dự án khách (OGS-216 — PRJ cấp từ phụ lục / hợp đồng): bộ 4 tab riêng, đổi tab qua link (?tab=) → máy chủ tính tab được thấy + tab đang
 * mở mỗi lượt (src/lib/projects/project-tabs.ts). `placeholder` = khung "Đang xây dựng" máy chủ dựng sẵn cho tab đang mở (nếu có).
 */
export interface ClientProjectTabsProp {
  active: ClientProjectTab;
  tabs: OsTab[];
  placeholder: ReactNode;
}

export function ProjectDetailView({
  detail,
  activity,
  initialTab,
  today,
  view,
  filter,
  timeline,
  memory,
  feedbackBoard,
  clientTabs = null,
}: {
  detail: ProjectDetail;
  activity: ProjectActivityData;
  /** Thư mục dự án trong Bộ nhớ công ty (tab Bộ nhớ); null = không xem được → ẩn tab. */
  memory: MemoryTreeNode | null;
  initialTab?: string;
  today: Ymd;
  view: PlanView;
  filter: PlanListFilter;
  timeline: ReactNode;
  /** Bảng Feedback của space lọc theo dự án (space có bảng Feedback); null = tab Discovery cũ. */
  feedbackBoard: (FeedbackBoardData & { initialSelectedId: string | null }) | null;
  /** Dự án khách (OGS-216) → 4 tab; null = bộ tab cũ (dự án nội bộ). */
  clientTabs?: ClientProjectTabsProp | null;
}) {
  const tr = useTranslations("components.projects.projectDetailView");
  const [editFocus, setEditFocus] = useState<EditFocus | null>(null);
  const tabs: readonly ProjectTab[] = memory ? PROJECT_TABS : PROJECT_TABS.filter((t) => t !== "memory");
  const [tab, setTab] = useState<ProjectTab>(isProjectTab(initialTab) && tabs.includes(initialTab) ? initialTab : "overview");
  // Cây Bộ nhớ mới nhất (tab tải lại sau mỗi lần thêm / xoá) → số trên tab + lần mở tab sau không dùng bản cũ của server.
  const [memoryRoot, setMemoryRoot] = useState(memory);

  // Giữ tab trên URL (?tab=) để F5 / chia sẻ link không mất tab — không gọi lại server (như trang Goal).
  function selectTab(key: ProjectTab) {
    setTab(key);
    const url = new URL(window.location.href);
    if (key === "overview") url.searchParams.delete("tab");
    else url.searchParams.set("tab", key);
    // ?selected= = feedback đang mở trong bảng Feedback · ?discussion= = hộp duyệt phiên trao đổi với Claude — cả hai thuộc tab Discovery.
    if (key !== "discovery") {
      url.searchParams.delete("selected");
      url.searchParams.delete(DISCUSSION_PARAM);
    }
    window.history.replaceState(null, "", url);
  }

  if (clientTabs) {
    const active = clientTabs.active;
    return (
      <TaskPanelProvider>
        <div data-project-detail={detail.id} data-client-project={detail.issuedFrom ?? undefined} data-project-tab={active} className="space-y-5">
          <ProjectHeader detail={detail} onEdit={setEditFocus} />
          <OsTabs ariaLabel={tr("noiDungDuAn")} active={active} tabs={clientTabs.tabs} className="mb-0" />
          <div id={`project-panel-${active}`}>
            {active === "overview" && (
              <div className="space-y-5">
                <ProjectBusinessCard detail={detail} onEdit={setEditFocus} />
                <ProjectBrief detail={detail} onEdit={setEditFocus} />
                <ProjectGoals detail={detail} onEdit={setEditFocus} />
                <ProjectPlan detail={detail} today={today} view={view} filter={filter} timeline={timeline} />
              </div>
            )}
            {/* Việc: dùng lại màn Tiến độ (OGS-66 — việc Quá hạn / Hôm nay / Tuần này theo PIC). */}
            {active === "tasks" && <ProjectProgressTab projectId={detail.id} />}
            {clientTabs.placeholder}
          </div>
        </div>
        {editFocus && <ProjectEditDialog detail={detail} focus={editFocus} onClose={() => setEditFocus(null)} />}
      </TaskPanelProvider>
    );
  }

  return (
    <TaskPanelProvider>
      <div data-project-detail={detail.id} className="space-y-5">
        <ProjectHeader detail={detail} onEdit={setEditFocus} />
        <ProjectTabBar
          tabs={tabs}
          tab={tab}
          counts={{
            // Check-in tuần (EXC-1758, cả tuần này) + check-in kiểu cũ.
            checkins: activity.weekly.history.length + (activity.weekly.current ? 1 : 0) + activity.checkIns.length,
            learnings: activity.notes.length,
            discovery: feedbackBoard ? feedbackBoard.feedbacks.length : activity.discovery.length,
            ...(memoryRoot ? { memory: memoryRoot.totalCount } : {}),
          }}
          onSelect={selectTab}
        />
        <div role="tabpanel" id={`project-panel-${tab}`} aria-labelledby={`project-tab-${tab}`}>
          {tab === "overview" && (
            <div className="space-y-5">
              <ProjectBusinessCard detail={detail} onEdit={setEditFocus} />
              <ProjectBrief detail={detail} onEdit={setEditFocus} />
              <ProjectGoals detail={detail} onEdit={setEditFocus} />
              <ProjectPlan detail={detail} today={today} view={view} filter={filter} timeline={timeline} />
            </div>
          )}
          {tab === "progress" && <ProjectProgressTab projectId={detail.id} />}
          {tab === "chat" && <ProjectChatTab projectId={detail.id} projectName={detail.name} />}
          {tab === "files" && <ProjectFilesTab projectId={detail.id} />}
          {tab === "memory" && memoryRoot && <ProjectMemoryTab projectId={detail.id} initialRoot={memoryRoot} onRootChange={setMemoryRoot} />}
          {tab === "discovery" && <DiscussionProposals spaceId={detail.spaceId} projectId={detail.id} className="mb-4" />}
          {tab === "discovery" && feedbackBoard && <FeedbackBoard {...feedbackBoard} project={{ id: detail.id, name: detail.name }} />}
          {tab !== "overview" && tab !== "progress" && tab !== "chat" && tab !== "memory" && tab !== "files" && !(tab === "discovery" && feedbackBoard) && (
            <section className={CARD}>
              {tab === "checkins" && (
                <ProjectCheckInTab
                  projectId={detail.id}
                  spaceId={detail.spaceId}
                  weekly={activity.weekly}
                  checkIns={activity.checkIns}
                  canCheckIn={activity.canCheckIn}
                />
              )}
              {tab === "learnings" && (
                <ProjectLearningsTab
                  projectId={detail.id}
                  notes={activity.notes}
                  canWrite={activity.canCheckIn}
                  canModerate={activity.canModerateNotes}
                  currentUserId={activity.currentUserId}
                />
              )}
              {tab === "discovery" && (
                <ProjectDiscoveryTab spaceId={detail.spaceId} items={activity.discovery} hasSpaceDiscovery={activity.hasSpaceDiscovery} />
              )}
            </section>
          )}
        </div>
      </div>
      {editFocus && <ProjectEditDialog detail={detail} focus={editFocus} onClose={() => setEditFocus(null)} />}
    </TaskPanelProvider>
  );
}
