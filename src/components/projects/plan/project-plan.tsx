"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChartGantt, List, ListTree } from "lucide-react";
import type { Ymd } from "@/lib/calendar-time";
import { filterPlanGroups, type PlanListFilter } from "@/lib/projects/plan-list-filter";
import type { ProjectDetail } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { CollapseAllButton, CollapseProvider } from "../collapsible";
import { BLOCK_TITLE, CARD, projectHref } from "../project-ui";
import { LinkEpicsButton } from "../link-epics-dialog";
import { DroppedSection } from "./dropped-section";
import { GroupAdd } from "./group-add";
import { GroupSection } from "./group-section";
import { PlanListFilterBar } from "./plan-list-filter-bar";
import { PlanReviewProvider } from "./plan-review-controls";
import { SubtasksOpenContext } from "./task-row";
import { LIST_VIEW, PLAN_VIEW_PARAM, type PlanView } from "./plan-view";
import { useTranslations } from "next-intl";

// Khối "Kế hoạch" của trang dự án, 2 cách xem (nhớ trên URL ?view=list):
// - Timeline (mặc định): Timeline của space chỉ gồm các epic của dự án + việc con; tạo epic trên đó → epic tự vào dự án.
// - Danh sách: mỗi epic 1 nhóm thu gọn / mở được, dòng việc sửa nhanh, "Thêm epic" cuối danh sách. Lọc (nhớ trên URL): Tất cả · Người tạo ·
//   PO đề xuất · Chờ duyệt + PIC + Người phụ trách. Người duyệt duyệt từng việc PO đề xuất ngay trên dòng; việc / Epic đã bỏ ở mục "Đã bỏ".

/** Trình duyệt nhớ epic đã thu gọn (mọi dự án chung 1 khoá — id epic là duy nhất). */
const PLAN_COLLAPSE_KEY = "project-plan-collapsed";
/** Trình duyệt nhớ "Hiện việc con" (bật / tắt cho mọi dự án). */
const SUBTASKS_OPEN_KEY = "project-plan-subtasks-open";

/** Bật / tắt hiện việc con của mọi US / Task. Đọc localStorage sau khi gắn vào trang (server không có), chỉ ghi khi người dùng bấm. */
function useSubtasksOpen(): [boolean, () => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(window.localStorage.getItem(SUBTASKS_OPEN_KEY) === "1");
    } catch {
      // Chặn đọc (chế độ riêng tư…) → mặc định tắt.
    }
  }, []);
  const toggle = () =>
    setOpen((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SUBTASKS_OPEN_KEY, next ? "1" : "0");
      } catch {
        // Chặn lưu → chỉ nhớ trong lần mở trang này.
      }
      return next;
    });
  return [open, toggle];
}

function SubtasksButton({ open, onToggle, count }: { open: boolean; onToggle: () => void; count: number }) {
  const tr = useTranslations("components.projects.plan.projectPlan");
  if (count === 0) return null;
  return (
    <button
      type="button"
      data-subtasks-all
      aria-pressed={open}
      onClick={onToggle}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60",
        open ? "bg-blue-50 text-blue-700 hover:bg-blue-100" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
      )}
    >
      <ListTree size={14} aria-hidden />
      {open ? tr("anViecCon") : tr("hienViecCon", { count })}
    </button>
  );
}

const viewHref = (detail: ProjectDetail, view: PlanView) =>
  view === "list" ? `${projectHref(detail.spaceId, detail.id)}?${PLAN_VIEW_PARAM}=${LIST_VIEW}` : projectHref(detail.spaceId, detail.id);

function ViewSwitch({ detail, view }: { detail: ProjectDetail; view: PlanView }) {
  const tr = useTranslations("components.projects.plan.projectPlan");
  const options: { value: PlanView; label: string; icon: ReactNode }[] = [
    { value: "timeline", label: tr("timeline"), icon: <ChartGantt size={14} aria-hidden /> },
    { value: "list", label: tr("danhSach"), icon: <List size={14} aria-hidden /> },
  ];
  return (
    <nav aria-label={tr("cachXemKeHoach")} className="inline-flex rounded-lg bg-slate-100 p-0.5">
      {options.map((o) => {
        const on = o.value === view;
        return (
          <Link
            key={o.value}
            href={viewHref(detail, o.value)}
            scroll={false}
            replace
            aria-current={on ? "page" : undefined}
            data-plan-view={o.value}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60",
              on ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
            )}
          >
            {o.icon}
            {o.label}
          </Link>
        );
      })}
    </nav>
  );
}

function PlanSummary({ detail }: { detail: ProjectDetail }) {
  const tr = useTranslations("components.projects.plan.projectPlan");
  const epics = detail.groups.length;
  return (
    <p className="mt-0.5 text-[13px] text-slate-600">
      {epics === 0 ? tr("chuaCoEpicNao") : tr("epic", { epics })}
      {detail.taskTotal > 0 && (
        <span className="tabular-nums">
          {tr("viecXong", { taskDone: detail.taskDone, taskTotal: detail.taskTotal })}
        </span>
      )}
    </p>
  );
}

function EmptyList({ detail }: { detail: ProjectDetail }) {
  const tr = useTranslations("components.projects.plan.projectPlan");
  return (
    <div data-plan-empty className="space-y-3 p-4 sm:p-5">
      <p className="text-[13px] leading-relaxed text-slate-600">
        {detail.canEdit
          ? tr("duAnChuaCoEpic")
          : tr("duAnChuaCoEpic2")}
      </p>
      {detail.canEdit && <GroupAdd detail={detail} primary />}
    </div>
  );
}

function ListView({ detail, today, filter }: { detail: ProjectDetail; today: Ymd; filter: PlanListFilter }) {
  const tr = useTranslations("components.projects.plan.projectPlan");
  const [subtasksOpen, toggleSubtasks] = useSubtasksOpen();
  if (detail.groups.length === 0) {
    return (
      <div className={CARD}>
        <EmptyList detail={detail} />
      </div>
    );
  }
  const { groups, dropped } = filterPlanGroups(detail.groups, filter);
  const last = groups.length - 1;
  const subtaskCount = groups.reduce((sum, g) => sum + g.tasks.reduce((n, t) => n + t.subtasks.length, 0), 0);
  return (
    <PlanReviewProvider projectId={detail.id} enabled={detail.plan.canReview}>
      <CollapseProvider storageKey={PLAN_COLLAPSE_KEY}>
        <SubtasksOpenContext.Provider value={subtasksOpen}>
          <div className={cn(CARD, "space-y-3 p-3 sm:p-4")}>
            <div className="-mb-1 flex flex-wrap items-center justify-between gap-2">
              <PlanListFilterBar detail={detail} filter={filter} />
              <div className="flex flex-wrap justify-end gap-1 empty:hidden">
                <SubtasksButton open={subtasksOpen} onToggle={toggleSubtasks} count={subtaskCount} />
                <CollapseAllButton ids={groups.map((g) => g.id)} />
              </div>
            </div>
            {groups.length === 0 && (
              <p data-plan-filter-empty className="rounded-xl border border-dashed border-slate-300 px-4 py-3 text-[13px] text-slate-600">
                {tr("khongCoEpicHayViec")}
              </p>
            )}
            {groups.map((g, i) => (
              <GroupSection key={g.id} group={g} detail={detail} today={today} isFirst={i === 0} isLast={i === last} />
            ))}
            {detail.canEdit && <GroupAdd detail={detail} />}
            <DroppedSection detail={detail} epics={dropped.epics} tasks={dropped.tasks} today={today} />
          </div>
        </SubtasksOpenContext.Provider>
      </CollapseProvider>
    </PlanReviewProvider>
  );
}

export function ProjectPlan({
  detail,
  today,
  view,
  filter,
  timeline,
}: {
  detail: ProjectDetail;
  today: Ymd;
  view: PlanView;
  /** Lọc danh sách (đọc từ URL ở server — plan-list-filter.ts). */
  filter: PlanListFilter;
  /** Timeline của dự án (server dựng sẵn, chỉ khi view = "timeline"). */
  timeline: ReactNode;
}) {
  const tr = useTranslations("components.projects.plan.projectPlan");
  return (
    <section data-project-plan={view} aria-labelledby="project-plan-title" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 id="project-plan-title" className={BLOCK_TITLE}>
            {tr("keHoach")}
          </h3>
          <PlanSummary detail={detail} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {detail.canEdit && <LinkEpicsButton projectId={detail.id} epics={detail.availableEpics} />}
          <ViewSwitch detail={detail} view={view} />
        </div>
      </div>
      {view === "list" ? (
        <ListView detail={detail} today={today} filter={filter} />
      ) : (
        <>
          {detail.groups.length === 0 && (
            <p data-plan-empty className="rounded-xl border border-dashed border-slate-300 bg-white px-4 py-3 text-[13px] leading-relaxed text-slate-600">
              {detail.canEdit
                ? tr("duAnChuaCoEpic3")
                : tr("duAnChuaCoEpic2")}
            </p>
          )}
          <div data-project-timeline className="min-w-0">
            {timeline}
          </div>
        </>
      )}
    </section>
  );
}
