"use client";

import { Fragment, useState, useMemo, useRef, useCallback, useEffect, useId } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { ChevronDown, CircleCheck, Unlink } from "lucide-react";
import { TasksCell, TargetsCell } from "@/components/projects/project-list";
import { projectHref } from "@/components/projects/project-ui";
import { groupProjectsByProduct } from "@/lib/projects/model";
import type { ProjectSummary } from "@/lib/projects/types";
import { vnToday } from "@/lib/calendar-time";
import { CustomSelect } from "@/components/custom-select";
import { Input } from "@/components/ui/input";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";
import { QuickCreateTypePicker } from "@/components/spaces/quick-create-type-picker";
import { useSpaceCan, useSpaceCanOn } from "@/components/spaces/space-permissions-context";
import { useBulkDelete } from "@/components/spaces/use-bulk-delete";
import { EpicPickerMenu } from "@/components/spaces/epic-picker-menu";
import { TimelineGoalMenuItem, useGoalSelection } from "@/components/spaces/timeline-goal-options";
import { TimelineGoalLinkDialog } from "@/components/spaces/timeline-goal-link-dialog";
import { StudioLegacySwitch, TaskCreateStudio } from "@/components/create-studio/task-create-studio";
import { TimelineGoalPicker } from "@/components/spaces/timeline-goal-picker";
import { TimelineGoalEmptyRow, TimelineGoalFocusPanel } from "@/components/spaces/timeline-goal-focus";
import { TimelineGoalMarkers } from "@/components/spaces/timeline-goal-markers";
import { TimelineGoalRow } from "@/components/spaces/timeline-goal-row";
import { TimelineGridLines, TimelineHeader, TimelineTodayLine, useElementWidth, weekLabelMode } from "@/components/spaces/timeline-grid-header";
import { TimelineSettingsMenu } from "@/components/spaces/timeline-settings-menu";
import { TimelineEpicList } from "@/components/spaces/timeline-epic-list";
import { FilterButton } from "@/components/os/filter-panel";
import { completedCutoff, showsDoneEpic, type DisplayMonths } from "@/lib/timeline-done-epics";
import { pickableSprints } from "@/lib/sprint-options";
import type { PlanReviewRef } from "@/lib/projects/plan-review-refs";
import { PlanItemActions, PlanItemChips, PlanReviewProvider } from "@/components/projects/plan/plan-review-controls";
import {
  NO_GOAL_KEY,
  buildGoalFocusModel,
  focusMinWidth,
  goalHealthMap,
  isUnscheduled,
  itemSchedule,
  matchesGoalSelection,
  overrunDays,
} from "@/lib/timeline-goal-focus";
import { TimelineMonthToolbar } from "@/components/spaces/timeline-month-toolbar";
import { TimelineDayGridLines, TimelineDayHeader, TimelineMonthBand } from "@/components/spaces/timeline-day-grid";
import { MIN_BAR_PX, TimelineLanes, barPosition } from "@/components/spaces/timeline-lanes";
import { useMonthScope, useMonthTitle, useScrollToMonth, useTimelineMonth } from "@/components/spaces/use-timeline-month";
import { dayZoomMinWidth, dayZoomScale, gridDayYmd, isTimelineYear, itemBarDates, scaleCovering, snappedRangeYmd } from "@/lib/timeline-month";
import type { TimelineGoal } from "@/lib/goal-types";
import { calculateEpicProgress } from "@/lib/utils";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { AgentGroupHeader } from "@/components/ui/person-option";
import { agentsLast, isFirstAgent, splitAgents, withAgentFlags, withAgentGroup } from "@/lib/people-options";
import { vnDateOnly } from "@/lib/vn-time";
import {
  type TimelineUnit,
  buildScale,
  diffDays,
  pctOf,
  subdivisionStarts,
  snapToUnit,
  timelineMinWidth,
  weekRangeLabel,
} from "@/lib/timeline-scale";
import { createWorkItem, updateWorkItem, getWorkItem, reorderBacklog } from "@/actions/work-items";
import { updateEpic, createEpic, getEpic } from "@/actions/epics";
import { addProjectGroup } from "@/actions/projects";
import { useUnlinkEpicDialog } from "@/components/projects/use-unlink-epic-dialog";
import { moveToSprint } from "@/actions/sprints";
import { SidePanel } from "@/components/side-panel";
import { lazy } from "react";
import { actionErrorMessage } from "@/lib/action-error";
import { WorkItemDeleteMenuItem, useWorkItemDeleteDialog } from "@/components/spaces/work-item-actions-menu";
import { isSubmitEnter } from "@/lib/submit-enter";
import { EDGE_HANDLE_PX, edgeDragRange, edgeHandleLayout, gridDayAt, passedDragThreshold, ymdToDmy } from "@/lib/timeline-edge-drag-model";
import { managerIdForCreate, NewItemManagerPicker } from "@/components/spaces/work-item-manager-field";
import { defaultManagerByHuman, usesManager } from "@/lib/work-item-manager-model";
import { isClosedStatus } from "@/lib/work-item-status";
import { useTranslations } from "next-intl";
import { AiChip, AssigneeKindSwitch, WorkKindEmpty } from "@/components/work-kind/assignee-kind-switch";
import { DevSpaceStaffWarning, type DevSpaceGuardData } from "@/components/work-kind/dev-space-staff-warning";
import { useWorkKind } from "@/components/work-kind/use-assignee-kind";
import { countByWorkKind, type WorkKindContext } from "@/lib/work-kind/work-kind-model";
import { timelineFiltersFromSearch, timelineFiltersToSearch } from "@/lib/space-work-filter";
const WorkItemDetailPanel = lazy(() => import("@/components/spaces/work-item-detail-panel").then((m) => ({ default: m.WorkItemDetailPanel })));
const EpicDetailPanel = lazy(() => import("@/components/spaces/epic-detail-panel").then((m) => ({ default: m.EpicDetailPanel })));

interface WorkItemType { id: string; name: string; icon: string; color: string }
interface WorkItemData {
  id: string; title: string; status: string; priority: string; taskNumber: number | null; taskCode?: string | null;
  estimate: number | null; deadline: Date | string | null; createdAt: Date;
  parentId: string | null; sprintId: string | null;
  workItemType: WorkItemType | null;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  // Cột scalar (getWorkItems dùng include) → biết việc có phải "của mình" (quyền "Sửa việc của mình").
  reporterId?: string | null;
  assigneeId?: string | null;
  ownerId?: string | null;
  parent: { id: string; title: string } | null;
  product?: { id: string; name: string } | null;
  goal?: { id: string; title: string } | null;
  /** Người phụ trách (cột scalar — getWorkItems dùng include) — bộ lọc "Người phụ trách". */
  managerId?: string | null;
  /** Cờ rủi ro + mô tả (EXC-1786) — icon cạnh tiêu đề (RiskFlagBadge). */
  atRisk?: boolean;
  riskNote?: string | null;
}
interface Epic {
  id: string; title: string; status: string; priority: string;
  startDate: Date | string | null; endDate: Date | string | null;
  product: { id: string; name: string } | null;
  goal?: { id: string; title: string } | null;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  // Cột scalar (getEpics dùng include) → biết epic có phải "của mình".
  reporterId?: string | null;
  assigneeId?: string | null;
  ownerId?: string | null;
  children: { status: string }[];
  /** Người phụ trách của epic (cột scalar) — bộ lọc "Người phụ trách". */
  managerId?: string | null;
  /** Lần cập nhật cuối — Epic đã xong chưa có ngày kết thúc xét dải tháng theo ngày này (lib/timeline-done-epics.ts). */
  updatedAt?: Date | string | null;
}
interface Sprint { id: string; name: string; status: string; startDate: Date | string | null; endDate: Date | string | null }
interface Release { id: string; name: string; status: string; releaseDate: Date | string | null }
interface Product { id: string; name: string }
// isAgent = bot AI → ô người làm / bộ lọc Phụ trách xếp vào nhóm "Agent" dưới người thật (src/lib/people-options.ts).
interface Member { id: string; name: string; avatarUrl?: string | null; isAgent?: boolean }
const NO_ASSIGNEE = "none";

// Thanh để NHẠT/trong như cũ (chỉ chi tiết header mới làm rõ).
const STATUS_COLOR: Record<string, { bg: string; bar: string; text: string }> = {
  TODO: { bg: "bg-slate-200", bar: "bg-slate-400", text: "text-slate-600" },
  IN_PROGRESS: { bg: "bg-blue-100", bar: "bg-blue-500", text: "text-blue-700" },
  DONE: { bg: "bg-green-100", bar: "bg-green-500", text: "text-green-700" },
};
/** Thanh vượt ngày mục tiêu của goal (chế độ xem theo goal). */
const OVERRUN_BAR = "bg-red-50 ring-1 ring-inset ring-red-400";

function toDate(d: Date | string | null): Date | null { if (!d) return null; return typeof d === "string" ? new Date(d) : d; }
function fmtDateShort(d: Date): string { return `${d.getDate()}/${d.getMonth()+1}/${d.getFullYear()}`; }
const isDoneStatus = (s: string) => isClosedStatus(s) || s === "COMPLETED";
/** Kéo trên thanh: mép trái / mép phải / thân thanh. */
type DragEdge = "left" | "right" | "move";
const epicRowDomId = (id: string) => `timeline-epic-${id}`;

const LEFT_W_MIN = 200;
const LEFT_W_MAX = 560;
const LEFT_W_DEFAULT = 320;
/** Bề rộng tay kéo đổi độ rộng cột Work (w-3) — nằm giữa mép cột, đè lên mép trái lưới. */
const COL_RESIZE_HANDLE_PX = 12;
/** Khung lưới hẹp hơn mức này (tablet / điện thoại) → cột "Work" mặc định ≈ 55% khung (≥ LEFT_W_MIN). */
const NARROW_GRID_PX = 900;
/** Cột "Work" hẹp hơn mức này → ẩn mã việc (APP-12) để còn chỗ cho tên. */
const LEFT_W_SHOW_KEY = 280;
const ORPHAN_KEY = "__orphan";
/** Dòng epic được tô sau khi bấm epic trong khối tóm tắt goal (ms). */
const FLASH_MS = 2400;
// Màu avatar theo người (hash tên → cố định) để dễ phân biệt như Jira.
const AVATAR_COLORS = [
  "bg-blue-500", "bg-violet-500", "bg-emerald-500", "bg-amber-500", "bg-rose-500",
  "bg-cyan-500", "bg-indigo-500", "bg-teal-500", "bg-fuchsia-500", "bg-orange-500", "bg-sky-500", "bg-lime-600",
];
function avatarColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
function toggleInSet(set: Set<string>, id: string): Set<string> {
  const next = new Set(set);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}

/** Người làm của việc — phân loại Người / Agent AI (OGS-118). */
const timelineAssigneeId = (w: WorkItemData) => w.assignee?.id ?? w.assigneeId;

export function SpaceTimeline({ epics, workItems, sprints, releases, products, members, spaceKey, spaceId, workItemTypes = [], goals = [], canViewGoals = true, currentUserId = null, projectId = null, projectPicker = null, projectSummaries = [], belowFilters = null, planReview = null, canEditProject = false, workKind = null, createGuard = null, shareFilters = false }: {
  epics: Epic[]; workItems: WorkItemData[]; sprints: Sprint[]; releases: Release[];
  products: Product[]; members: Member[]; spaceKey: string; spaceId?: string;
  workItemTypes?: { id: string; name: string; icon: string; color: string }[];
  /** Goal có ≥1 epic của space gắn tới (getSpaceTimelineGoals). */
  goals?: TimelineGoal[];
  /** Không được xem Goals (OGS-267: chỉ CEO có goals.view) → ẩn mọi phần goal (goals cũng rỗng). */
  canViewGoals?: boolean;
  /** Người đang xem — US tạo dưới epic mặc định giao cho người tạo. */
  currentUserId?: string | null;
  /**
   * Timeline của 1 dự án (tab Dự án — docs/superpowers/specs/2026-11-05-space-projects-design.md): `epics` / `workItems` đã lọc
   * theo dự án; epic tạo mới được gắn vào dự án (addProjectGroup) — vẫn là epic thường, hiện ở Timeline chung của space.
   */
  projectId?: string | null;
  /** Tab Timeline của space: ô chọn Dự án (lọc qua ?project=). null = không hiện. */
  projectPicker?: { projects: { id: string; name: string }[]; selectedId: string | null } | null;
  /** Dự án (kèm epicIds + số liệu) để nhóm epic theo dự án; đã chọn 1 dự án → chỉ dự án đó. Rỗng = không hiện nút. */
  projectSummaries?: ProjectSummary[];
  /** Hiện ngay dưới thanh lọc (khối Mục tiêu của dự án đang chọn). */
  belowFilters?: ReactNode;
  /**
   * Timeline dự án: duyệt việc PO đề xuất ngay trên dòng (owner 2026-11-18) — chip "PO đề xuất" + trạng thái, người duyệt (`canReview`,
   * cùng isPlanReviewer với Danh sách) có Duyệt / Góp ý / Bỏ / Khôi phục (reviewPlanItems). `items`: id Epic / việc → planReviewRefs.
   */
  planReview?: { projectId: string; canReview: boolean; items: Record<string, PlanReviewRef> } | null;
  /** Timeline dự án: người xem sửa được dự án → menu ⋯ của epic có "Bỏ khỏi dự án" (owner 2026-11-27). Server vẫn kiểm. */
  canEditProject?: boolean;
  /** OGS-118: bộ chuyển Người / Agent AI / Tất cả (lọc việc con, epic giữ nguyên làm khung). null = không có. */
  workKind?: WorkKindContext | null;
  /** OGS-118: space phát triển → cảnh báo khi việc con mới giao cho nhân viên. */
  createGuard?: DevSpaceGuardData | null;
  /**
   * OGS-284: trang này là tab "Lộ trình" của space Dự án không phải Scrum — ô tìm / Nhóm việc / PIC / Sản phẩm / Loại việc đọc và ghi
   * tham số lọc chung trên URL (q, epic, assignee, product, type — src/lib/space-work-filter.ts) → chuyển tab giữ lọc. CRM: false.
   */
  shareFilters?: boolean;
}) {
  const tr = useTranslations("components.spaces.spaceTimeline");
  const monthTitle = useMonthTitle();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const setProjectParam = (id: string) => {
    const next = new URLSearchParams(searchParams.toString());
    if (id === "all") next.delete("project"); else next.set("project", id);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname);
  };
  // Theo vai trò (server vẫn kiểm): tạo Epic / sub = "issue.create". Kéo thanh / đặt lịch / sprint / phụ trách / kéo xếp
  // 1 epic hoặc việc = sửa CHÍNH nó: "issue.edit" (mọi việc), hoặc "issue.edit_own" khi là việc của mình (reporter /
  // assignee / owner). Chỉ có quyền "của mình": kéo xếp chỉ việc của mình, việc người khác giữ thứ tự (reorderBacklog).
  const can = useSpaceCan(spaceId);
  const canOn = useSpaceCanOn(spaceId);
  const canCreateItems = can("issue.create");
  const editableIds = useMemo(
    () => new Set([...epics, ...workItems].filter((x) => canOn("issue.edit", x)).map((x) => x.id)),
    [epics, workItems, canOn],
  );
  const canEditId = (id: string) => editableIds.has(id);
  // Xoá nhiều (EXC-1729): nút Xoá trên thanh "Đã chọn N việc" chỉ hiện với người có quyền xoá — server kiểm lại từng việc.
  const canDeleteItems = can("issue.delete") || can("issue.delete_own");
  // "Xoá" trong menu ••• của dòng epic → hộp xác nhận (item con giữ lại, chỉ gỡ khỏi epic).
  const { request: requestDeleteEpic, dialog: deleteEpicDialog } = useWorkItemDeleteDialog(() => router.refresh());
  const { request: requestUnlinkEpic, dialog: unlinkEpicDialog } = useUnlinkEpicDialog(projectId, () => router.refresh());
  // OGS-284: bộ lọc chung trên URL — đọc 1 lần lúc mở trang (shareFilters), ghi lại khi đổi (effect dưới).
  const [sharedInit] = useState(() => (shareFilters ? timelineFiltersFromSearch(searchParams?.toString() ?? "", currentUserId) : null));
  const [search, setSearch] = useState(sharedInit?.search ?? "");
  // Ngăn "Bộ lọc" trên điện thoại (OGS-116).
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterPanelId = useId();
  // Bấm / rê ô trống snap theo TUẦN ở mọi mức thu phóng (Quý: trục tháng chia tuần; Tuần / Tháng: cột ngày).
  const unit: TimelineUnit = "1w";
  const [epicFilter, setEpicFilter] = useState(sharedInit?.epic ?? "all");
  // Lọc theo người: "all" | userId | "none" (chưa giao). Chỉ theo PIC (Phụ trách) — người tạo không tính (owner 2026-10-23).
  const [assigneeFilter, setAssigneeFilter] = useState(sharedInit?.assignee ?? "all");
  const [productFilter, setProductFilter] = useState(sharedInit?.product ?? "all");
  const [workTypeFilter, setWorkTypeFilter] = useState(sharedInit?.workType ?? "all");
  useEffect(() => {
    if (!shareFilters) return;
    // Gom phím ô tìm rồi ghi URL bằng history.replaceState (không gọi lại server) — thanh tab đọc URL này để mang lọc sang tab khác.
    const timer = window.setTimeout(() => {
      const { pathname: path, search: current, hash } = window.location;
      const next = timelineFiltersToSearch(current, { search, epic: epicFilter, assignee: assigneeFilter, product: productFilter, workType: workTypeFilter }, currentUserId);
      if (next !== current) window.history.replaceState(null, "", `${path}${next}${hash}`);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [shareFilters, search, epicFilter, assigneeFilter, productFilter, workTypeFilter, currentUserId]);
  // Tùy chọn hiển thị kiểu Jira: ẩn epic đã hoàn thành + giới hạn dải tháng cho epic đã xong.
  const [showCompleted, setShowCompleted] = useState(false);
  // Nhóm epic theo dự án: mặc định TẮT, nhớ theo space trên máy (đọc trong effect để khỏi lệch hydration).
  const groupKey = `timeline-group-by-project:${spaceId ?? ""}`;
  const [groupByProject, setGroupByProject] = useState(false);
  const [collapsedProjects, setCollapsedProjects] = useState<Set<string>>(new Set());
  useEffect(() => {
    try { setGroupByProject(localStorage.getItem(groupKey) === "1"); } catch { /* localStorage bị chặn */ }
  }, [groupKey]);
  const toggleGroupByProject = () => {
    setGroupByProject((v) => {
      try { localStorage.setItem(groupKey, v ? "0" : "1"); } catch { /* bỏ qua */ }
      return !v;
    });
  };
  // Timeline của 1 dự án (projectId): không có nút "Nhóm theo dự án".
  const canGroup = projectSummaries.length > 0 && !projectId;
  const groupOn = canGroup && groupByProject;
  const [displayMonths, setDisplayMonths] = useState<DisplayMonths>("12");
  // Cột "Work" (title) — freeze (sticky trái) + kéo resize được.
  const [leftW, setLeftW] = useState(LEFT_W_DEFAULT);
  const leftWTouchedRef = useRef(false); // người dùng đã kéo đổi độ rộng → không tự chỉnh nữa
  const resizeRef = useRef<{ startX: number; startW: number } | null>(null);
  const onLeftResizeDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    leftWTouchedRef.current = true;
    resizeRef.current = { startX: e.clientX, startW: leftW };
    const onMove = (ev: MouseEvent) => {
      const r = resizeRef.current;
      if (!r) return;
      setLeftW(Math.max(LEFT_W_MIN, Math.min(LEFT_W_MAX, r.startW + (ev.clientX - r.startX))));
    };
    const onUp = () => {
      resizeRef.current = null;
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.userSelect = "";
    };
    document.body.style.userSelect = "none";
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  }, [leftW]);
  const [expandedEpics, setExpandedEpics] = useState<Set<string>>(new Set());
  // Xem theo goal: epic MỞ SẴN → chỉ nhớ epic người dùng đã thu gọn.
  const [collapsedInFocus, setCollapsedInFocus] = useState<Set<string>>(new Set());
  const [flashEpicId, setFlashEpicId] = useState<string | null>(null);
  const flashTimerRef = useRef<number | undefined>(undefined);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sprintMenuId, setSprintMenuId] = useState<string | null>(null);
  const [assigneeMenuId, setAssigneeMenuId] = useState<string | null>(null);
  const [picSearch, setPicSearch] = useState("");
  const timelineAreaRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const viewportW = useElementWidth(scrollRef);
  // Màn hẹp: cột "Work" 320px chiếm gần hết lưới → thu về 1/2 khung (1 lần, trước khi người dùng tự kéo).
  useEffect(() => {
    if (viewportW === null || leftWTouchedRef.current) return;
    setLeftW(viewportW < NARROW_GRID_PX ? Math.max(LEFT_W_MIN, Math.min(LEFT_W_DEFAULT, Math.round(viewportW * 0.55))) : LEFT_W_DEFAULT);
  }, [viewportW]);
  // Ô tuần đang hover (để tô đậm ô + cột dóng hàng + tooltip W/ngày). id = epic/item đang rê.
  const [hoverWeek, setHoverWeek] = useState<{ id: string; start: Date; end: Date } | null>(null);
  const suppressClickRef = useRef(false); // chặn click "ăn theo" ngay sau khi thả drag

  // Side panel
  const [panelItem, setPanelItem] = useState<Awaited<ReturnType<typeof getWorkItem>> | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelLoading, setPanelLoading] = useState(false);

  const [creatingEpic, setCreatingEpic] = useState(false);
  const [newEpicTitle, setNewEpicTitle] = useState("");
  // Tạo story (US) con dưới 1 epic ngay trên timeline. id = epic đang thêm story.
  const [creatingChildEpicId, setCreatingChildEpicId] = useState<string | null>(null);
  // OGS-369: "+ Tạo việc con" của 1 Epic mở form Tạo việc chung (việc vào dưới Epic đó); cờ createStudio.task tắt → dòng nhập cũ.
  const [studioEpicId, setStudioEpicId] = useState<string | null>(null);
  const [newChildTitle, setNewChildTitle] = useState("");
  // Người phụ trách của việc con mới: undefined = chưa đụng → server tự điền (PIC là người → PIC, không thì người tạo).
  const [newChildManager, setNewChildManager] = useState<string | undefined>(undefined);
  const [newChildTypeId, setNewChildTypeId] = useState<string>("");
  const [epicMenuId, setEpicMenuId] = useState<string | null>(null);
  const [panelEpic, setPanelEpic] = useState<Awaited<ReturnType<typeof getEpic>> | null>(null);
  const [epicPickerOpen, setEpicPickerOpen] = useState(false);
  const [goalLinkEpic, setGoalLinkEpic] = useState<Epic | null>(null); // popup "Gắn goal…"
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null);
  const [draggingEpicId, setDraggingEpicId] = useState<string | null>(null);
  const [dragOverEpicId, setDragOverEpicId] = useState<string | null>(null);
  const [reorderTarget, setReorderTarget] = useState<{ id: string; pos: "above" | "below"; kind: "item" | "epic" } | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());

  // ===== Goal: 1 goal chọn trên URL (?goal=) → chế độ "xem theo goal" =====
  const { selected: selectedGoal, goalsById, setSelected: setSelectedGoal } = useGoalSelection(goals, canViewGoals);
  // Tháng đang xem (?month=) + thu phóng (?scale=) — thanh điều hướng tháng đầu khung lưới.
  const nav = useTimelineMonth(selectedGoal ? goalsById.get(selectedGoal) : null);
  const focusOn = selectedGoal !== null;
  const today = useMemo(() => vnDateOnly(), []);
  const sprintById = useMemo(() => new Map(sprints.map((s) => [s.id, s])), [sprints]);
  const hasGoals = canViewGoals && goals.length > 0;
  // Số epic theo goal (+ chưa gắn) cho bộ chọn goal.
  const epicCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of epics) { const k = e.goal?.id ?? NO_GOAL_KEY; m.set(k, (m.get(k) ?? 0) + 1); }
    return m;
  }, [epics]);
  const unlinkedEpics = useMemo(() => epics.filter((e) => !e.goal).map((e) => ({ id: e.id, title: e.title })), [epics]);
  // Bộ chọn: goal có epic trong space + goal đang chọn đã mất hết epic (nhãn vẫn đúng tên, vẫn bỏ chọn được).
  const pickerGoals = useMemo(() => {
    const extra = selectedGoal ? goalsById.get(selectedGoal) : undefined;
    return extra && !goals.some((g) => g.id === extra.id) ? [...goals, extra] : goals;
  }, [goals, selectedGoal, goalsById]);

  // Ô tick = bật / tắt từng việc (chọn nhiều để kéo thả hoặc xoá — EXC-1729); trước đây bấm thường chỉ giữ 1 việc.
  function toggleSelect(id: string) {
    setSelectedItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }
  const { request: requestBulkDelete, busy: bulkDeleting, dialog: bulkDeleteDialog } = useBulkDelete(() => {
    setSelectedItemIds(new Set());
    router.refresh();
  });

  async function handleReparent(primaryId: string, newParentId: string | null) {
    // Chỉ việc người xem sửa được (nhóm đang chọn có thể lẫn việc của người khác).
    const ids = (selectedItemIds.has(primaryId) && selectedItemIds.size > 1 ? Array.from(selectedItemIds) : [primaryId]).filter(canEditId);
    setDraggingItemId(null); setDragOverEpicId(null); setReorderTarget(null);
    if (ids.length === 0) return;
    try {
      await Promise.all(ids.map((id) => updateWorkItem(id, { parentId: newParentId })));
      toast.success(tr("viec", { value: newParentId ? tr("daChuyen") : tr("daGoKhoiEpic"), length: ids.length }));
      setSelectedItemIds(new Set());
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, tr("coLoiXayRaVui"))); }
  }

  async function handleItemReorder(targetId: string, pos: "above" | "below") {
    if (!draggingItemId) return;

    // Build candidate id list — chỉ việc người xem sửa được (server từ chối dời việc của người khác).
    let ids = (selectedItemIds.has(draggingItemId) && selectedItemIds.size > 1
      ? Array.from(selectedItemIds)
      : [draggingItemId]).filter(canEditId);

    setDraggingItemId(null); setDragOverEpicId(null); setReorderTarget(null);

    const target = workItems.find((s) => s.id === targetId);
    if (!target) return;

    // Validate: if multi-select contains items from mixed parents AND target parent differs,
    // warn and only move items whose parent matches the primary dragged item's parent.
    const primary = workItems.find((s) => s.id === draggingItemId!);
    if (!primary) return;
    const parentsInSelection = new Set(ids.map((id) => workItems.find((s) => s.id === id)?.parentId ?? null));
    const mixed = parentsInSelection.size > 1;
    if (mixed && primary.parentId !== target.parentId) {
      // Restrict to items whose parent matches the primary — prevents silent mis-parent
      ids = ids.filter((id) => (workItems.find((s) => s.id === id)?.parentId ?? null) === primary.parentId);
      toast.info(tr("chiChuyenCacViecCung"));
    }
    if (ids.length === 0) return;

    try {
      // Reparent if needed — all selected items now share the primary's original parent
      if (primary.parentId !== target.parentId) {
        await Promise.all(ids.map((id) => updateWorkItem(id, { parentId: target.parentId })));
      }
      // Build new order within target's sibling group
      const siblings = workItems.filter((s) => s.parentId === target.parentId && !ids.includes(s.id));
      const targetIdx = siblings.findIndex((s) => s.id === targetId);
      if (targetIdx === -1) return;
      const insertAt = pos === "above" ? targetIdx : targetIdx + 1;
      const ordered = [
        ...siblings.slice(0, insertAt),
        ...ids.map((id) => workItems.find((s) => s.id === id)!).filter(Boolean),
        ...siblings.slice(insertAt),
      ].map((s) => s.id);
      await reorderBacklog(ordered);
      toast.success(tr("daSapLaiViec", { length: ids.length }));
      setSelectedItemIds(new Set());
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, tr("coLoiXayRaVui"))); }
  }

  async function handleEpicReorder(targetId: string, pos: "above" | "below") {
    if (!draggingEpicId || draggingEpicId === targetId) { setDraggingEpicId(null); setReorderTarget(null); return; }
    const draggedId = draggingEpicId;
    setDraggingEpicId(null); setReorderTarget(null);
    try {
      // Use full epics list (not filtered) — otherwise hidden epics get reindexed incorrectly
      const others = epics.filter((e) => e.id !== draggedId).map((e) => e.id);
      const targetIdx = others.indexOf(targetId);
      if (targetIdx === -1) { toast.error(tr("khongTimThayEpicDich")); return; }
      const insertAt = pos === "above" ? targetIdx : targetIdx + 1;
      const ordered = [...others.slice(0, insertAt), draggedId, ...others.slice(insertAt)];
      await reorderBacklog(ordered);
      toast.success(tr("daSapLaiThuTu"));
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, tr("coLoiXayRaVui"))); }
  }

  // Epic / việc vừa tạo ở đây luôn hiện dù chưa có ngày khi bật "Chỉ việc trong tháng".
  const [createdIds, setCreatedIds] = useState<ReadonlySet<string>>(() => new Set());
  const keepVisible = (id: string) => setCreatedIds((prev) => new Set(prev).add(id));

  // Đang lọc 1 người theo Phụ trách → item mới giao cho người đó (để không bị bộ lọc ẩn).
  const filterAssignee = assigneeFilter !== "all" && assigneeFilter !== NO_ASSIGNEE ? assigneeFilter : undefined;

  // Đang gửi lệnh tạo → bỏ qua Enter / bấm nút lần nữa (tránh tạo trùng khi mạng chậm).
  const createInFlight = useRef(false);

  async function handleCreateEpic() {
    if (!newEpicTitle.trim() || !spaceId || createInFlight.current) return;
    createInFlight.current = true;
    // Đang xem 1 goal → epic mới gắn luôn goal đó (để vẫn hiện trong kế hoạch đang xem).
    const goalId = focus?.goal?.id;
    try {
      // Đang lọc Sản phẩm → epic mới gắn luôn sản phẩm đó (không thì bị bộ lọc ẩn ngay sau khi tạo).
      const productId = productFilter !== "all" ? productFilter : undefined;
      const epic = projectId
        ? await addProjectGroup({ projectId, title: newEpicTitle.trim(), productId, assigneeId: filterAssignee })
        : await createEpic({ title: newEpicTitle.trim(), spaceId, goalId, productId, assigneeId: filterAssignee });
      keepVisible(epic.id);
      toast.success(tr("daTaoEpic")); setNewEpicTitle(""); setCreatingEpic(false); router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, tr("khongTaoDuocEpic"))); }
    finally { createInFlight.current = false; }
  }

  // Mở epic + bật ô nhập việc con (dùng cho nút "+" trên dòng epic, menu "...", và dòng cuối).
  // Mặc định loại = "Story" (hoặc loại con đầu tiên không phải Epic).
  function startCreateChild(epicId: string) {
    setStudioEpicId(epicId);
  }

  /** Dòng nhập việc con cũ ngay dưới Epic (cờ form chung tắt). */
  function startInlineChild(epicId: string) {
    setExpandedEpics((prev) => new Set(prev).add(epicId));
    setCollapsedInFocus((prev) => { if (!prev.has(epicId)) return prev; const n = new Set(prev); n.delete(epicId); return n; });
    setCreatingChildEpicId(epicId);
    setNewChildTitle("");
    // Đang lọc Loại CV → mặc định đúng loại đó (để item mới không bị bộ lọc ẩn).
    const def =
      (workTypeFilter !== "all" ? workItemTypes.find((t) => t.id === workTypeFilter) : undefined) ??
      workItemTypes.find((t) => t.name.toLowerCase() === "story") ??
      workItemTypes.find((t) => t.name.toLowerCase() !== "epic");
    setNewChildTypeId(def?.id ?? "");
  }

  /** Người được giao việc con mới: đang lọc 1 người → người đó; không thì người tạo (nếu là thành viên space). */
  function newChildAssigneeId(): string | undefined {
    if (filterAssignee) return filterAssignee;
    return currentUserId && members.some((m) => m.id === currentUserId) ? currentUserId : undefined;
  }
  /** Người phụ trách mặc định hiện trong form tạo việc con (cùng luật server — defaultManagerByHuman). */
  function newChildDefaultManager(): string | null {
    if (!currentUserId) return null;
    const assignee = members.find((m) => m.id === newChildAssigneeId());
    return defaultManagerByHuman(currentUserId, assignee ? { id: assignee.id, isBot: Boolean(assignee.isAgent) } : null);
  }

  // Tạo việc con (Story/Task/Bug…) trực tiếp dưới 1 epic, giống Jira. Loại lấy từ type picker
  // (newChildTypeId). Không set ngày/sprint → item mới hiện ghost "Bấm để đặt lịch" để
  // kéo/đặt lịch sau. parentId = epic → vào itemsByParent.get(epicId).
  async function handleCreateChild(epicId: string) {
    if (!newChildTitle.trim() || createInFlight.current) return;
    if (!spaceId) { toast.error(tr("thieuSpaceIdKhongTaoDuoc")); return; }
    const typeId =
      newChildTypeId ||
      workItemTypes.find((t) => t.name.toLowerCase() === "story")?.id ||
      workItemTypes.find((t) => t.name.toLowerCase() !== "epic")?.id;
    createInFlight.current = true;
    try {
      // Phụ trách: đang lọc 1 người → người đó; không thì mặc định người tạo (chỉ khi là thành viên space — server
      // chỉ nhận người được giao là thành viên). Sản phẩm: bộ lọc Sản phẩm, không thì theo epic cha.
      const assigneeId = newChildAssigneeId();
      const productId = productFilter !== "all" ? productFilter : epics.find((e) => e.id === epicId)?.product?.id ?? undefined;
      const managerId = managerIdForCreate(newChildManager);
      const item = await createWorkItem({
        title: newChildTitle.trim(), spaceId, parentId: epicId, typeId, assigneeId, productId,
        ...(managerId !== undefined && { managerId }),
      });
      keepVisible(item.id);
      toast.success(tr("daTaoSub"));
      setNewChildTitle("");
      setNewChildManager(undefined);
      setCreatingChildEpicId(null);
      setExpandedEpics((prev) => new Set(prev).add(epicId)); // giữ epic mở để thấy item mới
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, tr("coLoiXayRaVui"))); }
    finally { createInFlight.current = false; }
  }

  async function openEpicPanel(epicId: string) {
    setPanelLoading(true); setPanelOpen(true); setPanelItem(null); setPanelEpic(null); setEpicPickerOpen(false);
    try { setPanelEpic(await getEpic(epicId)); }
    catch { setPanelOpen(false); }
    finally { setPanelLoading(false); }
  }

  async function openItemPanel(workItemId: string) {
    setPanelLoading(true); setPanelOpen(true); setPanelItem(null); setPanelEpic(null); setEpicPickerOpen(false);
    try { setPanelItem(await getWorkItem(workItemId)); }
    catch { setPanelOpen(false); }
    finally { setPanelLoading(false); }
  }

  // Goal chỉ gắn ở Epic → việc con lọc theo goal của EPIC CHA.
  const epicGoalById = useMemo(() => new Map(epics.map((e) => [e.id, e.goal?.id ?? null])), [epics]);
  // Sản phẩm "thực" của việc con = sản phẩm riêng, không có thì theo epic cha (Task/Bug thường để trống, dùng của epic).
  const epicProductById = useMemo(() => new Map(epics.map((e) => [e.id, e.product?.id ?? null])), [epics]);

  // Khớp bộ lọc người cho 1 epic / việc.
  const matchesPerson = useCallback((x: { assignee: { id: string } | null }) => {
    if (assigneeFilter === "all") return true;
    if (assigneeFilter === NO_ASSIGNEE) return !x.assignee;
    return x.assignee?.id === assigneeFilter;
  }, [assigneeFilter]);
  // Việc vừa tạo ở đây giữ lại dù chưa khớp bộ lọc người — TRỪ KHI đã giao cho người khác (tạo xong đổi PIC → theo bộ
  // lọc như mọi việc: chỉ PIC thấy, người tạo không còn thấy).
  const keptAfterCreate = useCallback((x: { id: string; assignee: { id: string } | null }) =>
    createdIds.has(x.id) && (!x.assignee || x.assignee.id === assigneeFilter), [createdIds, assigneeFilter]);

  // Người cho bộ lọc: ai đang phụ trách (PIC) epic / việc trong space; người xem lên đầu.
  const people = useMemo(() => {
    // Thành viên không có việc nào thì không hiện.
    const m = new Map<string, Member>();
    for (const x of [...epics, ...workItems]) {
      if (!x.assignee) continue;
      const prev = m.get(x.assignee.id);
      if (!prev || (!prev.avatarUrl && x.assignee.avatarUrl)) m.set(x.assignee.id, { id: x.assignee.id, name: x.assignee.name, avatarUrl: x.assignee.avatarUrl ?? prev?.avatarUrl ?? null });
    }
    const list = [...m.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"));
    const me = list.find((p) => p.id === currentUserId);
    // Bot AI đang phụ trách việc → tách nhóm "Agent" (cờ lấy từ danh sách thành viên).
    return splitAgents(withAgentFlags(me ? [me, ...list.filter((p) => p !== me)] : list, members));
  }, [epics, workItems, currentUserId, members]);
  // 1 lựa chọn của bộ lọc PIC / Người phụ trách (người xem có hậu tố "(tôi)").
  const assigneeFilterOption = (m: Member) => ({
    value: m.id,
    label: m.id === currentUserId ? tr("toi", { name: m.name }) : m.name,
    leading: <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className={`flex h-5 w-5 items-center justify-center rounded-full text-[8px] font-bold text-white ${avatarColor(m.name)}`} />,
  });

  const baseEpics = useMemo(() => {
    const cutoff = completedCutoff(displayMonths);
    return epics.filter((e) => {
      if (search && !e.title.toLowerCase().includes(search.toLowerCase())) return false;
      if (epicFilter !== "all" && e.id !== epicFilter) return false;
      if (productFilter !== "all" && e.product?.id !== productFilter) return false;
      if (!matchesGoalSelection(e.goal?.id, selectedGoal)) return false;
      // Lọc người: epic khớp, hoặc có việc con khớp (epic vừa tạo ở đây giữ tới khi giao cho người khác).
      if (assigneeFilter !== "all" && !keptAfterCreate(e) && !matchesPerson(e) && !workItems.some((w) => w.parentId === e.id && matchesPerson(w))) return false;
      // Xem theo goal: epic đã xong là một phần kế hoạch → luôn hiện (làm mờ).
      if (focusOn) return true;
      // Jira: epic đã hoàn thành chỉ hiện khi bật "Hiện đã hoàn thành" + ngày kết thúc (chưa có → lần cập nhật cuối) trong dải.
      // Epic chưa có ngày nào vẫn hiện (trước đây bị ẩn ở mọi dải trừ "Tất cả" — lib/timeline-done-epics.ts).
      if (isDoneStatus(e.status)) return showsDoneEpic(e, { showCompleted, cutoff });
      return true;
    });
  }, [epics, search, epicFilter, productFilter, selectedGoal, focusOn, showCompleted, displayMonths, assigneeFilter, matchesPerson, workItems, keptAfterCreate]);

  // OGS-118: bộ chuyển — lọc việc con theo người làm (sau bộ lọc thường); số trên nút = số việc qua bộ lọc thường.
  const wk = useWorkKind(workKind, "timeline", spaceId, workItems, timelineAssigneeId);
  const { kind: assigneeKind, kindOf: kindOfItem } = wk;
  const baseItemsAllKinds = useMemo(() => workItems.filter((s) => {
    if (!keptAfterCreate(s) && !matchesPerson(s)) return false;
    if (search && !s.title.toLowerCase().includes(search.toLowerCase())) return false;
    // Việc con của epic: mọi loại (Story / Task / Bug…) trừ Epic.
    if (s.workItemType?.name === "Epic") return false;
    if (productFilter !== "all" && (s.product?.id ?? (s.parentId ? epicProductById.get(s.parentId) : null)) !== productFilter) return false;
    if (workTypeFilter !== "all" && s.workItemType?.id !== workTypeFilter) return false;
    if (!matchesGoalSelection(s.parentId ? epicGoalById.get(s.parentId) : null, selectedGoal)) return false;
    return true;
  }), [workItems, search, matchesPerson, keptAfterCreate, productFilter, workTypeFilter, selectedGoal, epicGoalById, epicProductById]);
  const kindCounts = useMemo(() => countByWorkKind(baseItemsAllKinds, kindOfItem), [baseItemsAllKinds, kindOfItem]);
  const baseItems = useMemo(
    () => (assigneeKind === "all" ? baseItemsAllKinds : baseItemsAllKinds.filter((s) => keptAfterCreate(s) || kindOfItem(s) === assigneeKind)),
    [baseItemsAllKinds, assigneeKind, kindOfItem, keptAfterCreate],
  );
  // "Chỉ việc trong tháng" lọc tiếp trên kết quả các bộ lọc trên (kèm tháng có kế hoạch cho bộ chọn tháng).
  const { epics: filteredEpics, items: filteredItems, busyMonths } = useMonthScope({ epics: baseEpics, items: baseItems, sprintById, plan: focusOn, nav, keepIds: createdIds });
  // Số bộ lọc trong trang đang bật (nút "Bộ lọc (n)" trên điện thoại). Dự án / goal là ngữ cảnh trên URL — không tính, "Xoá lọc" không đụng.
  const filterCount = [search.trim() !== "", epicFilter !== "all", assigneeFilter !== "all", productFilter !== "all", workTypeFilter !== "all"].filter(Boolean).length;
  const clearFilters = () => {
    setSearch("");
    setEpicFilter("all");
    setAssigneeFilter("all");
    setProductFilter("all");
    setWorkTypeFilter("all");
  };

  // Mô hình "xem theo goal": epic của goal, thang vừa khít goal, phân tích kế hoạch, ngày mục tiêu.
  const focus = useMemo(() => (selectedGoal
    ? buildGoalFocusModel({ selected: selectedGoal, goalsById, epics, visibleEpics: filteredEpics, items: workItems, visibleItems: filteredItems, sprintById, today })
    : null), [selectedGoal, goalsById, epics, filteredEpics, workItems, filteredItems, sprintById, today]);

  // Sức khoẻ kế hoạch của từng goal — chỉ tính khi mở bộ chọn goal.
  const goalHealth = useMemo(
    () => (pickerOpen ? goalHealthMap(pickerGoals, epics, workItems, sprintById, today) : undefined),
    [pickerOpen, pickerGoals, epics, workItems, sprintById, today],
  );

  // Group filtered items by parent once (O(items)) instead of filtering per-epic (O(epics × items)).
  // Orphans (no parentId) are keyed under ORPHAN_KEY. Insertion order is preserved per group.
  const itemsByParent = useMemo(() => {
    const m = new Map<string, WorkItemData[]>();
    for (const it of filteredItems) {
      const k = it.parentId ?? ORPHAN_KEY;
      const group = m.get(k);
      if (group) group.push(it);
      else m.set(k, [it]);
    }
    return m;
  }, [filteredItems]);

  const defaultScale = useMemo(() => {
    const allDates: Date[] = [];
    for (const e of epics) { const s = toDate(e.startDate); const ed = toDate(e.endDate); if (s) allDates.push(s); if (ed) allDates.push(ed); }
    for (const sp of sprints) { const s = toDate(sp.startDate); const ed = toDate(sp.endDate); if (s) allDates.push(s); if (ed) allDates.push(ed); }
    for (const st of workItems) { if (st.deadline) { const d = toDate(st.deadline); if (d) allDates.push(d); } }
    allDates.push(nav.range.from); // tháng đang xem luôn nằm trong thang
    // Ngày gõ nhầm năm (0202, 2206…) không kéo giãn thang ra hàng trăm năm — thanh của nó bị kẹp ở mép thang.
    const dates = allDates.filter(isTimelineYear);
    const min = dates.reduce((a, b) => a < b ? a : b);
    const max = dates.reduce((a, b) => a > b ? a : b);
    return buildScale(min, max);
  }, [epics, sprints, workItems, nav.range.from]);
  // Xem theo goal: thang vừa khít goal, luôn nới tới tháng đang xem (chọn tay 1 tháng ngoài goal, hoặc tháng mặc định nằm
  // ngoài thang — goal chưa có ngày / ngày goal gõ nhầm năm bị bỏ qua) để thanh điều hướng và lưới luôn khớp nhau.
  const baseScale = useMemo(() => (focus ? scaleCovering(focus.scale, nav.range.from, nav.range.to) : defaultScale), [focus, nav.range, defaultScale]);
  // Xem theo tuần / tháng (mỗi ngày 1 cột DOM): thang nhiều năm → chỉ cửa sổ quanh tháng đang xem.
  const scale = useMemo(() => (nav.zoom === "quarter" ? baseScale : dayZoomScale(baseScale, nav.month)), [baseScale, nav.zoom, nav.month]);
  const { timelineStart, timelineEnd, totalDays } = scale;
  // Đường chia tuần nằm BÊN TRONG các tháng (rỗng khi xem theo Tháng).
  const weekLines = useMemo(() => subdivisionStarts(scale, unit), [scale, unit]);

  const isEpicExpanded = (id: string) => (focus ? !collapsedInFocus.has(id) : expandedEpics.has(id));
  const toggleEpic = (id: string) => {
    if (focus) setCollapsedInFocus((prev) => toggleInSet(prev, id));
    else setExpandedEpics((prev) => toggleInSet(prev, id));
  };

  // Bấm epic trong khối tóm tắt goal → mở epic, cuộn tới, tô sáng một lúc.
  function focusEpicRow(epicId: string) {
    if (!filteredEpics.some((e) => e.id === epicId)) { toast.info(tr("epicNayDangBiBo")); return; }
    setCollapsedInFocus((prev) => { if (!prev.has(epicId)) return prev; const n = new Set(prev); n.delete(epicId); return n; });
    setFlashEpicId(epicId);
    window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFlashEpicId(null), FLASH_MS);
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => document.getElementById(epicRowDomId(epicId))?.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" }));
  }
  useEffect(() => () => window.clearTimeout(flashTimerRef.current), []);

  const getBarPos = (start: Date | null, end: Date | null) => barPosition(start, end, scale);

  // ===== Drag resize =====
  const dragRef = useRef<{
    id: string; type: "epic" | "item"; edge: DragEdge; startX: number; startY: number; origStart: Date; origEnd: Date;
    /** Đã di ≥ DRAG_THRESHOLD_PX → đang kéo thật (chưa tới: thả ra = bấm, không lưu). */
    started: boolean;
    /** Epic chưa có ngày kết thúc (thanh vẽ ngày kết thúc tạm) → kéo mép trái chỉ gửi startDate. */
    noEnd: boolean;
  } | null>(null);
  const dragDatesRef = useRef<{ id: string; edge: DragEdge; start: Date; end: Date } | null>(null);
  const [dragDates, setDragDates] = useState<{ id: string; edge: DragEdge; start: Date; end: Date } | null>(null);
  // Đang nhấn chuột trên thanh / tay kéo → dòng (draggable để sắp thứ tự) không được nhấc lên.
  const barPressRef = useRef(false);
  // Ngày vừa kéo đang lưu / chờ dữ liệu mới: thanh hiện ngày mới ngay; lưu lỗi → bỏ (thanh về ngày cũ).
  // `seq`: mã lượt kéo — lượt lưu cũ xong / lỗi không được đụng ngày tạm của lượt kéo sau trên cùng thanh.
  const [pendingDates, setPendingDates] = useState<Record<string, { start: Date; end: Date; saved: boolean; seq: number }>>({});
  const dragSeqRef = useRef(0);
  // Phần lưới bị cột tên (sticky) che khi cuộn ngang (px) — đọc lại khi rê chuột lên thanh để tay kéo trái luôn bắt được.
  const [gridScrollLeft, setGridScrollLeft] = useState(0);
  const syncGridScroll = () => setGridScrollLeft(Math.round(scrollRef.current?.scrollLeft ?? 0));
  // Mép trái phần lưới bắt được chuột (px trong vùng thời gian): phần bị cột tên che khi cuộn + nửa tay kéo đổi độ rộng cột
  // Work (w-3, z-40, nằm đè mép lưới).
  const gridVisibleLeft = (scrollLeft: number) => scrollLeft + COL_RESIZE_HANDLE_PX / 2;
  useEffect(() => {
    // Dữ liệu mới về (router.refresh sau khi lưu xong) → bỏ các ngày tạm đã lưu, thanh theo dữ liệu thật.
    setPendingDates((prev) => {
      const keep = Object.entries(prev).filter(([, v]) => !v.saved);
      return keep.length === Object.keys(prev).length ? prev : Object.fromEntries(keep);
    });
  }, [epics, workItems]);
  // Chỉ số ngày trên lưới (0 = ngày đầu lưới; âm / vượt lưới khi thanh bị cắt).
  const dayIdx = (d: Date) => diffDays(timelineStart, d);
  // Dòng epic / việc: chặn kéo-thả sắp thứ tự khi thao tác bắt đầu trên thanh.
  const blockRowDragFromBar = (e: React.DragEvent) => {
    if (!barPressRef.current) return false;
    e.preventDefault();
    return true;
  };

  function onDragStart(e: React.MouseEvent, id: string, type: "epic" | "item", edge: DragEdge, origStart: Date, origEnd: Date, noEnd = false) {
    if (e.button !== 0 || !canEditId(id)) return;
    e.preventDefault(); e.stopPropagation();
    barPressRef.current = true;
    setHoverWeek(null); // bỏ ô tuần / tooltip đang hiện trong suốt lượt kéo
    dragRef.current = { id, type, edge, startX: e.clientX, startY: e.clientY, origStart, origEnd, started: false, noEnd };
    dragDatesRef.current = null;

    const onMove = (ev: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag || !timelineAreaRef.current) return;
      if (!drag.started) {
        if (!passedDragThreshold(ev.clientX - drag.startX, ev.clientY - drag.startY)) return;
        drag.started = true;
        // Không bôi đen chữ; giữ con trỏ kéo dù chuột ra khỏi thanh.
        document.body.style.userSelect = "none";
        document.body.style.cursor = drag.type === "epic" && drag.edge === "move" ? "grabbing" : "ew-resize";
      }
      const area = timelineAreaRef.current.getBoundingClientRect();

      let newStart = new Date(drag.origStart);
      let newEnd = new Date(drag.origEnd);
      if (drag.type === "epic" && drag.edge !== "move") {
        // Mép epic (đã qua ngưỡng 4px): ngày = ô nằm dưới VỊ TRÍ THẬT của con trỏ trên lưới, không trừ khoảng lệch lúc nhấn —
        // thanh bị cắt / khuất dưới cột tên hay ô hẹp (xem Quý) vẫn ra đúng ngày dưới con trỏ.
        const range = edgeDragRange({
          edge: drag.edge, startIdx: dayIdx(drag.origStart), endIdx: dayIdx(drag.origEnd), totalDays, areaWidth: area.width,
          x: ev.clientX - area.left,
        });
        // Mép không kéo giữ nguyên giá trị cũ (không làm tròn lại).
        if (drag.edge === "left") newStart = gridDayAt(timelineStart, range.startIdx);
        else newEnd = gridDayAt(timelineStart, range.endIdx);
      } else {
        const deltaDays = Math.round((ev.clientX - drag.startX) * (totalDays / area.width));
        const shift = (d: Date) => new Date(d.getTime() + deltaDays * 86400000);
        if (drag.type === "item") {
          // Việc: chỉ HẠN đổi được (đầu thanh = đầu sprint / ngày tạo, không lưu được) — kéo thân thanh, mép phải hay mốc hạn
          // đều dời hạn; hạn được phép trước đầu thanh (việc quá hạn).
          newEnd = shift(drag.origEnd);
        } else {
          newStart = shift(drag.origStart);
          newEnd = shift(drag.origEnd);
        }
      }
      const updated = { id: drag.id, edge: drag.edge, start: newStart, end: newEnd };
      dragDatesRef.current = updated;
      setDragDates(updated);
    };

    const onUp = async () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      barPressRef.current = false;
      const final = dragDatesRef.current;
      const drag = dragRef.current;
      dragRef.current = null;
      dragDatesRef.current = null;
      // Bấm-thả tại chỗ / di < 4px → không phải kéo: không lưu, không báo.
      if (!drag || !drag.started || !final) return;
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      suppressClickRef.current = true; // tránh click sau drag snap đè lên lịch vừa kéo
      setTimeout(() => { suppressClickRef.current = false; }, 0);

      // Ngày lịch đúng như trên lưới ("YYYY-MM-DD"): thanh chưa có ngày bắt đầu ở 00:00 giờ máy → toISOString() lùi 1 ngày.
      const startYmd = gridDayYmd(final.start);
      const endYmd = gridDayYmd(final.end);
      // Thả đúng ngày cũ → không lưu, không báo: tránh ghi lịch giả (vd hạn = hết sprint cho việc chưa có hạn).
      if (startYmd === gridDayYmd(drag.origStart) && endYmd === gridDayYmd(drag.origEnd)) { setDragDates(null); return; }
      // Thanh giữ ngày mới ngay trong lúc lưu (không chặn màn hình).
      const seq = ++dragSeqRef.current;
      setPendingDates((prev) => ({ ...prev, [drag.id]: { start: final.start, end: final.end, saved: false, seq } }));
      setDragDates(null);
      try {
        // Kéo mép trái: endDate gửi kèm = đúng ngày cũ (updateEpic kiểm thứ tự ngày khi có cả hai). Epic chưa có ngày kết
        // thúc → chỉ gửi startDate (không ghi ngày kết thúc tạm của thanh).
        if (drag.type === "epic") {
          await updateEpic(drag.id, drag.edge === "left" && drag.noEnd ? { startDate: startYmd } : { startDate: startYmd, endDate: endYmd });
        } else await updateWorkItem(drag.id, { deadline: endYmd });
        setPendingDates((prev) => (prev[drag.id]?.seq === seq ? { ...prev, [drag.id]: { ...prev[drag.id], saved: true } } : prev));
        toast.success(drag.type === "epic" ? tr("daLuuNgay") : tr("daDoiHan")); router.refresh();
      } catch (err) {
        // Lỗi → thanh về ngày cũ (chỉ khi chưa có lượt kéo mới hơn trên thanh này).
        setPendingDates((prev) => { if (prev[drag.id]?.seq !== seq) return prev; const next = { ...prev }; delete next[drag.id]; return next; });
        if (drag.type === "epic" && drag.edge !== "move") toast.error(tr(drag.edge === "left" ? "khongLuuDuocNgayBatDau" : "khongLuuDuocNgayKetThuc", { reason: actionErrorMessage(err, tr("coLoiXayRaVui")) }));
        else toast.error(actionErrorMessage(err, tr("khongDoiDuocHan")));
      }
    };

    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  }

  // Sprint assignment
  async function handleAssignSprint(workItemId: string, sprintId: string | null) {
    setSprintMenuId(null);
    try { await moveToSprint(workItemId, sprintId); toast.success(tr("daDoiSprint")); router.refresh(); }
    catch (err) { toast.error(actionErrorMessage(err, tr("khongDoiDuocSprint"))); }
  }

  async function handleAssignPic(workItemId: string, userId: string | null) {
    setAssigneeMenuId(null);
    try { await updateWorkItem(workItemId, { assigneeId: userId }); toast.success(tr("daDoiPhuTrach")); router.refresh(); }
    catch (err) { toast.error(actionErrorMessage(err, tr("khongDoiDuocPhuTrach"))); }
  }

  // Avatar PIC bấm được → mở picker chọn/đổi người (dùng chung cho epic + story).
  // Không sửa được → bấm avatar mở thẻ hồ sơ của người phụ trách.
  // Hàm render (KHÔNG phải component lồng) để tránh remount mỗi lần cha re-render.
  function renderPic(workItemId: string, assignee: { id: string; name: string; avatarUrl?: string | null } | null) {
    const open = assigneeMenuId === workItemId;
    const editable = canEditId(workItemId);
    if (!editable && assignee) {
      return (
        <div className="relative shrink-0">
          <UserCardTrigger userId={assignee.id} name={assignee.name}>
            <UserAvatar name={assignee.name} avatarUrl={assignee.avatarUrl} title={assignee.name} className={`flex h-5 w-5 items-center justify-center rounded-full text-[8px] font-bold text-white ring-1 ring-white transition-transform hover:scale-110 ${avatarColor(assignee.name)}`} />
          </UserCardTrigger>
        </div>
      );
    }
    const q = picSearch.trim().toLowerCase();
    // Người thật trước, bot AI dưới tiêu đề "Agent".
    const filtered = agentsLast(q ? members.filter((m) => m.name.toLowerCase().includes(q)) : members);
    return (
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); const willOpen = !open; setAssigneeMenuId(willOpen ? workItemId : null); if (willOpen) { setPicSearch(""); setEpicMenuId(null); setSprintMenuId(null); } }}
          disabled={!editable}
          title={!editable ? (assignee?.name ?? tr("chuaGanPhuTrach")) : assignee ? tr("doiPhuTrach", { name: assignee.name }) : tr("ganPhuTrach")}
        >
          {assignee ? (
            <UserAvatar name={assignee.name} avatarUrl={assignee.avatarUrl} className={`flex h-5 w-5 items-center justify-center rounded-full text-[8px] font-bold text-white ring-1 ring-white transition-transform hover:scale-110 ${avatarColor(assignee.name)}`} />
          ) : (
            <span className="flex h-5 w-5 items-center justify-center rounded-full border border-dashed border-slate-300 text-slate-400 transition-colors hover:border-blue-400 hover:text-blue-500">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="9" cy="7" r="3" /><path d="M4 20c0-3 2.5-5 5-5M17 8v6M14 11h6" /></svg>
            </span>
          )}
        </button>
        {open && (
          <div className="absolute right-0 top-full z-50 mt-1 w-[210px] rounded-lg border border-slate-200 bg-white shadow-lg">
            <div className="border-b border-slate-100 p-1.5">
              <input
                autoFocus
                value={picSearch}
                onChange={(e) => setPicSearch(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                placeholder={tr("timNguoi")}
                className="h-7 w-full rounded-md border border-slate-200 bg-slate-50/50 px-2 text-[12px] text-slate-700 outline-none transition-colors focus:border-blue-500 focus:bg-white"
              />
            </div>
            <div className="max-h-56 overflow-y-auto py-1">
              <button onClick={(e) => { e.stopPropagation(); handleAssignPic(workItemId, null); }} className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-slate-500 hover:bg-slate-50">
                <span className="flex h-5 w-5 items-center justify-center rounded-full border border-dashed border-slate-300 text-slate-400"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg></span>
                {tr("boGan")}
              </button>
              {filtered.length === 0 ? (
                <p className="px-3 py-2 text-center text-[11px] text-slate-500">{tr("khongThayAi")}</p>
              ) : (
                filtered.map((m, i) => (
                  <Fragment key={m.id}>
                    {isFirstAgent(filtered, i) && <AgentGroupHeader />}
                    <button onClick={(e) => { e.stopPropagation(); handleAssignPic(workItemId, m.id); }}
                      className={`flex w-full items-center gap-2 px-3 py-1.5 text-[12px] hover:bg-slate-50 ${assignee?.id === m.id ? "bg-blue-50 font-semibold text-blue-700" : "text-slate-700"}`}>
                      <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[8px] font-bold text-white ${avatarColor(m.name)}`} />
                      <span className="truncate">{m.name}</span>
                    </button>
                  </Fragment>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // Việc không thuộc epic: hiện thành dòng thường dưới các epic (không gom nhóm "No Epic"), kể cả việc chưa lên lịch.
  // (danh sách việc có cả chính các Epic → bỏ ra, epic đã có dòng riêng.)
  const epicIds = new Set(epics.map((e) => e.id));
  const orphanItems = (itemsByParent.get(ORPHAN_KEY) ?? []).filter((s) => !epicIds.has(s.id) && s.workItemType?.name.toLowerCase() !== "epic");
  const draggingNestedItem = !!draggingItemId && !!workItems.find((w) => w.id === draggingItemId)?.parentId;
  const showOrphans = !focus || focus.noGoal;
  // Xem theo Tuần / Tháng: cột ngày, 1 tuần / 1 tháng vừa khung. Quý: thang mặc định (tháng chia tuần).
  const dayZoom = nav.zoom === "quarter" ? null : nav.zoom;
  const minW = dayZoom ? dayZoomMinWidth(dayZoom, scale, viewportW, leftW) : focus ? focusMinWidth(scale, leftW) : Math.max(900, timelineMinWidth(scale, unit, leftW));
  // Bề rộng thật của vùng thời gian (lưới giãn ra lấp đầy khung).
  const areaPx = Math.max(minW, viewportW ?? minW) - leftW;
  useScrollToMonth(scrollRef, { nav, scale, leftW, minW, measured: viewportW !== null });
  // Bề rộng 1 tuần thực tế → nhãn tuần đủ / gọn / chỉ số tuần.
  const weekLabels = weekLabelMode(areaPx / Math.max(1, totalDays / 7));

  // Click empty area to set dates for a item/epic
  async function handleTimelineClick(e: React.MouseEvent, itemId: string, itemType: "epic" | "item") {
    if (dragRef.current) return; // ignore if dragging
    const area = e.currentTarget.getBoundingClientRect();
    const clickX = e.clientX - area.left;
    const ratio = clickX / area.width;
    const clickDate = new Date(timelineStart.getTime() + ratio * (timelineEnd.getTime() - timelineStart.getTime()));

    // Find sprint that contains this date
    const matchingSprint = sprints.find((sp) => {
      const s = toDate(sp.startDate); const end = toDate(sp.endDate);
      return s && end && clickDate >= s && clickDate <= end;
    });

    // Snap về đúng ô TUẦN đã bấm (vẫn gán sprint nếu tuần đó rơi vào 1 sprint) → ngày lịch Thứ Hai → Chủ Nhật dạng
    // "YYYY-MM-DD" (mốc snap là 00:00 giờ máy: toISOString() = 17:00 UTC hôm trước → @db.Date lưu lùi về Chủ Nhật).
    const week = snappedRangeYmd(snapToUnit(clickDate, scale, unit));

    try {
      if (itemType === "epic") {
        await updateEpic(itemId, { startDate: week.start, endDate: week.end });
      } else {
        const data: Record<string, unknown> = { deadline: week.end };
        if (matchingSprint) data.sprintId = matchingSprint.id;
        await updateWorkItem(itemId, data);
      }
      toast.success(matchingSprint ? tr("daXepVao", { name: matchingSprint.name }) : tr("daDatLich"));
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, tr("khongDatDuocLich"))); }
  }

  // Tuần (snap) tại vị trí chuột trên 1 vùng timeline của dòng.
  function weekAtEvent(ev: React.MouseEvent): { start: Date; end: Date } {
    const area = ev.currentTarget.getBoundingClientRect();
    const ratio = (ev.clientX - area.left) / area.width;
    const d = new Date(timelineStart.getTime() + ratio * (timelineEnd.getTime() - timelineStart.getTime()));
    return snapToUnit(d, scale, unit);
  }
  // Props gắn vào vùng timeline 1 dòng: rê ô trống → cột + tô đậm; bấm → set/đổi lịch theo tuần.
  function rowTimelineProps(id: string, type: "epic" | "item") {
    return {
      // Đang nhấn / kéo thanh → không tô ô tuần + tooltip "W…" (che nhãn ngày kéo, dễ hiểu nhầm là đặt lịch cả tuần).
      onMouseMove: (ev: React.MouseEvent) => {
        if (dragRef.current) return;
        setHoverWeek({ id, ...weekAtEvent(ev) });
      },
      onMouseLeave: () => setHoverWeek((h) => (h?.id === id ? null : h)),
      onClick: (ev: React.MouseEvent) => {
        if (suppressClickRef.current) { suppressClickRef.current = false; return; }
        if (!canEditId(id)) return;
        handleTimelineClick(ev, id, type);
      },
    };
  }
  // Tô đậm ô tuần đang hover + tooltip W/ngày (đặt trong vùng timeline của dòng).
  function HoverCell({ id }: { id: string }) {
    if (hoverWeek?.id !== id) return null;
    const h = hoverWeek;
    return (
      <>
        <div className="pointer-events-none absolute top-0.5 bottom-0.5 z-20 rounded bg-amber-300/55 ring-1 ring-inset ring-amber-500/70"
          style={{ left: `${pctOf(h.start, scale)}%`, width: `${pctOf(h.end, scale) - pctOf(h.start, scale)}%` }} />
        <div className="pointer-events-none absolute -top-5 z-30 -translate-x-1/2 whitespace-nowrap rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-semibold text-white shadow-lg"
          style={{ left: `${(pctOf(h.start, scale) + pctOf(h.end, scale)) / 2}%` }}>
          {weekRangeLabel(h.start)}
        </div>
      </>
    );
  }

  // Thanh kéo được. Hàm render (KHÔNG phải component lồng) → không remount mỗi lần cha re-render (đang kéo re-render liên tục).
  function renderDragBar({ id, type, start, end, children, className, title }: {
    id: string; type: "epic" | "item"; start: Date | null; end: Date | null;
    children: React.ReactNode; className: string; title?: string;
  }) {
    const pending = pendingDates[id];
    // Vừa thả, đang lưu → ngày mới (lỗi thì bỏ → về ngày cũ); kéo tiếp từ ngày đang thấy.
    const s = pending?.start ?? start ?? timelineStart;
    const e = pending?.end ?? end ?? new Date(s.getTime() + 30 * 86400000);
    const isDragging = dragDates?.id === id;
    const pos = isDragging ? getBarPos(dragDates.start, dragDates.end) : getBarPos(s, e);
    // Epic chưa có ngày kết thúc (thanh vẽ tạm 30 ngày) → kéo mép trái chỉ ghi startDate.
    const noEnd = !end;
    // Không sửa được epic / việc này → thanh chỉ để xem (không tay kéo, không con trỏ kéo).
    const editable = canEditId(id);
    // Vị trí tay kéo: giữa mép; thanh hẹp (vd epic chưa có ngày bắt đầu = 1 ngày) → ngoài hai mép, không chồng nhau;
    // bị cắt ở mép lưới / mép trái nằm dưới cột tên khi cuộn → ở mép lưới đang thấy.
    const { leftOffset, rightOffset, leftLineX, rightLineX } = edgeHandleLayout({
      barLeftPx: (pos.leftPct / 100) * areaPx,
      barWidthPx: Math.max((pos.widthPct / 100) * areaPx, MIN_BAR_PX),
      areaWidth: areaPx,
      visibleLeftPx: gridVisibleLeft(gridScrollLeft),
      clippedLeft: pos.clippedLeft,
      clippedRight: pos.clippedRight,
    });
    const dragEdge = isDragging ? dragDates.edge : null;
    // Vạch dọc 2px tại mép thanh — hiện khi rê chuột vào thanh (hoặc đang kéo mép đó).
    const handleLine = (active: boolean) =>
      `absolute top-0.5 bottom-0.5 w-0.5 -translate-x-1/2 rounded-full bg-slate-700 transition-opacity ${active ? "opacity-100" : "opacity-0 group-hover/bar:opacity-100"}`;
    // z-20: nằm TRÊN thân thanh (chữ % trong thân có z-10) → bắt được trọn 12px.
    const handleClass = "absolute top-0 z-20 h-full cursor-ew-resize";
    const handleLabel = (edge: "left" | "right") => (type === "item" ? tr("keoDeDoiHan") : edge === "left" ? tr("keoDeDoiNgayBat") : tr("keoDeDoiNgayKet"));

    let dragLabel: ReactNode = null;
    if (isDragging) {
      const text = type === "item"
        ? tr("han", { value: fmtDateShort(dragDates.end) })
        : dragEdge === "left" || dragEdge === "right"
          ? tr(dragEdge === "left" ? "batDauNgay" : "ketThucNgay", { value: ymdToDmy(gridDayYmd(dragEdge === "left" ? dragDates.start : dragDates.end)) })
          : `${fmtDateShort(dragDates.start)} → ${fmtDateShort(dragDates.end)}`;
      // Nhãn đặt ngay trên mép đang kéo (thân thanh / việc: giữa thanh như cũ).
      // Mép trái nằm dưới cột tên khi cuộn → nhãn ở mép lưới đang thấy (cùng chỗ tay kéo).
      const at = type === "epic" && dragEdge === "left" ? "" : type === "epic" && dragEdge === "right" ? "right-0" : "left-1/2 -translate-x-1/2";
      dragLabel = (
        <div style={type === "epic" && dragEdge === "left" ? { left: Math.max(0, leftOffset) } : undefined}
          data-timeline-drag-label=""
          className={`pointer-events-none absolute -top-7 ${at} rounded bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-white whitespace-nowrap shadow-lg z-30`}>
          {text}
        </div>
      );
    }

    return (
      <div
        className="absolute top-1/2 -translate-y-1/2 group/bar"
        style={{ left: pos.left, width: pos.width }}
        data-timeline-bar={id}
        onMouseEnter={syncGridScroll}
        onMouseMove={(ev) => { ev.stopPropagation(); setHoverWeek(null); syncGridScroll(); }}
        onClick={(ev) => ev.stopPropagation()}
      >
        {/* Tay kéo mép trái — chỉ epic (đầu thanh việc = đầu sprint / ngày tạo, không đổi được) */}
        {type === "epic" && editable && (
          <div className={handleClass} style={{ left: leftOffset, width: EDGE_HANDLE_PX }} title={handleLabel("left")} aria-label={handleLabel("left")}
            data-timeline-handle="left"
            onMouseDown={(ev) => onDragStart(ev, id, type, "left", s, e, noEnd)}>
            <div className={handleLine(dragEdge === "left")} style={{ left: leftLineX }} />
          </div>
        )}

        {/* Bar body — epic: kéo để dời cả thanh; việc: kéo để đổi hạn */}
        <div className={`${className} isolate ${!editable ? "cursor-default" : type === "item" ? "cursor-ew-resize" : "cursor-grab active:cursor-grabbing"} select-none ${isDragging ? "ring-2 ring-blue-400 opacity-90" : ""}`}
          title={title ?? (type === "item" && editable ? tr("keoDeDoiHan") : undefined)}
          onMouseDown={(ev) => onDragStart(ev, id, type, "move", s, e)}>
          {children}
        </div>

        {/* Tay kéo mép phải */}
        {editable && (
          <div className={handleClass} style={{ right: rightOffset, width: EDGE_HANDLE_PX }} title={handleLabel("right")} aria-label={handleLabel("right")}
            data-timeline-handle="right"
            onMouseDown={(ev) => onDragStart(ev, id, type, "right", s, e)}>
            <div className={handleLine(dragEdge === "right")} style={{ left: rightLineX }} />
          </div>
        )}

        {dragLabel}
      </div>
    );
  }

  // Xem theo goal: việc chỉ có hạn (không sprint) → mốc hình thoi tại ngày hạn, kéo để đổi hạn.
  function renderDeadlineMarker(itemId: string, deadline: Date, over: number, done: boolean) {
    const isDragging = dragDates?.id === itemId;
    const editable = canEditId(itemId);
    const day = isDragging ? dragDates.end : pendingDates[itemId]?.end ?? deadline;
    const center = (pctOf(day, scale) + pctOf(new Date(day.getTime() + 86400000), scale)) / 2;
    return (
      <div className="absolute top-1/2 flex -translate-y-1/2 items-center" style={{ left: `${center}%` }}
        onMouseMove={(e) => { e.stopPropagation(); setHoverWeek(null); }} onClick={(e) => e.stopPropagation()}>
        <span
          role="img"
          aria-label={over ? tr("han2", { value: fmtDateShort(day), value2: tr("vuotNgayMucTieu", { days: over }) }) : tr("han", { value: fmtDateShort(day) })}
          title={over ? tr("han2", { value: fmtDateShort(day), value2: tr("vuotNgayMucTieu", { days: over }) }) : editable ? tr("hanKeoDeDoiHan", { value: fmtDateShort(day) }) : tr("han", { value: fmtDateShort(day) })}
          onMouseDown={(ev) => onDragStart(ev, itemId, "item", "move", deadline, deadline)}
          className={`-ml-1.5 h-3 w-3 shrink-0 rotate-45 rounded-[2px] ring-2 ring-white ${editable ? "cursor-grab active:cursor-grabbing" : ""} ${over ? "bg-red-500" : done ? "bg-green-500/70" : "bg-slate-500"} ${isDragging ? "ring-blue-400" : ""}`}
        />
        <span className={`pointer-events-none ml-1.5 whitespace-nowrap text-[10px] font-medium tabular-nums ${over ? "text-red-600" : "text-slate-500"}`}>
          {tr("han3", { value: day.getDate(), value2: day.getMonth() + 1 })}
        </span>
      </div>
    );
  }

  // Thanh / mốc của 1 việc. Mặc định: sprint (hoặc ngày tạo) → hạn. Xem theo goal: sprint → thanh, chỉ hạn → mốc.
  function renderItemBar(item: WorkItemData) {
    const done = isDoneStatus(item.status);
    const sColors = STATUS_COLOR[item.status] ?? STATUS_COLOR.TODO;
    const estimate = <span className={`text-[9px] font-semibold truncate ${sColors.text}`}>{item.estimate ? `${item.estimate}h` : ""}</span>;
    if (!focus) {
      // Cùng công thức với "Chỉ việc trong tháng": đầu sprint (không sprint → 00:00 ngày tạo) → hạn (không hạn → hết sprint).
      const bar = itemBarDates(item, sprintById);
      return renderDragBar({ id: item.id, type: "item", start: bar?.start ?? null, end: bar?.end ?? null, className: `flex h-5 items-center rounded ${sColors.bg} px-1.5 overflow-hidden`, children: estimate });
    }
    const sch = itemSchedule(item, sprintById);
    const over = item.parentId ? overrunDays(sch.end, focus.target) : 0;
    if (sch.kind === "deadline" && sch.end) return renderDeadlineMarker(item.id, sch.end, over, done);
    if (sch.kind === "sprint") {
      return renderDragBar({
        id: item.id, type: "item", start: sch.start, end: sch.end, title: over ? tr("vuotNgayMucTieu", { days: over }) : undefined,
        className: `flex h-5 items-center rounded px-1.5 overflow-hidden ${over ? OVERRUN_BAR : sColors.bg} ${done ? "opacity-60" : ""}`,
        children: estimate,
      });
    }
    return null;
  }

  // Dòng duyệt của 1 Epic / việc PO đề xuất (Timeline dự án): chip "PO đề xuất" + trạng thái, nút Duyệt / Góp ý / Bỏ (chỉ icon) cho người
  // duyệt — cùng component + server action với Danh sách (plan-review-controls.tsx). Duyệt xong → router.refresh (useProjectAction).
  // Hàng dưới của dòng PO đề xuất: chip trạng thái + nút Duyệt / Góp ý / Bỏ (hàng trên = mã + tên — owner 2026-11-18).
  function renderPlanReview(ref: PlanReviewRef) {
    return (
      <div className="mt-0.5 flex min-w-0 items-center gap-1" data-timeline-plan-review={ref.id}>
        <PlanItemChips state={ref.state} note={ref.note} compact />
        <PlanItemActions item={ref} compact />
      </div>
    );
  }

  // 1 dòng việc (dưới epic: nested, hoặc việc không thuộc epic nằm dưới các epic).
  function renderItemRow(item: WorkItemData, nested: boolean) {
    const sprint = item.sprintId ? sprintById.get(item.sprintId) : undefined;
    const done = isDoneStatus(item.status);
    const isSelected = selectedItemIds.has(item.id);
    const reorderPos = reorderTarget?.kind === "item" && reorderTarget.id === item.id ? reorderTarget.pos : null;
    const bar = (item.deadline || item.sprintId) ? renderItemBar(item) : null;
    const unscheduled = !!focus && isUnscheduled(item);
    const editable = canEditId(item.id);
    const planRef = planReview?.items[item.id];
    return (
      <div key={item.id}
        draggable={editable}
        onDragStart={(e) => {
          if (blockRowDragFromBar(e)) return; // nhấn trên thanh → kéo thanh, không nhấc dòng
          setDraggingItemId(item.id);
          if (!selectedItemIds.has(item.id)) setSelectedItemIds(new Set([item.id]));
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragEnd={() => { setDraggingItemId(null); setDragOverEpicId(null); setReorderTarget(null); }}
        onDragOver={(e) => {
          if (!draggingItemId || draggingItemId === item.id) return;
          e.preventDefault(); e.stopPropagation();
          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
          const pos: "above" | "below" = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
          setReorderTarget({ id: item.id, pos, kind: "item" });
          setDragOverEpicId(null);
        }}
        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (reorderTarget?.kind === "item" && reorderTarget.id === item.id) handleItemReorder(item.id, reorderTarget.pos); }}
        className={`relative grid border-b border-slate-50 transition-colors ${draggingItemId === item.id ? "opacity-40" : isSelected ? "bg-blue-50" : nested ? "hover:bg-blue-50/30" : "hover:bg-slate-50/50"}`}
        style={{ gridTemplateColumns: `${leftW}px 1fr` }}>
        {reorderPos === "above" && <div className="pointer-events-none absolute inset-x-0 -top-[1px] h-[3px] bg-blue-500 rounded-full z-10 shadow-[0_0_6px_color-mix(in_oklab,var(--brand-500)_50%,transparent)]" />}
        {reorderPos === "below" && <div className="pointer-events-none absolute inset-x-0 -bottom-[1px] h-[3px] bg-blue-500 rounded-full z-10 shadow-[0_0_6px_color-mix(in_oklab,var(--brand-500)_50%,transparent)]" />}
        <div className={`sticky left-0 flex ${planRef ? "items-start" : "items-center"} gap-2 border-r border-slate-100 bg-white px-3 py-2 ${nested ? "pl-6" : "pl-3"} ${editable ? "cursor-grab active:cursor-grabbing" : ""} ${sprintMenuId === item.id || assigneeMenuId === item.id ? "z-40" : "z-30"}`}>
          <input type="checkbox" checked={isSelected}
            onClick={(e) => e.stopPropagation()}
            onChange={() => toggleSelect(item.id)}
            aria-label={tr("chon", { title: item.title })}
            className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500 focus:ring-offset-0 cursor-pointer" />
          <WorkItemTypeIcon type={item.workItemType} size={14} />
          {!planRef && item.taskCode && leftW >= LEFT_W_SHOW_KEY && <button onClick={() => openItemPanel(item.id)} title={tr("moSidePanel")} className="text-[9px] font-mono text-slate-500 shrink-0 hover:text-blue-600">{item.taskCode}</button>}
          {focus && done && <CircleCheck size={13} strokeWidth={2.2} aria-label={tr("daXong")} className="shrink-0 text-green-600" />}
          {planRef ? (
            // Việc PO đề xuất: hàng trên = mã + tên, hàng dưới = chip trạng thái + nút duyệt.
            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-2">
                {item.taskCode && leftW >= LEFT_W_SHOW_KEY && <button onClick={() => openItemPanel(item.id)} title={tr("moSidePanel")} className="text-[9px] font-mono text-slate-500 shrink-0 hover:text-blue-600">{item.taskCode}</button>}
                <RiskFlagBadge item={item} />
                <button onClick={() => openItemPanel(item.id)} className={`min-w-0 truncate text-left text-[12px] font-medium hover:text-blue-600 ${focus && done ? "text-slate-500" : "text-slate-700"}`}>{item.title}</button>
              </div>
              {renderPlanReview(planRef)}
            </div>
          ) : (
            <>
              <RiskFlagBadge item={item} />
              <button onClick={() => openItemPanel(item.id)} className={`min-w-0 truncate text-[12px] font-medium hover:text-blue-600 flex-1 text-left ${focus && done ? "text-slate-500" : "text-slate-700"}`}>{item.title}</button>
              {wk.enabled && kindOfItem(item) === "agent" && <AiChip />}
            </>
          )}
          {/* Sprint selector — xem theo goal, việc chưa lên lịch: nút hiện "Chưa lên lịch" (bấm để chọn sprint) */}
          <div className="relative shrink-0">
            <button onClick={() => { const willOpen = sprintMenuId !== item.id; setSprintMenuId(willOpen ? item.id : null); if (willOpen) { setAssigneeMenuId(null); setEpicMenuId(null); } }}
              disabled={!editable}
              title={unscheduled && editable ? tr("chuaCoHanVaChua") : undefined}
              className={`max-w-[96px] truncate rounded px-1.5 py-0.5 text-[9px] font-semibold transition-colors ${sprint ? "bg-blue-50 text-blue-600 hover:bg-blue-100" : unscheduled ? "bg-slate-100 text-[10px] text-slate-600 hover:bg-slate-200" : "text-slate-500 hover:bg-slate-100"}`}>
              {sprint?.name ?? (unscheduled ? tr("chuaLenLich") : tr("sprint"))}
            </button>
            {sprintMenuId === item.id && (
              <div className="absolute right-0 top-full z-50 mt-1 w-[140px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                <button onClick={() => handleAssignSprint(item.id, null)}
                  className={`flex w-full items-center px-3 py-1.5 text-[11px] ${!item.sprintId ? "bg-blue-50 text-blue-700 font-semibold" : "text-slate-500 hover:bg-slate-50"}`}>
                  {tr("noSprint")}
                </button>
                {/* Chỉ sprint đang chạy + sắp tới (theo ngày bắt đầu); sprint đã xong chỉ hiện khi việc đang ở đó (owner 2026-11-18). */}
                {pickableSprints(sprints, item.sprintId).map((sp) => (
                  <button key={sp.id} onClick={() => handleAssignSprint(item.id, sp.id)}
                    className={`flex w-full items-center px-3 py-1.5 text-[11px] ${item.sprintId === sp.id ? "bg-blue-50 text-blue-700 font-semibold" : "text-slate-700 hover:bg-slate-50"}`}>
                    {sp.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          {renderPic(item.id, item.assignee)}
        </div>
        <div className={`relative flex items-center py-1.5 ${editable ? "cursor-pointer" : ""}`} {...rowTimelineProps(item.id, "item")}>
          <HoverCell id={item.id} />
          {bar ?? (editable && (
            <div className="absolute inset-0 flex items-center opacity-0 hover:opacity-100 transition-opacity">
              <div className="mx-auto rounded bg-slate-200/60 px-3 py-0.5 text-[9px] text-slate-500">{tr("bamDeDatLich")}</div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Gợi ý "Chưa có ngày" của epic: đặt ở ngày bắt đầu goal của epic (không có → mép trái).
  function undatedHintPct(epic: Epic): number {
    const goal = epic.goal ? goalsById.get(epic.goal.id) : undefined;
    const start = goal?.startDate ? toDate(goal.startDate) : null;
    return start ? pctOf(start, scale) : 0;
  }

  function renderEpicBlock(epic: Epic) {
    const progress = calculateEpicProgress(epic.children);
    const colors = STATUS_COLOR[epic.status] ?? STATUS_COLOR.TODO;
    const isExpanded = isEpicExpanded(epic.id);
    const epicItems = itemsByParent.get(epic.id) ?? [];
    const epicStart = toDate(epic.startDate);
    const epicEnd = toDate(epic.endDate);
    const epicDone = isDoneStatus(epic.status);
    const over = focus ? overrunDays(epicEnd, focus.target) : 0;
    const childDone = epic.children.filter((c) => c.status === "DONE").length;

    const epicReorderPos = reorderTarget?.kind === "epic" && reorderTarget.id === epic.id ? reorderTarget.pos : null;
    // Bấm epic ở khối tóm tắt goal → tô vàng một lúc.
    const isFlash = flashEpicId === epic.id;
    const editable = canEditId(epic.id);
    const planRef = planReview?.items[epic.id];
    return (
      <div key={epic.id} id={epicRowDomId(epic.id)} className="scroll-mt-24">
        <div
          draggable={editable && !groupOn}
          onDragStart={(e) => { if (blockRowDragFromBar(e)) return; setDraggingEpicId(epic.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", epic.id); e.stopPropagation(); }}
          onDragEnd={() => { setDraggingEpicId(null); setReorderTarget(null); }}
          className={`relative grid border-b border-slate-100 transition-colors ${editable ? "cursor-grab active:cursor-grabbing" : ""} ${draggingEpicId === epic.id ? "opacity-40" : dragOverEpicId === epic.id ? "bg-violet-100/60" : isFlash ? "bg-amber-50" : "hover:bg-slate-50/50"}`}
          onDragOver={(e) => {
            if (draggingEpicId && draggingEpicId !== epic.id) {
              e.preventDefault();
              const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
              const pos: "above" | "below" = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
              setReorderTarget({ id: epic.id, pos, kind: "epic" });
            } else if (draggingItemId) {
              e.preventDefault(); setDragOverEpicId(epic.id);
            }
          }}
          onDragLeave={() => { if (dragOverEpicId === epic.id) setDragOverEpicId(null); }}
          onDrop={(e) => {
            e.preventDefault();
            if (draggingEpicId && reorderTarget?.kind === "epic" && reorderTarget.id === epic.id) {
              handleEpicReorder(epic.id, reorderTarget.pos);
            } else if (draggingItemId) {
              handleReparent(draggingItemId, epic.id);
            }
          }}
          style={{ gridTemplateColumns: `${leftW}px 1fr` }}>
          {epicReorderPos === "above" && <div className="pointer-events-none absolute inset-x-0 -top-[1px] h-[3px] bg-violet-500 rounded-full z-10 shadow-[0_0_8px_rgba(139,92,246,0.5)]" />}
          {epicReorderPos === "below" && <div className="pointer-events-none absolute inset-x-0 -bottom-[1px] h-[3px] bg-violet-500 rounded-full z-10 shadow-[0_0_8px_rgba(139,92,246,0.5)]" />}
          {!epicReorderPos && dragOverEpicId === epic.id && <div className="pointer-events-none absolute inset-x-0 -bottom-[1px] h-[3px] bg-violet-500 rounded-full z-10 shadow-[0_0_8px_rgba(139,92,246,0.5)]" />}
          <div className={`group/epic relative sticky left-0 flex ${planRef ? "items-start" : "items-center"} gap-2.5 border-r border-slate-100 px-3 py-2 transition-colors ${isFlash ? "bg-amber-50 shadow-[inset_3px_0_0_0_var(--color-amber-500)]" : "bg-white"} ${epicMenuId === epic.id || assigneeMenuId === epic.id ? "z-40" : "z-30"}`}>
            <button onClick={() => toggleEpic(epic.id)} className="shrink-0" aria-expanded={isExpanded} aria-label={isExpanded ? tr("thuGonEpic") : tr("moEpic")}>
              <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={`text-slate-500 transition-transform ${isExpanded ? "rotate-90" : ""}`}><path d="M6 4L10 8L6 12" /></svg>
            </button>
            {/* Icon epic kiểu Jira: ô vuông tím + tia trắng */}
            <span className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[4px] bg-violet-500 ${focus && epicDone ? "opacity-60" : ""}`} title={tr("epic")}>
              <svg width="10" height="10" viewBox="0 0 24 24" fill="white" stroke="none"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
            </span>
            {focus && epicDone && <CircleCheck size={13} strokeWidth={2.2} aria-label={tr("epicDaXong")} className="shrink-0 text-green-600" />}
            {planRef ? (
              // Epic PO đề xuất: hàng trên = tên, hàng dưới = chip trạng thái + nút duyệt.
              <div className="min-w-0 flex-1">
                <button onClick={() => openEpicPanel(epic.id)} title={epic.title}
                  className={`block w-full truncate text-left text-[13px] font-medium hover:text-violet-600 ${focus && epicDone ? "text-slate-500" : "text-slate-800"}`}>{epic.title}</button>
                {renderPlanReview(planRef)}
              </div>
            ) : (
              <button onClick={() => openEpicPanel(epic.id)} title={epic.title}
                className={`min-w-0 flex-1 truncate text-left text-[13px] font-medium hover:text-violet-600 ${focus && epicDone ? "text-slate-500" : "text-slate-800"}`}>{epic.title}</button>
            )}
            {focus ? (
              <span className="shrink-0 text-[12px] tabular-nums text-slate-500" title={tr("viecDaXong", { childDone, length: epic.children.length })}>{tr("viec2", { childDone, length: epic.children.length })}</span>
            ) : (
              <span className="shrink-0 text-[11px] tabular-nums text-slate-500" title={tr("items", { length: epicItems.length })}>{epicItems.length}</span>
            )}
            {renderPic(epic.id, epic.assignee)}
            {/* Nút +/… trong FLOW (hover đẩy nội dung qua trái, KHÔNG đè avatar PIC) */}
            <div className={`shrink-0 items-center gap-0.5 ${epicMenuId === epic.id ? "flex" : "hidden group-hover/epic:flex"}`}>
              {canCreateItems && <button onClick={(e) => { e.stopPropagation(); startCreateChild(epic.id); }} title={tr("taoSub")}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-500 transition-colors hover:bg-violet-50 hover:text-violet-600">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
              </button>}
              <div className="relative shrink-0">
                <button onClick={() => { const willOpen = epicMenuId !== epic.id; setEpicMenuId(willOpen ? epic.id : null); if (willOpen) { setAssigneeMenuId(null); setSprintMenuId(null); } }}
                  aria-label={tr("thaoTacEpic")} aria-expanded={epicMenuId === epic.id}
                  className="flex h-6 w-6 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-700">
                  <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><circle cx="3" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="13" cy="8" r="1.5" /></svg>
                </button>
                {epicMenuId === epic.id && (
                  <div className="absolute right-0 top-full z-50 mt-1 w-[140px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                    {canCreateItems && <button onClick={() => { startCreateChild(epic.id); setEpicMenuId(null); }} className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-slate-700 hover:bg-slate-50">
                      <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                      {tr("taoSub")}
                    </button>}
                    <button onClick={() => { openEpicPanel(epic.id); setEpicMenuId(null); }} className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-slate-700 hover:bg-slate-50">
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
                      {tr("editEpic")}
                    </button>
                    {canViewGoals && <TimelineGoalMenuItem onClick={() => { setGoalLinkEpic(epic); setEpicMenuId(null); }} />}
                    {projectId && canEditProject && (
                      <button onClick={() => { setEpicMenuId(null); requestUnlinkEpic({ id: epic.id, title: epic.title }); }}
                        className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-slate-700 hover:bg-slate-50">
                        <Unlink size={12} aria-hidden />
                        {tr("boKhoiDuAn")}
                      </button>
                    )}
                    <WorkItemDeleteMenuItem workItemId={epic.id} size="sm" onPick={(info) => { setEpicMenuId(null); requestDeleteEpic(info); }} />
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className={`relative flex items-center py-2 ${editable ? "cursor-pointer" : ""}`} {...rowTimelineProps(epic.id, "epic")}>
            <HoverCell id={epic.id} />
            {focus && !epicStart && !epicEnd ? (
              // Xem theo goal: epic chưa có ngày → KHÔNG vẽ thanh giả ở mép trái; gợi ý đặt lịch tại đầu goal.
              <span className="pointer-events-none absolute whitespace-nowrap rounded border border-dashed border-slate-300 bg-white/80 px-2 py-0.5 text-[11px] text-slate-500"
                style={{ left: `calc(${undatedHintPct(epic)}% + 4px)` }}>
                {editable ? tr("chuaCoNgayBamVao") : tr("chuaCoNgay")}
              </span>
            ) : (
              // Epic chưa có ngày bắt đầu: vẽ thanh 1 ngày tại ngày kết thúc — kéo mép trái chỉ ghi startDate, endDate giữ nguyên.
              renderDragBar({
                id: epic.id, type: "epic", start: epicStart ?? epicEnd, end: epicEnd, title: over ? tr("vuotNgayMucTieu", { days: over }) : undefined,
                className: `relative flex h-7 items-center overflow-hidden rounded-md ${over ? OVERRUN_BAR : colors.bg} ${focus && epicDone ? "opacity-60" : ""}`,
                children: (
                  <>
                    <div className={`absolute left-0 top-0 h-full w-full ${colors.bar} transition-transform`} style={{ transform: `scaleX(${progress / 100})`, transformOrigin: "left", opacity: 0.3 }} />
                    <span className={`relative z-10 truncate px-2 text-[10px] font-semibold ${over ? "text-red-700" : colors.text}`}>{progress}%{over ? tr("vuotNgay", { over }) : ""}</span>
                  </>
                ),
              })
            )}
          </div>
        </div>

        {/* Việc con của epic */}
        {isExpanded && epicItems.map((item) => renderItemRow(item, true))}

        {/* + Tạo sub (Story/Task/Bug…) dưới epic — như Jira, có type picker */}
        {isExpanded && canCreateItems && (
          creatingChildEpicId === epic.id ? (
            <div className="grid border-b border-slate-50 bg-blue-50/20" style={{ gridTemplateColumns: `${leftW}px 1fr` }}>
              {/* 2 hàng để ô tên luôn là phần rộng nhất (cột trái có thể chỉ ~200px trên màn hẹp):
                  hàng 1 = tên + Tạo / ✕, hàng 2 = loại việc + Người phụ trách. */}
              <div className="sticky left-0 z-30 flex min-w-0 flex-col gap-1.5 border-r border-slate-100 bg-white py-1.5 pl-6 pr-3">
                <div className="flex min-w-0 items-center gap-1.5">
                  <input autoFocus placeholder={tr("whatNeedsToBeDone")} value={newChildTitle} aria-label={tr("tenViecCon")}
                    onChange={(e) => setNewChildTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (isSubmitEnter(e)) handleCreateChild(epic.id);
                      if (e.key === "Escape") { setCreatingChildEpicId(null); setNewChildTitle(""); }
                    }}
                    className="min-w-0 flex-1 rounded border border-blue-400 px-2 py-1 text-[12px] text-slate-700 outline-none" />
                  <button onClick={() => handleCreateChild(epic.id)} disabled={!newChildTitle.trim()}
                    className="shrink-0 rounded-md bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40">{tr("tao")}</button>
                  <button onClick={() => { setCreatingChildEpicId(null); setNewChildTitle(""); }} aria-label={tr("huyTaoViecCon")}
                    className="shrink-0 rounded-md px-1 py-1 text-[11px] text-slate-500 hover:text-slate-700">✕</button>
                </div>
                {/* flex-wrap: cột trái hẹp (điện thoại) → ô Người phụ trách tự xuống hàng riêng, vẫn đọc được tên. */}
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <QuickCreateTypePicker workItemTypes={workItemTypes} selectedId={newChildTypeId} onSelect={setNewChildTypeId} spaceId={spaceId ?? ""} />
                  {usesManager(workItemTypes.find((t) => t.id === newChildTypeId)?.name) && (
                    <NewItemManagerPicker value={newChildManager} defaultId={newChildDefaultManager()} onChange={setNewChildManager}
                      members={members} className="w-[150px]" />
                  )}
                </div>
                {/* OGS-118: space phát triển + việc con giao cho nhân viên → cảnh báo (vẫn tạo được). */}
                <DevSpaceStaffWarning guard={createGuard} assigneeId={newChildAssigneeId()} className="py-1.5 text-[11px]" />
              </div>
              <div />
            </div>
          ) : (
            <div className="grid border-b border-slate-50" style={{ gridTemplateColumns: `${leftW}px 1fr` }}>
              <button onClick={() => startCreateChild(epic.id)}
                className="sticky left-0 z-30 flex items-center gap-1.5 border-r border-slate-100 bg-white px-3 py-1.5 pl-6 text-left text-[11px] font-medium text-slate-500 transition-colors hover:text-blue-600">
                <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="shrink-0"><path d="M8 3v10M3 8h10" /></svg>
                {tr("taoSub")}
              </button>
              <div />
            </div>
          )
        )}
      </div>
    );
  }

  // Danh sách epic; bật "Nhóm theo dự án" → chèn dòng dự án trên các epic của nó (thứ tự dự án như trang Projects,
  // epic trong nhóm giữ thứ tự Timeline; epic chưa thuộc dự án → nhóm cuối). Đang nhóm thì tắt kéo xếp epic.
  function renderEpicList(list: Epic[]) {
    if (!groupOn) return list.map(renderEpicBlock);
    const projectOf = new Map<string, string>();
    for (const p of projectSummaries) for (const id of p.epicIds ?? []) projectOf.set(id, p.id);
    const sections: { key: string; project: ProjectSummary | null; epics: Epic[] }[] = [];
    for (const g of groupProjectsByProduct(projectSummaries, vnToday())) {
      for (const p of g.items) {
        const es = list.filter((e) => projectOf.get(e.id) === p.id);
        if (es.length > 0) sections.push({ key: p.id, project: p, epics: es });
      }
    }
    const loose = list.filter((e) => !projectOf.has(e.id));
    if (loose.length > 0) sections.push({ key: "__none__", project: null, epics: loose });
    return sections.map((s) => {
      const collapsed = collapsedProjects.has(s.key);
      const toggle = () => setCollapsedProjects((prev) => { const n = new Set(prev); if (n.has(s.key)) n.delete(s.key); else n.add(s.key); return n; });
      return (
        <div key={`proj-${s.key}`} data-timeline-project-group={s.key}>
          <div className="sticky left-0 z-30 flex flex-wrap items-start gap-x-6 gap-y-2 border-b border-slate-200 bg-slate-50 px-3 py-2" style={{ width: viewportW ?? undefined }}>
            <div className="flex min-w-[200px] max-w-[320px] items-center gap-1.5">
              <button type="button" onClick={toggle} aria-expanded={!collapsed} aria-label={collapsed ? tr("moCacEpicCuaDu") : tr("thuGonCacEpicCua")}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200">
                <ChevronDown size={15} aria-hidden className={collapsed ? "-rotate-90" : ""} />
              </button>
              {s.project ? (
                <Link href={projectHref(spaceId ?? s.project.spaceId, s.project.id)} title={s.project.name} className="line-clamp-2 text-[13px] font-semibold text-slate-900 hover:text-blue-700">{s.project.name}</Link>
              ) : (
                <span className="text-[13px] font-semibold text-slate-600">{tr("chuaThuocDuAn")}</span>
              )}
              <span className="shrink-0 text-[11px] tabular-nums text-slate-500">{tr("epic2", { length: s.epics.length })}</span>
            </div>
            {s.project && (
              <>
                <div className="w-[180px] shrink-0"><TasksCell p={s.project} /></div>
                <div className="w-[300px] max-w-full shrink-0"><TargetsCell p={s.project} /></div>
              </>
            )}
          </div>
          {!collapsed && s.epics.map(renderEpicBlock)}
        </div>
      );
    });
  }

  const view = (
    <div className="space-y-4">
      {/* Filters — Goal là điều khiển chính, đứng đầu. OGS-116: điện thoại (< md) gom mọi ô lọc vào 1 nút "Bộ lọc (n)", bấm mở ngăn
          ngay dưới (như trang Khách hàng); máy tính giữ 1 hàng như cũ. Các ô lọc chỉ dựng 1 lần (CSS đổi bố cục theo cỡ màn). */}
      <div className="rounded-xl border border-slate-200/60 bg-white p-3 shadow-none">
        <div className="flex items-center gap-2 md:hidden">
          <FilterButton open={filtersOpen} count={filterCount} onToggle={() => setFiltersOpen((v) => !v)} controls={filterPanelId} />
          <span className="ml-auto text-[12px] text-slate-500">{tr("epicsItems", { length: filteredEpics.length, length2: filteredItems.length })}</span>
        </div>
        <div
          id={filterPanelId}
          data-timeline-filters
          className={`${filtersOpen ? "mt-3 grid grid-cols-1 gap-2 border-t border-slate-100 pt-3" : "hidden"} max-md:[&>button]:h-11 max-md:[&>button]:w-full max-md:[&>button]:max-w-none max-md:[&>button]:justify-between max-md:[&>button]:text-[14px] md:mt-0 md:flex md:flex-wrap md:items-center md:gap-3 md:border-t-0 md:pt-0`}
        >
        {projectPicker && (
          <CustomSelect variant="filter" label={tr("duAn")} value={projectPicker.selectedId ?? "all"} onChange={setProjectParam} options={[{ value: "all", label: tr("tatCaDuAn") }, ...projectPicker.projects.map((p) => ({ value: p.id, label: p.name }))]} />
        )}
        {canGroup && (
          <button type="button" onClick={toggleGroupByProject} aria-pressed={groupByProject} data-timeline-group-by-project
            className={`h-8 rounded-lg border px-3 text-[12px] font-medium transition-colors max-md:hidden ${groupByProject ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
            {tr("nhomTheoDuAn")}
          </button>
        )}
        {canViewGoals && (hasGoals || focusOn) && (
          <TimelineGoalPicker goals={pickerGoals} selected={selectedGoal} onChange={setSelectedGoal} open={pickerOpen} onOpenChange={setPickerOpen} epicCounts={epicCounts} health={goalHealth} today={today} />
        )}
        <div className="relative w-full md:w-auto md:min-w-[140px] md:max-w-[200px]">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" className="absolute left-2 top-1/2 -translate-y-1/2" aria-hidden><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
          <Input placeholder={tr("searchTimeline")} aria-label={tr("timTrenTimeline")} value={search} onChange={(e) => setSearch(e.target.value)} className="h-11 pl-7 text-[14px] md:h-8 md:text-[12px]" />
        </div>
        <CustomSelect variant="filter" label={tr("epic")} value={epicFilter} onChange={setEpicFilter} options={[{ value: "all", label: tr("tatCaEpic") }, ...epics.map((e) => ({ value: e.id, label: e.title }))]} />
        <CustomSelect variant="filter" label="PIC" value={assigneeFilter} onChange={setAssigneeFilter} options={[{ value: "all", label: tr("tatCaMoiNguoi") }, ...people.humans.map(assigneeFilterOption), { value: NO_ASSIGNEE, label: tr("chuaGiao") }, ...withAgentGroup(people.agents, assigneeFilterOption)]} />
        {products.length > 0 && (
          <CustomSelect variant="filter" label={tr("sanPham")} value={productFilter} onChange={setProductFilter} options={[{ value: "all", label: tr("tatCaSanPham") }, ...products.map((p) => ({ value: p.id, label: p.name }))]} />
        )}
        {workItemTypes.some((w) => w.name !== "Subtask" && w.name !== "Epic") && (
          <CustomSelect variant="filter" label={tr("loaiCV")} value={workTypeFilter} onChange={setWorkTypeFilter} options={[{ value: "all", label: tr("tatCaLoai") }, ...workItemTypes.filter((w) => w.name !== "Subtask" && w.name !== "Epic").map((w) => ({ value: w.id, label: w.name }))]} />
        )}
        <span className="ml-auto hidden text-[12px] text-slate-500 md:inline">{tr("epicsItems", { length: filteredEpics.length, length2: filteredItems.length })}</span>
        {/* Tuỳ chọn hiển thị (mở / thu gọn epic, epic đã xong) chỉ dùng cho lưới Gantt → chỉ máy tính. */}
        <div className="hidden md:block">
          <TimelineSettingsMenu
            showCompleted={showCompleted}
            onShowCompletedChange={setShowCompleted}
            displayMonths={displayMonths}
            onDisplayMonthsChange={setDisplayMonths}
            focusActive={!!focus}
            onExpandAll={() => (focus ? setCollapsedInFocus(new Set()) : setExpandedEpics(new Set(filteredEpics.map((e) => e.id))))}
            onCollapseAll={() => (focus ? setCollapsedInFocus(new Set(filteredEpics.map((e) => e.id))) : setExpandedEpics(new Set()))}
          />
        </div>
        </div>
        {filtersOpen && (
          <div className="mt-3 flex items-center justify-end gap-2 border-t border-slate-100 pt-2 md:hidden">
            {filterCount > 0 && (
              <button type="button" data-filter-clear onClick={clearFilters} className="os-btn os-btn-sm os-btn-ghost">
                {tr("xoaLoc")}
              </button>
            )}
            <button type="button" onClick={() => setFiltersOpen(false)} className="os-btn os-btn-sm os-btn-secondary">
              {tr("dongBoLoc")}
            </button>
          </div>
        )}
      </div>

      {/* OGS-118: bộ chuyển Người | Agent AI | Tất cả — 1 hàng ngay trên danh sách, ngoài Bộ lọc. */}
      {wk.enabled && wk.switchVisible && (
        <AssigneeKindSwitch value={assigneeKind} onChange={wk.setKind} counts={kindCounts} />
      )}
      {wk.enabled && assigneeKind !== "all" && kindCounts.all > 0 && kindCounts[assigneeKind] === 0 && (
        <WorkKindEmpty kind={assigneeKind} className="rounded-lg border border-dashed border-slate-200 bg-white" />
      )}

      {belowFilters}

      {focus && (
        <TimelineGoalFocusPanel
          goal={focus.goal}
          analysis={focus.analysis}
          noGoalEpicCount={epicCounts.get(NO_GOAL_KEY) ?? 0}
          onFocusEpic={focusEpicRow}
          onClear={() => setSelectedGoal(null)}
        />
      )}

      {/* Điện thoại (< md): danh sách epic thay lưới Gantt (OGS-116). */}
      <TimelineEpicList className="md:hidden" epics={focus ? focus.epics : filteredEpics} onOpen={openEpicPanel} />

      {/* Timeline — lưới Gantt chỉ từ md (gồm điện thoại xoay ngang ≥ md) */}
      <div className="relative hidden overflow-hidden rounded-xl border border-slate-200 bg-white shadow-none md:block">
        <TimelineMonthToolbar nav={nav} busyMonths={busyMonths} />
        <div className="relative">
        {/* Tay kéo đổi độ rộng cột "Work" — nằm NGOÀI vùng cuộn ngang nên luôn dính ở mép cột */}
        <div
          onMouseDown={onLeftResizeDown}
          title={tr("keoDeDoiDoRong")}
          className="group absolute top-0 bottom-0 z-40 w-3 -translate-x-1/2 cursor-col-resize"
          style={{ left: `${leftW}px` }}
        >
          <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-slate-200 transition-colors group-hover:bg-blue-400" />
        </div>
        <div ref={scrollRef} className="overflow-x-auto">
          <div style={{ minWidth: minW }} className="relative transition-none" onMouseLeave={() => setHoverWeek(null)}>
            <TimelineMonthBand scale={scale} leftW={leftW} month={nav.month} />
            {dayZoom ? <TimelineDayGridLines scale={scale} leftW={leftW} areaRef={timelineAreaRef} /> : <TimelineGridLines scale={scale} weekLines={weekLines} leftW={leftW} areaRef={timelineAreaRef} />}
            <TimelineTodayLine scale={scale} leftW={leftW} />
            {/* Cột hover full-height (xuyên header) — NHẠT, chỉ để dóng hàng W/tháng. Ô đang hover tô đậm ở từng dòng. */}
            {hoverWeek && (
              <div className="pointer-events-none absolute top-0 bottom-0 z-20" style={{ left: `${leftW}px`, right: 0 }}>
                <div className="absolute top-0 bottom-0 bg-amber-200/20 ring-1 ring-amber-300/40"
                  style={{ left: `${pctOf(hoverWeek.start, scale)}%`, width: `${pctOf(hoverWeek.end, scale) - pctOf(hoverWeek.start, scale)}%` }} />
              </div>
            )}
            {dayZoom ? <TimelineDayHeader scale={scale} leftW={leftW} zoom={dayZoom} activeMonth={nav.month} /> : <TimelineHeader scale={scale} weekLines={weekLines} leftW={leftW} weekLabels={weekLabels} activeMonth={nav.month} />}

            <div className="relative">
              {/* Lọc theo goal: vạch ngày bắt đầu / ngày mục tiêu xuyên mọi lane + dòng */}
              {focus?.goal && <TimelineGoalMarkers goal={focus.goal} scale={scale} leftW={leftW} />}

              {/* Lọc theo goal: dòng GOAL đầu tiên — thanh goal từ ngày bắt đầu → ngày mục tiêu */}
              {focus?.goal && (
                <TimelineGoalRow goal={focus.goal} scale={scale} leftW={leftW} areaPx={areaPx} plannedStart={focus.analysis?.plannedStart ?? null} today={today} />
              )}

              {/* Sprints + Releases (xem theo goal: chỉ những cái nằm trong khoảng của goal) */}
              <TimelineLanes sprints={sprints} releases={releases} scale={scale} leftW={leftW} planView={!!focus} />

              {/* Epic rows — xem theo goal: epic của goal; goal chưa có epic (hoặc bị lọc hết) → trạng thái trống */}
              {focus ? (
                <>
                  {renderEpicList(focus.epics)}
                  {focus.epics.length === 0 && (
                    <TimelineGoalEmptyRow goal={focus.goal} filtered={focus.totalEpics > 0} spaceId={spaceId} linkableEpics={unlinkedEpics} />
                  )}
                </>
              ) : renderEpicList(filteredEpics)}

              {/* Việc không thuộc epic — dòng thường dưới các epic. Đang kéo 1 việc của epic → hiện vùng thả để bỏ khỏi epic. */}
              {showOrphans && (
                <>
                  {draggingNestedItem && (
                    <div className={`relative grid border-b border-dashed border-slate-200 transition-colors ${dragOverEpicId === "__none__" ? "bg-slate-200/80" : "bg-slate-50/50"}`}
                      onDragOver={(e) => { e.preventDefault(); setDragOverEpicId("__none__"); }}
                      onDragLeave={() => { if (dragOverEpicId === "__none__") setDragOverEpicId(null); }}
                      onDrop={(e) => { if (draggingItemId) { e.preventDefault(); handleReparent(draggingItemId, null); } }}
                      style={{ gridTemplateColumns: `${leftW}px 1fr` }}>
                      <div className="sticky left-0 z-30 border-r border-slate-100 bg-white px-3 py-2 text-[11px] font-medium text-slate-500">{tr("thaVaoDayDeBo")}</div>
                      <div />
                    </div>
                  )}
                  {orphanItems.map((item) => renderItemRow(item, false))}
                </>
              )}

              {!focus && filteredEpics.length === 0 && orphanItems.length === 0 && (
                <div className="flex h-[200px] items-center justify-center text-[13px] text-slate-500">{nav.onlyInMonth ? tr("khongCoEpicViecNao", { value: monthTitle(nav.month) }) : tr("noItemsWithDatesFound")}</div>
              )}
            </div>

            {/* + Create Epic — dính trái, rộng bằng khung: lưới tự cuộn tới tháng đang xem vẫn thấy nút */}
            {!canCreateItems ? null : creatingEpic ? (
              <div className="sticky left-0 z-30 flex items-center gap-2 border-t border-slate-200 bg-white px-3 py-2.5" style={{ width: viewportW ?? undefined }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="2" strokeLinecap="round" className="shrink-0"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
                <input autoFocus placeholder={tr("epicTitle")} value={newEpicTitle} onChange={(e) => setNewEpicTitle(e.target.value)}
                  onKeyDown={(e) => { if (isSubmitEnter(e)) handleCreateEpic(); if (e.key === "Escape") setCreatingEpic(false); }}
                  className="flex-1 h-8 rounded-md border border-slate-200 bg-white px-3 text-[13px] placeholder:text-slate-500 focus:border-violet-400 focus:outline-none" />
                <button onClick={handleCreateEpic} disabled={!newEpicTitle.trim()} className="rounded-md bg-violet-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-violet-700 disabled:opacity-40">{tr("create")}</button>
                <button onClick={() => setCreatingEpic(false)} className="text-[11px] text-slate-500 hover:text-slate-700">{tr("cancel")}</button>
              </div>
            ) : (
              <button onClick={() => { setCreatingEpic(true); setNewEpicTitle(""); }} style={{ width: viewportW ?? undefined }}
                className="sticky left-0 z-30 flex items-center gap-2 border-t border-dashed border-slate-200 bg-white px-3 py-2.5 text-[12px] font-medium text-slate-500 hover:text-violet-600 hover:bg-violet-50 transition-colors w-full">
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                {tr("createEpic")}
                {focus?.goal && <span className="font-normal text-slate-500">{tr("ganGoalDangXem")}</span>}
              </button>
            )}
          </div>
        </div>
        </div>
      </div>

      {goalLinkEpic && <TimelineGoalLinkDialog epic={goalLinkEpic} onClose={() => setGoalLinkEpic(null)} />}

      {/* Side panel — item or epic */}
      <SidePanel open={panelOpen} onClose={() => { setPanelOpen(false); setPanelItem(null); setPanelEpic(null); }}
        title={panelEpic ? (() => {
          const epicKey = panelEpic.taskCode ?? null;
          return (
            <div className="flex items-center gap-1.5 text-[12px]">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="2.5" strokeLinecap="round" className="shrink-0"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
              {epicKey ? <span className="font-mono font-semibold text-blue-600">{epicKey}</span> : <span className="font-semibold truncate max-w-[200px]">{panelEpic.title}</span>}
            </div>
          );
        })() : panelItem ? (() => {
          const item = panelItem as unknown as { id: string; taskNumber: number | null; taskCode?: string | null; workItemType: Parameters<typeof WorkItemTypeIcon>[0]["type"]; parent: { id: string; title: string; taskNumber: number | null; taskCode?: string | null } | null };
          const parent = item.parent;
          // OGS-331: chỉ TASK-#### (không khoá KEY-n).
          const parentKey = parent?.taskCode ?? null;
          const itemKey = item.taskCode ?? null;
          return (
            <div className="flex items-center gap-1.5 text-[12px]">
              {parent ? (
                <>
                  <button onClick={() => openEpicPanel(parent.id)} className="flex items-center gap-1 text-blue-600 hover:underline" title={parent.title}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="2.5" strokeLinecap="round" className="shrink-0"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
                    {parentKey ? <span className="font-mono font-semibold">{parentKey}</span> : <span className="font-semibold truncate max-w-[140px]">{parent.title}</span>}
                  </button>
                  <span className="text-slate-300">/</span>
                </>
              ) : (
                <>
                  <div className="relative">
                    <button onClick={() => setEpicPickerOpen((p) => !p)} className="flex items-center gap-1.5 rounded px-1.5 py-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-colors">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M12 20h9" /><path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
                      <span className="font-medium">{tr("addParent")}</span>
                    </button>
                    {epicPickerOpen && (
                      <>
                        <button type="button" aria-hidden tabIndex={-1} className="fixed inset-0 z-40 cursor-default" onClick={() => setEpicPickerOpen(false)} />
                        <div className="absolute left-0 top-full z-50 mt-1 w-[220px] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
                          <EpicPickerMenu
                            epics={epics}
                            currentId={null}
                            onClose={() => setEpicPickerOpen(false)}
                            onPick={async (id) => {
                              setEpicPickerOpen(false);
                              if (!id) return;
                              await updateWorkItem(item.id, { parentId: id });
                              await openItemPanel(item.id);
                              router.refresh();
                            }}
                          />
                        </div>
                      </>
                    )}
                  </div>
                  <span className="text-slate-300">/</span>
                </>
              )}
              <div className="flex items-center gap-1">
                <WorkItemTypeIcon type={item.workItemType} size={13} />
                {itemKey && <span className="font-mono font-semibold text-blue-600">{itemKey}</span>}
              </div>
            </div>
          );
        })() : tr("detail")}
        width="w-full sm:w-[45vw] sm:min-w-[480px]">
        {panelLoading ? (
          <div className="p-5 space-y-4"><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-32 animate-pulse rounded-lg bg-slate-100" /></div>
        ) : panelEpic ? (
          <EpicDetailPanel epic={panelEpic as unknown as Parameters<typeof EpicDetailPanel>[0]["epic"]} members={members} products={products} spaceId={spaceId ?? ""} onOpenItem={openItemPanel}
            onDeleted={() => { setPanelOpen(false); setPanelItem(null); setPanelEpic(null); }} />
        ) : panelItem ? (
          <WorkItemDetailPanel item={panelItem as unknown as Parameters<typeof WorkItemDetailPanel>[0]["item"]} members={members} epics={epics.map((e) => ({ id: e.id, title: e.title }))} workItemTypes={workItemTypes} sprints={sprints.map((s) => ({ id: s.id, name: s.name }))} releases={releases.map((r) => ({ id: r.id, name: r.name }))} spaceId={spaceId ?? ""} spaceKey={spaceKey} onOpenItem={openItemPanel}
            onDeleted={() => { setPanelOpen(false); setPanelItem(null); setPanelEpic(null); }} />
        ) : null}
      </SidePanel>
      {deleteEpicDialog}
      {unlinkEpicDialog}
      {/* Thanh hàng loạt nổi (không đẩy lưới khi tick / kéo): điện thoại nằm TRÊN thanh điều hướng dưới (mobile-nav ~56px). */}
      {selectedItemIds.size > 0 && !draggingItemId && !panelOpen && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[76px] z-50 flex justify-center px-3 md:bottom-6">
          <div role="toolbar" aria-label={tr("thaoTacVoiCacViec")} data-timeline-bulk-bar
            className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 shadow-[0_4px_16px_-4px_color-mix(in_oklab,var(--brand-500)_35%,transparent)]">
            <span className="text-[12px] font-semibold text-blue-700">{tr("daChonViec", { size: selectedItemIds.size })}</span>
            {canDeleteItems && (
              <button type="button" disabled={bulkDeleting} onClick={() => requestBulkDelete(Array.from(selectedItemIds))}
                className="min-h-[32px] rounded-md bg-red-600 px-3 text-[12px] font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60">
                {bulkDeleting ? tr("dangXoa") : tr("xoa")}
              </button>
            )}
            <button type="button" disabled={bulkDeleting} onClick={() => setSelectedItemIds(new Set())}
              className="min-h-[32px] rounded-md border border-slate-200 bg-white px-3 text-[12px] font-medium text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60">
              {tr("boChon")}
            </button>
          </div>
        </div>
      )}
      {bulkDeleteDialog}
      {studioEpicId && spaceId && (
        <TaskCreateStudio
          context={{
            source: projectId ? "project" : "kanban",
            spaceId,
            // Lộ trình của 1 dự án: Epic là nhóm việc của dự án → gửi dự án + nhóm (máy chủ kiểm nhóm thuộc dự án); không thì Epic cha cùng space.
            ...(projectId ? { projectId, epicId: studioEpicId } : { parentId: studioEpicId }),
            placeLabel: epics.find((e) => e.id === studioEpicId)?.title ?? null,
          }}
          projectId={projectId}
          spaceFromContext
          notify
          onClose={() => setStudioEpicId(null)}
          onCreated={(created) => {
            keepVisible(created.id);
            setExpandedEpics((prev) => new Set(prev).add(studioEpicId));
          }}
          legacy={() => <StudioLegacySwitch run={() => { startInlineChild(studioEpicId); setStudioEpicId(null); }} />}
        />
      )}
    </div>
  );
  // Timeline dự án: người duyệt (canReview) có nút Duyệt / Góp ý / Bỏ trên dòng PO đề xuất; người khác chỉ thấy chip.
  return planReview ? (
    <PlanReviewProvider projectId={planReview.projectId} enabled={planReview.canReview}>{view}</PlanReviewProvider>
  ) : view;
}
