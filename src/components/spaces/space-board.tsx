"use client";

import { useState, useRef, useCallback, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateWorkItem, createWorkItem } from "@/actions/work-items";
import { PRIORITY_BADGE } from "@/lib/constants";
import { UserAvatar } from "@/components/ui/user-avatar";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { Input } from "@/components/ui/input";
import { CustomSelect } from "@/components/custom-select";
import { personOption } from "@/components/ui/person-option";
import { actionErrorMessage } from "@/lib/action-error";
import { AssigneeWithManager, useAssigneePairTitle } from "@/components/spaces/assignee-with-manager";
import { STATUS_ACCENT, WORK_ITEM_STATUSES, type WorkStatus } from "@/lib/work-item-status";
import { useTranslations } from "next-intl";
import { legacyCode, matchesWorkItemQuery } from "@/lib/work-item-task-code";
import { TaskCode } from "@/components/spaces/task-fields/task-code";
import { BlockedReasonDialog } from "@/components/spaces/task-fields/blocked-reason-dialog";
import { AiChip, AssigneeKindSwitch, WorkKindEmpty, WorkKindGroupHeader } from "@/components/work-kind/assignee-kind-switch";
import { useWorkKind } from "@/components/work-kind/use-assignee-kind";
import { countByWorkKind, defaultAssigneeKind, splitByWorkKind, WORK_KIND_GROUPS, type AssigneeKind, type WorkKindContext } from "@/lib/work-kind/work-kind-model";
import { CompleteTaskButton } from "@/components/complete-task/complete-task-button";
import type { CompleteTaskChange } from "@/components/complete-task/use-complete-task";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { resolveListState } from "@/lib/screen-state-model";
import { useSpaceCan } from "@/components/spaces/space-permissions-context";
import { useMediaQuery } from "@/components/spaces/calendar/calendar-hooks";
import { SpaceBoardMobile } from "@/components/spaces/space-board-mobile";
import { BOARD_MOBILE_QUERY } from "@/lib/board-mobile-model";
import type { WorkStageTone } from "@/lib/work-stage-model";
import { collectAssignees, collectManagers, collectProducts, countActiveFilters, matchesBacklogFilters, type FilterableItem, type Ref } from "@/lib/backlog-filter";
import { useBacklogFilters } from "@/hooks/use-backlog-filters";
import { projectOfEpicMap } from "@/lib/space-work-filter";
import { collectWorkStages } from "@/lib/work-stage-model";
import { vnToday } from "@/lib/calendar-time";
import { SpaceWorkFilterBar, WorkFilterSection } from "@/components/spaces/space-work-filter-bar";
import { Switch } from "@/components/ui/switch";
import { StudioLegacySwitch, TaskCreateStudio } from "@/components/create-studio/task-create-studio";
import type { TaskStudioContext } from "@/lib/tasks/task-studio-model";

interface Story {
  id: string;
  title: string;
  status: string;
  priority: string;
  points: number;
  taskNumber: number | null;
  /** Mã hiển thị TASK-#### (OGS-35). */
  taskCode?: string | null;
  epic: { id: string; title: string } | null;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  /** Người phụ trách — avatar nhỏ chồng góc avatar PIC khi khác người (AssigneeWithManager). */
  manager?: { id: string; name: string; avatarUrl?: string | null } | null;
  _count: { subtasks: number };
  subtasks: { status: string }[];
  /** Cờ rủi ro + mô tả (EXC-1786) — icon cạnh mã việc trên thẻ (chỉ Story / Task). */
  workItemType?: { name: string } | null;
  atRisk?: boolean;
  riskNote?: string | null;
  /** Giai đoạn AI (getWorkItems tính sẵn) — nhãn nhỏ trên dòng bản điện thoại (OGS-281). */
  workStage?: { key?: string; label: string; tone: WorkStageTone; hint?: string } | null;
  // OGS-284 (space Dự án — bộ lọc chung): các trường để khớp lọc như Danh sách. Thiếu → lọc đó bỏ qua.
  parent?: { id: string; product?: { id: string; name: string } | null } | null;
  product?: { id: string; name: string } | null;
  release?: { id: string } | null;
  workTypeId?: string | null;
  sprintId?: string | null;
  deadline?: Date | string | null;
  subtaskPeople?: { assignee: { id: string; name: string } | null; manager?: { id: string; name: string } | null }[];
}

/** OGS-284: dữ liệu dựng bộ lọc chung của tab Bảng (space loại Dự án). */
export interface BoardFilterData {
  currentUserId: string | null;
  workTypes: readonly Ref[];
  releases: readonly { id: string; name: string }[];
  epics: readonly { id: string; title: string }[];
  sprints: readonly { id: string; name: string; status: string }[];
  projects: readonly { id: string; name: string; epicIds: string[] }[];
}

/** Thẻ Bảng → dạng khớp bộ lọc chung (lib/backlog-filter). */
function toFilterable(s: Story): FilterableItem {
  return {
    title: s.title,
    taskCode: s.taskCode,
    taskNumber: s.taskNumber,
    assignee: s.assignee,
    manager: s.manager ?? null,
    product: s.product ?? null,
    parent: s.parent ?? null,
    release: s.release ?? null,
    workItemType: s.workTypeId ? { id: s.workTypeId } : null,
    subtasks: s.subtaskPeople,
    workStage: s.workStage?.key ? { key: s.workStage.key } : null,
    sprintId: s.sprintId,
    deadline: s.deadline,
    status: s.status,
  };
}

interface Member { id: string; name: string; role: string; avatarUrl?: string | null }

// 6 cột theo thứ tự trạng thái (OGS-35): Cần làm · Đang làm · Chờ duyệt · Xong · Bị chặn · Hủy (cuối).
// Tên cột lấy theo ngôn ngữ người xem (common.workStatus) lúc vẽ, không viết ở đây (OGS-73).
const COLUMN_ICON: Record<WorkStatus, string> = { TODO: "circle", IN_PROGRESS: "clock", IN_REVIEW: "review", DONE: "check", BLOCKED: "blocked", CANCELLED: "cancel" };
const COLUMN_STATUSES: readonly string[] = WORK_ITEM_STATUSES;
const ALL_COLUMNS = WORK_ITEM_STATUSES.map((status) => ({
  status: status as string,
  ...STATUS_ACCENT[status],
  icon: COLUMN_ICON[status],
  wipLimit: status === "IN_PROGRESS" ? 6 : 0,
}));
// OGS-284 (G1): Bảng của space loại Dự án chỉ 5 cột — việc Đã huỷ không lên Bảng (vẫn xem ở Danh sách).
const PROJECT_COLUMNS = ALL_COLUMNS.filter((c) => c.status !== "CANCELLED");
const PROJECT_COLUMN_STATUSES: readonly string[] = PROJECT_COLUMNS.map((c) => c.status);
/** 6 cột: màn rộng xếp 1 hàng (cuộn ngang khi hẹp), điện thoại xếp dọc. */
const BOARD_GRID = "grid grid-cols-1 gap-3 md:grid-flow-col md:auto-cols-[minmax(200px,1fr)] md:overflow-x-auto md:pb-1";

/** Màu cột pha trong suốt — accent có thể là hex hoặc var(--brand-*) (cột theo màu chủ đạo, OGS-9) nên không ghép mã alpha hex được. */
/** Người làm của thẻ — phân loại Người / Agent AI (OGS-118). */
const storyAssigneeId = (s: Story) => s.assignee?.id;

function tint(color: string, percent: number): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`;
}

function StatusIcon({ type, size = 12 }: { type: string; size?: number }) {
  const p = { width: size, height: size, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (type) {
    case "circle": return <svg {...p}><circle cx="8" cy="8" r="5" /></svg>;
    case "clock": return <svg {...p}><circle cx="8" cy="8" r="5" /><path d="M8 6v2.5l1.5 1" /></svg>;
    case "check": return <svg {...p}><circle cx="8" cy="8" r="5" /><path d="M6 8l1.5 1.5L10 6.5" /></svg>;
    case "review": return <svg {...p}><path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" /><circle cx="8" cy="8" r="1.8" /></svg>;
    case "blocked": return <svg {...p}><circle cx="8" cy="8" r="5" /><path d="M4.5 11.5l7-7" /></svg>;
    case "cancel": return <svg {...p}><circle cx="8" cy="8" r="5" /><path d="M6 6l4 4M10 6l-4 4" /></svg>;
    default: return null;
  }
}

export function SpaceBoard({ workItems: initialStories, members, spaceId, spaceKey, workKind = null, statusNamespace = "common.workStatus", projectFilters = null, createContext = null }: {
  workItems: Story[]; members: Member[]; spaceId: string; spaceKey: string;
  /** OGS-118: bộ chuyển Người / Agent AI / Tất cả. */
  workKind?: WorkKindContext | null;
  /** Tên cột / trạng thái — space HR & FIN (OGS-148) đổi tên hiển thị (Hoàn thành, Tạm hoãn): lib/hr-fin/hr-fin-model.ts workStatusNamespace. */
  statusNamespace?: "common.workStatus" | "common.workStatusHrFin";
  /**
   * OGS-284: tab Bảng của space loại Dự án — 5 cột (không có Đã huỷ), bộ lọc chung với Danh sách / Lộ trình (URL), thẻ không hiện mã
   * việc. null = Bảng cũ (CRM "Việc", HR & FIN): 6 cột + ô tìm / người làm / ưu tiên riêng.
   */
  projectFilters?: BoardFilterData | null;
  /** OGS-369: phần tự điền thêm của form Tạo việc chung (vd HR & FIN: nơi mở Tài chính / Nhân sự + Không gian theo nhóm đang lọc). */
  createContext?: Partial<TaskStudioContext> | null;
}) {
  const projectMode = projectFilters !== null;
  const COLUMNS = projectMode ? PROJECT_COLUMNS : ALL_COLUMNS;
  const columnStatuses = projectMode ? PROJECT_COLUMN_STATUSES : COLUMN_STATUSES;
  const tr = useTranslations("components.spaces.spaceBoard");
  const tlWorkStatus = useTranslations(statusNamespace);
  const tlPriority = useTranslations("common.priority");
  const tlKind = useTranslations("components.workKind");
  const tm = useTranslations("components.spaces.spaceBoardMobile");
  const assigneePairTitle = useAssigneePairTitle();
  const colLabel = (status: string) => tlWorkStatus(status);
  const priorityLabel = (p: string) => (["CRITICAL", "HIGH", "MEDIUM", "LOW"].includes(p) ? tlPriority(p) : p);
  const router = useRouter();
  const canCreate = useSpaceCan(spaceId)("issue.create");
  const [stories, setStories] = useState(initialStories);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);
  const [dropping, setDropping] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const [isDragMoving, setIsDragMoving] = useState(false);

  // Filters
  const [search, setSearch] = useState("");
  const [filterAssignee, setFilterAssignee] = useState("all");
  const [filterPriority, setFilterPriority] = useState("all");
  const [swimlane, setSwimlane] = useState<"none" | "assignee">("none");

  // Quick create — OGS-369: nút "+ Tạo" của cột mở form Tạo việc chung (trạng thái = cột nếu hợp lệ); cờ createStudio.task tắt → dòng nhập
  // tên cũ ngay trong cột (StudioLegacySwitch).
  const [studioCol, setStudioCol] = useState<string | null>(null);
  const [quickCreateCol, setQuickCreateCol] = useState<string | null>(null);
  const [quickCreateTitle, setQuickCreateTitle] = useState("");
  const [creating, setCreating] = useState(false);

  const dragSourceCol = useRef<string | null>(null);
  const colRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const didDrag = useRef(false);
  const dragOverColRef = useRef<string | null>(null);
  const draggingIdRef = useRef<string | null>(null);
  const cachedRects = useRef<Record<string, DOMRect>>({});
  const rafId = useRef(0);
  const lastPointer = useRef({ x: 0, y: 0 });
  const handleDropRef = useRef<(status: string) => void>(() => {});
  // Kéo sang "Bị chặn" (OGS-35) → hỏi lý do rồi mới lưu.
  const [blockedDrop, setBlockedDrop] = useState<string | null>(null);
  // OGS-281: điện thoại (≤ 768px) → danh sách nhóm, không kéo thả. Việc đang lưu đổi trạng thái (dòng mờ, ở nhóm cũ tới khi lưu xong).
  const isMobile = useMediaQuery(BOARD_MOBILE_QUERY, false);
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(() => new Set());

  // Nhận dữ liệu mới từ trang (router.refresh) khi không đang kéo / lưu. Chỉ đồng bộ khi trang thật sự gửi dữ liệu mới — không ghi đè
  // trạng thái vừa đổi trên máy trong lúc chờ tải lại.
  const [syncedFrom, setSyncedFrom] = useState(initialStories);
  if (initialStories !== syncedFrom && !draggingId && !updating && savingIds.size === 0) {
    setSyncedFrom(initialStories);
    setStories(initialStories);
  }

  // OGS-118: bộ chuyển (lọc sau bộ lọc thường; "Tất cả" → mỗi cột chia 2 phần Người / Agent AI, thu gọn được).
  const wk = useWorkKind(workKind, "board", spaceId, stories, storyAssigneeId);
  const { kind: assigneeKind, kindOf } = wk;
  const splitMode = wk.enabled && wk.switchVisible && assigneeKind === "all";

  // OGS-284: bộ lọc chung trên URL (cùng Danh sách / Lộ trình) — chỉ bật ở space Dự án; Bảng cũ giữ ô lọc riêng bên dưới.
  const viewerId = projectFilters?.currentUserId ?? null;
  const shared = useBacklogFilters(undefined, viewerId, projectMode);
  const sharedFilters = shared.filters;
  const projectList = projectFilters?.projects;
  const matchCtx = useMemo(() => ({
    projectOfEpic: projectList && projectList.length > 0 ? projectOfEpicMap(projectList) : undefined,
    today: vnToday(),
  }), [projectList]);

  // Filter stories once, and group by status — avoids re-filtering 3-6× per render
  // across columns/swimlanes. Keyed on the data + active filters.
  const { filtered, byStatus, kindCounts } = useMemo(() => {
    const base = stories.filter((s) => {
      // OGS-284: space Dự án — 5 cột (không Đã huỷ) + bộ lọc chung.
      if (projectMode) return s.status !== "CANCELLED" && matchesBacklogFilters(toFilterable(s), sharedFilters, spaceKey, matchCtx);
      // Tìm theo tên, mã TASK-#### hoặc mã cũ (OGS-35).
      if (search && !matchesWorkItemQuery(s, legacyCode(spaceKey, s.taskNumber), search)) return false;
      if (filterAssignee !== "all" && s.assignee?.id !== filterAssignee) return false;
      if (filterPriority !== "all" && s.priority !== filterPriority) return false;
      return true;
    });
    const list = assigneeKind === "all" ? base : base.filter((s) => kindOf(s) === assigneeKind);
    const map = new Map<string, Story[]>();
    for (const col of COLUMNS) map.set(col.status, []);
    for (const s of list) {
      const bucket = map.get(s.status);
      if (bucket) bucket.push(s);
    }
    return { filtered: list, byStatus: map, kindCounts: countByWorkKind(base, kindOf) };
  }, [stories, search, filterAssignee, filterPriority, spaceKey, assigneeKind, kindOf, projectMode, sharedFilters, matchCtx, COLUMNS]);

  // 5 trạng thái dùng chung (OGS-167): bảng chưa có việc nào → "Chưa có dữ liệu" (giữ các cột để tạo nhanh); bộ lọc ra rỗng → "Không có
  // kết quả" + Xoá bộ lọc thay cho bảng. Bộ chuyển Người / Agent AI có câu rỗng riêng (WorkKindEmpty).
  const filtering = projectMode ? countActiveFilters(sharedFilters) > 0 : search !== "" || filterAssignee !== "all" || filterPriority !== "all";
  const listState = resolveListState(projectMode ? stories.filter((s) => s.status !== "CANCELLED").length : stories.length, kindCounts.all, filtering);
  const clearFilters = () => { if (projectMode) shared.clearFilters(); else { setSearch(""); setFilterAssignee("all"); setFilterPriority("all"); } };

  // OGS-284: tuỳ chọn của bộ lọc chung (người / sản phẩm / giai đoạn có trong Bảng).
  const filterOptions = useMemo(() => {
    if (!projectMode) return null;
    const rows = stories.map((s) => ({ ...toFilterable(s), assignee: s.assignee, manager: s.manager ?? null, subtasks: s.subtaskPeople ?? [] }));
    return {
      people: collectAssignees(members, rows, viewerId),
      managers: collectManagers(rows, viewerId),
      products: collectProducts(rows.map((r) => ({ product: r.product, parent: r.parent, workItemType: null }))),
      stages: collectWorkStages(stories.map((s) => ({ workStage: s.workStage?.key ? { key: s.workStage.key } : null }))),
    };
  }, [projectMode, stories, members, viewerId]);

  // Drag logic (same rAF pattern)
  useEffect(() => {
    if (!draggingId) return;
    draggingIdRef.current = draggingId;
    const rects: Record<string, DOMRect> = {};
    for (const [status, el] of Object.entries(colRefs.current)) { if (el) rects[status] = el.getBoundingClientRect(); }
    cachedRects.current = rects;

    function tick() {
      const { x, y } = lastPointer.current;
      if (overlayRef.current) overlayRef.current.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
      let found: string | null = null;
      for (const [status, rect] of Object.entries(cachedRects.current)) {
        if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) { found = status; break; }
      }
      if (found !== dragOverColRef.current) { dragOverColRef.current = found; setDragOverCol(found); }
      rafId.current = requestAnimationFrame(tick);
    }

    function onPointerMove(e: PointerEvent) {
      if (!didDrag.current) { didDrag.current = true; setIsDragMoving(true); rafId.current = requestAnimationFrame(tick); }
      lastPointer.current.x = e.clientX; lastPointer.current.y = e.clientY;
    }
    function onPointerUp() {
      cancelAnimationFrame(rafId.current);
      const col = dragOverColRef.current;
      if (col && draggingIdRef.current && didDrag.current) handleDropRef.current(col);
      else { setDraggingId(null); setDragOverCol(null); dragSourceCol.current = null; }
      didDrag.current = false; draggingIdRef.current = null; dragOverColRef.current = null; setIsDragMoving(false);
    }

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    return () => { cancelAnimationFrame(rafId.current); window.removeEventListener("pointermove", onPointerMove); window.removeEventListener("pointerup", onPointerUp); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draggingId]);

  const handlePointerDown = useCallback((e: React.PointerEvent, story: Story) => {
    if (e.button !== 0) return; e.preventDefault();
    setDraggingId(story.id); dragSourceCol.current = story.status; didDrag.current = false; lastPointer.current = { x: e.clientX, y: e.clientY };
    requestAnimationFrame(() => { if (overlayRef.current) overlayRef.current.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -50%)`; });
  }, []);

  const moveTo = useCallback(async (id: string, targetStatus: string, blockedReason?: string) => {
    const prev = stories;
    setStories((p) => p.map((s) => s.id === id ? { ...s, status: targetStatus } : s));
    setDropping(targetStatus); setUpdating(true);
    try {
      await updateWorkItem(id, blockedReason ? { status: targetStatus, blockedReason } : { status: targetStatus });
      toast.success(tr("movedTo", { status: tlWorkStatus(targetStatus) })); router.refresh();
    }
    // Máy chủ chặn (thiếu PIC / lý do / minh chứng) → thẻ về cột cũ + báo lỗi tiếng Việt.
    catch (err) { setStories(prev); toast.error(actionErrorMessage(err, tr("moveFailed"))); }
    finally { setTimeout(() => setDropping(null), 400); setUpdating(false); }
  }, [stories, router, tr, tlWorkStatus]);

  // Bản điện thoại (menu ⋯): cùng action với kéo thả nhưng dòng ở lại nhóm cũ (mờ) tới khi máy chủ nhận; bị chặn → báo đúng lý do.
  const moveOnMobile = useCallback(async (id: string, targetStatus: string, blockedReason?: string) => {
    setSavingIds((p) => new Set(p).add(id));
    try {
      await updateWorkItem(id, blockedReason ? { status: targetStatus, blockedReason } : { status: targetStatus });
      setStories((p) => p.map((s) => (s.id === id ? { ...s, status: targetStatus } : s)));
      toast.success(tr("movedTo", { status: tlWorkStatus(targetStatus) })); router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, tr("moveFailed"))); }
    finally { setSavingIds((p) => { const n = new Set(p); n.delete(id); return n; }); }
  }, [router, tr, tlWorkStatus]);

  const handleDrop = useCallback(async (targetStatus: string) => {
    const id = draggingIdRef.current; if (!id) return;
    const story = stories.find((s) => s.id === id);
    setDraggingId(null); setDragOverCol(null); setIsDragMoving(false); dragSourceCol.current = null;
    if (!story || story.status === targetStatus) return;
    if (targetStatus === "BLOCKED") { setBlockedDrop(id); return; }
    await moveTo(id, targetStatus);
  }, [stories, moveTo]);
  handleDropRef.current = handleDrop;

  async function handleQuickCreate(status: string) {
    if (!quickCreateTitle.trim()) return;
    setCreating(true);
    try {
      await createWorkItem({ title: quickCreateTitle.trim(), status: status as WorkStatus, spaceId, priority: "MEDIUM" });
      setQuickCreateTitle(""); setQuickCreateCol(null); toast.success(tr("created")); router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, tr("createFailed"))); }
    finally { setCreating(false); }
  }

  // Ô tick "Hoàn thành" trên thẻ (OGS-136): thẻ sang cột mới ngay (Xong / Chờ duyệt, hoặc về cột cũ khi Hoàn tác) rồi tải lại.
  const onCompleteChange = useCallback((change: CompleteTaskChange) => {
    setStories((p) => p.map((s) => (s.id === change.task.id ? { ...s, status: change.to } : s)));
    router.refresh();
  }, [router]);
  const completeButton = (story: Story) => (
    <CompleteTaskButton
      task={{ kind: "item", id: story.id, status: story.status as WorkStatus, title: story.title }}
      variant="icon"
      onCompleted={onCompleteChange}
      onUndone={onCompleteChange}
      onEvidence={() => router.push(`/spaces/${spaceId}/work-items/${story.id}`)}
    />
  );

  const defaultKind: AssigneeKind = workKind ? defaultAssigneeKind(workKind) : "all";
  const kindVisible = wk.enabled && wk.switchVisible;
  const kindLabel: Record<AssigneeKind, string> = { people: tlKind("nguoi"), agent: tlKind("agentAi"), all: tlKind("tatCa") };
  const kindChanged = kindVisible && assigneeKind !== defaultKind;
  const clearAllFilters = () => { clearFilters(); setSwimlane("none"); if (kindChanged) wk.setKind(defaultKind); };
  // OGS-284: thanh lọc chung (space Dự án) — dùng cho cả máy tính lẫn điện thoại. "Chia theo người" nằm trong tấm Lọc.
  const projectToolbar = projectFilters && filterOptions ? (
    <SpaceWorkFilterBar {...shared} currentUserId={viewerId} people={filterOptions.people} managers={filterOptions.managers}
      products={filterOptions.products} workTypes={projectFilters.workTypes} releases={projectFilters.releases} epics={projectFilters.epics}
      sprints={projectFilters.sprints} projects={projectFilters.projects} workStages={filterOptions.stages}
      kindSwitch={kindVisible ? <AssigneeKindSwitch value={assigneeKind} onChange={wk.setKind} counts={kindCounts} /> : null}
      kindChip={kindChanged ? { key: "kind", label: tm("chipNguoiHayAgent", { name: kindLabel[assigneeKind] }), onRemove: () => wk.setKind(defaultKind) } : null}
      extraChips={swimlane === "assignee" ? [{ key: "swimlane", label: tr("swimlanes"), onRemove: () => setSwimlane("none") }] : []}
      onClearAll={clearAllFilters}
      panelExtra={
        <WorkFilterSection label={tr("swimlanes")}>
          <div className="flex items-center gap-3">
            <span className="min-w-0 flex-1 text-[14px] text-os-ink">{tm("chiaTheoNguoiHint")}</span>
            <Switch checked={swimlane === "assignee"} onChange={(on) => setSwimlane(on ? "assignee" : "none")} aria-label={tr("swimlanes")} />
          </div>
        </WorkFilterSection>
      } />
  ) : null;

  if (isMobile) {
    const clearMobile = clearAllFilters;
    let before: React.ReactNode = null;
    if (listState === "empty") before = <ScreenEmpty title={tr("chuaCoViecNao")} hint={tm("goiYTaoViec")} />;
    else if (listState === "no-results") before = <ScreenNoResults hint={tr("khongCoViecKhop")} onClear={clearMobile} />;
    else if (wk.enabled && assigneeKind !== "all" && filtered.length === 0) before = <WorkKindEmpty kind={assigneeKind} className="rounded-lg border border-dashed border-slate-200 bg-white" />;
    return (
      <>
        <SpaceBoardMobile
          toolbar={projectToolbar}
          items={filtered}
          statuses={columnStatuses}
          statusLabel={colLabel}
          spaceId={spaceId}
          members={members}
          search={search}
          onSearch={setSearch}
          filterAssignee={filterAssignee}
          onFilterAssignee={setFilterAssignee}
          filterPriority={filterPriority}
          onFilterPriority={setFilterPriority}
          swimlane={swimlane === "assignee"}
          onSwimlane={(on) => setSwimlane(on ? "assignee" : "none")}
          kindSwitch={kindVisible ? <AssigneeKindSwitch value={assigneeKind} onChange={wk.setKind} counts={kindCounts} /> : null}
          kindChip={kindChanged ? { key: "kind", label: tm("chipNguoiHayAgent", { name: kindLabel[assigneeKind] }), onRemove: () => wk.setKind(defaultKind) } : null}
          onClearFilters={clearMobile}
          canClear={filtering || swimlane === "assignee" || kindChanged}
          savingIds={savingIds}
          onMove={(story, status) => { if (status === "BLOCKED") setBlockedDrop(story.id); else void moveOnMobile(story.id, status); }}
          renderTick={completeButton}
          isAgent={(story) => wk.enabled && kindOf(story) === "agent"}
          before={before}
        />
        <BlockedReasonDialog open={blockedDrop !== null} onCancel={() => setBlockedDrop(null)}
          onConfirm={(reason) => { const id = blockedDrop; setBlockedDrop(null); if (id) void moveOnMobile(id, "BLOCKED", reason); }} />
      </>
    );
  }

  const draggingStory = stories.find((s) => s.id === draggingId);
  const draggingCol = COLUMNS.find((c) => c.status === dragSourceCol.current);


  function renderCard(story: Story, col: (typeof COLUMNS)[number]) {
    const isDraggedCard = draggingId === story.id;
    const doneSub = story.subtasks.filter((st) => st.status === "DONE").length;
    const totalSub = story._count.subtasks;
    return (
      <div key={story.id} onPointerDown={(e) => handlePointerDown(e, story)} className="group relative touch-none"
        style={{ opacity: isDraggedCard ? 0.25 : 1, transform: isDraggedCard ? "scale(0.95)" : "scale(1)", transition: "all 0.2s cubic-bezier(0.2,0,0,1)" }}>
        <div className="relative cursor-grab overflow-hidden rounded-lg bg-white shadow-none hover:shadow-[0_4px_12px_-2px_rgba(0,0,0,0.1)] hover:-translate-y-0.5 active:cursor-grabbing transition-[transform,box-shadow] duration-150"
          style={{ boxShadow: isDraggedCard ? `0 0 0 2px ${tint(col.accent, 13)}` : undefined, borderLeft: `3px solid ${story.priority === "HIGH" ? "#ef4444" : story.priority === "MEDIUM" ? "#f59e0b" : "#94a3b8"}` }}>
          <div className="absolute left-0 top-0 h-full w-[3px] rounded-l-lg" style={{ background: col.accent, opacity: 0.3 }} />
          <div className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded opacity-0 transition-opacity group-hover:opacity-60">
            <svg width="10" height="10" viewBox="0 0 10 10" fill="#94a3b8"><circle cx="3" cy="2" r="1"/><circle cx="7" cy="2" r="1"/><circle cx="3" cy="5" r="1"/><circle cx="7" cy="5" r="1"/><circle cx="3" cy="8" r="1"/><circle cx="7" cy="8" r="1"/></svg>
          </div>
          <div className="px-3 py-2.5 pl-4" onClick={() => { if (!didDrag.current && !draggingId) router.push(`/spaces/${spaceId}/work-items/${story.id}`); }}>
            {/* role=link chỉ bọc phần tiêu đề — avatar (nút mở hồ sơ) không được lồng trong link */}
            <div role="link" tabIndex={0}>
              <div className="mb-1.5 flex items-center gap-1.5">
                {!projectMode && <TaskCode taskCode={story.taskCode} className="text-[10px] font-semibold text-slate-400" />}
                <RiskFlagBadge item={story} />
                <span className={`ml-auto inline-flex rounded-full border px-2 py-[2px] text-[10px] font-semibold ${PRIORITY_BADGE[story.priority] ?? "bg-slate-100 text-slate-500"}`}>{priorityLabel(story.priority)}</span>
              </div>
              <p className="mb-2 line-clamp-2 text-[12px] font-medium leading-[1.4] text-slate-800">{story.title}</p>
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {completeButton(story)}
                {story.points > 0 && <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-slate-100 px-1 text-[10px] font-bold text-slate-500">{story.points}</span>}
                {totalSub > 0 && <span className="text-[10px] text-slate-400">{doneSub}/{totalSub}</span>}
              </div>
              {story.assignee && (
                <span className="flex items-center gap-1">
                  {/* OGS-118: chip "AI" cạnh người làm của việc agent. */}
                  {wk.enabled && kindOf(story) === "agent" && <AiChip />}
                  <UserCardTrigger userId={story.assignee.id} name={story.assignee.name}>
                    {/* Thẻ hẹp → chỉ cặp avatar, không hiện tên ngắn người phụ trách */}
                    <AssigneeWithManager assignee={story.assignee} manager={story.manager} size={18} showName={false}>
                      <UserAvatar name={story.assignee.name} avatarUrl={story.assignee.avatarUrl}
                        title={assigneePairTitle({ assignee: story.assignee, manager: story.manager })}
                        className="flex h-[18px] w-[18px] items-center justify-center rounded-full text-[7px] font-bold text-white"
                        style={story.assignee.avatarUrl ? undefined : { background: col.accent, opacity: 0.7 }} />
                    </AssigneeWithManager>
                  </UserCardTrigger>
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Filter bar — OGS-284: space Dự án dùng bộ lọc chung */}
      {projectToolbar ? <div className="mb-3">{projectToolbar}</div> : (
      <div className="mb-3 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 shadow-[0_1px_4px_0_rgba(0,0,0,0.06)]">
        <div className="relative flex-1 min-w-0 sm:min-w-[160px] sm:max-w-[240px]">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" className="absolute left-2.5 top-1/2 -translate-y-1/2">
            <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
          </svg>
          <Input placeholder={tr("searchTasks")} value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 pl-8 text-[12px] border-slate-200 bg-slate-50/50 focus:bg-white" />
        </div>
        <div className="w-full sm:w-[140px]">
          <CustomSelect value={filterAssignee} onChange={setFilterAssignee} options={[{ value: "all", label: tr("allAssignees") }, ...members.map((m) => personOption(m))]} />
        </div>
        <div className="w-full sm:w-[120px]">
          <CustomSelect value={filterPriority} onChange={setFilterPriority} options={[{ value: "all", label: tr("allPriorities") }, { value: "HIGH", label: tlPriority("HIGH") }, { value: "MEDIUM", label: tlPriority("MEDIUM") }, { value: "LOW", label: tlPriority("LOW") }]} />
        </div>
        {filtering && (
          <button onClick={clearFilters} className="text-[11px] font-medium text-blue-600 hover:underline">{tr("clearFilters")}</button>
        )}
        <button onClick={() => setSwimlane(swimlane === "none" ? "assignee" : "none")}
          className={`ml-auto flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${swimlane === "assignee" ? "border-blue-200 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M3 6h18M3 12h18M3 18h18" /></svg>
          {tr("swimlanes")}
        </button>
      </div>
      )}

      {/* OGS-118: bộ chuyển Người | Agent AI | Tất cả — 1 hàng ngay trên bảng, ngoài thanh lọc (space Dự án: trong tấm Lọc). */}
      {!projectMode && wk.enabled && wk.switchVisible && (
        <AssigneeKindSwitch className="mb-3" value={assigneeKind} onChange={wk.setKind} counts={kindCounts} />
      )}
      {wk.enabled && assigneeKind !== "all" && filtered.length === 0 && kindCounts.all > 0 && (
        <WorkKindEmpty kind={assigneeKind} className="mb-3 rounded-lg border border-dashed border-slate-200 bg-white" />
      )}
      {listState === "empty" && (
        <ScreenEmpty
          className="mb-3"
          title={tr("chuaCoViecNao")}
          hint={tr("goiYTaoViec")}
          action={canCreate ? (
            <button type="button" onClick={() => setStudioCol("TODO")}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-[13px] font-semibold text-white shadow-sm hover:bg-blue-700">
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M8 3v10M3 8h10" /></svg>
              {tr("taoViec")}
            </button>
          ) : undefined}
        />
      )}

      {/* Board */}
      {listState === "no-results" ? (
        <ScreenNoResults hint={tr("khongCoViecKhop")} onClear={clearFilters} />
      ) : swimlane === "assignee" ? (
        // Swimlane mode: group by assignee, each row = 1 person
        <div className="space-y-3" style={{ userSelect: draggingId ? "none" : undefined }}>
          {/* Column headers */}
          <div className={`hidden md:grid ${BOARD_GRID.replace("grid grid-cols-1 ", "")}`}>
            {COLUMNS.map((col) => (
              <div key={col.status} className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-100">
                <span className="flex h-5 w-5 items-center justify-center rounded-md" style={{ background: tint(col.accent, 9), color: col.accent }}><StatusIcon type={col.icon} size={11} /></span>
                <span className="text-[12px] font-semibold text-slate-700">{colLabel(col.status)}</span>
                <span className="ml-auto inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[10px] font-bold" style={{ background: tint(col.accent, 8), color: col.accent }}>{byStatus.get(col.status)?.length ?? 0}</span>
              </div>
            ))}
          </div>
          {/* Swimlane rows */}
          {(() => {
            const assigneeIds = [...new Set(filtered.map((s) => s.assignee?.id ?? "unassigned"))];
            // Người không có trong danh sách chọn (tài khoản hệ thống / đã rời space) → lấy tên từ chính việc được giao.
            const personOf = (aid: string) => members.find((m) => m.id === aid) ?? filtered.find((s) => s.assignee?.id === aid)?.assignee;
            const lanes = assigneeIds.map((aid) => ({
              id: aid,
              name: aid === "unassigned" ? tr("unassigned") : (personOf(aid)?.name ?? tr("unknownPerson")),
              avatarUrl: personOf(aid)?.avatarUrl ?? null,
              workItems: filtered.filter((s) => (s.assignee?.id ?? "unassigned") === aid),
            }));
            return lanes.map((lane) => (
              <div key={lane.id} className="rounded-xl border border-slate-200/60 bg-white overflow-hidden">
                <div className="flex items-center gap-2.5 bg-slate-50/80 px-4 py-2.5 border-b border-slate-200/60">
                  <UserCardTrigger userId={lane.id === "unassigned" ? null : lane.id} name={lane.name} className="group/user inline-flex min-w-0 items-center gap-2.5">
                    <UserAvatar name={lane.name} avatarUrl={lane.avatarUrl}
                      className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-slate-200 to-slate-300 text-[10px] font-bold text-slate-700 shadow-sm" />
                    <span className={`text-[13px] font-semibold text-slate-800 ${lane.id === "unassigned" ? "" : "group-hover/user:underline"}`}>{lane.name}</span>
                  </UserCardTrigger>
                  {wk.enabled && lane.workItems[0] && kindOf(lane.workItems[0]) === "agent" && <AiChip />}
                  <span className="inline-flex rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">{tr("tasksN", { count: lane.workItems.length })}</span>
                </div>
                <div className={`${BOARD_GRID.replace("gap-3", "gap-px")} bg-slate-100`}>
                  {COLUMNS.map((col) => {
                    const colStories = lane.workItems.filter((s) => s.status === col.status);
                    return (
                      <div key={col.status} className="bg-white p-2 min-h-[60px] space-y-1.5" ref={(el) => { colRefs.current[`${lane.id}-${col.status}`] = el; }}>
                        {colStories.map((story) => {
                          const isDraggedCard = draggingId === story.id;
                          return (
                            <div key={story.id} onPointerDown={(e) => handlePointerDown(e, story)} className="group touch-none"
                              style={{ opacity: isDraggedCard ? 0.25 : 1, transition: "opacity 0.15s" }}>
                              <div className="relative cursor-grab overflow-hidden rounded-lg bg-white border border-slate-200/60 px-2.5 py-1.5 pl-3.5 text-[11px] shadow-[0_1px_2px_0_rgba(0,0,0,0.04)] hover:shadow-[0_3px_8px_-2px_rgba(0,0,0,0.1)] hover:-translate-y-px transition-[transform,box-shadow] duration-150 active:cursor-grabbing"
                                style={{ borderLeftColor: story.priority === "HIGH" ? "#ef4444" : story.priority === "MEDIUM" ? "#f59e0b" : "#94a3b8", borderLeftWidth: "3px" }}
                                onClick={() => { if (!didDrag.current && !draggingId) router.push(`/spaces/${spaceId}/work-items/${story.id}`); }}>
                                <div className="flex items-center gap-1 mb-0.5">
                                  {completeButton(story)}
                                  {!projectMode && <TaskCode taskCode={story.taskCode} className="text-[9px] text-slate-400 font-mono" />}
                                  <RiskFlagBadge item={story} />
                                  {wk.enabled && kindOf(story) === "agent" && <AiChip />}
                                  <span className={`ml-auto inline-flex rounded-full border px-1.5 py-[1px] text-[9px] font-semibold ${PRIORITY_BADGE[story.priority] ?? ""}`}>{priorityLabel(story.priority)[0]}</span>
                                </div>
                                <p className="text-[11px] font-medium text-slate-700 line-clamp-2">{story.title}</p>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            ));
          })()}
        </div>
      ) : (
      <div className={BOARD_GRID} style={{ userSelect: draggingId ? "none" : undefined }}>
        {COLUMNS.map((col) => {
          const colStories = byStatus.get(col.status) ?? [];
          const isOver = dragOverCol === col.status;
          const isDragging = !!draggingId;
          const isValidTarget = isDragging && col.status !== dragSourceCol.current;
          const justDropped = dropping === col.status;
          const overWip = col.wipLimit > 0 && colStories.length > col.wipLimit;
          const atWip = col.wipLimit > 0 && colStories.length === col.wipLimit;

          return (
            <div key={col.status} ref={(el) => { colRefs.current[col.status] = el; }}
              className="flex flex-col rounded-xl border transition-all duration-200"
              style={{
                background: isOver && isValidTarget ? col.accentLight : isDragging && isValidTarget ? `color-mix(in srgb, ${col.accentLight} 50%, white)` : "var(--os-input)",
                borderColor: isOver && isValidTarget ? tint(col.accent, 38) : "#e2e8f0",
                boxShadow: isOver && isValidTarget ? `inset 0 0 0 2px ${tint(col.accent, 31)}, 0 0 24px -4px ${tint(col.accent, 13)}` : justDropped ? `inset 0 0 0 2px ${tint(col.accent, 19)}` : "0 1px 3px 0 rgba(0,0,0,0.03)",
                transform: isOver && isValidTarget ? "scale(1.01)" : "scale(1)",
              }}>
              {/* Header */}
              <div className="flex items-center gap-2 px-3 py-2.5 border-b border-slate-200/50">
                <span className="flex h-5 w-5 items-center justify-center rounded-md" style={{ background: tint(col.accent, 9), color: col.accent }}><StatusIcon type={col.icon} size={11} /></span>
                <span className="text-[12px] font-semibold text-slate-700">{colLabel(col.status)}</span>
                <span className={`ml-auto flex h-[20px] min-w-[20px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold transition-all duration-300 ${overWip ? "bg-red-100 text-red-600" : atWip ? "bg-amber-100 text-amber-600" : ""}`}
                  style={!overWip && !atWip ? { background: colStories.length > 0 ? tint(col.accent, 8) : "#f1f5f9", color: colStories.length > 0 ? col.accent : "#94a3b8" } : {}}>
                  {colStories.length}{col.wipLimit > 0 ? ` / ${col.wipLimit}` : ""}
                </span>
              </div>

              {/* Cards */}
              <div className="flex-1 space-y-1.5 px-2 pb-2" style={{ minHeight: isDragging ? "120px" : "60px" }}>
                {splitMode
                  ? (() => {
                      const groups = splitByWorkKind(colStories, kindOf);
                      return WORK_KIND_GROUPS.map((k) => (
                        <div key={k} className="space-y-1.5" data-board-kind-group={k}>
                          <WorkKindGroupHeader kind={k} count={groups[k].length} collapsed={wk.collapsed.has(k)} onToggle={() => wk.toggleCollapsed(k)}
                            className="rounded px-1 pt-1 text-[11px]" />
                          {!wk.collapsed.has(k) && groups[k].map((story) => renderCard(story, col))}
                        </div>
                      ));
                    })()
                  : colStories.map((story) => renderCard(story, col))}

                {isDragging && isValidTarget && (
                  <div className="flex items-center justify-center rounded-lg border-2 border-dashed transition-all duration-200"
                    style={{ borderColor: isOver ? col.accent : tint(col.accent, 19), background: isOver ? tint(col.accent, 3) : "transparent", minHeight: isOver ? "56px" : "44px" }}>
                    <div className="flex items-center gap-1.5" style={{ color: isOver ? col.accent : tint(col.accent, 50) }}>
                      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                      <span className="text-[11px] font-semibold">{isOver ? tr("dropInto", { status: colLabel(col.status) }) : tr("moveToStatus", { status: colLabel(col.status) })}</span>
                    </div>
                  </div>
                )}

                {colStories.length === 0 && !isDragging && (
                  <div className="flex h-[60px] items-center justify-center rounded-lg border border-dashed border-slate-200/60">
                    <span className="text-[11px] text-slate-300">{tr("noTasks")}</span>
                  </div>
                )}

                {/* Quick create */}
                {quickCreateCol === col.status ? (
                  <form onSubmit={(e) => { e.preventDefault(); handleQuickCreate(col.status); }} className="mt-1.5">
                    <Input autoFocus placeholder={tr("quickCreatePlaceholder")} value={quickCreateTitle} onChange={(e) => setQuickCreateTitle(e.target.value)}
                      onBlur={() => { if (!quickCreateTitle.trim()) setQuickCreateCol(null); }} disabled={creating} className="h-8 text-[12px] border-slate-300 bg-white shadow-sm focus:border-blue-400 focus:ring-blue-200" />
                  </form>
                ) : (
                  <button onClick={() => setStudioCol(col.status)} data-board-create={col.status}
                    className="mt-1.5 flex w-full items-center gap-1.5 rounded-lg border border-dashed border-slate-200 px-3 py-2 text-[11px] font-medium text-slate-400 transition-all hover:border-slate-300 hover:bg-white hover:text-slate-600 hover:shadow-sm">
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                    {tr("create")}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}

      {/* Drag overlay */}
      {draggingId && draggingStory && draggingCol && isDragMoving && createPortal(
        <div ref={overlayRef} style={{ position: "fixed", left: 0, top: 0, width: 220, zIndex: 9999, pointerEvents: "none", willChange: "transform" }}>
          <div className="relative overflow-hidden rounded-lg border bg-white" style={{ borderColor: draggingCol.accent, boxShadow: `0 20px 40px -8px rgba(0,0,0,0.18), 0 0 0 1px ${tint(draggingCol.accent, 19)}` }}>
            <div className="absolute left-0 top-0 h-full w-[3px] rounded-l-lg" style={{ background: draggingCol.accent }} />
            <div className="px-3 py-2.5 pl-4">
              <div className="mb-1.5 flex items-center gap-1.5">
                {!projectMode && <TaskCode taskCode={draggingStory.taskCode} className="text-[10px] font-semibold text-slate-400" />}
                <span className={`ml-auto inline-flex rounded-full border px-1.5 py-[1px] text-[9px] font-semibold ${PRIORITY_BADGE[draggingStory.priority] ?? ""}`}>{priorityLabel(draggingStory.priority)}</span>
              </div>
              <p className="line-clamp-2 text-[12px] font-medium leading-[1.4] text-slate-800">{draggingStory.title}</p>
            </div>
          </div>
        </div>,
        document.body,
      )}
      <BlockedReasonDialog open={blockedDrop !== null} onCancel={() => setBlockedDrop(null)}
        onConfirm={(reason) => { const id = blockedDrop; setBlockedDrop(null); if (id) void moveTo(id, "BLOCKED", reason); }} />
      {studioCol && (
        <TaskCreateStudio
          context={{ source: "kanban", ...createContext, spaceId, status: studioCol }}
          spaceFromContext
          notify
          onClose={() => setStudioCol(null)}
          onCreated={() => router.refresh()}
          legacy={() => (
            <StudioLegacySwitch run={() => { setQuickCreateCol(studioCol); setQuickCreateTitle(""); setStudioCol(null); }} />
          )}
        />
      )}
    </>
  );
}
