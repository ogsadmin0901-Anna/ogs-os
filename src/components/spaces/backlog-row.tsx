"use client";

import { PrivateWorkBadge } from "@/components/spaces/private-work-toggle";
import { Fragment, useState, memo, useEffect, useRef, useCallback, useMemo } from "react";
import { WorkStageChip } from "@/components/spaces/work-stage-chip";
import type { WorkStageView } from "@/lib/work-stage-model";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { toastActionError } from "@/lib/toast-helpers";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { AgentGroupHeader } from "@/components/ui/person-option";
import { updateWorkItem, updateSubtask, reorderSubtasks } from "@/actions/work-items";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";
import { EpicPickerMenu } from "@/components/spaces/epic-picker-menu";
import { WorkItemActionsMenu } from "@/components/spaces/work-item-actions-menu";
import { useSpaceCanOn, type ItemOwners } from "@/components/spaces/space-permissions-context";
import { sendWorkItemBackToDiscovery } from "@/components/spaces/intake/work-item-intake-bar";
import { isProposableTypeName } from "@/lib/intake";
import { agentsLast, isFirstAgent } from "@/lib/people-options";
import { AssigneeWithManager, useAssigneePairTitle } from "@/components/spaces/assignee-with-manager";
import { AiChip } from "@/components/work-kind/assignee-kind-switch";
import { STATUS_OPTIONS, SUBTASK_STATUS_OPTIONS, isClosedStatus, statusBadge, statusDot, } from "@/lib/work-item-status";
import { mobileDue } from "@/lib/backlog-mobile-model";
import { TaskCode } from "@/components/spaces/task-fields/task-code";
import { BlockedReasonDialog } from "@/components/spaces/task-fields/blocked-reason-dialog";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";

const PRIORITY_ICON: Record<string, { icon: string; color: string }> = {
  HIGH: { icon: "↑", color: "text-red-500" },
  MEDIUM: { icon: "=", color: "text-amber-500" },
  LOW: { icon: "↓", color: "text-blue-400" },
};

function formatEstimate(hours: number | null): string {
  if (!hours) return "0m";
  if (hours < 1) return `${Math.round(hours * 60)}m`;
  return `${hours}h`;
}


interface WorkItemType { id: string; name: string; icon: string; color: string }
interface Person { id: string; name: string; avatarUrl?: string | null }
interface SubtaskData {
  id: string; title: string; description?: string | null; status: string; priority?: string;
  estimate: number | null; points?: number; taskNumber?: number | null;
  deadline?: Date | string | null; createdAt?: Date;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  reporter?: { id: string; name: string } | null;
  /** Người phụ trách của subtask (trống → của việc cha). */
  manager?: Person | null;
}
interface Story extends ItemOwners {
  id: string; title: string; status: string; priority: string; points: number;
  taskNumber: number | null; sprintId: string | null; estimate: number | null;
  /** Mã hiển thị TASK-#### + lý do bị chặn (OGS-35). */
  taskCode?: string | null; blockedReason?: string | null;
  deadline: Date | string | null;
  workItemType: WorkItemType | null;
  parent: { id: string; title: string } | null;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  /** Người phụ trách — avatar nhỏ cạnh PIC khi PIC là bot / khác người (AssigneeWithManager). */
  manager?: Person | null;
  release: { id: string; name: string } | null;
  _count: { subtasks: number };
  subtasks: SubtaskData[];
  // CRM/Deal-specific (optional)
  dealValue?: number | null;
  currency?: string | null;
  stage?: { id: string; name: string; color?: string } | null;
  customer?: { id: string; name: string; company?: string | null } | null;
  /** Cờ rủi ro + mô tả (Story / Task — EXC-1786); icon cạnh tiêu đề. */
  atRisk?: boolean;
  riskNote?: string | null;
  /** Việc Riêng tư (OGS-175) — khoá cạnh tiêu đề (chỉ người tạo thấy được việc). */
  isPrivate?: boolean;
  /** Giai đoạn tính ra (Chờ duyệt / Chờ phát hành… — getWorkItems, lib/work-stage-model.ts); null = việc thường. */
  workStage?: WorkStageView | null;
}
interface Epic { id: string; title: string; status: string }
// isAgent = bot AI → menu người làm xếp vào nhóm "Agent" dưới người thật.
interface Member { id: string; name: string; avatarUrl?: string | null; isAgent?: boolean }

interface BacklogRowProps {
  story: Story;
  spaceKey: string;
  spaceId: string;
  epics: Epic[];
  members: Member[];
  workItemTypes: WorkItemType[];
  selected: boolean;
  dragging: boolean;
  dropPosition?: "above" | "below" | null;
  onSelect: (id: string) => void;
  onDragStart: (e: React.DragEvent, id: string) => void;
  onDragEnd: () => void;
  onDragOverRow?: (e: React.DragEvent, id: string) => void;
  onDropRow?: (e: React.DragEvent, id: string) => void;
  onOpenPanel: (id: string) => void;
  onOpenSubtask: (sub: SubtaskData, parentStoryId: string, parentTitle: string, parentTaskNumber: number | null, parentOwners: ItemOwners & { taskCode?: string | null }) => void;
  expanded: boolean;
  onToggleExpand: (id: string) => void;
  /** OGS-118: người làm là agent → chip "AI" cạnh người làm. */
  isAgentWork?: boolean;
  /**
   * OGS-284 (tab Danh sách — dòng gọn): không hiện mã việc (mã TASK chỉ còn trong chi tiết việc); Ước tính / Điểm chỉ hiện khi có giá trị.
   */
  compact?: boolean;
  /** OGS-284: nhãn nhóm việc trùng nhóm đang xem (nhóm theo / lọc theo nhóm việc) → ẩn. */
  hideEpic?: boolean;
  /**
   * OGS-290 (mục theo giai đoạn / Việc chưa xếp): điện thoại (≤ 900px) thay dòng đầy đủ bằng 1 dòng gọn — tên (xuống dòng, không cắt) ·
   * người làm · hạn; bấm cả dòng mở việc. Máy tính giữ dòng đầy đủ. `today` = hôm nay giờ VN (tô đỏ hạn trễ).
   */
  mobileLine?: { today: string } | null;
  /**
   * OGS-347: nút Lên / Xuống (chỉ hiện khi sửa được việc này — cùng điều kiện kéo thả). prev / next = việc liền trên / liền dưới
   * đang hiện trong nhóm (null = đầu / cuối nhóm → mờ nút). `moveBusy` = đang lưu / tải lại → khoá nút. Không truyền onMove = không có nút.
   */
  movePrevId?: string | null;
  moveNextId?: string | null;
  moveBusy?: boolean;
  onMove?: (id: string, neighborId: string, dir: "up" | "down") => void;
}

export const BacklogRow = memo(function BacklogRow({
  story, spaceId, epics, members, workItemTypes,
  selected, dragging, dropPosition, onSelect, onDragStart, onDragEnd, onDragOverRow, onDropRow, onOpenPanel,
  onOpenSubtask, expanded, onToggleExpand, isAgentWork = false, compact = false, hideEpic = false, mobileLine = null,
  movePrevId = null, moveNextId = null, moveBusy = false, onMove,
}: BacklogRowProps) {
  const tlIntakeDecision = useTranslations("common.intake.decision");
  const tlWorkStatus = useTranslations("common.workStatus");
  const tWorkItemIntakeBar = useTranslations("components.spaces.intake.workItemIntakeBar");
  const tr = useTranslations("components.spaces.backlogRow");
  const assigneePairTitle = useAssigneePairTitle();
  const tlPriority = useTranslations("common.priority");
  const fmt = useFormat();
  const router = useRouter();
  // Menu người làm (việc + subtask): người thật trước, bot AI dưới tiêu đề "Agent".
  const assignable = useMemo(() => agentsLast(members), [members]);
  const botIds = useMemo(() => new Set(members.filter((m) => m.isAgent).map((m) => m.id)), [members]);
  // Cặp avatar PIC + người phụ trách (subtask: người phụ trách của subtask, trống → của việc cha).
  const pairOf = (assignee: Person | null, manager: Person | null | undefined) =>
    ({ assignee, manager: manager ?? null, assigneeIsBot: !!assignee && botIds.has(assignee.id) });
  const storyPair = pairOf(story.assignee, story.manager);
  const subPairOf = (sub: SubtaskData) => pairOf(sub.assignee, sub.manager ?? story.manager);
  // Sửa tại chỗ / kéo thả / chọn hàng loạt: việc CỦA MÌNH (reporter / assignee / owner) cần "Sửa việc của mình", việc của
  // người khác cần "Sửa việc của người khác" (server vẫn kiểm). Không được → ô chỉ hiển thị, không mở trình sửa.
  const canOn = useSpaceCanOn(spaceId);
  const canEdit = canOn("issue.edit", story);
  // Ô tick dùng cho cả chọn để sửa hàng loạt lẫn xoá nhiều (EXC-1729): tick được khi sửa HOẶC xoá được việc này.
  const canSelect = canEdit || canOn("issue.delete", story);
  // Subtask: của mình (tạo / được giao) hoặc việc cha của mình — như assertSubtaskAccess.
  const canEditSub = (sub: SubtaskData) => canOn("issue.edit", story, { reporterId: sub.reporter?.id, assigneeId: sub.assignee?.id });
  const [editField, setEditFieldState] = useState<string | null>(null);
  const setEditField = useCallback((next: string | null) => { if (next === null || canEdit) setEditFieldState(next); }, [canEdit]);
  // Ô sửa của 1 dòng subtask: theo quyền trên CHÍNH subtask đó (của mình / việc cha của mình / quyền "của người khác").
  const setSubEditField = (sub: SubtaskData, next: string | null) => { if (next === null || canEditSub(sub)) setEditFieldState(next); };
  const [subDrag, setSubDrag] = useState<{ draggingId: string; overId: string | null; pos: "above" | "below" } | null>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  // Menu "•••" mở bằng chuột phải tại vị trí con trỏ (như Jira).
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const closeCtxMenu = useCallback(() => setCtxMenu(null), []);
  const onRowDeleted = useCallback(() => router.refresh(), [router]);
  // "Đưa về Discovery" xong → item không còn ở Backlog: ẩn dòng ngay, refresh lấy danh sách mới.
  const [sentBack, setSentBack] = useState(false);
  const onIntakeChanged = useCallback(() => { setSentBack(true); router.refresh(); }, [router]);
  const isDeal = (story.workItemType?.name ?? "").toLowerCase() === "deal";
  const isEpic = (story.workItemType?.name ?? "").toLowerCase() === "epic";
  // Gợi ý ở dropdown trạng thái; server kiểm lại (space Scrum, quyền sửa, lịch Calendar, Bug liên kết).
  const canOfferSendBack = story.status === "TODO" && !story.sprintId && !story.release && isProposableTypeName(story.workItemType?.name);
  // OGS-331: mã người dùng thấy — TASK-####, chưa có → tên việc (không khoá KEY-n).
  const key = story.taskCode || null;
  // Chọn "Bị chặn" (OGS-35) → hỏi lý do trước khi lưu.
  const [blockedOpen, setBlockedOpen] = useState(false);
  // OGS-347: nút Lên / Xuống — chỉ người kéo thả được việc này (canEdit).
  const moveButtons = (size: "row" | "mobile") => onMove && canEdit ? (
    <MoveButtons id={story.id} prevId={movePrevId} nextId={moveNextId} busy={moveBusy} onMove={onMove} size={size}
      labels={{ up: tr("moveUp", { name: key ?? story.title }), down: tr("moveDown", { name: key ?? story.title }), upShort: tr("moveUpShort"), downShort: tr("moveDownShort") }} />
  ) : null;

  async function handleSendBack() {
    setEditField(null);
    if (await sendWorkItemBackToDiscovery(tWorkItemIntakeBar, story.id, key ?? story.title)) onIntakeChanged();
  }

  async function handleSubtaskDrop(targetId: string) {
    if (!subDrag || subDrag.draggingId === targetId) { setSubDrag(null); return; }
    const ids = story.subtasks.map((s) => s.id).filter((id) => id !== subDrag.draggingId);
    const targetIdx = ids.indexOf(targetId);
    const insertAt = subDrag.pos === "above" ? targetIdx : targetIdx + 1;
    const newOrder = [...ids.slice(0, insertAt), subDrag.draggingId, ...ids.slice(insertAt)];
    setSubDrag(null);
    try { await reorderSubtasks(newOrder); router.refresh(); }
    catch (err) { toastActionError(err); }
  }

  useEffect(() => {
    if (!editField) return;
    function handleClickOutside(e: MouseEvent) {
      if (rowRef.current && !rowRef.current.contains(e.target as Node)) {
        setEditField(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [editField]);
  const hasChildren = story._count.subtasks > 0;
  const doneSub = story.subtasks.filter((s) => s.status === "DONE").length;
  const pi = PRIORITY_ICON[story.priority];

  async function handleEdit(field: string, value: string) {
    setEditField(null);
    try {
      const data: Record<string, unknown> = {};
      if (field === "points") data.points = value ? parseInt(value) : 0;
      else if (field === "estimate") data.estimate = value ? parseFloat(value) : null;
      else if (field === "status") {
        if (value === "BLOCKED") { setBlockedOpen(true); return; }
        data.status = value;
      }
      else if (field === "parentId") data.parentId = value || null;
      else if (field === "assigneeId") data.assigneeId = value || null;
      else if (field === "priority") data.priority = value;
      else if (field === "typeId") data.typeId = value || null;
      else if (field === "deadline") data.deadline = value || null;
      else if (field === "stageId") data.stageId = value || null;
      else if (field === "customerId") data.customerId = value || null;
      await updateWorkItem(story.id, data);
      router.refresh();
    } catch (err) { toastActionError(err); }
  }

  async function handleSubtaskEdit(subtaskId: string, field: string, value: string) {
    setEditField(null);
    try {
      const data: Record<string, unknown> = {};
      if (field === "status") data.status = value;
      else if (field === "estimate") data.estimate = value ? parseFloat(value) : null;
      else if (field === "assigneeId") data.assigneeId = value || null;
      await updateSubtask(subtaskId, data);
      router.refresh();
    } catch (err) { toastActionError(err, tr("subtaskUpdateFailed")); }
  }

  if (sentBack) return null;

  return (
    <div ref={rowRef} className="relative">
      <BlockedReasonDialog open={blockedOpen} initialReason={story.blockedReason ?? ""} onCancel={() => setBlockedOpen(false)}
        onConfirm={(reason) => {
          setBlockedOpen(false);
          void updateWorkItem(story.id, { status: "BLOCKED", blockedReason: reason }).then(() => router.refresh(), (err) => toastActionError(err));
        }} />
      {dropPosition === "above" && <div className="pointer-events-none absolute inset-x-2 -top-[1px] h-[3px] bg-blue-500 rounded-full z-10 shadow-[0_0_6px_color-mix(in_oklab,var(--brand-500)_50%,transparent)]" />}
      {dropPosition === "below" && <div className="pointer-events-none absolute inset-x-2 -bottom-[1px] h-[3px] bg-blue-500 rounded-full z-10 shadow-[0_0_6px_color-mix(in_oklab,var(--brand-500)_50%,transparent)]" />}
      {mobileLine && <MobileLine story={story} today={mobileLine.today} onOpen={onOpenPanel} statusLabel={tlWorkStatus(story.status)}
        labels={{ due: tr("han"), overdue: tr("treHan"), unassigned: tr("chuaGiao") }} trailing={moveButtons("mobile")} />}
      <div draggable={canEdit} onDragStart={(e) => onDragStart(e, story.id)} onDragEnd={onDragEnd}
        onDragOver={(e) => onDragOverRow?.(e, story.id)}
        onDrop={(e) => onDropRow?.(e, story.id)}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) return;
          e.preventDefault();
          setEditField(null);
          setCtxMenu({ x: e.clientX, y: e.clientY });
        }}
        className={`group/row flex items-center gap-1.5 sm:gap-2 border-b border-slate-100 px-2 sm:px-3 py-2 transition-[transform,opacity,background-color] ${mobileLine ? "max-[900px]:hidden" : ""} ${canEdit ? "cursor-grab active:cursor-grabbing" : ""} hover:bg-slate-50/80 ${dragging ? "opacity-25 scale-[0.98]" : ""} ${selected ? "bg-blue-50/60" : ""}`}>
        <input type="checkbox" checked={selected} onChange={() => onSelect(story.id)} disabled={!canSelect}
          title={canSelect ? undefined : tr("othersItemHint")}
          className="h-4 w-4 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500 focus:ring-offset-0 cursor-pointer disabled:cursor-not-allowed disabled:opacity-40" />

        <button onClick={() => hasChildren && onToggleExpand(story.id)} className={`flex h-4 w-4 shrink-0 items-center justify-center ${hasChildren ? "text-slate-400 hover:text-slate-600" : "invisible"}`}>
          <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={`transition-transform ${expanded ? "rotate-90" : ""}`}><path d="M6 4L10 8L6 12" /></svg>
        </button>

        {/* Type icon — clickable */}
        <div className="relative shrink-0">
          {editField === "type" && (
            <div className="absolute left-0 top-full z-30 mt-1 w-[160px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
              {workItemTypes.map((t) => (
                <button key={t.id} onClick={() => handleEdit("typeId", t.id)}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-[12px] ${story.workItemType?.id === t.id ? "bg-blue-50 text-blue-700 font-semibold" : "text-slate-700 hover:bg-slate-50"}`}>
                  <WorkItemTypeIcon type={t} size={14} /> <span>{t.name}</span>
                </button>
              ))}
            </div>
          )}
          <button onClick={(e) => { e.stopPropagation(); setEditField(editField === "type" ? null : "type"); }}>
            <WorkItemTypeIcon type={story.workItemType} />
          </button>
        </div>

        {!compact && (
          <button onClick={() => onOpenPanel(story.id)} className="shrink-0">
            <TaskCode taskCode={story.taskCode} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-mono font-medium text-blue-600 hover:text-blue-700" />
          </button>
        )}

        <RiskFlagBadge item={story} />
        {story.isPrivate && <PrivateWorkBadge />}

        <button onClick={() => onOpenPanel(story.id)} className="flex-1 min-w-0 truncate text-[13px] font-medium text-slate-800 hover:text-blue-600 text-left">
          {story.title}
        </button>

        {/* Giai đoạn (việc agent làm) — cạnh tiêu đề, tooltip = bước AI chi tiết. */}
        <WorkStageChip stage={story.workStage} className="hidden sm:inline-flex" />

        <span className="shrink-0 w-[28px] text-right text-[10px] text-slate-400 hidden sm:inline">
          {hasChildren ? `${doneSub}/${story._count.subtasks}` : ""}
        </span>

        {/* Stage chip — Deal only, replaces Epic column */}
        {isDeal && story.stage && (
          <span className="shrink-0 hidden sm:inline-flex max-w-[150px] truncate rounded px-1.5 py-0.5 text-[10px] font-semibold bg-indigo-100 text-indigo-700 border border-indigo-200"
            title={story.stage.name}>
            {story.stage.name}
          </span>
        )}

        {/* Epic — hidden for Deal type / khi trùng nhóm đang xem (OGS-284) */}
        {!isDeal && !hideEpic && (
        <div className="relative shrink-0 hidden sm:block w-[162px]">
          {story.parent ? (
            <button onClick={(e) => { e.stopPropagation(); setEditField(editField === "epic" ? null : "epic"); }}
              className="block rounded px-1.5 py-0.5 text-[10px] font-semibold truncate max-w-[156px] bg-violet-100 text-violet-700 hover:bg-violet-200 transition-colors">
              {story.parent.title}
            </button>
          ) : (
            <button onClick={(e) => { e.stopPropagation(); setEditField(editField === "epic" ? null : "epic"); }}
              className="flex w-full items-center justify-center gap-0.5 rounded border border-dashed border-transparent px-1.5 py-0.5 text-[10px] font-medium text-slate-400 opacity-0 group-hover/row:opacity-100 hover:!opacity-100 hover:border-slate-300 hover:text-slate-600 transition-[opacity,color,border-color]">
              <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
              {tr("epic")}
            </button>
          )}
          {editField === "epic" && (
            <div className="absolute left-0 top-full z-30 mt-1 w-[200px] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
              <EpicPickerMenu
                epics={epics}
                currentId={story.parent?.id ?? null}
                includeNoEpic
                onPick={(id) => handleEdit("parentId", id ?? "")}
                onClose={() => setEditField(null)}
              />
            </div>
          )}
        </div>
        )}

        {/* Status */}
        <div className="relative shrink-0 w-[90px]">
          <button onClick={(e) => { e.stopPropagation(); setEditField(editField === "status" ? null : "status"); }}
            className={`w-full inline-flex items-center justify-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold cursor-pointer hover:opacity-80 transition-opacity ${statusBadge(story.status)}`}
            title={story.status === "BLOCKED" && story.blockedReason ? tr("blockedReason", { reason: story.blockedReason }) : undefined}>
            {tlWorkStatus(story.status)}
            <svg width="8" height="8" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M4 6l4 4 4-4" /></svg>
          </button>
          {editField === "status" && (
            <div className={`absolute right-0 top-full z-30 mt-1 ${canOfferSendBack ? "w-[160px]" : "w-[130px]"} rounded-lg border border-slate-200 bg-white py-1 shadow-lg`}>
              {STATUS_OPTIONS.map((o) => ({ ...o, label: tlWorkStatus(o.value || "none") })).map(({ value: val, label }) => (
                <button key={val} onClick={(e) => { e.stopPropagation(); handleEdit("status", val); }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-[11px] font-medium ${story.status === val ? "bg-blue-50 text-blue-700" : "text-slate-700 hover:bg-slate-50"}`}>
                  <span className={`h-2 w-2 rounded-full ${statusDot(val)}`} />
                  {label}
                </button>
              ))}
              {canOfferSendBack && (
                <>
                  <div role="separator" className="my-1 h-px bg-slate-100" />
                  <button onClick={(e) => { e.stopPropagation(); void handleSendBack(); }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-[11px] font-medium text-violet-700 hover:bg-violet-50">
                    <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M6 4L2 8l4 4M2 8h8a4 4 0 010 8" /></svg>
                    {tlIntakeDecision("SEND_BACK")}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Estimate — only for non-Deal types; dòng gọn (OGS-284): trống thì ẩn */}
        {!isDeal && (!compact || !!story.estimate || editField === "est") && (
          editField === "est" ? (
            <input type="number" inputMode="decimal" step="0.5" autoFocus defaultValue={story.estimate ?? ""} className="shrink-0 w-[40px] h-5 rounded border border-blue-400 bg-white px-1 text-right text-[11px] text-slate-700 focus:outline-none hidden sm:inline-flex"
              onBlur={(e) => handleEdit("estimate", e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleEdit("estimate", (e.target as HTMLInputElement).value); if (e.key === "Escape") setEditField(null); }} />
          ) : (
            <span onClick={(e) => { e.stopPropagation(); setEditField("est"); }}
              className="shrink-0 hidden sm:inline w-[36px] text-right text-[11px] font-medium text-slate-500 cursor-pointer hover:text-blue-600 transition-colors">{formatEstimate(story.estimate)}</span>
          )
        )}

        {/* Doanh thu dự kiến — chỉ Deal */}
        {isDeal && (
          <span title={tr("dealValueHint")}
            className="shrink-0 hidden sm:inline w-[80px] text-right text-[11px] font-semibold text-emerald-600">
            {story.dealValue != null ? fmt.number(story.dealValue) : "—"}
          </span>
        )}

        {/* Due date — Deal không dùng (ngày của Deal: Start Date / Ngày cọc / Ngày lắp đặt) */}
        {!isDeal && (
        <div className="relative shrink-0 hidden sm:block ml-1">
          {editField === "deadline" ? (
            <input type="date" autoFocus
              defaultValue={story.deadline ? new Date(story.deadline).toISOString().split("T")[0] : ""}
              className="h-6 w-[120px] rounded border border-blue-400 bg-white px-1.5 text-[11px] text-slate-700 focus:outline-none"
              onBlur={(e) => handleEdit("deadline", e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleEdit("deadline", (e.target as HTMLInputElement).value); if (e.key === "Escape") setEditField(null); }} />
          ) : (
            <button onClick={(e) => { e.stopPropagation(); setEditField("deadline"); }}
              className="inline-flex h-6 w-[72px] items-center justify-center gap-1 rounded border border-transparent px-1.5 text-[10px] font-medium text-slate-500 cursor-pointer hover:border-slate-200 hover:text-blue-600 transition-colors">
              {story.deadline ? (
                <>
                  <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" className="text-slate-400 shrink-0">
                    <rect x="2" y="3" width="12" height="11" rx="1.5" /><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" strokeLinecap="round" />
                  </svg>
                  <span>{fmt.dayMonth(story.deadline)}</span>
                </>
              ) : <span className="text-slate-300">—</span>}
            </button>
          )}
        </div>
        )}

        {/* Points — Fibonacci dropdown (non-Epic); dòng gọn (OGS-284): trống thì ẩn */}
        {!isDeal && !isEpic && (!compact || story.points > 0) && (
        <div className="relative shrink-0 hidden sm:block ml-1">
          <button onClick={(e) => { e.stopPropagation(); setEditField(editField === "pts" ? null : "pts"); }}
            className="inline-flex h-[22px] min-w-[26px] cursor-pointer items-center justify-center rounded-full bg-slate-100 px-1.5 text-[11px] font-bold text-slate-600 hover:bg-blue-100 hover:text-blue-600 transition-colors">
            {story.points || "—"}
          </button>
          {editField === "pts" && (
            <div className="absolute right-0 top-full z-50 mt-1 w-[70px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
              {[0, 1, 2, 3, 5, 8, 13].map((val) => (
                <button key={val} onClick={(e) => { e.stopPropagation(); handleEdit("points", String(val)); }}
                  className={`flex w-full items-center justify-center px-3 py-1.5 text-[11px] font-semibold ${story.points === val ? "bg-blue-50 text-blue-700" : "text-slate-700 hover:bg-slate-50"}`}>
                  {val === 0 ? "—" : val}
                </button>
              ))}
            </div>
          )}
        </div>
        )}

        {/* Customer badge — only for Deal */}
        {isDeal && story.customer && (
          <span className="shrink-0 hidden sm:inline-flex max-w-[100px] truncate rounded-full border border-cyan-200 bg-cyan-50 px-2 py-0.5 text-[10px] font-semibold text-cyan-700 ml-1"
            title={story.customer.name}>
            {story.customer.name}
          </span>
        )}

        {/* Priority */}
        <div className="relative shrink-0">
          <button onClick={(e) => { e.stopPropagation(); setEditField(editField === "pri" ? null : "pri"); }}
            className={`text-[14px] font-bold cursor-pointer hover:scale-110 transition-transform ${pi?.color ?? "text-slate-300"}`}>{pi?.icon ?? "—"}</button>
          {editField === "pri" && (
            <div className="absolute right-0 top-full z-30 mt-1 w-[110px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
              {([["HIGH", "↑", "text-red-500"], ["MEDIUM", "=", "text-amber-500"], ["LOW", "↓", "text-blue-400"]] as const).map(([val, icon, color]) => (
                <button key={val} onClick={(e) => { e.stopPropagation(); handleEdit("priority", val); }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-[11px] font-medium ${story.priority === val ? "bg-blue-50 text-blue-700" : "text-slate-700 hover:bg-slate-50"}`}>
                  <span className={`text-[14px] font-bold ${color}`}>{icon}</span>{tlPriority(val)}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Assignee — sửa được: bấm mở picker; chỉ xem: bấm avatar mở thẻ hồ sơ. Rộng cố định từ lg (chỗ tên ngắn người phụ trách)
            để các cột thẳng hàng giữa dòng có / không có người phụ trách. */}
        <div className="relative flex shrink-0 items-center gap-1 lg:w-[96px]">
          {!canEdit && story.assignee ? (
            <UserCardTrigger userId={story.assignee.id} name={story.assignee.name}>
              <AssigneeWithManager {...storyPair} size={24}>
                <UserAvatar name={story.assignee.name} avatarUrl={story.assignee.avatarUrl} title={assigneePairTitle(storyPair)}
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-500 text-[8px] font-bold text-white hover:ring-2 hover:ring-blue-300 transition-shadow" />
              </AssigneeWithManager>
            </UserCardTrigger>
          ) : (
          <button onClick={(e) => { e.stopPropagation(); setEditField(editField === "assignee" ? null : "assignee"); }} title={assigneePairTitle(storyPair) ?? tr("unassigned")}>
            {story.assignee ? (
              <AssigneeWithManager {...storyPair} size={24}>
                <UserAvatar name={story.assignee.name} avatarUrl={story.assignee.avatarUrl}
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-500 text-[8px] font-bold text-white hover:ring-2 hover:ring-blue-300 transition-shadow" />
              </AssigneeWithManager>
            ) : (
              <div className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-dashed border-slate-300 text-slate-400 hover:border-blue-400 hover:text-blue-500 transition-colors">
                <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
              </div>
            )}
          </button>
          )}
          {isAgentWork && <AiChip />}
          {editField === "assignee" && (
            <div className="absolute right-0 top-full z-30 mt-1 w-[160px] max-h-[200px] overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
              <button onClick={(e) => { e.stopPropagation(); handleEdit("assigneeId", ""); }}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-[11px] ${!story.assignee ? "bg-blue-50 text-blue-700 font-semibold" : "text-slate-500 hover:bg-slate-50"}`}>
                <div className="flex h-5 w-5 items-center justify-center rounded-full border border-dashed border-slate-300 text-[8px] text-slate-400">—</div>{tr("unassigned")}
              </button>
              {assignable.map((m, i) => (
                <Fragment key={m.id}>
                  {isFirstAgent(assignable, i) && <AgentGroupHeader />}
                  <button onClick={(e) => { e.stopPropagation(); handleEdit("assigneeId", m.id); }}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-[11px] ${story.assignee?.id === m.id ? "bg-blue-50 text-blue-700 font-semibold" : "text-slate-700 hover:bg-slate-50"}`}>
                    <UserAvatar name={m.name} avatarUrl={m.avatarUrl}
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-500 text-[7px] font-bold text-white" /><span className="truncate">{m.name}</span>
                  </button>
                </Fragment>
              ))}
            </div>
          )}
        </div>

        {moveButtons("row")}

        {/* More actions (•••) — hiện khi hover/focus; luôn hiện trên màn cảm ứng */}
        <div className={`shrink-0 transition-opacity ${ctxMenu ? "opacity-100" : "opacity-0 group-hover/row:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 pointer-coarse:opacity-100"}`}>
          <WorkItemActionsMenu workItemId={story.id} spaceId={spaceId} onDeleted={onRowDeleted} onIntakeChanged={onIntakeChanged}
            contextPoint={ctxMenu} onContextClose={closeCtxMenu}
            label={tr("moreActionsFor", { name: key ?? story.title })}
            triggerClassName="flex h-6 w-6 items-center justify-center rounded text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 aria-expanded:bg-slate-200/70 aria-expanded:text-slate-800" />
        </div>
      </div>

      {/* Subtasks */}
      {expanded && hasChildren && (
        <div className={`ml-12 border-l-2 border-blue-200 ${mobileLine ? "max-[900px]:hidden" : ""}`}>
          {story.subtasks.map((sub) => (
            <div key={sub.id}
              draggable={canEdit}
              onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.effectAllowed = "move"; setSubDrag({ draggingId: sub.id, overId: null, pos: "below" }); }}
              onDragEnd={() => setSubDrag(null)}
              onDragOver={(e) => {
                if (!subDrag || subDrag.draggingId === sub.id) return;
                e.preventDefault(); e.stopPropagation();
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                const pos: "above" | "below" = e.clientY < rect.top + rect.height / 2 ? "above" : "below";
                setSubDrag((prev) => prev ? { ...prev, overId: sub.id, pos } : prev);
              }}
              onDrop={(e) => { e.preventDefault(); e.stopPropagation(); handleSubtaskDrop(sub.id); }}
              className={`relative border-b border-slate-100/50 transition-colors cursor-grab active:cursor-grabbing ${subDrag?.draggingId === sub.id ? "opacity-40" : "hover:bg-slate-50/60"}`}>
              {subDrag?.overId === sub.id && subDrag.pos === "above" && <div className="pointer-events-none absolute inset-x-2 -top-[1px] h-[3px] bg-blue-500 rounded-full z-10 shadow-[0_0_6px_color-mix(in_oklab,var(--brand-500)_50%,transparent)]" />}
              {subDrag?.overId === sub.id && subDrag.pos === "below" && <div className="pointer-events-none absolute inset-x-2 -bottom-[1px] h-[3px] bg-blue-500 rounded-full z-10 shadow-[0_0_6px_color-mix(in_oklab,var(--brand-500)_50%,transparent)]" />}
              <div className="flex items-center gap-2 px-3 py-2 text-[13px]">
                <svg width="12" height="12" viewBox="0 0 16 16" className="shrink-0">
                  <rect x="2" y="2" width="12" height="12" rx="2" transform="rotate(45 8 8)" fill={sub.status === "DONE" ? "#22c55e" : "#60a5fa"} />
                </svg>
                <button onClick={() => onOpenSubtask(sub, story.id, story.title, story.taskNumber, story)} className={`flex-1 min-w-0 truncate hover:text-blue-600 text-left ${sub.status === "DONE" ? "text-slate-400 line-through" : "text-slate-700 font-medium"}`}>{sub.title}</button>

                {/* Subtask status */}
                <div className="relative shrink-0">
                  <button disabled={!canEditSub(sub)} onClick={(e) => { e.stopPropagation(); setSubEditField(sub, editField === `sub-${sub.id}-status` ? null : `sub-${sub.id}-status`); }}
                    className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold cursor-pointer hover:opacity-80 ${statusBadge(sub.status)}`}>
                    {tlWorkStatus(sub.status)}
                    <svg width="8" height="8" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M4 6l4 4 4-4" /></svg>
                  </button>
                  {editField === `sub-${sub.id}-status` && (
                    <div className="absolute right-0 top-full z-30 mt-1 w-[110px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                      {SUBTASK_STATUS_OPTIONS.map((o) => ({ ...o, label: tlWorkStatus(o.value || "none") })).map(({ value: val, label }) => (
                        <button key={val} onClick={(e) => { e.stopPropagation(); handleSubtaskEdit(sub.id, "status", val); }}
                          className={`flex w-full items-center gap-2 px-3 py-1.5 text-[11px] font-medium ${sub.status === val ? "bg-blue-50 text-blue-700" : "text-slate-700 hover:bg-slate-50"}`}>
                          <span className={`h-2 w-2 rounded-full ${statusDot(val)}`} />{label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Subtask estimate */}
                {editField === `sub-${sub.id}-est` ? (
                  <input type="number" inputMode="decimal" step="0.5" autoFocus defaultValue={sub.estimate ?? ""} className="shrink-0 w-[40px] h-5 rounded border border-blue-400 bg-white px-1 text-right text-[11px] focus:outline-none hidden sm:inline-flex"
                    onBlur={(e) => handleSubtaskEdit(sub.id, "estimate", e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") handleSubtaskEdit(sub.id, "estimate", (e.target as HTMLInputElement).value); if (e.key === "Escape") setEditField(null); }} />
                ) : (
                  <span onClick={(e) => { e.stopPropagation(); setSubEditField(sub, `sub-${sub.id}-est`); }}
                    className="shrink-0 hidden sm:inline w-[32px] text-right text-[11px] font-medium text-slate-400 cursor-pointer hover:text-blue-600 transition-colors">{formatEstimate(sub.estimate)}</span>
                )}

                {/* Subtask assignee — chỉ xem: bấm avatar mở thẻ hồ sơ. Rộng cố định từ lg như dòng việc. */}
                <div className="relative shrink-0 lg:w-[92px]">
                  {!canEditSub(sub) && sub.assignee ? (
                    <UserCardTrigger userId={sub.assignee.id} name={sub.assignee.name}>
                      <AssigneeWithManager {...subPairOf(sub)} size={20}>
                        <UserAvatar name={sub.assignee.name} avatarUrl={sub.assignee.avatarUrl} title={assigneePairTitle(subPairOf(sub))}
                          className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-500 text-[7px] font-bold text-white hover:ring-2 hover:ring-blue-300 transition-shadow" />
                      </AssigneeWithManager>
                    </UserCardTrigger>
                  ) : (
                  <button disabled={!canEditSub(sub)} onClick={(e) => { e.stopPropagation(); setSubEditField(sub, editField === `sub-${sub.id}-assignee` ? null : `sub-${sub.id}-assignee`); }} title={assigneePairTitle(subPairOf(sub)) ?? tr("unassigned")}>
                    {sub.assignee ? (
                      <AssigneeWithManager {...subPairOf(sub)} size={20}>
                        <UserAvatar name={sub.assignee.name} avatarUrl={sub.assignee.avatarUrl}
                          className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-500 text-[7px] font-bold text-white hover:ring-2 hover:ring-blue-300 transition-shadow" />
                      </AssigneeWithManager>
                    ) : (
                      <div className="flex h-5 w-5 items-center justify-center rounded-full border border-dashed border-slate-300 text-slate-400 hover:border-blue-400 transition-colors">
                        <svg width="8" height="8" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                      </div>
                    )}
                  </button>
                  )}
                  {editField === `sub-${sub.id}-assignee` && (
                    <div className="absolute right-0 top-full z-30 mt-1 w-[150px] max-h-[180px] overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                      <button onClick={(e) => { e.stopPropagation(); handleSubtaskEdit(sub.id, "assigneeId", ""); }}
                        className={`flex w-full items-center gap-2 px-3 py-1.5 text-[11px] ${!sub.assignee ? "bg-blue-50 text-blue-700 font-semibold" : "text-slate-500 hover:bg-slate-50"}`}>{tr("unassigned")}</button>
                      {assignable.map((m, i) => (
                        <Fragment key={m.id}>
                          {isFirstAgent(assignable, i) && <AgentGroupHeader />}
                          <button onClick={(e) => { e.stopPropagation(); handleSubtaskEdit(sub.id, "assigneeId", m.id); }}
                            className={`flex w-full items-center gap-2 px-3 py-1.5 text-[11px] ${sub.assignee?.id === m.id ? "bg-blue-50 text-blue-700 font-semibold" : "text-slate-700 hover:bg-slate-50"}`}>
                            <UserAvatar name={m.name} avatarUrl={m.avatarUrl}
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-500 text-[7px] font-bold text-white" /><span className="truncate">{m.name}</span>
                          </button>
                        </Fragment>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
});

/**
 * OGS-290: dòng gọn trên điện thoại — chấm trạng thái · tên (xuống dòng) · người làm · hạn; cả dòng là 1 nút mở việc.
 * OGS-347: `trailing` (nút Lên / Xuống) nằm cạnh nút mở việc, không lồng trong nó.
 */
function MobileLine({ story, today, onOpen, statusLabel, labels, trailing = null }: {
  story: Pick<Story, "id" | "title" | "status" | "deadline" | "assignee">;
  today: string;
  onOpen: (id: string) => void;
  statusLabel: string;
  labels: { due: string; overdue: string; unassigned: string };
  trailing?: React.ReactNode;
}) {
  const closed = isClosedStatus(story.status);
  const due = mobileDue(story, today);
  return (
    <div className="flex items-start border-b border-slate-100 min-[901px]:hidden">
      <button type="button" onClick={() => onOpen(story.id)} data-backlog-mobile-row
        className={`flex min-h-11 min-w-0 flex-1 items-start gap-2.5 py-2.5 pl-3 text-left hover:bg-slate-50/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${trailing ? "pr-1" : "pr-3"}`}>
        <span title={statusLabel} className="mt-[7px] inline-flex shrink-0">
          <span aria-hidden className={`size-2 rounded-full ${statusDot(story.status)}`} />
          <span className="sr-only">{statusLabel}</span>
        </span>
        <span className={`min-w-0 flex-1 break-words text-[14px] font-medium leading-5 ${closed ? "text-slate-400 line-through" : "text-slate-800"}`}>
          {story.title}
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {story.assignee ? (
            <UserAvatar name={story.assignee.name} avatarUrl={story.assignee.avatarUrl} title={story.assignee.name}
              className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-500 text-[8px] font-bold text-white" />
          ) : (
            <span title={labels.unassigned} className="h-6 w-6 rounded-full border border-dashed border-slate-300">
              <span className="sr-only">{labels.unassigned}</span>
            </span>
          )}
          <span className={`w-11 text-right text-[12px] tabular-nums ${due.overdue ? "font-semibold text-red-600" : "text-slate-500"}`}>
            {due.label ? (
              <><span className="sr-only">{due.overdue ? labels.overdue : labels.due} </span>{due.label}</>
            ) : <span aria-hidden>—</span>}
          </span>
        </span>
      </button>
      {trailing && <div className="flex shrink-0 items-center self-center pr-1">{trailing}</div>}
    </div>
  );
}

/**
 * OGS-347: cặp nút Lên / Xuống của 1 dòng việc. Đầu / cuối nhóm (không có việc liền kề) → mờ nút tương ứng; đang lưu → khoá cả hai.
 * `row` = dòng đầy đủ (nhỏ, to hơn trên màn cảm ứng); `mobile` = dòng gọn trên điện thoại (vùng bấm 40px).
 */
function MoveButtons({ id, prevId, nextId, busy, onMove, size, labels }: {
  id: string;
  prevId: string | null;
  nextId: string | null;
  busy: boolean;
  onMove: (id: string, neighborId: string, dir: "up" | "down") => void;
  size: "row" | "mobile";
  labels: { up: string; down: string; upShort: string; downShort: string };
}) {
  const btn = size === "mobile"
    ? "h-10 w-9"
    : "h-6 w-6 pointer-coarse:h-8 pointer-coarse:w-8";
  const cls = `flex ${btn} items-center justify-center rounded text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-slate-400`;
  const items = [
    { dir: "up" as const, neighbor: prevId, label: labels.up, title: labels.upShort, path: "M4 10l4-4 4 4" },
    { dir: "down" as const, neighbor: nextId, label: labels.down, title: labels.downShort, path: "M4 6l4 4 4-4" },
  ];
  return (
    <div className="flex shrink-0 items-center" data-backlog-move aria-busy={busy || undefined}>
      {items.map(({ dir, neighbor, label, title, path }) => (
        <button key={dir} type="button" disabled={busy || !neighbor} aria-label={label} title={title} data-move={dir}
          onClick={(e) => { e.stopPropagation(); if (neighbor && !busy) onMove(id, neighbor, dir); }}
          onDragStart={(e) => e.preventDefault()} draggable={false} className={cls}>
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={path} /></svg>
        </button>
      ))}
    </div>
  );
}
