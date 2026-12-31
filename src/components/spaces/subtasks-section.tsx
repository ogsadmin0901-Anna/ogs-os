"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { toastActionError } from "@/lib/toast-helpers";
import { createSubtask, updateSubtask } from "@/actions/work-items";
import { offerParentClose } from "@/components/parent-close/parent-close-store";
import { Label } from "@/components/ui/label";
import { SidePanel } from "@/components/side-panel";
import { SubtaskDetailPanel } from "@/components/spaces/subtask-detail-panel";
import { SubtaskAssigneeSelect, SubtaskStatusSelect } from "@/components/spaces/subtask-cell-selects";
import { useSpaceCanOn, useSpaceViewerId, type ItemOwners } from "@/components/spaces/space-permissions-context";
import { managerIdForCreate, NewItemManagerPicker } from "@/components/spaces/work-item-manager-field";
import { SubtaskActionsMenu, useSubtaskDeleteDialog, type SubtaskDeleteTarget } from "@/components/spaces/subtask-actions-menu";
import { isSubmitEnter } from "@/lib/submit-enter";
import { AiStateChip } from "@/components/spaces/ai-state-chip";
import { useTranslations } from "next-intl";

// Bảng Subtasks trong panel / trang chi tiết work item: sửa nhanh Est. / PIC / Status, thêm, xoá ("•••" + chuột phải),
// mở subtask trong panel (host tự mở qua onOpenSubtask, hoặc panel lồng của chính section này).

export interface SubtaskRow {
  id: string; title: string; description: string | null; status: string; priority: string;
  estimate: number | null; points: number; taskNumber: number | null;
  /** % tiến độ nhập tay (null = chưa cập nhật) — % việc cha = trung bình % các subtask. */
  progress?: number | null;
  /** Trạng thái dây chuyền AI ("ai:*") khi subtask giao thẳng cho bot. null / thiếu = không có. */
  aiState?: string | null;
  deadline: Date | string | null; createdAt: Date;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  reporter: { id: string; name: string; avatarUrl?: string | null } | null;
  /** Người phụ trách riêng của subtask (trống → của việc cha). */
  manager?: { id: string; name: string; avatarUrl?: string | null } | null;
}

// isAgent = bot AI → ô PIC subtask xếp vào nhóm "Agent" dưới người thật.
interface Person { id: string; name: string; avatarUrl?: string | null; isAgent?: boolean }
interface ContextMenuState { id: string; point: { x: number; y: number } }

/** Việc cha của bảng Subtasks (+ chủ của nó — việc cha của mình thì sửa / xoá được mọi subtask của nó). */
export interface SubtaskParent extends ItemOwners {
  id: string;
  title: string;
  taskNumber: number | null;
  /** Mã TASK của việc cha (OGS-331: breadcrumb panel subtask lồng — không hiện khoá KEY-n). */
  taskCode?: string | null;
  /** Người phụ trách của việc cha (subtask chưa chọn thì theo người này). */
  manager?: { id: string; name: string } | null;
}

/** Chủ của 1 subtask: người tạo (reporter) + người được giao. */
export function subtaskOwners(sub: Pick<SubtaskRow, "reporter" | "assignee">): ItemOwners {
  return { reporterId: sub.reporter?.id ?? null, assigneeId: sub.assignee?.id ?? null };
}

interface SubtasksSectionProps {
  subtasks: SubtaskRow[];
  parent: SubtaskParent;
  members: Person[];
  spaceId: string;
  spaceKey: string;
  /** Host tự mở panel subtask (backlog). Không truyền → mở panel lồng của section. */
  onOpenSubtask?: (sub: SubtaskRow) => void;
  /** Việc cha thuộc dự án người xem tham gia → sửa được việc cha (và mọi subtask) dù không phải của mình. */
  parentEditable?: boolean;
  /** OGS-242: số tăng mỗi lần màn cha bấm nút "+ Thêm việc con" bên ngoài → mở ô thêm (không truyền = như cũ). */
  addSignal?: number;
}

/** Ô "•••": ẩn tới khi hover / focus dòng; luôn hiện khi đang mở menu và trên màn cảm ứng. */
const ROW_MENU_CELL_CLASS = "opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 pointer-coarse:opacity-100";

export function SubtasksSection({ subtasks, parent, members, spaceId, spaceKey, onOpenSubtask, parentEditable = false, addSignal }: SubtasksSectionProps) {
  const t = useTranslations("components.spaces.subtasksSection");
  // Subtask là checklist của việc cha (docs/AUTHZ.md — assertSubtaskAccess): thêm subtask = sửa được việc cha; sửa / xoá
  // 1 subtask = "Sửa việc của người khác", hoặc "Sửa việc của mình" khi subtask do mình tạo / được giao HOẶC việc cha là
  // của mình. Chỉ để ẩn / khoá nút — server kiểm lại.
  const canOn = useSpaceCanOn(spaceId);
  const canAddSubtask = parentEditable || canOn("issue.edit", parent);
  const canEditSubtask = (sub: SubtaskRow) => parentEditable || canOn("issue.edit", parent, subtaskOwners(sub));
  const router = useRouter();
  const [editingField, setEditingField] = useState<string | null>(null);
  const [addingSubtask, setAddingSubtask] = useState(false);
  const [seenAddSignal, setSeenAddSignal] = useState(addSignal);
  if (addSignal !== seenAddSignal) {
    setSeenAddSignal(addSignal);
    if (canAddSubtask) setAddingSubtask(true);
  }
  const [newTitle, setNewTitle] = useState("");
  // Người phụ trách của subtask mới: mặc định người tạo (chưa giao ai) — chưa đụng thì server tự điền đúng như vậy.
  const viewerId = useSpaceViewerId(spaceId);
  const [newManager, setNewManager] = useState<string | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  const [nestedSub, setNestedSub] = useState<SubtaskRow | null>(null);
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);
  const closeCtxMenu = useCallback(() => setCtxMenu(null), []);
  // Side panel (backlog/timeline/sheet…) giữ `item` trong state của host → router.refresh() KHÔNG
  // làm mới prop `subtasks` → list phải tự cập nhật. Prop đổi (trang chi tiết sau refresh) = nguồn mới.
  const [rows, setRows] = useState(subtasks);
  const [syncedFrom, setSyncedFrom] = useState(subtasks);
  if (syncedFrom !== subtasks) { setSyncedFrom(subtasks); setRows(subtasks); }

  const removeRow = useCallback((id: string) => setRows((list) => list.filter((s) => s.id !== id)), []);
  const { request: requestDelete, dialog: deleteDialog } = useSubtaskDeleteDialog((target: SubtaskDeleteTarget) => removeRow(target.id));

  const doneCount = rows.filter((s) => s.status === "DONE").length;
  const progress = rows.length > 0 ? Math.round((doneCount / rows.length) * 100) : 0;

  async function handleEdit(subtaskId: string, field: string, value: string) {
    setEditingField(null);
    const data: Record<string, unknown> = {};
    const patch: Partial<SubtaskRow> = {};
    if (field === "status") { data.status = value; patch.status = value; }
    else if (field === "estimate") { data.estimate = value ? parseFloat(value) : null; patch.estimate = data.estimate as number | null; }
    else if (field === "assigneeId") { data.assigneeId = value || null; patch.assignee = members.find((m) => m.id === value) ?? null; }
    const before = rows;
    setRows((list) => list.map((s) => (s.id === subtaskId ? { ...s, ...patch } : s)));
    try {
      const saved = await updateSubtask(subtaskId, data);
      router.refresh();
      // OGS-239: việc con cuối cùng vừa xong → hỏi "Đóng luôn việc cha?".
      offerParentClose(saved.parentReadyToClose);
    } catch (err) {
      setRows(before);
      toastActionError(err, t("khongCapNhatDuocSubtask"));
    }
  }

  async function handleCreate() {
    const title = newTitle.trim();
    if (!title || creating) return;
    setCreating(true);
    try {
      const managerId = managerIdForCreate(newManager);
      const created = await createSubtask({ title, workItemId: parent.id, ...(managerId !== undefined && { managerId }) });
      setRows((list) => (list.some((s) => s.id === created.id) ? list : [...list, created]));
      setNewTitle(""); setNewManager(undefined); setAddingSubtask(false);
      router.refresh(); // dòng backlog ("1/3"), tiến độ ở host lấy từ server
    } catch (err) {
      toastActionError(err, t("khongTaoDuocSubtask"));
    } finally { setCreating(false); }
  }

  function openSubtask(sub: SubtaskRow) {
    if (onOpenSubtask) onOpenSubtask(sub);
    else setNestedSub(sub);
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <Label className="text-[11px] font-medium text-slate-500">{t("subtasks", { length: rows.length })}</Label>
        {canAddSubtask && (
          <button onClick={() => setAddingSubtask(true)}
            className="flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors" title={t("addSubtask")}>
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
          </button>
        )}
      </div>

      {/* Progress bar */}
      {rows.length > 0 && (
        <div className="mb-3">
          <div className="flex items-center justify-between mb-1">
            <div className="h-2 flex-1 rounded-full bg-slate-100 overflow-hidden mr-3">
              <div className="h-full w-full rounded-full bg-green-500 transition-transform duration-300" style={{ transform: `scaleX(${progress / 100})`, transformOrigin: "left" }} />
            </div>
            <span className="text-[11px] font-medium text-slate-500 shrink-0">{t("done", { progress })}</span>
          </div>
        </div>
      )}

      {/* Table */}
      {rows.length > 0 && (
        <div className="rounded-lg border border-slate-200 overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="bg-slate-50 text-left">
                <th className="px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">{t("title")}</th>
                <th className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 w-14">{t("est")}</th>
                <th className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 w-10">PIC</th>
                <th className="px-2 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400 w-24">{t("status")}</th>
                <th className="w-8 py-1.5 pr-1.5"><span className="sr-only">{t("thaoTac")}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((sub) => {
                const ctxPoint = ctxMenu?.id === sub.id ? ctxMenu.point : null;
                const editable = canEditSubtask(sub);
                return (
                  <tr key={sub.id}
                    onContextMenu={(e) => {
                      if ((e.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) return;
                      e.preventDefault();
                      setEditingField(null);
                      setCtxMenu({ id: sub.id, point: { x: e.clientX, y: e.clientY } });
                    }}
                    className="group/row border-t border-slate-100 hover:bg-slate-50/50 transition-colors">
                    {/* Title — clickable → opens subtask in panel */}
                    <td className="px-3 py-2 cursor-pointer" onClick={() => openSubtask(sub)}>
                      <div className="flex items-center gap-1.5">
                        <svg width="12" height="12" viewBox="0 0 16 16" className="shrink-0">
                          <rect x="2" y="2" width="12" height="12" rx="2" transform="rotate(45 8 8)" fill={sub.status === "DONE" ? "#22c55e" : "#60a5fa"} />
                        </svg>
                        <span className={`text-[12px] truncate hover:text-blue-600 ${sub.status === "DONE" ? "text-slate-500 line-through" : "text-slate-700 font-medium"}`}>{sub.title}</span>
                        <AiStateChip state={sub.aiState} compact />
                      </div>
                    </td>
                    {/* Estimate */}
                    <td className="px-2 py-2">
                      {editingField === `sub-${sub.id}-est` ? (
                        <input type="number" inputMode="decimal" step="0.5" autoFocus defaultValue={sub.estimate ?? ""}
                          className="w-full h-6 rounded border border-blue-400 bg-white px-1 text-[11px] focus:outline-none"
                          onBlur={(e) => handleEdit(sub.id, "estimate", e.target.value)}
                          onKeyDown={(e) => { if (e.key === "Enter") handleEdit(sub.id, "estimate", (e.target as HTMLInputElement).value); if (e.key === "Escape") setEditingField(null); }} />
                      ) : (
                        <button onClick={() => setEditingField(`sub-${sub.id}-est`)} disabled={!editable}
                          className="text-[11px] text-slate-500 hover:text-blue-600 transition-colors disabled:cursor-default disabled:hover:text-slate-500">
                          {sub.estimate ? `${sub.estimate}h` : "—"}
                        </button>
                      )}
                    </td>
                    {/* Assignee */}
                    <td className="px-2 py-2">
                      <SubtaskAssigneeSelect assignee={sub.assignee} members={members} disabled={!editable}
                        onChange={(assigneeId) => handleEdit(sub.id, "assigneeId", assigneeId)} />
                    </td>
                    {/* Status */}
                    <td className="px-2 py-2">
                      <SubtaskStatusSelect status={sub.status} disabled={!editable} onChange={(status) => handleEdit(sub.id, "status", status)} />
                    </td>
                    {/* More actions (•••) */}
                    <td className="py-2 pr-1.5">
                      <div className={ctxPoint ? "opacity-100" : ROW_MENU_CELL_CLASS}>
                        <SubtaskActionsMenu variant="row" label={t("thaoTacCho", { value: sub.title })}
                          contextPoint={ctxPoint} onContextClose={closeCtxMenu}
                          onDelete={editable ? () => requestDelete({ id: sub.id, key: null, title: sub.title }) : undefined} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Add subtask */}
      {addingSubtask ? (
        <div className="mt-2 flex items-center gap-2">
          <input autoFocus placeholder={t("subtaskTitle")} value={newTitle} onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={(e) => { if (isSubmitEnter(e)) handleCreate(); if (e.key === "Escape") setAddingSubtask(false); }}
            disabled={creating}
            className="flex-1 h-8 rounded-md border border-slate-200 bg-white px-3 text-[12px] placeholder:text-slate-400 focus:border-blue-400 focus:outline-none" />
          <NewItemManagerPicker value={newManager} defaultId={viewerId} onChange={setNewManager} members={members}
            emptyLabel={parent.manager ? t("theoViecCha", { name: parent.manager.name }) : t("theoViecCha2")} />
          <button onClick={handleCreate} disabled={!newTitle.trim() || creating}
            className="rounded-md bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40 transition-colors">{t("add")}</button>
          <button onClick={() => setAddingSubtask(false)}
            className="text-[11px] text-slate-500 hover:text-slate-700">{t("cancel")}</button>
        </div>
      ) : rows.length === 0 && canAddSubtask ? (
        <button onClick={() => setAddingSubtask(true)}
          className="flex w-full flex-col items-center gap-1.5 rounded-lg py-6 text-[13px] text-slate-400 transition-colors duration-150 hover:bg-slate-50/70 hover:text-blue-600">
          <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="opacity-40"><path d="M8 3v10M3 8h10" /></svg>
          {t("addSubtask")}
        </button>
      ) : null}

      {deleteDialog}
      <NestedSubtaskPanel sub={nestedSub} parent={parent} members={members} spaceId={spaceId} spaceKey={spaceKey}
        onClose={() => setNestedSub(null)}
        onDeleted={(id) => { setNestedSub(null); removeRow(id); }}
        onTitleChange={(id, title) => {
          // OGS-428: đổi tên trong panel lồng → dòng ở bảng + breadcrumb đổi ngay (rows là state, router.refresh không tới).
          setRows((list) => list.map((s) => (s.id === id ? { ...s, title } : s)));
          setNestedSub((cur) => (cur && cur.id === id ? { ...cur, title } : cur));
        }} />
    </div>
  );
}

/** Panel subtask lồng (khi host không tự mở qua onOpenSubtask): breadcrumb TASK cha / tên subtask (OGS-331). */
function NestedSubtaskPanel({ sub, parent, members, spaceId, spaceKey, onClose, onDeleted, onTitleChange }: {
  sub: SubtaskRow | null;
  parent: SubtasksSectionProps["parent"];
  members: Person[];
  spaceId: string;
  spaceKey: string;
  onClose: () => void;
  onDeleted: (subtaskId: string) => void;
  onTitleChange: (subtaskId: string, title: string) => void;
}) {
  const parentKey = parent.taskCode || null;
  return (
    <SidePanel open={!!sub} onClose={onClose}
      title={sub ? (
        <div className="flex items-center gap-1.5 text-[12px]">
          <button onClick={onClose} className="flex items-center gap-1 text-blue-600 hover:underline" title={parent.title}>
            <svg width="13" height="13" viewBox="0 0 16 16" className="shrink-0"><rect x="1" y="1" width="14" height="14" rx="2" fill="#22c55e" /><path d="M5 3.5h6v8.5L8 10l-3 2V3.5z" fill="white" /></svg>
            {parentKey ? <span className="font-mono font-semibold">{parentKey}</span> : <span className="font-semibold truncate max-w-[140px]">{parent.title}</span>}
          </button>
          <span className="text-slate-300">/</span>
          <div className="flex items-center gap-1">
            <svg width="13" height="13" viewBox="0 0 16 16" className="shrink-0">
              <rect x="2" y="2" width="12" height="12" rx="2" transform="rotate(45 8 8)" fill={sub.status === "DONE" ? "#22c55e" : "#60a5fa"} />
            </svg>
            <span className="max-w-[180px] truncate font-semibold text-blue-600">{sub.title}</span>
          </div>
        </div>
      ) : null}>
      {sub && (
        <SubtaskDetailPanel
          key={sub.id}
          subtask={{
            ...sub,
            parentStoryId: parent.id,
            parentTitle: parent.title,
            parentTaskNumber: parent.taskNumber,
            parentTaskCode: parent.taskCode ?? null,
            parentOwners: { reporterId: parent.reporterId, assigneeId: parent.assigneeId, ownerId: parent.ownerId },
            parentManager: parent.manager ?? null,
            spaceKey,
          }}
          members={members}
          spaceId={spaceId}
          onBack={onClose}
          onDeleted={onDeleted}
          onTitleChange={onTitleChange}
        />
      )}
    </SidePanel>
  );
}
