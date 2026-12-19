"use client";

import { useState, useCallback, useEffect, useMemo, lazy, Suspense } from "react";
import { collectWorkStages, type WorkStageView } from "@/lib/work-stage-model";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { toastActionError } from "@/lib/toast-helpers";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { createWorkItem, updateWorkItem, updateSubtask, getWorkItem, bulkMoveToSprintAction, bulkUpdateStatusAction, reorderBacklog, moveAndReorderBacklog } from "@/actions/work-items";
import { moveToSprint, completeSprint, startSprint, deleteSprint } from "@/actions/sprints";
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
import { SprintGoalText } from "@/components/spaces/sprint-goal-text";
import { SprintEditDialog } from "@/components/spaces/sprint-edit-dialog";
import { SprintCreateInline } from "@/components/spaces/sprint-create-inline";
import { SprintBulkCreateDialog } from "@/components/spaces/sprint-bulk-create-dialog";
import { useBacklogFilters } from "@/hooks/use-backlog-filters";
import { useBulkDelete } from "@/components/spaces/use-bulk-delete";
import { useSpaceCan, useSpaceCanOn, type ItemOwners } from "@/components/spaces/space-permissions-context";
import { collectAssignees, collectManagers, collectProducts, countActiveFilters, matchesBacklogFilters, NO_PRODUCT, type BacklogFilters } from "@/lib/backlog-filter";
import { sprintStartState } from "@/lib/sprint-naming";
import { openSprints } from "@/lib/backlog-sections";
import { agentsLast, withAgentFlags } from "@/lib/people-options";
import { managerIdForCreate, NewItemManagerPicker } from "@/components/spaces/work-item-manager-field";
import { usesManager } from "@/lib/work-item-manager-model";
import { WORK_ITEM_STATUSES, isClosedStatus, statusBadge } from "@/lib/work-item-status";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { resolveListState } from "@/lib/screen-state-model";
import type { BoundFormat } from "@/lib/locale-format";
import { QuickCreateExtraSection } from "@/components/quick-create/quick-create-extra-fields";
import { compactFormActive, compactToggleKind, isCompactWorkItem } from "@/lib/work-item-compact-form-model";
import { EMPTY_QUICK_CREATE_EXTRA, quickCreateExtraBlocked, quickCreateExtraInput, type QuickCreateExtra } from "@/lib/quick-create-extra";
import { AssigneeKindSwitch, WorkKindGroupHeader, workKindEmptyText } from "@/components/work-kind/assignee-kind-switch";
import { useWorkKind } from "@/components/work-kind/use-assignee-kind";
import { countByWorkKind, splitByWorkKind, WORK_KIND_GROUPS, type WorkKindContext } from "@/lib/work-kind/work-kind-model";

interface WorkItemType { id: string; name: string; icon: string; color: string }
interface Story extends ItemOwners {
  id: string; title: string; status: string; priority: string; points: number;
  taskNumber: number | null; sprintId: string | null; estimate: number | null;
  deadline: Date | string | null;
  workItemType: WorkItemType | null;
  /** Epic cha — product của epic là sản phẩm "thực" của việc (bộ lọc Sản phẩm). */
  parent: { id: string; title: string; product?: { id: string; name: string } | null } | null;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  /** Người phụ trách (bộ lọc "Người phụ trách" / "Việc tôi phụ trách"). */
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

/** Ngày đầu / cuối sprint theo ngôn ngữ: VI "09/12" · EN "Dec 9" (giờ VN). */
function formatSprintDate(d: Date | string | null, fmt: BoundFormat): string {
  if (!d) return "";
  return fmt.dayMonth(d);
}

export function SpaceBacklog({ workItems, sprints, members, epics, releases, workItemTypes = [], stages = [], customers = [], spaceId, spaceKey, currentUserId = null, initialFilters, projects = [], workKind = null, spaceType = null, viewerIsAdmin = false }: {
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
}) {
  const tlWorkStatus = useTranslations("common.workStatus");
  const tr = useTranslations("components.spaces.spaceBacklog");
  const tWorkKind = useTranslations("components.workKind");
  const fmt = useFormat();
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
  const canDeleteSprints = can("sprint.delete");
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(new Set());
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverSection, setDragOverSection] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: string; pos: "above" | "below" } | null>(null);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [createSection, setCreateSection] = useState<string | null>(null);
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
  const [workloadSprintId, setWorkloadSprintId] = useState<string | null>(null);
  const [includeSubtasks, setIncludeSubtasks] = useState(true);
  const [sprintMenuId, setSprintMenuId] = useState<string | null>(null);
  const [editSprint, setEditSprint] = useState<Sprint | null>(null);
  const [creatingSprint, setCreatingSprint] = useState(false);
  const [bulkSprintOpen, setBulkSprintOpen] = useState(false);

  // Side panel
  const [panelItem, setPanelItem] = useState<Awaited<ReturnType<typeof getWorkItem>> | null>(null);
  const [panelSubtask, setPanelSubtask] = useState<{ id: string; title: string; description?: string | null; status: string; priority?: string; estimate: number | null; points?: number; taskNumber?: number | null; aiState?: string | null; deadline?: Date | string | null; createdAt?: Date; assignee: { id: string; name: string } | null; reporter?: { id: string; name: string } | null; manager?: { id: string; name: string; avatarUrl?: string | null } | null; parentStoryId: string; parentTitle: string; parentTaskNumber?: number | null; parentOwners?: ItemOwners; parentManager?: { id: string; name: string } | null; spaceKey?: string } | null>(null);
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

  const openSubtaskPanel = useCallback((subtask: { id: string; title: string; description?: string | null; status: string; priority?: string; estimate: number | null; points?: number; taskNumber?: number | null; aiState?: string | null; deadline?: Date | string | null; createdAt?: Date; assignee: { id: string; name: string } | null; reporter?: { id: string; name: string } | null; manager?: { id: string; name: string; avatarUrl?: string | null } | null }, parentStoryId: string, parentTitle: string, parentTaskNumber?: number | null, parent?: ItemOwners & { manager?: { id: string; name: string } | null }) => {
    // Chủ của việc cha → panel subtask biết "việc cha của mình" (sửa / xoá được subtask).
    const parentOwners = { reporterId: parent?.reporterId ?? null, assigneeId: parent?.assigneeId ?? null, ownerId: parent?.ownerId ?? null };
    setPanelSubtask({ ...subtask, parentStoryId, parentTitle, parentTaskNumber, parentOwners, parentManager: parent?.manager ?? null, spaceKey: spaceKey });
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
    const openSprintIds = new Set(activeSprints.map((sp) => sp.id));
    return workItems.filter((s) => !s.sprintId || openSprintIds.has(s.sprintId));
  }, [stages, workItems, activeSprints]);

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
    list.filter((s) => s.workItemType?.name.toLowerCase() !== "epic" && matchesBacklogFilters(s, filters, spaceKey)),
  [filters, spaceKey]);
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

  function taskKey(s: Story) { return s.taskNumber ? `${spaceKey}-${s.taskNumber}` : null; }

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
  }, [draggingId, dropTarget, workItems, selectedIds, router]);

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

  async function handleDeleteSprint(id: string) {
    if (!confirm(tr("confirmDeleteSprint"))) return;
    setSprintMenuId(null);
    try { await deleteSprint(id); toast.success(tr("sprintDeleted")); router.refresh(); }
    catch (err) { toastActionError(err); }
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

  function renderRow(story: Story) {
    return (
      <BacklogRow key={story.id} story={story} spaceKey={spaceKey} spaceId={spaceId} epics={epics} members={members}
        workItemTypes={workItemTypes} selected={selectedIds.has(story.id)} dragging={draggingId === story.id}
        dropPosition={dropTarget?.id === story.id ? dropTarget.pos : null}
        onSelect={toggleSelect} onDragStart={onDragStart} onDragEnd={onDragEnd}
        onDragOverRow={onDragOverRow} onDropRow={onDropRow}
        onOpenPanel={openItemPanel} onOpenSubtask={openSubtaskPanel}
        expanded={expandedRows.has(story.id)} onToggleExpand={toggleExpand}
        isAgentWork={wk.enabled && kindOfStory(story) === "agent"} />
    );
  }

  const { next: nextSprintToStart, running: runningSprint } = sprintStartState(activeSprints);

  function renderSection(title: string, sectionId: string, allSectionStories: Story[], sprintId: string | null, sprint?: Sprint) {
    const sectionStories = filterStories(allSectionStories);
    const totalAll = allSectionStories.length;
    const collapsed = collapsedSections.has(sectionId);
    const isOver = dragOverSection === sectionId;
    const { total: totalEstimate, done: doneEstimate } = sectionEstimate(allSectionStories);
    const isActive = sprint?.status === "ACTIVE";
    // Như Jira: chỉ sprint PLANNING trên cùng có "Start sprint"; đang có sprint chạy → nút tắt (mỗi space 1 sprint ACTIVE).
    const isNextToStart = !!sprint && sprint.id === nextSprintToStart?.id;

    const dateRange = sprint ? `${formatSprintDate(sprint.startDate, fmt)} – ${formatSprintDate(sprint.endDate, fmt)}` : "";

    return (
      <div key={sectionId}
        onDragOver={(e) => onDragOver(e, sectionId)} onDragLeave={onDragLeave} onDrop={(e) => onDrop(e, sprintId)}
        className={`rounded-xl border transition-all ${isOver ? "border-blue-400 bg-blue-50/20 shadow-md" : isActive ? "border-blue-200/80 bg-white shadow-[0_2px_8px_-2px_color-mix(in_oklab,var(--brand-500)_12%,transparent)]" : "border-slate-200 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.06)]"}`}
        style={isActive ? { borderLeftWidth: "3px", borderLeftColor: "var(--brand-500)" } : undefined}>

        {/* Section header — left column (name/dates/count/goal) flexes + wraps; right column
            (estimates, actions, members) never shrinks. Narrow container (<42rem): right column stacks below. */}
        <div className={`@container px-3 sm:px-4 py-2.5 sm:py-3 ${isActive ? "bg-blue-50/40" : "bg-slate-50/70"}`}>
          <div className="flex flex-col gap-2 @2xl:flex-row @2xl:items-start @2xl:gap-4">
            {/* Left column: title + meta + goal */}
            <div className="flex min-w-0 flex-1 items-start gap-2">
              <button type="button" onClick={() => toggleSection(sectionId)} aria-expanded={!collapsed}
                aria-label={collapsed ? tr("expandSection", { title }) : tr("collapseSection", { title })} className="mt-1 shrink-0">
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={`transition-transform text-slate-400 ${collapsed ? "" : "rotate-90"}`}><path d="M6 4L10 8L6 12" /></svg>
              </button>
  
              <div className="min-w-0 flex-1">
                <button type="button" onClick={() => toggleSection(sectionId)} className="flex max-w-full flex-wrap items-baseline gap-x-2 gap-y-0.5 text-left">
                  <span className="min-w-0 text-[13px] sm:text-[14px] font-bold text-slate-900 [overflow-wrap:anywhere]">{title}</span>
                  {sprint && <span className="whitespace-nowrap text-[11px] text-slate-400">{dateRange}</span>}
                  <span className="whitespace-nowrap text-[11px] text-slate-400">{tr("workItemsCount", { count: isFiltering ? `${sectionStories.length}/${totalAll}` : String(totalAll) })}</span>
                </button>
                {sprint?.goal && <SprintGoalText key={sprint.id} goal={sprint.goal} className="mt-0.5" />}
                {sprint?.productGoals?.map((g) => (
                  <SprintGoalText key={`${sprint.id}:${g.productId}`} goal={`${g.product.name}: ${g.goal}`} className="mt-0.5" />
                ))}
                {sprint && !sprint.goal && !sprint.productGoals?.length && canManageSprints && (
                  <button type="button" onClick={() => openEditSprint(sprint)}
                    className="mt-1.5 flex items-center gap-1 rounded border border-dashed border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-400 hover:border-blue-300 hover:text-blue-600 hover:bg-blue-50/30 transition-colors">
                    <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                    {tr("addSprintGoal")}
                  </button>
                )}
              </div>
            </div>
  
            {/* Right column: estimates + actions, sprint members below */}
            <div className="flex shrink-0 flex-col items-start gap-2 pl-5 @2xl:items-end @2xl:pl-0">
              <div className="flex flex-wrap items-center gap-2 @2xl:flex-nowrap @2xl:gap-3">
                <span className="whitespace-nowrap rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600" title={tr("totalEstimate")}>{formatEstimate(totalEstimate)}</span>
                <span className="whitespace-nowrap rounded bg-green-100 px-2 py-0.5 text-[11px] font-bold text-green-700" title={tr("doneEstimate")}>{formatEstimate(doneEstimate)}</span>
                <span className="whitespace-nowrap rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-700" title={tr("remainingEstimate")}>{formatEstimate(totalEstimate - doneEstimate)}</span>
                {isActive && canManageSprints && (
                  <button type="button" onClick={() => handleCompleteSprint(sectionId)} className="whitespace-nowrap rounded-lg border border-blue-200 bg-white px-2 sm:px-3 py-1 text-[10px] sm:text-[11px] font-semibold text-blue-700 hover:bg-blue-50 transition-colors">
                    {tr("completeSprint")}
                  </button>
                )}
                {isNextToStart && canManageSprints && allSectionStories.length > 0 && (
                  <button type="button" onClick={() => handleStartSprint(sectionId)} disabled={!!runningSprint}
                    title={runningSprint ? tr("sprintRunning", { name: runningSprint.name }) : undefined}
                    className="whitespace-nowrap rounded-lg bg-blue-600 px-2 sm:px-3 py-1 text-[10px] sm:text-[11px] font-semibold text-white hover:bg-blue-700 transition-colors disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500">
                    {tr("startSprint")}
                  </button>
                )}
                {/* Create sprint button — on backlog header (Scrum mode only) */}
                {!sprint && stages.length === 0 && canManageSprints && (
                  <button onClick={() => setCreatingSprint(true)}
                    className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 sm:px-3 py-1 text-[10px] sm:text-[11px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-blue-600 transition-colors whitespace-nowrap">
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg> {tr("createSprint")}
                  </button>
                )}
                {!sprint && stages.length === 0 && canManageSprints && (
                  <button type="button" onClick={() => setBulkSprintOpen(true)} title={tr("bulkCreateHint")}
                    className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 sm:px-3 py-1 text-[10px] sm:text-[11px] font-semibold text-slate-600 hover:bg-slate-50 hover:text-blue-600 transition-colors whitespace-nowrap">
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="12" height="11" rx="1.5" /><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" /></svg> {tr("bulkCreate")}
                  </button>
                )}
                {/* "..." menu for sprint */}
                {sprint && (canManageSprints || canDeleteSprints) && (
                  <div className="relative">
                    <button onClick={() => setSprintMenuId(sprintMenuId === sectionId ? null : sectionId)}
                      className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-400 hover:bg-slate-50 hover:text-slate-600 transition-colors">
                      <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><circle cx="3" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="13" cy="8" r="1.5" /></svg>
                    </button>
                    {sprintMenuId === sectionId && (
                      <div className="absolute right-0 top-full z-30 mt-1 w-[150px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                        {canManageSprints && <button onClick={() => openEditSprint(sprint)} className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-slate-700 hover:bg-slate-50">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
                          {tr("editSprint")}
                        </button>}
                        {canDeleteSprints && <button onClick={() => handleDeleteSprint(sectionId)} className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-red-500 hover:bg-red-50">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2" /></svg>
                          {tr("deleteSprint")}
                        </button>}
                      </div>
                    )}
                  </div>
                )}
              </div>
  
              {/* Sprint member avatars + workload */}
              {sprint && (() => {
                const sprintMembers = new Map<string, { name: string; avatarUrl: string | null }>();
                for (const s of allSectionStories) {
                  if (s.assignee) sprintMembers.set(s.assignee.id, { name: s.assignee.name, avatarUrl: s.assignee.avatarUrl ?? null });
                }
                const memberList = Array.from(sprintMembers.entries());
                if (memberList.length === 0) return null;
                const shown = memberList.slice(0, 8);
                const extra = memberList.length - 8;
                return (
                  <div className="flex items-center gap-1.5">
                    <div className="flex -space-x-1">
                      {shown.map(([id, { name, avatarUrl }]) => (
                        <UserCardTrigger key={id} userId={id} name={name}>
                          <UserAvatar name={name} avatarUrl={avatarUrl} className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-blue-500 text-[8px] font-bold text-white" title={name} />
                        </UserCardTrigger>
                      ))}
                      {extra > 0 && <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-slate-200 text-[9px] font-semibold text-slate-600">+{extra}</div>}
                    </div>
                    <button type="button" onClick={() => setWorkloadSprintId(workloadSprintId === sectionId ? null : sectionId)}
                      className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-slate-100 text-slate-400 hover:bg-blue-100 hover:text-blue-600 transition-colors" title={tr("workload")} aria-label={tr("workload")}>
                      <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><circle cx="3" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="13" cy="8" r="1.5" /></svg>
                    </button>
                  </div>
                );
              })()}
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
              <button onClick={() => { setCreateSection(sectionId); setCreateTitle(""); setCreateExtra(EMPTY_QUICK_CREATE_EXTRA); setCreateTypeId(workItemTypes[0]?.id ?? ""); }}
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

  // Nút Tạo của trạng thái "Chưa có dữ liệu": mở ô tạo nhanh ở mục đầu (Việc chưa xếp, hoặc giai đoạn đầu của CRM).
  const firstSectionId = stages.length > 0 ? `stage-${stages[0].id}` : "backlog";
  const openFirstQuickCreate = () => {
    setCreateSection(firstSectionId);
    setCreateTitle("");
    setCreateExtra(EMPTY_QUICK_CREATE_EXTRA);
    setCreateTypeId(workItemTypes[0]?.id ?? "");
  };

  return (
    <div className="space-y-3">
      <BacklogFilterBar {...filterState} people={assigneeOptions} managers={managerOptions} currentUserId={currentUserId}
        products={productOptions} workTypes={workTypeOptions} releases={releases} epics={epics}
        scrum={stages.length === 0} groupByEpic={groupByEpic} onToggleGroupByEpic={() => setGroupByEpic((g) => !g)}
        hasProjects={projects.length > 0} groupByProject={groupByProject} onToggleGroupByProject={() => setGroupByProject((g) => !g)}
        workStages={stageOptions} estimate={estimateTotals} />

      {/* OGS-118: bộ chuyển Người | Agent AI | Tất cả — 1 hàng ngay trên danh sách, ngoài Bộ lọc. */}
      {wk.enabled && wk.switchVisible && (
        <AssigneeKindSwitch value={assigneeKind} onChange={wk.setKind} counts={kindCounts} />
      )}

      {listState === "empty" && (
        <ScreenEmpty
          title={stages.length > 0 ? tr("chuaCoDealNao") : tr("chuaCoViecNao")}
          hint={stages.length > 0 ? tr("goiYTaoDeal") : tr("goiYTaoViec")}
          action={canCreateItems ? (
            <button type="button" onClick={openFirstQuickCreate}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-[13px] font-semibold text-white shadow-sm hover:bg-blue-700">
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M8 3v10M3 8h10" /></svg>
              {stages.length > 0 ? tr("taoDeal") : tr("taoViec")}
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
            <button onClick={() => bulkMoveToSprint(null)} className="rounded bg-slate-600 px-2 py-1 sm:py-0.5 text-[10px] font-semibold text-white hover:bg-slate-700 min-h-[28px] sm:min-h-0">{tr("backlog")}</button>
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

      {/* Scrum: sprint sections */}
      {listState !== "no-results" && stages.length === 0 && activeSprints.map((sprint) => {
        const sprintStories = workItems.filter((s) => s.sprintId === sprint.id);
        return renderSection(sprint.name, sprint.id, sprintStories, sprint.id, sprint);
      })}

      {/* Backlog section */}
      {listState !== "no-results" && stages.length === 0 && renderSection(tr("backlog"), "backlog", backlogStories, null)}

      {/* Create sprint inline form — tên + ngày điền sẵn theo sprint cuối (sửa được) */}
      {creatingSprint && (
        <SprintCreateInline spaceId={spaceId} sprints={sprints}
          onCreated={() => { setCreatingSprint(false); router.refresh(); }}
          onCancel={() => setCreatingSprint(false)} />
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
          const parentKey = panelSubtask.parentTaskNumber && panelSubtask.spaceKey ? `${panelSubtask.spaceKey}-${panelSubtask.parentTaskNumber}` : null;
          const subKey = panelSubtask.taskNumber && panelSubtask.spaceKey ? `${panelSubtask.spaceKey}-${panelSubtask.taskNumber}` : null;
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
                {subKey && <span className="font-mono font-semibold text-blue-600">{subKey}</span>}
              </div>
            </div>
          );
        })() : panelItem ? (() => {
          const item = panelItem as unknown as { id: string; taskNumber: number | null; workItemType: { id: string; name: string; color: string; icon: string } | null; parent: { id: string; title: string; taskNumber: number | null } | null };
          const parent = item.parent;
          const epicKey = parent?.taskNumber && spaceKey ? `${spaceKey}-${parent.taskNumber}` : null;
          const itemKey = item.taskNumber && spaceKey ? `${spaceKey}-${item.taskNumber}` : null;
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
              onDeleted={() => openItemPanel(panelSubtask.parentStoryId)} />
          </Suspense>
        ) : panelItem ? (
          <Suspense fallback={<div className="p-5 space-y-4"><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-32 animate-pulse rounded-lg bg-slate-100" /></div>}>
            <WorkItemDetailPanel item={panelItem as unknown as Parameters<typeof WorkItemDetailPanel>[0]["item"]} members={members} epics={epics} workItemTypes={workItemTypes} sprints={sprints.map((s) => ({ id: s.id, name: s.name }))} releases={releases.map((r) => ({ id: r.id, name: r.name }))} stages={stages} customers={customers} spaceId={spaceId} spaceKey={spaceKey} onOpenItem={openItemPanel} onOpenSubtask={(sub) => openSubtaskPanel(sub, panelItem.id, panelItem.title, panelItem.taskNumber, panelItem)}
              onDeleted={() => { setPanelOpen(false); setPanelItem(null); setPanelSubtask(null); }} />
          </Suspense>
        ) : null}
      </SidePanel>

      {/* Workload modal */}
      {workloadSprintId && (() => {
        const sprint = activeSprints.find((s) => s.id === workloadSprintId);
        if (!sprint) return null;
        const sprintStories = workItems.filter((s) => s.sprintId === workloadSprintId);

        // Group by assignee
        const assigneeMap = new Map<string, { name: string; avatarUrl: string | null; workItems: number; subtasks: number; totalEst: number; remainEst: number }>();
        for (const s of sprintStories) {
          const aId = s.assignee?.id ?? "__unassigned";
          const aName = s.assignee?.name ?? tr("unassigned");
          const prev = assigneeMap.get(aId) ?? { name: aName, avatarUrl: s.assignee?.avatarUrl ?? null, workItems: 0, subtasks: 0, totalEst: 0, remainEst: 0 };
          prev.workItems += 1;
          prev.subtasks += s._count.subtasks;
          prev.totalEst += s.estimate ?? 0;
          if (!isClosedStatus(s.status)) prev.remainEst += s.estimate ?? 0;
          if (includeSubtasks) {
            for (const sub of s.subtasks) {
              prev.totalEst += sub.estimate ?? 0;
              if (!isClosedStatus(sub.status)) prev.remainEst += sub.estimate ?? 0;
            }
          }
          assigneeMap.set(aId, prev);
        }
        const rows = Array.from(assigneeMap.entries()).sort((a, b) => b[1].workItems - a[1].workItems);
        const totals = rows.reduce((acc, [, r]) => ({ workItems: acc.workItems + r.workItems, subtasks: acc.subtasks + r.subtasks, totalEst: acc.totalEst + r.totalEst, remainEst: acc.remainEst + r.remainEst }), { workItems: 0, subtasks: 0, totalEst: 0, remainEst: 0 });

        return createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center" onClick={() => setWorkloadSprintId(null)}>
            <div className="w-full max-w-[560px] max-h-[85vh] overflow-auto rounded-xl bg-white shadow-2xl border border-slate-200" onClick={(e) => e.stopPropagation()}>
              {/* Header */}
              <div className="flex items-start justify-between px-6 pt-5 pb-3">
                <div>
                  <h2 className="text-[16px] font-bold text-slate-900">{tr("workloadByAssignee")}</h2>
                  <p className="mt-0.5 text-[13px] text-slate-500">{sprint.name}</p>
                </div>
                <button onClick={() => setWorkloadSprintId(null)} className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors">
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg>
                </button>
              </div>

              {/* Toggle */}
              <div className="px-6 pb-4">
                <button onClick={() => setIncludeSubtasks(!includeSubtasks)} className="flex items-center gap-2.5">
                  <span className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${includeSubtasks ? "bg-green-500" : "bg-slate-300"}`}>
                    <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${includeSubtasks ? "translate-x-4" : "translate-x-0.5"}`} />
                  </span>
                  <span className="text-[13px] text-slate-600">{tr("includeSubtasks")}</span>
                </button>
              </div>

              {/* Content */}
              <div className="px-6 pb-2">
                {rows.length === 0 ? (
                  <div className="py-10 text-center">
                    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="mx-auto mb-3 text-slate-300" strokeLinecap="round">
                      <path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4-4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 00-3-3.87M16 3.13a4 4 0 010 7.75" />
                    </svg>
                    <p className="text-[14px] font-medium text-slate-500">{tr("noTasksInSprint")}</p>
                    <p className="mt-1 text-[12px] text-slate-400">{tr("dragTasksHint")}</p>
                  </div>
                ) : (
                  <table className="w-full">
                    <thead>
                      <tr className="border-b-2 border-slate-200">
                        <th className="pb-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">{tr("colAssignee")}</th>
                        <th className="pb-2.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-400 w-16">{tr("colTasks")}</th>
                        {includeSubtasks && <th className="pb-2.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-400 w-16">{tr("colSubtasks")}</th>}
                        <th className="pb-2.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-400 w-20">{tr("colEstimate")}</th>
                        <th className="pb-2.5 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-400 w-20">{tr("colRemaining")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(([id, row]) => (
                        <tr key={id} className="border-b border-slate-100 hover:bg-slate-50/50 transition-colors">
                          <td className="py-3">
                            <UserCardTrigger userId={id === "__unassigned" ? null : id} name={row.name} className="group/user flex min-w-0 items-center gap-2.5">
                              <UserAvatar name={row.name} avatarUrl={row.avatarUrl} className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ${id === "__unassigned" ? "bg-slate-400" : "bg-blue-500"}`} />
                              <span className={`text-[13px] font-medium text-slate-800 ${id === "__unassigned" ? "" : "group-hover/user:underline"}`}>{row.name}</span>
                            </UserCardTrigger>
                          </td>
                          <td className="text-center text-[13px] font-semibold text-slate-700">{row.workItems}</td>
                          {includeSubtasks && <td className="text-center text-[13px] text-slate-500">{row.subtasks}</td>}
                          <td className="text-center"><span className="inline-flex rounded-md bg-blue-50 px-2 py-0.5 text-[12px] font-semibold text-blue-700">{formatEstimate(row.totalEst)}</span></td>
                          <td className="text-center"><span className="inline-flex rounded-md bg-amber-50 px-2 py-0.5 text-[12px] font-semibold text-amber-700">{formatEstimate(row.remainEst)}</span></td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-slate-300">
                        <td className="py-3 text-[13px] font-bold text-slate-900">{tr("total")}</td>
                        <td className="text-center text-[13px] font-bold text-slate-900">{totals.workItems}</td>
                        {includeSubtasks && <td className="text-center text-[13px] font-bold text-slate-900">{totals.subtasks}</td>}
                        <td className="text-center"><span className="inline-flex rounded-md bg-blue-100 px-2 py-0.5 text-[12px] font-bold text-blue-800">{formatEstimate(totals.totalEst)}</span></td>
                        <td className="text-center"><span className="inline-flex rounded-md bg-amber-100 px-2 py-0.5 text-[12px] font-bold text-amber-800">{formatEstimate(totals.remainEst)}</span></td>
                      </tr>
                    </tfoot>
                  </table>
                )}
              </div>

              {/* Footer */}
              <div className="flex justify-end border-t border-slate-100 px-6 py-3">
                <button onClick={() => setWorkloadSprintId(null)}
                  className="rounded-lg bg-blue-600 px-5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700 transition-colors">
                  {tr("close")}
                </button>
              </div>
            </div>
          </div>, document.body
        );
      })()}
    </div>
  );
}

// ========== Quick Create Type Picker ==========
// Renders dropdown via portal to escape overflow-hidden containers.
