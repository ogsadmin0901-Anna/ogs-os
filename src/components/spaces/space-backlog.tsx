"use client";

import { useState, useCallback, useEffect, useMemo, useTransition, lazy, Suspense } from "react";
import { collectWorkStages, type WorkStageView } from "@/lib/work-stage-model";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { toastActionError } from "@/lib/toast-helpers";
import { createWorkItem, updateWorkItem, updateSubtask, getWorkItem, bulkMoveToSprintAction, bulkUpdateStatusAction, reorderBacklog, moveAndReorderBacklog } from "@/actions/work-items";
import { moveToSprint, completeSprint, startSprint } from "@/actions/sprints";
import { Input } from "@/components/ui/input";
import { SidePanel } from "@/components/side-panel";
// Lazy — pulls the @tiptap rich-text editor; only mounts inside the side panel after fetch.
const WorkItemDetailPanel = lazy(() => import("@/components/spaces/work-item-detail-panel").then((m) => ({ default: m.WorkItemDetailPanel })));
const SubtaskDetailPanel = lazy(() => import("@/components/spaces/subtask-detail-panel").then((m) => ({ default: m.SubtaskDetailPanel })));
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { BacklogRow } from "@/components/spaces/backlog-row";
import { EpicPickerMenu } from "@/components/spaces/epic-picker-menu";
import { QuickCreateTypePicker } from "@/components/spaces/quick-create-type-picker";
import { BacklogFilterBar } from "@/components/spaces/backlog-filter-bar";
import { SpaceWorkFilterBar, WorkFilterSection } from "@/components/spaces/space-work-filter-bar";
import { SprintEditDialog } from "@/components/spaces/sprint-edit-dialog";
import { SprintCreateInline } from "@/components/spaces/sprint-create-inline";
import { SprintBulkCreateDialog } from "@/components/spaces/sprint-bulk-create-dialog";
import { useBacklogFilters } from "@/hooks/use-backlog-filters";
import { useBulkDelete } from "@/components/spaces/use-bulk-delete";
import { useSpaceCan, useSpaceCanOn, type ItemOwners } from "@/components/spaces/space-permissions-context";
import { ALL, collectAssignees, collectManagers, collectProducts, countActiveFilters, matchesBacklogFilters, NO_PRODUCT, NO_SPRINT, type BacklogFilters } from "@/lib/backlog-filter";
import { groupWorkByProject, projectOfEpicMap } from "@/lib/space-work-filter";
import { vnToday } from "@/lib/calendar-time";
import { sprintStartState } from "@/lib/sprint-naming";
import { openSprints } from "@/lib/backlog-sections";
import { agentsLast, withAgentFlags } from "@/lib/people-options";
import { managerIdForCreate, NewItemManagerPicker } from "@/components/spaces/work-item-manager-field";
import { usesManager } from "@/lib/work-item-manager-model";
import { WORK_ITEM_STATUSES, statusBadge } from "@/lib/work-item-status";
import { useTranslations } from "next-intl";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { resolveListState } from "@/lib/screen-state-model";
import { QuickCreateExtraSection } from "@/components/quick-create/quick-create-extra-fields";
import { StudioLegacySwitch, TaskCreateStudio } from "@/components/create-studio/task-create-studio";
import { compactFormActive, compactToggleKind, isCompactWorkItem } from "@/lib/work-item-compact-form-model";
import { EMPTY_QUICK_CREATE_EXTRA, quickCreateExtraBlocked, quickCreateExtraInput, type QuickCreateExtra } from "@/lib/quick-create-extra";
import { AssigneeKindSwitch, WorkKindGroupHeader, workKindEmptyText } from "@/components/work-kind/assignee-kind-switch";
import { useWorkKind } from "@/components/work-kind/use-assignee-kind";
import { countByWorkKind, defaultAssigneeKind, splitByWorkKind, WORK_KIND_GROUPS, type AssigneeKind, type WorkKindContext } from "@/lib/work-kind/work-kind-model";
import { useMediaQuery } from "@/components/spaces/calendar/calendar-hooks";
import { Switch } from "@/components/ui/switch";
import { BACKLOG_MOBILE_QUERY, foldEmptySection, visibleOnMobile } from "@/lib/backlog-mobile-model";
import { backlogMoveOrder, visibleNeighbors, type MoveDirection } from "@/lib/backlog-move-model";
import { BACKLOG_IDS_MAX } from "@/lib/backlog-limits";
import { spaceFrameOf } from "@/lib/spaces/space-frame-model";

interface WorkItemType { id: string; name: string; icon: string; color: string }
interface Story extends ItemOwners {
  id: string; title: string; status: string; priority: string; points: number;
  taskNumber: number | null; sprintId: string | null; estimate: number | null;
  deadline: Date | string | null;
  workItemType: WorkItemType | null;
  /** Epic cha — product của epic là sản phẩm "thực" của việc (bộ lọc Sản phẩm). */
  parent: { id: string; title: string; product?: { id: string; name: string } | null } | null;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  /** Người phụ trách (bộ lọc "Người phụ trách" / chip "Của tôi"). */
  manager?: { id: string; name: string; avatarUrl?: string | null } | null;
  release: { id: string; name: string } | null;
  product?: { id: string; name: string } | null;
  goal?: { id: string; title: string } | null;
  // CRM/Deal fields
  dealValue?: number | null;
  currency?: string | null;
  stageId?: string | null;
  customerId?: string | null;
  stage?: { id: string; name: string; color?: string } | null;
  customer?: { id: string; name: string; company?: string | null } | null;
  /** Giai đoạn tính ra (getWorkItems) — chip cạnh tiêu đề + bộ lọc Giai đoạn. */
  workStage?: WorkStageView | null;
  _count: { subtasks: number }; subtasks: { id: string; title: string; description: string | null; status: string; priority: string; estimate: number | null; timeSpent: number; timeRemaining: number | null; points: number; taskNumber: number | null; deadline: Date | string | null; createdAt: Date; assignee: { id: string; name: string } | null; reporter: { id: string; name: string } | null; manager?: { id: string; name: string; avatarUrl?: string | null } | null }[];
}
interface Sprint {
  id: string; name: string; status: string; goal: string | null;
  startDate: Date | string | null; endDate: Date | string | null;
  createdAt?: Date | string;
  productGoals?: { productId: string; goal: string; product: { name: string } }[];
  workItems: { id: string; status: string; points: number }[];
}
// isAgent = bot AI → ô người làm xếp vào nhóm "Agent" dưới người thật (src/lib/people-options.ts).
interface Member { id: string; name: string; avatarUrl?: string | null; isAgent?: boolean }
interface Epic { id: string; title: string; status: string }
interface Release { id: string; name: string; status: string; workItems: { id: string }[] }


/** Đổi trạng thái hàng loạt: mọi trạng thái trừ Bị chặn (cần lý do từng việc). */
const BULK_STATUSES = WORK_ITEM_STATUSES.filter((s) => s !== "BLOCKED");

const PRIORITY_ICON: Record<string, { icon: string; color: string }> = {
  HIGH: { icon: "↑", color: "text-red-500" },
  MEDIUM: { icon: "=", color: "text-amber-500" },
  LOW: { icon: "↓", color: "text-blue-400" },
};

/** Người làm của việc — phân loại Người / Agent AI (OGS-118). Ngoài component để ổn định. */
const storyAssigneeId = (s: { assignee: { id: string } | null }) => s.assignee?.id;

function formatEstimate(hours: number | null): string {
  if (!hours) return "0m";
  if (hours < 1) return `${Math.round(hours * 60)}m`;
  return `${hours}h`;
}

/** OGS-284: cách nhóm của Danh sách (mặc định theo Dự án). */
type ListGroupMode = "project" | "epic" | "none";

export function SpaceBacklog({ workItems, sprints, members, epics, releases, workItemTypes = [], stages = [], customers = [], spaceId, spaceKey, currentUserId = null, initialFilters, projects = [], workKind = null, spaceType = null, viewerIsAdmin = false, projectMode = false }: {
  workItems: Story[]; sprints: Sprint[]; members: Member[]; epics: Epic[]; releases: Release[];
  workItemTypes?: WorkItemType[];
  /** Space CRM: pipeline stage (backlog chia mục theo stage) + khách hàng (ô Customer của deal). Rỗng = space Scrum. */
  stages?: { id: string; name: string; color?: string }[];
  customers?: { id: string; name: string; company?: string | null }[];
  spaceId: string; spaceKey: string;
  currentUserId?: string | null;
  /** Bộ lọc đọc từ URL ở server (giữ lọc khi reload / chia sẻ link). */
  initialFilters?: BacklogFilters;
  /** Dự án của space (kèm epicIds) để nhóm việc theo dự án; rỗng = không hiện nút Dự án. */
  projects?: { id: string; name: string; epicIds: string[] }[];
  /** OGS-118: bộ chuyển Người / Agent AI / Tất cả (null = không có — space CRM). */
  workKind?: WorkKindContext | null;
  /** OGS-132: loại space (CRM → Task tạo mới ở form gọn) + người xem là Admin hệ thống (nút "Hiện trường nâng cao"). */
  spaceType?: string | null;
  viewerIsAdmin?: boolean;
  /**
   * OGS-284: tab "Danh sách" của space loại Dự án — 1 danh sách việc gọn (không còn khối sprint), bộ lọc chung SpaceWorkFilterBar (chip
   * Tất cả · Hôm nay · Của tôi · Trễ hạn + nút Lọc), mặc định nhóm theo Dự án ("Chưa có dự án" cuối). Sprint chỉ còn là 1 bộ lọc; bắt đầu /
   * hoàn thành / mục tiêu / tạo sprint ở menu ⋯ cạnh nút Lọc. Space CRM: false (giữ màn cũ theo giai đoạn).
   */
  projectMode?: boolean;
}) {
  const tlWorkStatus = useTranslations("common.workStatus");
  const tr = useTranslations("components.spaces.spaceBacklog");
  const tl = useTranslations("components.spaces.spaceWorkList");
  const tWorkKind = useTranslations("components.workKind");
  const router = useRouter();
  // Nút ghi theo vai trò của space (server vẫn kiểm lại): Người xem không thấy Create / sprint actions.
  const can = useSpaceCan(spaceId);
  const canOn = useSpaceCanOn(spaceId);
  const canCreateItems = can("issue.create");
  // Thanh thao tác hàng loạt: ai sửa được ít nhất việc của mình. Ô chọn của từng dòng chỉ bật trên việc sửa được
  // (BacklogRow) → lựa chọn của Thành viên chỉ gồm việc của mình; server kiểm lại TỪNG việc (assertCanEditIds).
  const canEditItems = can("issue.edit") || can("issue.edit_own");
  // Xoá nhiều (EXC-1729): nút Xoá chỉ hiện với người có quyền xoá — server vẫn kiểm từng việc.
  const canDeleteItems = can("issue.delete") || can("issue.delete_own");
  const canManageSprints = can("sprint.manage");
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverSection, setDragOverSection] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; pos: "above" | "below" } | null>(null);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [createSection, setCreateSection] = useState<string | null>(null);
  // OGS-369: "+ Tạo" (không phải mục giai đoạn Deal của CRM) mở form Tạo việc chung — vào sprint của mục / sprint đang lọc. Cờ createStudio.task
  // tắt → dòng tạo nhanh cũ ngay trong mục (StudioLegacySwitch).
  const [studioAt, setStudioAt] = useState<{ sectionId: string; sprintId: string | null } | null>(null);
  const [createTitle, setCreateTitle] = useState("");
  const [createTypeId, setCreateTypeId] = useState<string>(workItemTypes[0]?.id ?? "");
  // Người phụ trách của việc tạo nhanh (chưa giao ai → mặc định người tạo). undefined = chưa đụng → server tự điền.
  const [createManager, setCreateManager] = useState<string | undefined>(undefined);
  // Mục "Thêm thông tin" của ô tạo nhanh (OGS-84) — cùng các ô với hộp Tạo nhanh.
  const [createExtra, setCreateExtra] = useState<QuickCreateExtra>(EMPTY_QUICK_CREATE_EXTRA);
  const createUsesManager = stages.length === 0 && usesManager(workItemTypes.find((t) => t.id === createTypeId)?.name);
  const [creating, setCreating] = useState(false);
  // OGS-132: Task tạo ở space CRM (chưa có người làm) → form gọn: ẩn "Giờ công dự kiến" (không gửi lên). Admin hiện lại được.
  const createCompactRule = isCompactWorkItem({ typeName: createTypeName() }, { type: spaceType, key: spaceKey }, null);
  const [createShowAdvanced, setCreateShowAdvanced] = useState(false);
  const createCompact = compactFormActive(createCompactRule, createShowAdvanced);
  // OGS-152: người tạo (không phải Admin) mở lại ô ẩn bằng "Thêm trường"; Admin giữ "Hiện trường nâng cao".
  const createToggleKind = compactToggleKind(createCompactRule, { isSystemAdmin: viewerIsAdmin, canEdit: true });
  /** Loại việc ô tạo nhanh sẽ tạo — như handleCreate: space có stage → Deal, không thì loại đang chọn. */
  function createTypeName(): string | null {
    const typeId = stages.length > 0
      ? (workItemTypes.find((t) => t.name.toLowerCase() === "deal")?.id ?? workItemTypes[0]?.id)
      : createTypeId;
    return workItemTypes.find((t) => t.id === typeId)?.name ?? null;
  }

  // Inline edit
  const [editingField, setEditingField] = useState<string | null>(null);

  async function handleInlineEdit(workItemId: string, field: string, value: string) {
    setEditingField(null);
    try {
      const data: Record<string, unknown> = {};
      if (field === "points") data.points = value ? parseInt(value) : 0;
      else if (field === "estimate") data.estimate = value ? parseFloat(value) : null;
      else if (field === "status") data.status = value;
      else if (field === "parentId") data.parentId = value || null;
      else if (field === "assigneeId") data.assigneeId = value || null;
      else if (field === "priority") data.priority = value;
      else if (field === "typeId") data.typeId = value || null;
      await updateWorkItem(workItemId, data);
      router.refresh();
    } catch (err) { toastActionError(err); }

  }

  async function handleSubtaskEdit(subtaskId: string, field: string, value: string) {
    setEditingField(null);
    try {
      const data: Record<string, unknown> = {};
      if (field === "status") data.status = value;
      else if (field === "estimate") data.estimate = value ? parseFloat(value) : null;
      else if (field === "assigneeId") data.assigneeId = value || null;
      await updateSubtask(subtaskId, data);
      router.refresh();
    } catch (err) { toastActionError(err); }
  }

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkAction, setBulkAction] = useState(false);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }, []);
  function selectAll(list: Story[]) {
    setSelectedIds((prev) => { const n = new Set(prev); list.forEach((s) => { if (canOn("issue.edit", s)) n.add(s.id); }); return n; });
  }
  function deselectAll() { setSelectedIds(new Set()); }
  const { request: requestBulkDelete, busy: bulkDeleting, dialog: bulkDeleteDialog } = useBulkDelete(() => {
    setSelectedIds(new Set());
    router.refresh();
  });

  async function bulkMoveToSprint(sprintId: string | null) {
    const ids = Array.from(selectedIds);
    try {
      await bulkMoveToSprintAction(ids, sprintId);
      toast.success(tr("movedN", { count: ids.length })); setSelectedIds(new Set()); router.refresh();
    } catch (err) { toastActionError(err); }
  }

  async function bulkChangeStatus(status: string) {
    const ids = Array.from(selectedIds);
    try {
      await bulkUpdateStatusAction(ids, status);
      toast.success(tr("updatedN", { count: ids.length })); setSelectedIds(new Set()); router.refresh();
    } catch (err) { toastActionError(err); }
  }
  const [groupByEpic, setGroupByEpic] = useState(false);
  const [groupByProject, setGroupByProject] = useState(false);
  // OGS-284: Danh sách mặc định nhóm theo Dự án (space chưa có dự án → không nhóm).
  const [groupMode, setGroupMode] = useState<ListGroupMode>(projects.length > 0 ? "project" : "none");
  const [sprintMenuId, setSprintMenuId] = useState<string | null>(null);
  const [editSprint, setEditSprint] = useState<Sprint | null>(null);
  const [creatingSprint, setCreatingSprint] = useState(false);
  const [bulkSprintOpen, setBulkSprintOpen] = useState(false);

  // Side panel
  const [panelItem, setPanelItem] = useState<Awaited<ReturnType<typeof getWorkItem>> | null>(null);
  const [panelSubtask, setPanelSubtask] = useState<{ id: string; title: string; description?: string | null; status: string; priority?: string; estimate: number | null; points?: number; taskNumber?: number | null; aiState?: string | null; deadline?: Date | string | null; createdAt?: Date; assignee: { id: string; name: string } | null; reporter?: { id: string; name: string } | null; manager?: { id: string; name: string; avatarUrl?: string | null } | null; parentStoryId: string; parentTitle: string; parentTaskNumber?: number | null; parentTaskCode?: string | null; parentOwners?: ItemOwners; parentManager?: { id: string; name: string } | null; spaceKey?: string } | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelLoading, setPanelLoading] = useState(false);
  const [epicPickerOpen, setEpicPickerOpen] = useState(false);

  const openItemPanel = useCallback(async (workItemId: string) => {
    setPanelSubtask(null);
    setPanelLoading(true); setPanelOpen(true);
    try { setPanelItem(await getWorkItem(workItemId)); }
    catch { setPanelOpen(false); }
    finally { setPanelLoading(false); }
  }, []);

  const openSubtaskPanel = useCallback((subtask: { id: string; title: string; description?: string | null; status: string; priority?: string; estimate: number | null; points?: number; taskNumber?: number | null; aiState?: string | null; deadline?: Date | string | null; createdAt?: Date; assignee: { id: string; name: string } | null; reporter?: { id: string; name: string } | null; manager?: { id: string; name: string; avatarUrl?: string | null } | null }, parentStoryId: string, parentTitle: string, parentTaskNumber?: number | null, parent?: ItemOwners & { manager?: { id: string; name: string } | null; taskCode?: string | null }) => {
    // Chủ của việc cha → panel subtask biết "việc cha của mình" (sửa / xoá được subtask).
    const parentOwners = { reporterId: parent?.reporterId ?? null, assigneeId: parent?.assigneeId ?? null, ownerId: parent?.ownerId ?? null };
    setPanelSubtask({ ...subtask, parentStoryId, parentTitle, parentTaskNumber, parentTaskCode: parent?.taskCode ?? null, parentOwners, parentManager: parent?.manager ?? null, spaceKey: spaceKey });
    setPanelItem(null);
    setPanelOpen(true);
  }, [spaceKey]);

  // Filters (state + đồng bộ URL) — logic khớp ở lib/backlog-filter (AND giữa các bộ lọc).
  const filterState = useBacklogFilters(initialFilters, currentUserId);
  const { filters } = filterState;
  // OGS-118: bộ chuyển Người / Agent AI / Tất cả — lọc SAU bộ lọc thường; số trên nút = số việc qua bộ lọc thường.
  const wk = useWorkKind(workKind, "backlog", spaceId, workItems, storyAssigneeId);
  const { kind: assigneeKind, kindOf: kindOfStory } = wk;
  const isFiltering = countActiveFilters(filters) > 0 || (workKind !== null && wk.switchVisible && wk.kind !== "all");
  // OGS-284: lọc Dự án (qua Epic cha) + chip Hôm nay / Trễ hạn (hôm nay giờ VN, tính 1 lần khi mở trang).
  const projectOfEpic = useMemo(() => projectOfEpicMap(projects), [projects]);
  const today = useMemo(() => vnToday(), []);
  const matchCtx = useMemo(() => ({ projectOfEpic: projects.length > 0 ? projectOfEpic : undefined, today }), [projects.length, projectOfEpic, today]);
  // OGS-290: mục theo giai đoạn / Việc chưa xếp trên điện thoại (≤ 900px) — bỏ 3 chip ước lượng, mặc định ẩn việc Xong / Huỷ (công tắc
  // "Hiện việc đã xong / đã huỷ"), dòng việc gọn (BacklogRow mobileLine), nhóm rỗng thu còn 1 dòng. Máy tính giữ nguyên (lib/backlog-mobile-model.ts).
  const isMobile = useMediaQuery(BACKLOG_MOBILE_QUERY, false);
  const [showClosed, setShowClosed] = useState(false);
  const [openedEmpty, setOpenedEmpty] = useState<Set<string>>(new Set());
  const mobileLine = useMemo(() => ({ today }), [today]);

  // Sản phẩm (theo epic) + người phụ trách + loại công việc xuất hiện trong backlog (dựng bộ lọc).
  const productOptions = useMemo(() => collectProducts(workItems), [workItems]);
  // Bot AI đang làm việc nào đó cũng lọc được — xếp sau người thật.
  // Giai đoạn có trong backlog (bộ lọc Giai đoạn) + Người phụ trách: chỉ space Scrum (CRM là deal — không có 2 ô này).
  const stageOptions = useMemo(() => (stages.length === 0 ? collectWorkStages(workItems) : []), [stages.length, workItems]);
  const managerOptions = useMemo(() => (stages.length === 0 ? collectManagers(workItems, currentUserId) : undefined), [stages.length, workItems, currentUserId]);
  const assigneeOptions = useMemo(() => agentsLast(withAgentFlags(collectAssignees(members, workItems, currentUserId), members)), [members, workItems, currentUserId]);
  const workTypeOptions = useMemo(() => {
    // Subtask = sub-item mặc định của US/Task, Epic = container — không phải loại CV chọn lọc.
    const m = new Map<string, string>();
    for (const s of workItems) {
      const t = s.workItemType;
      if (t && t.name !== "Subtask" && t.name !== "Epic") m.set(t.id, t.name);
    }
    return [...m.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [workItems]);

  // Luật chia mục dùng chung với API app (lib/backlog-sections.ts — EXC-1466).
  const activeSprints = useMemo(() => openSprints(sprints), [sprints]);
  const backlogStories = useMemo(() => workItems.filter((s) => !s.sprintId), [workItems]);
  // Việc thuộc các section ĐANG VẼ: Backlog + sprint chưa hoàn thành (việc nằm trong sprint COMPLETED không có section
  // nào → không tính vào Estimate, không chọn hàng loạt được).
  const sectionPool = useMemo(() => {
    // CRM: mục theo stage (+ Unassigned).
    if (stages.length > 0) {
      const stageIds = new Set(stages.map((st) => st.id));
      return workItems.filter((s) => !s.stageId || stageIds.has(s.stageId));
    }
    // OGS-284: Danh sách lọc đúng 1 sprint → mọi việc của sprint đó (kể cả sprint đã hoàn thành). Ô tìm có chữ (Danh sách gộp
    // trang Tìm kiếm cũ, link /search?q=…) → tìm trên mọi việc, kể cả việc thuộc sprint đã hoàn thành.
    if (projectMode && filters.sprintId !== ALL && filters.sprintId !== NO_SPRINT) return workItems;
    if (projectMode && filters.query.trim() !== "") return workItems;
    const openSprintIds = new Set(activeSprints.map((sp) => sp.id));
    return workItems.filter((s) => !s.sprintId || openSprintIds.has(s.sprintId));
  }, [stages, workItems, activeSprints, projectMode, filters.sprintId, filters.query]);

  // Pre-aggregate estimate totals per story list once — avoids re-reducing on every
  // unrelated re-render (e.g. search keystroke). Keyed on the raw workItems data.
  const sectionEstimate = useCallback((list: Story[]) => {
    let total = 0;
    let done = 0;
    for (const st of list) {
      const est = st.estimate ?? 0;
      total += est;
      if (st.status === "DONE") done += est;
    }
    return { total, done };
  }, []);

  function toggleSection(id: string) {
    setCollapsedSections((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }
  const toggleExpand = useCallback((id: string) => {
    setExpandedRows((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }, []);

  const filterStoriesBase = useCallback((list: Story[]): Story[] =>
    list.filter((s) => s.workItemType?.name.toLowerCase() !== "epic" && matchesBacklogFilters(s, filters, spaceKey, matchCtx)),
  [filters, spaceKey, matchCtx]);
  const filterStories = useCallback((list: Story[]): Story[] => {
    const base = filterStoriesBase(list);
    return assigneeKind === "all" ? base : base.filter((s) => kindOfStory(s) === assigneeKind);
  }, [filterStoriesBase, assigneeKind, kindOfStory]);
  const kindCounts = useMemo(() => countByWorkKind(filterStoriesBase(sectionPool), kindOfStory), [filterStoriesBase, sectionPool, kindOfStory]);
  // Việc đang hiện (qua bộ lọc, trong các section đang vẽ — kể cả section đang thu gọn).
  const visibleStories = useMemo(() => filterStories(sectionPool), [filterStories, sectionPool]);
  // 5 trạng thái dùng chung (OGS-167): chưa có việc nào trong các mục đang vẽ → "Chưa có dữ liệu"; bộ lọc thường ra rỗng → "Không có
  // kết quả" + Xoá bộ lọc. Bộ chuyển Người / Agent AI có câu rỗng riêng trong từng mục (workKindEmptyText).
  const listState = useMemo(
    () => resolveListState(sectionPool.length, filterStoriesBase(sectionPool).length, countActiveFilters(filters) > 0),
    [sectionPool, filterStoriesBase, filters],
  );
  const estimateTotals = useMemo(() => {
    const sum = (list: Story[]) => list.reduce((acc, st) => acc + (st.estimate ?? 0), 0);
    return { shown: formatEstimate(sum(visibleStories)), total: formatEstimate(sum(sectionPool)) };
  }, [visibleStories, sectionPool]);
  // Chọn hàng loạt chỉ giữ việc đang hiện: đổi bộ lọc / dữ liệu tải lại → bỏ chọn việc bị ẩn, để kéo-thả và thanh thao
  // tác hàng loạt không đụng tới việc người dùng không nhìn thấy.
  useEffect(() => {
    const visibleIds = new Set(visibleStories.map((s) => s.id));
    setSelectedIds((prev) => ([...prev].every((id) => visibleIds.has(id)) ? prev : new Set([...prev].filter((id) => visibleIds.has(id)))));
  }, [visibleStories]);


  // Drag
  const onDragStart = useCallback((e: React.DragEvent, id: string) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", id); setDraggingId(id); }, []);
  function onDragOver(e: React.DragEvent, sec: string) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setDragOverSection(sec); }
  function onDragLeave() { setDragOverSection(null); }
  async function onDrop(e: React.DragEvent, sprintId: string | null) {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || draggingId;
    setDraggingId(null); setDragOverSection(null);
    if (!id) return;

    // If dragged item is part of selection, move ALL selected
    const idsToMove = selectedIds.has(id) && selectedIds.size > 1
      ? Array.from(selectedIds)
      : [id];

    const toMove = idsToMove.filter((sid) => {
      const s = workItems.find((st) => st.id === sid);
      return s && s.sprintId !== sprintId;
    });
    if (toMove.length === 0) return;

    try {
      await Promise.all(toMove.map((sid) => moveToSprint(sid, sprintId)));
      toast.success(tr("movedN", { count: toMove.length }));
      setSelectedIds(new Set());
      router.refresh();
    } catch (err) { toastActionError(err); }
  }
  const onDragEnd = useCallback(() => { setDraggingId(null); setDragOverSection(null); setDropTarget(null); }, []);

  const onDragOverRow = useCallback((e: React.DragEvent, targetId: string) => {
    if (!draggingId || draggingId === targetId) return;
    e.preventDefault();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const pos: "above" | "below" = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
    setDropTarget((prev) => (prev?.id === targetId && prev.pos === pos ? prev : { id: targetId, pos }));
  }, [draggingId]);

  const onDropRow = useCallback(async (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const id = e.dataTransfer.getData("text/plain") || draggingId;
    const target = dropTarget;
    setDraggingId(null); setDragOverSection(null); setDropTarget(null);
    if (!id || id === targetId || !target) return;

    const targetStory = workItems.find((s) => s.id === targetId);
    const draggedStory = workItems.find((s) => s.id === id);
    if (!targetStory || !draggedStory) return;
    // OGS-284: Danh sách không còn khối sprint → kéo thả chỉ sắp lại thứ tự trong cùng sprint (đổi sprint ở trường Sprint của việc).
    if (projectMode && draggedStory.sprintId !== targetStory.sprintId) return;

    const idsToMove = selectedIds.has(id) && selectedIds.size > 1 ? Array.from(selectedIds) : [id];

    try {
      // Build new order within the destination section
      const sectionItems = workItems.filter((s) => s.sprintId === targetStory.sprintId && !idsToMove.includes(s.id));
      const targetIdx = sectionItems.findIndex((s) => s.id === targetId);
      const insertAt = target.pos === "above" ? targetIdx : targetIdx + 1;
      const newOrder = [
        ...sectionItems.slice(0, insertAt),
        ...idsToMove.map((sid) => workItems.find((s) => s.id === sid)!).filter(Boolean),
        ...sectionItems.slice(insertAt),
      ].map((s) => s.id);

      // Atomic: sprint move + backlog reorder in single transaction
      const moveIds = draggedStory.sprintId !== targetStory.sprintId ? idsToMove : [];
      await moveAndReorderBacklog(moveIds, targetStory.sprintId, newOrder);
      toast.success(tr("reorderedN", { count: idsToMove.length }));
      setSelectedIds(new Set());
      router.refresh();
    } catch (err) { toastActionError(err); }
  }, [draggingId, dropTarget, workItems, selectedIds, router, projectMode, tr]);

  // OGS-347: nút Lên / Xuống — đổi chỗ với việc liền kề đang hiện trong nhóm, lưu bằng reorderBacklog (như kéo thả), rồi tải lại.
  // Khoá mọi nút Lên / Xuống từ lúc lưu tới khi tải lại xong (bấm liên tục không tính trên dữ liệu cũ).
  const [moveSaving, setMoveSaving] = useState(false);
  const [moveRefreshing, startMoveRefresh] = useTransition();
  const moveBusy = moveSaving || moveRefreshing;
  const onMoveRow = useCallback(async (id: string, neighborId: string, dir: MoveDirection) => {
    if (moveBusy) return;
    const order = backlogMoveOrder(workItems, id, neighborId, dir, BACKLOG_IDS_MAX);
    if (!order) return;
    setMoveSaving(true);
    try {
      await reorderBacklog(order);
      startMoveRefresh(() => router.refresh());
    } catch (err) { toastActionError(err); }
    finally { setMoveSaving(false); }
  }, [moveBusy, workItems, router]);

  /** Mở dòng tạo nhanh cũ ngay trong mục (Deal theo giai đoạn của CRM, hoặc cờ form chung tắt). */
  function openInlineCreate(sectionId: string) {
    setCreateSection(sectionId); setCreateTitle(""); setCreateExtra(EMPTY_QUICK_CREATE_EXTRA); setCreateTypeId(workItemTypes[0]?.id ?? "");
  }
  /** "+ Tạo" của 1 mục: CRM theo giai đoạn tạo Deal → dòng cũ; còn lại → form Tạo việc chung. */
  function openCreate(sectionId: string, sprintId: string | null) {
    if (stages.length > 0) openInlineCreate(sectionId);
    else setStudioAt({ sectionId, sprintId });
  }

  async function handleCreate(sectionId: string | null) {
    if (!createTitle.trim() || quickCreateExtraBlocked(createExtra)) return;
    setCreating(true);
    try {
      // CRM: mục "stage-<id>" / "stage-null" → stageId; loại mặc định = Deal (nếu có).
      let stageId: string | undefined;
      let sprintId: string | null | undefined;
      if (stages.length > 0 && sectionId?.startsWith("stage-")) {
        const id = sectionId.slice(6);
        stageId = id === "null" ? undefined : id;
      } else {
        sprintId = sectionId;
      }
      const typeId = stages.length > 0
        ? (workItemTypes.find((t) => t.name.toLowerCase() === "deal")?.id ?? workItemTypes[0]?.id)
        : createTypeId;
      await createWorkItem({
        title: createTitle.trim(),
        typeId: typeId || undefined,
        spaceId,
        sprintId: sprintId ?? undefined,
        stageId,
        // Đang lọc đúng 1 sản phẩm → việc mới gắn sản phẩm đó (không thì vừa tạo đã bị bộ lọc ẩn).
        productId: filters.products.length === 1 && filters.products[0] !== NO_PRODUCT ? filters.products[0] : undefined,
        ...(createUsesManager && createManager !== undefined && { managerId: managerIdForCreate(createManager) }),
        ...quickCreateExtraInput(createCompact ? { ...createExtra, estimate: "" } : createExtra),
      });
      setCreateTitle(""); setCreateManager(undefined); setCreateExtra(EMPTY_QUICK_CREATE_EXTRA); setCreateSection(null); toast.success(tr("created")); router.refresh();
    } catch (err) { toastActionError(err); }
    finally { setCreating(false); }
  }

  async function handleCompleteSprint(id: string) {
    if (!confirm(tr("confirmCompleteSprint"))) return;
    try { await completeSprint(id); toast.success(tr("sprintCompleted")); router.refresh(); }
    catch (err) { toastActionError(err); }
  }

  async function handleStartSprint(id: string) {
    try { await startSprint(id); toast.success(tr("sprintStarted")); router.refresh(); }
    catch (err) { toastActionError(err); }
  }

  function openEditSprint(sprint: Sprint) {
    setEditSprint(sprint);
    setSprintMenuId(null);
  }

  function groupByEpicFn(list: Story[]) {
    const groups: { title: string; workItems: Story[] }[] = [];
    const map = new Map<string, Story[]>();
    const noEpic: Story[] = [];
    for (const s of list) {
      if (s.parent) { const a = map.get(s.parent.id) ?? []; a.push(s); map.set(s.parent.id, a); }
      else noEpic.push(s);
    }
    for (const [, epicStories] of map) groups.push({ title: epicStories[0]?.parent?.title ?? "", workItems: epicStories });
    if (noEpic.length > 0) groups.push({ title: tr("noEpic"), workItems: noEpic });
    return groups;
  }

  // Nhóm theo dự án: việc thuộc dự án theo Epic cha (thứ tự nhóm = thứ tự dự án); không có → "Chưa thuộc dự án" ở cuối.
  function groupByProjectFn(list: Story[]) {
    const projectOf = new Map<string, string>();
    for (const p of projects) for (const id of p.epicIds) projectOf.set(id, p.id);
    const buckets = new Map<string, Story[]>();
    const none: Story[] = [];
    for (const s of list) {
      const pid = s.parent ? projectOf.get(s.parent.id) : undefined;
      if (pid) { const a = buckets.get(pid) ?? []; a.push(s); buckets.set(pid, a); } else none.push(s);
    }
    const groups: { id: string; title: string; workItems: Story[] }[] = [];
    for (const p of projects) { const a = buckets.get(p.id); if (a) groups.push({ id: p.id, title: p.name, workItems: a }); }
    if (none.length > 0) groups.push({ id: "__none", title: tr("noProject"), workItems: none });
    return groups;
  }

  // Dòng việc của 1 mục (theo dự án / Epic / danh sách phẳng như lựa chọn ở thanh lọc).
  function renderSectionRows(list: Story[]) {
    if (groupByProject && projects.length > 0) {
      return groupByProjectFn(list).map((g) => (
        <div key={g.id}>
          <div className="flex items-center gap-2 bg-sky-50/70 px-4 py-1.5 border-b border-slate-100">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#0284c7" strokeWidth="2" strokeLinecap="round"><path d="M3 7h18v13H3zM8 7V4h8v3" /></svg>
            <span className="text-[11px] font-semibold text-sky-700">{g.title}</span>
            <span className="text-[10px] text-slate-400">({g.workItems.length})</span>
          </div>
          {groupByEpic ? renderEpicGroups(g.workItems) : g.workItems.map(renderRow)}
        </div>
      ));
    }
    return groupByEpic ? renderEpicGroups(list) : list.map(renderRow);
  }

  function renderEpicGroups(list: Story[]) {
    return groupByEpicFn(list).map((g) => (
      <div key={g.title}>
        <div className="flex items-center gap-2 bg-slate-50/60 px-4 py-1.5 border-b border-slate-100">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="2" strokeLinecap="round"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
          <span className="text-[11px] font-semibold text-violet-600">{g.title}</span>
          <span className="text-[10px] text-slate-400">({g.workItems.length})</span>
        </div>
        {g.workItems.map(renderRow)}
      </div>
    ));
  }

  // Stable key extractor for the virtualizer (story id).

  // Array.map truyền (việc, vị trí, nhóm) → nhóm đang hiện của dòng (tìm việc liền trên / liền dưới cho nút Lên / Xuống).
  function renderRow(story: Story, index: number, group: readonly Story[]) {
    const { prevId, nextId } = visibleNeighbors(group, index);
    return (
      <BacklogRow key={story.id} story={story} spaceKey={spaceKey} spaceId={spaceId} epics={epics} members={members}
        workItemTypes={workItemTypes} selected={selectedIds.has(story.id)} dragging={draggingId === story.id}
        dropPosition={dropTarget?.id === story.id ? dropTarget.pos : null}
        onSelect={toggleSelect} onDragStart={onDragStart} onDragEnd={onDragEnd}
        onDragOverRow={onDragOverRow} onDropRow={onDropRow}
        onOpenPanel={openItemPanel} onOpenSubtask={openSubtaskPanel}
        expanded={expandedRows.has(story.id)} onToggleExpand={toggleExpand}
        isAgentWork={wk.enabled && kindOfStory(story) === "agent"} mobileLine={mobileLine}
        movePrevId={prevId} moveNextId={nextId} moveBusy={moveBusy} onMove={onMoveRow} />
    );
  }

  const { next: nextSprintToStart, running: runningSprint } = sprintStartState(activeSprints);

  // Mục theo giai đoạn của space CRM (OGS-284: space Dự án không còn khối sprint — xem renderWorkList).
  function renderSection(title: string, sectionId: string, allSectionStories: Story[], sprintId: string | null) {
    const filtered = filterStories(allSectionStories);
    // Điện thoại: công tắc tắt → ẩn việc Xong / Huỷ; số đầu nhóm chỉ đếm việc đang hiện.
    const sectionStories = isMobile ? visibleOnMobile(filtered, showClosed) : filtered;
    const totalAll = allSectionStories.length;
    const isOver = dragOverSection === sectionId;
    // Điện thoại: nhóm rỗng thu còn 1 dòng (đầu nhóm) — bấm đầu nhóm mở ra (chữ báo trống + nút Tạo) như cũ.
    const folded = foldEmptySection({ mobile: isMobile, shown: sectionStories.length, creatingHere: createSection === sectionId || isOver, openedByUser: openedEmpty.has(sectionId) });
    const emptyFoldable = isMobile && sectionStories.length === 0;
    const collapsed = emptyFoldable ? folded : collapsedSections.has(sectionId);
    const onToggle = () => {
      if (emptyFoldable) setOpenedEmpty((p) => { const n = new Set(p); if (n.has(sectionId)) n.delete(sectionId); else n.add(sectionId); return n; });
      else toggleSection(sectionId);
    };
    const countLabel = isMobile ? String(sectionStories.length) : isFiltering ? `${sectionStories.length}/${totalAll}` : String(totalAll);
    const { total: totalEstimate, done: doneEstimate } = sectionEstimate(allSectionStories);

    return (
      <div key={sectionId}
        onDragOver={(e) => onDragOver(e, sectionId)} onDragLeave={onDragLeave} onDrop={(e) => onDrop(e, sprintId)}
        className={`rounded-xl border transition-all ${isOver ? "border-blue-400 bg-blue-50/20 shadow-md" : "border-slate-200 bg-white shadow-none"}`}>

        {/* Section header — tên + số việc bên trái (xuống dòng được), ước lượng bên phải. Khung hẹp (<42rem): bên phải xuống dưới. */}
        <div className="@container px-3 sm:px-4 py-2.5 sm:py-3 bg-slate-50/70">
          <div className="flex flex-col gap-2 @2xl:flex-row @2xl:items-start @2xl:gap-4">
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <button type="button" onClick={onToggle} aria-expanded={!collapsed}
                aria-label={collapsed ? tr("expandSection", { title }) : tr("collapseSection", { title })} className="mt-1 shrink-0">
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={`transition-transform text-slate-400 ${collapsed ? "" : "rotate-90"}`}><path d="M6 4L10 8L6 12" /></svg>
              </button>
              <div className="min-w-0 flex-1">
                <button type="button" onClick={onToggle} className="flex max-w-full flex-wrap items-baseline gap-x-2 gap-y-0.5 text-left">
                  <span className="min-w-0 text-[13px] sm:text-[14px] font-bold text-slate-900 [overflow-wrap:anywhere]">{title}</span>
                  <span className="whitespace-nowrap text-[11px] text-slate-400">{tr("workItemsCount", { count: countLabel })}</span>
                </button>
              </div>
            </div>
            {/* Ước lượng (tổng · xong · còn lại) — OGS-290: điện thoại ẩn. */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 pl-5 @2xl:flex-nowrap @2xl:gap-3 @2xl:pl-0 max-[900px]:hidden">
              <span className="whitespace-nowrap rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600" title={tr("totalEstimate")}>{formatEstimate(totalEstimate)}</span>
              <span className="whitespace-nowrap rounded bg-green-100 px-2 py-0.5 text-[11px] font-bold text-green-700" title={tr("doneEstimate")}>{formatEstimate(doneEstimate)}</span>
              <span className="whitespace-nowrap rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700" title={tr("remainingEstimate")}>{formatEstimate(totalEstimate - doneEstimate)}</span>
            </div>
          </div>
        </div>

        {!collapsed && (
          <div>
            {/* OGS-118: chế độ "Tất cả" → 2 nhóm "Việc của người (n)" / "Việc của Agent AI (n)", thu gọn được (nhớ trong trình duyệt). */}
            {wk.enabled && wk.switchVisible && assigneeKind === "all"
              ? (() => {
                  const groups = splitByWorkKind(sectionStories, kindOfStory);
                  return WORK_KIND_GROUPS.filter((k) => groups[k].length > 0).map((k) => (
                    <div key={k} data-backlog-kind-group={k}>
                      <div className={`border-b border-slate-100 px-3 py-1.5 sm:px-4 ${k === "agent" ? "bg-violet-50/60" : "bg-slate-50/80"}`}>
                        <WorkKindGroupHeader kind={k} count={groups[k].length} collapsed={wk.collapsed.has(k)} onToggle={() => wk.toggleCollapsed(k)} />
                      </div>
                      {!wk.collapsed.has(k) && renderSectionRows(groups[k])}
                    </div>
                  ));
                })()
              : renderSectionRows(sectionStories)}

            {sectionStories.length === 0 && (
              <div className={`flex h-14 items-center justify-center gap-2 text-[11px] ${isOver ? "text-blue-500 bg-blue-50/50" : "text-slate-400"}`}>
                {isOver ? (
                  <><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>{tr("dropHere")}</>
                ) : wk.enabled && assigneeKind !== "all" && filterStoriesBase(allSectionStories).length > 0 ? (
                  <>{workKindEmptyText(tWorkKind, assigneeKind)}</>
                ) : totalAll > 0 ? (
                  <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>{tr("noMatchingItems")}</>
                ) : (
                  <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/></svg>{tr("noTasks")}</>
                )}
              </div>
            )}

            {/* Quick create */}
            {createSection === sectionId ? (
              <form onSubmit={(e) => { e.preventDefault(); handleCreate(stages.length > 0 ? sectionId : sprintId); }} className="border-t border-slate-100 px-3 py-2">
                <div className="flex items-center gap-2">
                  {/* Type picker dropdown — Epic excluded (managed in Timeline) */}
                  <QuickCreateTypePicker
                    workItemTypes={workItemTypes}
                    selectedId={createTypeId}
                    onSelect={setCreateTypeId}
                    spaceId={spaceId}
                  />
                  <Input autoFocus placeholder={tr("whatNeedsToBeDone")} value={createTitle} onChange={(e) => setCreateTitle(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Escape") setCreateSection(null); }} disabled={creating}
                    className="h-8 flex-1 border-0 bg-transparent text-[13px] shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 p-0 placeholder:text-slate-400" />
                  {createUsesManager && (
                    <NewItemManagerPicker value={createManager} defaultId={currentUserId} onChange={setCreateManager} members={members} />
                  )}
                </div>
                <QuickCreateExtraSection className="mt-2" value={createExtra} onChange={setCreateExtra} members={members} disabled={creating} hideEstimate={createCompact} />
                {createToggleKind && (
                  <button type="button" onClick={() => setCreateShowAdvanced((v) => !v)} aria-pressed={createShowAdvanced} data-compact-toggle={createToggleKind}
                    className="mt-1.5 text-[12px] font-medium text-blue-600 hover:text-blue-700 hover:underline">
                    {createToggleKind === "admin"
                      ? (createShowAdvanced ? tr("anTruongNangCao") : tr("hienTruongNangCao"))
                      : (createShowAdvanced ? tr("anBotTruong") : tr("themTruong"))}
                  </button>
                )}
                {createExtra.status === "BLOCKED" && !createExtra.blockedReason.trim() ? (
                  <p className="mt-1.5 text-[11px] text-amber-700">{tr("biChanCanLyDo")}</p>
                ) : null}
              </form>
            ) : canCreateItems && (
              <button onClick={() => openCreate(sectionId, sprintId)}
                className="flex w-full items-center gap-2 border-t border-dashed border-slate-200 px-4 py-2.5 text-[12px] font-medium text-slate-400 hover:bg-blue-50/40 hover:text-blue-600 transition-colors">
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                {tr("create")}
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  // OGS-381: ô trống nói "thương vụ / Tình trạng KH" chỉ ở space Clients; space CRM khung trung tính (Nhân sự, OS…) dùng chữ chung "việc".
  const dealEmpty = stages.length > 0 && spaceFrameOf({ type: spaceType, key: spaceKey }) !== "neutral";
  // Nút Tạo của trạng thái "Chưa có dữ liệu": mở ô tạo nhanh ở mục đầu (Việc chưa xếp, hoặc giai đoạn đầu của CRM).
  const firstSectionId = stages.length > 0 ? `stage-${stages[0].id}` : projectMode ? "list" : "backlog";
  const openFirstQuickCreate = () => openCreate(firstSectionId, firstSectionId === "list" ? listCreateSprintOf() : null);

  // ───────── OGS-284: tab Danh sách của space loại Dự án ─────────
  function listCreateSprintOf(): string | null {
    return filters.sprintId !== ALL && filters.sprintId !== NO_SPRINT ? filters.sprintId : null;
  }
  const listCreateId = "list";
  // Việc tạo nhanh ở Danh sách vào sprint đang lọc (lọc đúng 1 sprint), không thì chưa xếp sprint.
  const listCreateSprint = listCreateSprintOf();
  const defaultKind: AssigneeKind = workKind ? defaultAssigneeKind(workKind) : "all";
  const kindVisible = wk.enabled && wk.switchVisible;
  const kindChanged = kindVisible && assigneeKind !== defaultKind;
  const kindLabel: Record<AssigneeKind, string> = { people: tWorkKind("nguoi"), agent: tWorkKind("agentAi"), all: tWorkKind("tatCa") };
  // Nhóm theo Nhóm việc / đang lọc 1 nhóm việc → nhãn nhóm việc trên dòng trùng tiêu đề nhóm, ẩn đi.
  const hideRowEpic = groupMode === "epic" || filters.epicId !== ALL;

  function renderListRow(story: Story, index: number, group: readonly Story[]) {
    const { prevId, nextId } = visibleNeighbors(group, index);
    return (
      <BacklogRow key={story.id} story={story} spaceKey={spaceKey} spaceId={spaceId} epics={epics} members={members}
        workItemTypes={workItemTypes} selected={selectedIds.has(story.id)} dragging={draggingId === story.id}
        dropPosition={dropTarget?.id === story.id ? dropTarget.pos : null}
        onSelect={toggleSelect} onDragStart={onDragStart} onDragEnd={onDragEnd}
        onDragOverRow={onDragOverRow} onDropRow={onDropRow}
        onOpenPanel={openItemPanel} onOpenSubtask={openSubtaskPanel}
        expanded={expandedRows.has(story.id)} onToggleExpand={toggleExpand}
        isAgentWork={wk.enabled && kindOfStory(story) === "agent"} compact hideEpic={hideRowEpic}
        movePrevId={prevId} moveNextId={nextId} moveBusy={moveBusy} onMove={onMoveRow} />
    );
  }

  function renderListGroup(id: string, title: string, list: Story[], tone: "project" | "epic" | "none") {
    const key = `list-${id}`;
    const collapsed = collapsedSections.has(key);
    return (
      <section key={key} data-work-list-group={id}>
        <button type="button" onClick={() => toggleSection(key)} aria-expanded={!collapsed}
          className={`flex min-h-10 w-full items-center gap-2 border-b border-slate-100 px-3 text-left sm:px-4 ${tone === "none" ? "bg-slate-50" : tone === "epic" ? "bg-violet-50/70" : "bg-sky-50/70"}`}>
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden className={`shrink-0 text-slate-400 transition-transform ${collapsed ? "" : "rotate-90"}`}><path d="M6 4L10 8L6 12" /></svg>
          <span className={`min-w-0 truncate text-[13px] font-semibold ${tone === "none" ? "text-slate-600" : tone === "epic" ? "text-violet-700" : "text-sky-800"}`}>{title}</span>
          <span className="shrink-0 rounded-full bg-white/80 px-1.5 text-[11px] font-semibold tabular-nums text-slate-500">{list.length}</span>
        </button>
        {!collapsed && list.map(renderListRow)}
      </section>
    );
  }

  function renderWorkList() {
    const list = filterStories(sectionPool);
    let body: React.ReactNode;
    if (groupMode === "project" && projects.length > 0) {
      body = groupWorkByProject(list, projects, filters.projectId !== ALL).map((g) =>
        renderListGroup(g.id, g.name ?? tl("noProject"), g.items, g.name === null ? "none" : "project"));
    } else if (groupMode === "epic") {
      body = groupByEpicFn(list).map((g) => renderListGroup(g.workItems[0]?.parent?.id ?? "none", g.title, g.workItems, g.workItems[0]?.parent ? "epic" : "none"));
    } else {
      body = list.map(renderListRow);
    }
    return (
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white" data-work-list>
        {body}
        {list.length === 0 && listState === "ready" && (
          <p className="flex h-14 items-center justify-center text-[12px] text-slate-400">
            {wk.enabled && assigneeKind !== "all" ? workKindEmptyText(tWorkKind, assigneeKind) : tr("noMatchingItems")}
          </p>
        )}
        {createSection === listCreateId ? (
          <form onSubmit={(e) => { e.preventDefault(); handleCreate(listCreateSprint); }} className="border-t border-slate-100 px-3 py-2">
            <div className="flex items-center gap-2">
              <QuickCreateTypePicker workItemTypes={workItemTypes} selectedId={createTypeId} onSelect={setCreateTypeId} spaceId={spaceId} />
              <Input autoFocus placeholder={tr("whatNeedsToBeDone")} value={createTitle} onChange={(e) => setCreateTitle(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Escape") setCreateSection(null); }} disabled={creating}
                className="h-8 flex-1 border-0 bg-transparent text-[13px] shadow-none focus-visible:ring-0 focus-visible:ring-offset-0 p-0 placeholder:text-slate-400" />
              {createUsesManager && (
                <NewItemManagerPicker value={createManager} defaultId={currentUserId} onChange={setCreateManager} members={members} />
              )}
            </div>
            <QuickCreateExtraSection className="mt-2" value={createExtra} onChange={setCreateExtra} members={members} disabled={creating} hideEstimate={createCompact} />
            {createExtra.status === "BLOCKED" && !createExtra.blockedReason.trim() ? (
              <p className="mt-1.5 text-[11px] text-amber-700">{tr("biChanCanLyDo")}</p>
            ) : null}
          </form>
        ) : canCreateItems && (
          <button type="button" onClick={() => openCreate(listCreateId, listCreateSprint)}
            className="flex min-h-11 w-full items-center gap-2 border-t border-dashed border-slate-200 px-4 text-[13px] font-medium text-slate-500 hover:bg-blue-50/40 hover:text-blue-600 transition-colors">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M8 3v10M3 8h10" /></svg>
            {tr("create")}
          </button>
        )}
      </div>
    );
  }

  // Menu ⋯ Sprint cạnh nút Lọc (G2): Bắt đầu / Hoàn thành / Mục tiêu sprint + Tạo sprint. Chỉ người quản lý sprint.
  const goalSprint = runningSprint ?? nextSprintToStart ?? null;
  const sprintMenuOpen = sprintMenuId === listCreateId;
  // OGS-355: space mẫu Đơn giản không có sprint → không có menu Sprint.
  const sprintMenu = projectMode && canManageSprints && spaceType !== "SIMPLE" ? (
    <div className="relative shrink-0">
      <button type="button" onClick={() => setSprintMenuId(sprintMenuOpen ? null : listCreateId)} aria-haspopup="menu" aria-expanded={sprintMenuOpen}
        aria-label={tl("sprintMenu")} title={tl("sprintMenu")}
        className="inline-flex h-10 items-center gap-1 rounded-lg border border-os-line bg-os-surface px-2.5 text-[13px] font-medium text-os-ink hover:bg-os-page min-[901px]:h-8"
        data-sprint-menu>
        <span className="hidden sm:inline">{tl("sprint")}</span>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden><circle cx="3" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="13" cy="8" r="1.5" /></svg>
      </button>
      {sprintMenuOpen && (
        <>
          <button type="button" aria-hidden tabIndex={-1} className="fixed inset-0 z-30 cursor-default" onClick={() => setSprintMenuId(null)} />
          <div role="menu" className="absolute right-0 top-full z-40 mt-1 w-[240px] max-w-[calc(100vw-1.5rem)] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
            <p className="truncate px-3 py-1.5 text-[11px] font-medium text-slate-400">
              {runningSprint ? tl("sprintRunningNow", { name: runningSprint.name }) : tl("noRunningSprint")}
            </p>
            {nextSprintToStart && (
              <button type="button" role="menuitem" disabled={!!runningSprint}
                title={runningSprint ? tr("sprintRunning", { name: runningSprint.name }) : undefined}
                onClick={() => { setSprintMenuId(null); void handleStartSprint(nextSprintToStart.id); }}
                className="flex w-full items-center px-3 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:text-slate-400">
                <span className="truncate">{tl("startSprintNamed", { name: nextSprintToStart.name })}</span>
              </button>
            )}
            {runningSprint && (
              <button type="button" role="menuitem" onClick={() => { setSprintMenuId(null); void handleCompleteSprint(runningSprint.id); }}
                className="flex w-full items-center px-3 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">
                <span className="truncate">{tl("completeSprintNamed", { name: runningSprint.name })}</span>
              </button>
            )}
            {goalSprint && (
              <button type="button" role="menuitem" onClick={() => openEditSprint(goalSprint)}
                className="flex w-full items-center px-3 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">
                <span className="truncate">{tl("sprintGoal", { name: goalSprint.name })}</span>
              </button>
            )}
            <div role="separator" className="my-1 h-px bg-slate-100" />
            <button type="button" role="menuitem" onClick={() => { setSprintMenuId(null); setCreatingSprint(true); }}
              className="flex w-full items-center px-3 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">
              {tr("createSprint")}
            </button>
            <button type="button" role="menuitem" title={tr("bulkCreateHint")} onClick={() => { setSprintMenuId(null); setBulkSprintOpen(true); }}
              className="flex w-full items-center px-3 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">
              {tr("bulkCreate")}
            </button>
          </div>
        </>
      )}
    </div>
  ) : null;

  return (
    <div className="space-y-3">
      {projectMode ? (
        <SpaceWorkFilterBar {...filterState} currentUserId={currentUserId} people={assigneeOptions} managers={managerOptions ?? []}
          products={productOptions} workTypes={workTypeOptions} releases={releases} epics={epics} sprints={sprints} projects={projects}
          workStages={stageOptions}
          kindSwitch={kindVisible ? <AssigneeKindSwitch value={assigneeKind} onChange={wk.setKind} counts={kindCounts} /> : null}
          kindChip={kindChanged ? { key: "kind", label: tl("kindChip", { name: kindLabel[assigneeKind] }), onRemove: () => wk.setKind(defaultKind) } : null}
          onClearAll={() => { filterState.clearFilters(); if (kindChanged) wk.setKind(defaultKind); }}
          actions={sprintMenu}
          panelExtra={
            <WorkFilterSection label={tl("groupBy")}>
              <div role="radiogroup" aria-label={tl("groupBy")} className="grid grid-cols-3 gap-1.5">
                {(["project", "epic", "none"] as const).filter((m) => m !== "project" || projects.length > 0).map((m) => (
                  <button key={m} type="button" role="radio" aria-checked={groupMode === m} onClick={() => setGroupMode(m)}
                    className={`inline-flex h-10 items-center justify-center rounded-lg border px-2 text-[13px] font-medium ${groupMode === m ? "border-os-primary bg-os-soft text-os-primary" : "border-os-line bg-os-surface text-os-ink hover:bg-os-page"}`}>
                    {tl(`group.${m}`)}
                  </button>
                ))}
              </div>
            </WorkFilterSection>
          } />
      ) : (
        <>
          <BacklogFilterBar {...filterState} people={assigneeOptions} managers={managerOptions} currentUserId={currentUserId}
            products={productOptions} workTypes={workTypeOptions} releases={releases} epics={epics}
            scrum={stages.length === 0} groupByEpic={groupByEpic} onToggleGroupByEpic={() => setGroupByEpic((g) => !g)}
            hasProjects={projects.length > 0} groupByProject={groupByProject} onToggleGroupByProject={() => setGroupByProject((g) => !g)}
            workStages={stageOptions} estimate={estimateTotals} />

          {/* OGS-118: bộ chuyển Người | Agent AI | Tất cả — 1 hàng ngay trên danh sách, ngoài Bộ lọc. */}
          {wk.enabled && wk.switchVisible && (
            <AssigneeKindSwitch value={assigneeKind} onChange={wk.setKind} counts={kindCounts} />
          )}

          {/* OGS-290: điện thoại — công tắc hiện việc Xong / Huỷ (mặc định ẩn, cách OGS-277). */}
          {listState === "ready" && (
            <div className="flex min-h-11 items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 min-[901px]:hidden" data-backlog-show-closed>
              <span id={`${spaceId}-show-closed`} className="text-[13px] text-slate-700">{tr("hienDaXong")}</span>
              <Switch checked={showClosed} onChange={setShowClosed} aria-labelledby={`${spaceId}-show-closed`} />
            </div>
          )}
        </>
      )}

      {listState === "empty" && (
        <ScreenEmpty
          title={dealEmpty ? tr("chuaCoDealNao") : tr("chuaCoViecNao")}
          hint={dealEmpty ? tr("goiYTaoDeal") : stages.length > 0 ? tr("goiYTaoViecGiaiDoan") : projectMode ? tl("emptyHint") : tr("goiYTaoViec")}
          action={canCreateItems ? (
            <button type="button" onClick={openFirstQuickCreate}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-[13px] font-semibold text-white shadow-sm hover:bg-blue-700">
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M8 3v10M3 8h10" /></svg>
              {dealEmpty ? tr("taoDeal") : tr("taoViec")}
            </button>
          ) : undefined}
        />
      )}
      {listState === "no-results" && <ScreenNoResults hint={tr("noMatchingItems")} onClear={filterState.clearFilters} />}

      {/* Bulk action bar */}
      {selectedIds.size > 0 && (canEditItems || canDeleteItems) && (
        <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 sm:gap-3 rounded-lg border border-blue-300 bg-blue-50 px-3 sm:px-4 py-2 sm:py-2.5 shadow-[0_2px_8px_-2px_color-mix(in_oklab,var(--brand-500)_20%,transparent)]">
          <span className="text-[11px] sm:text-[12px] font-semibold text-blue-700">{tr("selectedN", { count: selectedIds.size })}</span>
          {/* Đang xoá → khoá mọi nút trên thanh (fieldset disabled khoá cả nút con). */}
          <fieldset disabled={bulkDeleting} className="contents">
          {canEditItems && (<>
          <div className="hidden sm:block h-4 w-px bg-blue-200" />
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] sm:text-[11px] text-blue-600">{tr("moveTo")}</span>
            {activeSprints.map((s) => (
              <button key={s.id} onClick={() => bulkMoveToSprint(s.id)} className="rounded bg-blue-600 px-2 py-1 sm:py-0.5 text-[10px] font-semibold text-white hover:bg-blue-700 min-h-[28px] sm:min-h-0">{s.name}</button>
            ))}
            <button onClick={() => bulkMoveToSprint(null)} className="rounded bg-slate-600 px-2 py-1 sm:py-0.5 text-[10px] font-semibold text-white hover:bg-slate-700 min-h-[28px] sm:min-h-0">{projectMode ? tl("noSprint") : tr("backlog")}</button>
          </div>
          <div className="hidden sm:block h-4 w-px bg-blue-200" />
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] sm:text-[11px] text-blue-600">{tr("statusLabel")}</span>
            {/* Bị chặn cần lý do từng việc → không có ở đổi hàng loạt (OGS-35). */}
            {BULK_STATUSES.map((s) => (
              <button key={s} onClick={() => bulkChangeStatus(s)}
                className={`rounded border px-2 py-1 sm:py-0.5 text-[10px] font-semibold hover:opacity-80 min-h-[28px] sm:min-h-0 ${statusBadge(s)}`}>{tlWorkStatus(s)}</button>
            ))}
          </div>
          </>)}
          {canDeleteItems && (<>
            <div className="hidden sm:block h-4 w-px bg-blue-200" />
            <button type="button" onClick={() => requestBulkDelete(Array.from(selectedIds))}
              className="rounded bg-red-600 px-2.5 py-1 sm:py-0.5 text-[10px] font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60 min-h-[28px] sm:min-h-0">
              {bulkDeleting ? tr("deleting") : tr("delete")}
            </button>
          </>)}
          <button onClick={deselectAll} className="ml-auto text-[11px] text-blue-600 hover:underline disabled:cursor-not-allowed disabled:opacity-60">{tr("clearSelection")}</button>
          </fieldset>
        </div>
      )}
      {bulkDeleteDialog}

      {/* CRM: mục theo pipeline stage */}
      {listState !== "no-results" && stages.length > 0 && (
        <>
          {stages.map((st) => renderSection(st.name, `stage-${st.id}`, workItems.filter((s) => (s.stageId ?? null) === st.id), null))}
          {renderSection(tr("noStage"), "stage-null", workItems.filter((s) => !s.stageId), null)}
        </>
      )}

      {/* OGS-284: space loại Dự án — 1 danh sách gọn, nhóm theo Dự án (sprint chỉ còn là bộ lọc). */}
      {projectMode && stages.length === 0 && (listState === "ready" || createSection === listCreateId) && renderWorkList()}

      {/* Space không có giai đoạn mà không phải space Dự án (dự phòng) — 1 mục Việc chưa xếp như cũ. */}
      {listState !== "no-results" && !projectMode && stages.length === 0 && renderSection(tr("backlog"), "backlog", backlogStories, null)}

      {/* Create sprint inline form — tên + ngày điền sẵn theo sprint cuối (sửa được) */}
      {creatingSprint && (
        <SprintCreateInline spaceId={spaceId} sprints={sprints}
          onCreated={() => { setCreatingSprint(false); router.refresh(); }}
          onCancel={() => setCreatingSprint(false)} />
      )}

      {studioAt && (
        <TaskCreateStudio
          context={{
            source: "kanban",
            spaceId,
            sprintId: studioAt.sprintId,
            placeLabel: studioAt.sprintId ? (sprints.find((sp) => sp.id === studioAt.sprintId)?.name ?? null) : null,
          }}
          spaceFromContext
          notify
          onClose={() => setStudioAt(null)}
          onCreated={() => router.refresh()}
          legacy={() => <StudioLegacySwitch run={() => { openInlineCreate(studioAt.sectionId); setStudioAt(null); }} />}
        />
      )}

      {bulkSprintOpen && (
        <SprintBulkCreateDialog spaceId={spaceId} sprints={sprints}
          onClose={() => setBulkSprintOpen(false)}
          onCreated={() => { setBulkSprintOpen(false); router.refresh(); }} />
      )}

      {/* Sprint edit modal */}
      {editSprint && (
        <SprintEditDialog sprint={editSprint} onClose={() => setEditSprint(null)}
          onSaved={() => { setEditSprint(null); router.refresh(); }} />
      )}

      {/* Side panel */}
      <SidePanel open={panelOpen} onClose={() => { setPanelOpen(false); setPanelItem(null); setPanelSubtask(null); }} width="w-full sm:w-[45vw] sm:min-w-[480px]"
        title={panelSubtask ? (() => {
          // OGS-331: TASK của việc cha / tên subtask — không hiện khoá KEY-n.
          const parentKey = panelSubtask.parentTaskCode || null;
          return (
            <div className="flex items-center gap-1.5 text-[12px]">
              <button onClick={() => { setPanelSubtask(null); openItemPanel(panelSubtask.parentStoryId); }} className="flex items-center gap-1 text-blue-600 hover:underline" title={panelSubtask.parentTitle}>
                <svg width="13" height="13" viewBox="0 0 16 16" className="shrink-0"><rect x="1" y="1" width="14" height="14" rx="2" fill="#22c55e" /><path d="M5 3.5h6v8.5L8 10l-3 2V3.5z" fill="white" /></svg>
                {parentKey ? <span className="font-mono font-semibold">{parentKey}</span> : <span className="font-semibold truncate max-w-[140px]">{panelSubtask.parentTitle}</span>}
              </button>
              <span className="text-slate-300">/</span>
              <div className="flex items-center gap-1">
                <svg width="13" height="13" viewBox="0 0 16 16" className="shrink-0">
                  <rect x="2" y="2" width="12" height="12" rx="2" transform="rotate(45 8 8)" fill={panelSubtask.status === "DONE" ? "#22c55e" : "#60a5fa"} />
                </svg>
                <span className="max-w-[180px] truncate font-semibold text-blue-600">{panelSubtask.title}</span>
              </div>
            </div>
          );
        })() : panelItem ? (() => {
          const item = panelItem as unknown as { id: string; taskNumber: number | null; taskCode?: string | null; workItemType: { id: string; name: string; color: string; icon: string } | null; parent: { id: string; title: string; taskNumber: number | null; taskCode?: string | null } | null };
          const parent = item.parent;
          // OGS-284: space Dự án không hiện mã cũ (KEY-n) — chỉ mã TASK, nhỏ, trong chi tiết việc.
          // OGS-331: mọi chế độ chỉ hiện TASK-#### (không khoá KEY-n).
          const epicKey = parent?.taskCode ?? null;
          const itemKey = item.taskCode ?? null;
          return (
            <div className="flex items-center gap-1.5 text-[12px]">
              {parent ? (
                <button type="button" onClick={() => openItemPanel(parent.id)} title={tr("openItem", { title: parent.title })}
                  className="flex items-center gap-1 text-blue-600 hover:underline">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#8b5cf6" strokeWidth="2.5" strokeLinecap="round" className="shrink-0"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
                  {epicKey ? <span className="font-mono font-semibold">{epicKey}</span> : <span className="font-semibold truncate max-w-[140px]">{parent.title}</span>}
                </button>
              ) : (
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
              )}
              <span className="text-slate-300">/</span>
              <div className="flex items-center gap-1">
                <WorkItemTypeIcon type={item.workItemType} size={13} />
                {itemKey && <Link href={`/spaces/${spaceId}/work-items/${item.id}`} className="font-mono font-semibold text-blue-600 hover:underline">{itemKey}</Link>}
              </div>
            </div>
          );
        })() : null}>
        {panelLoading ? (
          <div className="p-5 space-y-4"><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-32 animate-pulse rounded-lg bg-slate-100" /></div>
        ) : panelSubtask ? (
          <Suspense fallback={<div className="p-5 space-y-4"><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-32 animate-pulse rounded-lg bg-slate-100" /></div>}>
            <SubtaskDetailPanel subtask={panelSubtask} members={members} spaceId={spaceId} onBack={() => { setPanelSubtask(null); openItemPanel(panelSubtask.parentStoryId); }}
              // Xoá subtask → về panel item cha (tải lại từ server → bảng Subtasks không còn dòng đã xoá).
              onDeleted={() => openItemPanel(panelSubtask.parentStoryId)}
              // OGS-428: đổi tên → breadcrumb panel đổi ngay; quay về việc cha thì bảng việc con tải lại từ server.
              onTitleChange={(id, title) => setPanelSubtask((cur) => (cur && cur.id === id ? { ...cur, title } : cur))} />
          </Suspense>
        ) : panelItem ? (
          <Suspense fallback={<div className="p-5 space-y-4"><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-32 animate-pulse rounded-lg bg-slate-100" /></div>}>
            <WorkItemDetailPanel item={panelItem as unknown as Parameters<typeof WorkItemDetailPanel>[0]["item"]} members={members} epics={epics} workItemTypes={workItemTypes} sprints={sprints.map((s) => ({ id: s.id, name: s.name }))} releases={releases.map((r) => ({ id: r.id, name: r.name }))} stages={stages} customers={customers} spaceId={spaceId} spaceKey={spaceKey} onOpenItem={openItemPanel} onOpenSubtask={(sub) => openSubtaskPanel(sub, panelItem.id, panelItem.title, panelItem.taskNumber, panelItem)}
              onDeleted={() => { setPanelOpen(false); setPanelItem(null); setPanelSubtask(null); }} />
          </Suspense>
        ) : null}
      </SidePanel>

    </div>
  );
}

// ========== Quick Create Type Picker ==========
// Renders dropdown via portal to escape overflow-hidden containers.
