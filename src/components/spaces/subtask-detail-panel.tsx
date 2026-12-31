"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateSubtask } from "@/actions/work-items";
import { offerParentClose } from "@/components/parent-close/parent-close-store";
import { CustomSelect } from "@/components/custom-select";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { Input } from "@/components/ui/input";
import { RichTextEditor } from "@/components/rich-text-editor";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format-date";
import { CommentsSection } from "@/components/comments-section";
import { PanelSection as Section } from "@/components/panel/panel-kit";
import { InlineTitle } from "@/components/panel/inline-title";
import { TaskPlanSection } from "@/components/spaces/task-plan-section";
import { AiPipelineChip } from "@/components/spaces/ai-pipeline-chip";
import { WorkItemCodeReview } from "@/components/spaces/work-item-code-review";
import { WorkItemHumanStep } from "@/components/spaces/work-item-human-step";
import { WorkItemSprintHistory } from "@/components/spaces/work-item-sprint-history";
import { TASK_PROGRESS_LABEL, TaskProgressField } from "@/components/spaces/task-progress-field";
import { actionErrorMessage } from "@/lib/action-error";
import { SubtaskActionsMenu, useSubtaskDeleteDialog } from "@/components/spaces/subtask-actions-menu";
import { useSpaceCanOn, type ItemOwners } from "@/components/spaces/space-permissions-context";
import { withCurrentPerson } from "@/lib/system-users";
import { humansOnly, withAgentGroup } from "@/lib/people-options";
import { ManagerSelect } from "@/components/spaces/work-item-manager-field";
import { AgentChecksRows } from "@/components/spaces/agent-checks-field";
import { CHECK_AGENTS_ENABLED } from "@/lib/agent/run-checks-model";
import { AgentWorkflowRow } from "@/components/spaces/agent-workflow-field";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { CompleteTaskButton } from "@/components/complete-task/complete-task-button";
import { TaskTargetLine } from "@/components/spaces/task-target-line";
import type { WorkItemStatus } from "@prisma/client";
import { RolloverBadge } from "@/components/task-row/rollover-badge";

interface SubtaskData {
  id: string;
  title: string;
  description?: string | null;
  status: string;
  priority?: string;
  estimate: number | null;
  timeSpent?: number;
  timeRemaining?: number | null;
  /** % tiến độ nhập tay (null / thiếu = chưa cập nhật). */
  progress?: number | null;
  /** Trạng thái dây chuyền AI ("ai:*") khi subtask giao thẳng cho bot. null / thiếu = không có. */
  aiState?: string | null;
  points?: number;
  taskNumber?: number | null;
  startDate?: Date | string | null;
  /** OGS-312: số lần hệ thống tự dời Ngày làm — nhãn "dời N lần" khi ≥ 1. */
  rolloverCount?: number;
  deadline?: Date | string | null;
  createdAt?: Date;
  assignee: { id: string; name: string } | null;
  reporter?: { id: string; name: string } | null;
  /** Người phụ trách riêng của subtask (trống → dùng của việc cha). */
  manager?: { id: string; name: string; avatarUrl?: string | null } | null;
  /** Người phụ trách của việc cha — hiện "Theo việc cha: …" khi subtask chưa chọn. */
  parentManager?: { id: string; name: string } | null;
  parentStoryId: string;
  parentTitle: string;
  parentTaskNumber?: number | null;
  /** Mã TASK của việc cha (OGS-331 — hiện thay khoá KEY-n). */
  parentTaskCode?: string | null;
  /** Chủ của việc cha (reporter / assignee / owner): việc cha của mình → sửa / xoá được subtask. Thiếu → chỉ xét subtask. */
  parentOwners?: ItemOwners | null;
  spaceId?: string;
  spaceKey?: string;
}

interface Props {
  subtask: SubtaskData;
  /** isAgent = bot AI: chỉ ô Người làm (nhóm "Agent"); ô Người tạo chỉ người thật. */
  members: { id: string; name: string; avatarUrl?: string | null; isAgent?: boolean }[];
  spaceId?: string;
  onBack: () => void;
  /** Sau khi xoá subtask (menu •••, đã toast + refresh): host đóng panel + bỏ dòng khỏi list của item cha. Không truyền → onBack. */
  onDeleted?: (subtaskId: string) => void;
  /** OGS-428: đã lưu tên mới — host cập nhật tên ở danh sách / breadcrumb của mình (side panel giữ dữ liệu trong state, router.refresh không tới). */
  onTitleChange?: (subtaskId: string, title: string) => void;
}

const COLOR_CLASS = {
  statusDone:       "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-green-200 [&_button]:bg-green-100 [&_button]:text-green-800 [&_button]:font-semibold [&_button:hover]:bg-green-200/70",
  statusInProgress: "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-blue-200 [&_button]:bg-blue-100 [&_button]:text-blue-800 [&_button]:font-semibold [&_button:hover]:bg-blue-200/70",
  statusTodo:       "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-slate-200 [&_button]:bg-slate-100 [&_button]:text-slate-700 [&_button]:font-semibold [&_button:hover]:bg-slate-200/70",
  assignee:         "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-blue-200 [&_button]:bg-blue-50 [&_button]:text-blue-800 [&_button]:font-semibold [&_button:hover]:bg-blue-100",
} as const;
const ghostClass = "[&_button]:h-8 [&_button]:border-transparent [&_button]:bg-transparent [&_button]:px-2 [&_button:hover]:bg-slate-100 [&_input]:h-8 [&_input]:border-transparent [&_input]:bg-transparent [&_input]:px-2 [&_input:hover]:bg-slate-100 [&_input:focus]:bg-white [&_input:focus]:border-blue-400";

export function SubtaskDetailPanel({ subtask, members, spaceId, onBack, onDeleted, onTitleChange }: Props) {
  const locale = useAppLocale();
  const tlWorkItem = useTranslations("common.workItem");
  const tTaskProgressField = useTranslations("components.spaces.taskProgressField");
  const t = useTranslations("components.spaces.subtaskDetailPanel");
  const parentSpaceId = subtask.spaceId ?? spaceId;
  const router = useRouter();
  const canOn = useSpaceCanOn(parentSpaceId);
  const parentPath = parentSpaceId && subtask.parentStoryId ? `/spaces/${parentSpaceId}/work-items/${subtask.parentStoryId}` : null;
  const { request: requestDelete, dialog: deleteDialog } = useSubtaskDeleteDialog(({ id }) => {
    if (onDeleted) onDeleted(id);
    else onBack();
  });
  const [saving, setSaving] = useState(false);
  const [title, setTitle] = useState(subtask.title);
  const [status, setStatus] = useState(subtask.status);
  const [priority, setPriority] = useState(subtask.priority ?? "MEDIUM");
  const [assigneeId, setAssigneeId] = useState(subtask.assignee?.id ?? "");
  const [reporterId, setReporterId] = useState(subtask.reporter?.id ?? "");
  const [managerId, setManagerId] = useState(subtask.manager?.id ?? "");
  const [startDate, setStartDate] = useState(subtask.startDate ? new Date(subtask.startDate).toISOString().split("T")[0] : "");
  const [estimate, setEstimate] = useState(subtask.estimate?.toString() ?? "");
  const [timeSpent, setTimeSpent] = useState(subtask.timeSpent?.toString() ?? "");
  const [timeRemaining, setTimeRemaining] = useState(subtask.timeRemaining?.toString() ?? "");
  const [points, setPoints] = useState((subtask.points ?? 0).toString());
  const [description, setDescription] = useState(subtask.description ?? "");
  const [savedDescription, setSavedDescription] = useState(subtask.description ?? "");
  const [editingDescription, setEditingDescription] = useState(false);
  const [deadline, setDeadline] = useState(subtask.deadline ? new Date(subtask.deadline).toISOString().split("T")[0] : "");
  // Subtask = checklist của việc cha (assertSubtaskAccess): sửa / xoá = "Sửa việc của người khác", hoặc "Sửa việc của mình"
  // khi subtask do mình tạo / được giao (theo ô đang chọn) HOẶC việc cha là của mình. Không được → ô bị khoá, không có
  // "Xoá" (server vẫn kiểm).
  const canEdit = canOn("issue.edit", subtask.parentOwners, { reporterId: reporterId || null, assigneeId: assigneeId || null });

  // Auto-save helper
  async function autoSave(patch: Record<string, unknown>, revert?: () => void) {
    try {
      const saved = await updateSubtask(subtask.id, patch);
      router.refresh();
      offerParentClose(saved.parentReadyToClose); // OGS-239: việc con cuối cùng vừa xong → hỏi "Đóng luôn việc cha?".
    }
    catch (err) { revert?.(); toast.error(actionErrorMessage(err, t("failed"))); }
  }
  const onStatusChange    = (v: string) => { setStatus(v);    autoSave({ status: v }); };
  const onPriorityChange  = (v: string) => { setPriority(v);  autoSave({ priority: v }); };
  const onAssigneeChange  = (v: string) => { setAssigneeId(v); autoSave({ assigneeId: v || null }); };
  const onReporterChange  = (v: string) => { setReporterId(v); autoSave({ reporterId: v || null }); };
  const onManagerChange   = (v: string) => { const prev = managerId; setManagerId(v); autoSave({ managerId: v || null }, () => setManagerId(prev)); };
  const onStartDateChange = (v: string) => { setStartDate(v); autoSave({ startDate: v || null }); };
  const onEstimateChange  = (v: string) => { setEstimate(v);  autoSave({ estimate: v ? parseFloat(v) : null }); };
  const onPointsChange    = (v: string) => { setPoints(v);    autoSave({ points: v ? parseInt(v) : 0 }); };
  const onDeadlineChange  = (v: string) => { setDeadline(v);  autoSave({ deadline: v || null }); };
  const onTimeSpentChange = (v: string) => { setTimeSpent(v); autoSave({ timeSpent: v ? parseFloat(v) : 0 }); };
  const onTimeRemainingChange = (v: string) => { setTimeRemaining(v); autoSave({ timeRemaining: v ? parseFloat(v) : null }); };

  // OGS-428: tên sửa tại chỗ như việc cha (InlineTitle). Lỗi (tên trống / quá dài / không có quyền) ném lên → toast + giữ tên cũ.
  async function saveTitle(next: string) {
    const saved = await updateSubtask(subtask.id, { title: next });
    setTitle(saved.title);
    onTitleChange?.(subtask.id, saved.title);
    router.refresh();
  }

  const descriptionDirty = description !== savedDescription;
  async function saveDescription() {
    setSaving(true);
    try {
      await updateSubtask(subtask.id, { description: description || null });
      setSavedDescription(description);
      setEditingDescription(false);
      toast.success(t("descriptionSaved")); router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, t("failed"))); }
    finally { setSaving(false); }
  }
  function cancelDescription() { setDescription(savedDescription); setEditingDescription(false); }

  function statusColor(s: string): string {
    if (s === "DONE") return COLOR_CLASS.statusDone;
    if (s === "IN_PROGRESS") return COLOR_CLASS.statusInProgress;
    return COLOR_CLASS.statusTodo;
  }

  const orig = parseFloat(estimate) || 0;
  const spent = parseFloat(timeSpent) || 0;
  const rem = timeRemaining !== "" ? parseFloat(timeRemaining) || 0 : Math.max(orig - spent, 0);
  const total = spent + rem;
  const pct = total > 0 ? Math.min((spent / total) * 100, 100) : 0;

  return (
    <div className="bg-white p-4 space-y-1">
      {/* === Card 1: Title + Description === */}
      <Section>
        <div className="mb-1.5 flex items-center gap-2">
          {parentPath && (
            <a href={parentPath} target="_blank" rel="noopener noreferrer" title={t("moWorkItemCha")}
              className="inline-flex min-w-0 items-center gap-1 text-[11px] font-medium text-slate-400 transition-colors hover:text-blue-600">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="shrink-0"><path d="M7 17L17 7M9 7h8v8" /></svg>
              <span className="truncate">{t("workItemCha", { parentTitle: subtask.parentTitle })}</span>
            </a>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <AiPipelineChip key={subtask.id} target={{ subtaskId: subtask.id }} initialState={subtask.aiState} />
            <SubtaskActionsMenu variant="header" label={t("thaoTacKhacCho", { value: title })} copyLinkPath={parentPath ?? undefined}
              onDelete={canEdit ? () => requestDelete({ id: subtask.id, key: null, title }) : undefined} />
          </div>
        </div>
        <InlineTitle title={title} onSave={saveTitle} readOnly={!canEdit} textClassName="text-[20px] font-bold leading-snug text-slate-900" />
        {/* OGS-171: việc con mang đích của việc cha (chỉ đọc). */}
        <TaskTargetLine workItemId={subtask.parentStoryId} inherited />
        {/* OGS-136: "Đánh dấu hoàn thành" 1 chạm — việc con không hỏi xác nhận; chỉ người làm / người phụ trách / Admin. */}
        <div className="pt-2 empty:hidden">
          <CompleteTaskButton
            task={{ kind: "subtask", id: subtask.id, status: status as WorkItemStatus, title }}
            variant="primary"
            onCompleted={(change) => { setStatus(change.to); router.refresh(); }}
            onUndone={(change) => { setStatus(change.to); router.refresh(); }}
          />
        </div>
        {/* Duyệt code (như panel việc): chỉ hiện khi subtask ở "Chờ duyệt code" / "Đang gộp code" / "Xong"; quyền duyệt do server tính. */}
        <div className="pt-2 empty:hidden">
          <WorkItemCodeReview key={subtask.id} target={{ subtaskId: subtask.id }} onStatusChange={setStatus} />
        </div>
        {/* Bước người tự thêm của quy trình (Xong / Trả lại) — chỉ hiện khi subtask ở bước đó. */}
        <div className="pt-2 empty:hidden">
          <WorkItemHumanStep key={`step:${subtask.id}`} target={{ subtaskId: subtask.id }} />
        </div>
        <fieldset disabled={!canEdit} className="min-w-0 pt-3">
          <Label className="block mb-1.5 text-[12px] font-semibold text-slate-700">{t("description")}</Label>
          {editingDescription ? (
            <>
              <RichTextEditor value={description} onChange={setDescription} autoFocus upload={{ kind: "workItem", entityId: subtask.parentStoryId }} />
              <div className="mt-2 flex items-center gap-2">
                <Button onClick={saveDescription} disabled={saving || !descriptionDirty} className="h-8 bg-blue-600 px-3 text-[12px] font-medium hover:bg-blue-700 disabled:opacity-50">{saving ? t("saving") : t("save")}</Button>
                <button onClick={cancelDescription} className="text-[12px] text-slate-500 hover:text-slate-700">{t("cancel")}</button>
              </div>
            </>
          ) : (
            <button onClick={() => setEditingDescription(true)}
              className="block w-full rounded-md border border-transparent px-2 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-100 hover:border-slate-200 transition-colors min-h-[60px]">
              {savedDescription
                ? <RichTextEditor value={savedDescription} readOnly />
                : <span className="text-slate-400">{t("addADescription")}</span>}
            </button>
          )}
        </fieldset>
      </Section>

      {/* === Card 2: Details === */}
      <Section title={t("details")}>
        <fieldset disabled={!canEdit} className="min-w-0 space-y-0.5">
          <Row label={t("status")} cellClass={statusColor(status)}>
            <CustomSelect value={status} onChange={onStatusChange} options={[
              { value: "TODO", label: t("todo") }, { value: "IN_PROGRESS", label: t("inProgress") }, { value: "DONE", label: t("done") },
            ]} />
          </Row>
          <Row label={t("priority")} cellClass={ghostClass}>
            <CustomSelect value={priority} onChange={onPriorityChange} options={[
              { value: "HIGH", label: t("high") }, { value: "MEDIUM", label: t("medium") }, { value: "LOW", label: t("low") },
            ]} />
          </Row>
          <Row label={t("assignee")} cellClass={COLOR_CLASS.assignee}>
            <CustomSelect value={assigneeId} onChange={onAssigneeChange} placeholder={t("unassigned")} options={[{ value: "", label: t("unassigned") }, ...withAgentGroup(withCurrentPerson(members, subtask.assignee), (m) => ({ value: m.id, label: m.name, leading: <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className="h-5 w-5 rounded-full bg-blue-500 text-[8px] font-bold text-white" /> }))]} />
          </Row>
          <Row label={tlWorkItem("MANAGER_LABEL")} cellClass={ghostClass}>
            <ManagerSelect value={managerId} onChange={onManagerChange} members={members} current={subtask.manager}
              emptyLabel={subtask.parentManager ? t("theoViecCha", { name: subtask.parentManager.name }) : t("theoViecCha2")} />
          </Row>
          <Row label={t("estimateHours")} cellClass={ghostClass}>
            <Input type="number" inputMode="decimal" step="0.5" value={estimate} onChange={(e) => onEstimateChange(e.target.value)} className="h-9 text-[13px]" placeholder="0" />
          </Row>
          <Row label={t("storyPoints")} cellClass={ghostClass}>
            <CustomSelect value={points} onChange={onPointsChange} placeholder="—" options={[
              { value: "0", label: "—" },
              { value: "1", label: "1" }, { value: "2", label: "2" }, { value: "3", label: "3" },
              { value: "5", label: "5" }, { value: "8", label: "8" }, { value: "13", label: "13" },
            ]} />
          </Row>
          <Row label={t("reporter")} cellClass={ghostClass}>
            <CustomSelect value={reporterId} onChange={onReporterChange} placeholder="—" options={[{ value: "", label: "—" }, ...withCurrentPerson(humansOnly(members), subtask.reporter).map((m) => ({ value: m.id, label: m.name, leading: <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className="h-5 w-5 rounded-full bg-blue-500 text-[8px] font-bold text-white" /> }))]} />
          </Row>
          <Row label={t("startDate")} cellClass={ghostClass}>
            <div className="flex min-w-0 flex-col gap-1">
              <Input type="date" value={startDate} onChange={(e) => onStartDateChange(e.target.value)} className="h-9 text-[13px]" />
              {/* OGS-312: việc con chưa xong đã tự dời Ngày làm N lần. */}
              <RolloverBadge count={subtask.rolloverCount} />
            </div>
          </Row>
          <Row label={t("dueDate")} cellClass={ghostClass}>
            <Input type="date" value={deadline} onChange={(e) => onDeadlineChange(e.target.value)} className="h-9 text-[13px]" />
          </Row>
          {/* % tiến độ nhập tay (Xong → 100); lên 100 → tự Xong. % việc cha = trung bình % các subtask. */}
          <Row label={TASK_PROGRESS_LABEL(tTaskProgressField)} cellClass="">
            <TaskProgressField task={{ kind: "subtask", id: subtask.id }} status={status} progress={subtask.progress}
              onSaved={(result) => setStatus(result.status)} />
          </Row>
          {/* Quy trình agent của subtask + chạy / bỏ qua Agent UI/UX + Agent Tester cho subtask này. */}
          <AgentWorkflowRow key={`wf:${subtask.id}`} target={{ subtaskId: subtask.id }} />
          {CHECK_AGENTS_ENABLED && <AgentChecksRows key={subtask.id} target={{ subtaskId: subtask.id }} />}
        </fieldset>
      </Section>

      {/* === Sprint: subtask theo sprint của việc cha (chỉ xem) === */}
      <WorkItemSprintHistory
        workItemId={subtask.parentStoryId}
        currentSprintId={null}
        canEdit={false}
        inheritedFrom={subtask.parentTaskCode || subtask.parentTitle}
      />

      {/* === Kế hoạch: Start → Due + Estimate → tự chia khung giờ lên Calendar của người tạo === */}
      <TaskPlanSection task={{ kind: "subtask", id: subtask.id }} startDate={startDate} deadline={deadline} estimate={parseFloat(estimate) || null} />

      {/* === Card 3: Time Tracking === */}
      <Section title={t("timeTracking")}>
        <div className="space-y-2">
          <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
            <div className="h-full w-full bg-blue-500 transition-transform" style={{ transform: `scaleX(${pct / 100})`, transformOrigin: "left" }} />
          </div>
          <div className="flex items-center justify-between text-[11px] text-slate-500">
            <span>{t("hLogged", { spent })}</span>
            <span>{t("hRemaining", { rem })}</span>
          </div>
          <fieldset disabled={!canEdit} className="grid min-w-0 grid-cols-2 gap-3 pt-1">
            <div className="space-y-1">
              <Label className="text-[11px] font-medium text-slate-500">{t("loggedHours")}</Label>
              <Input type="number" inputMode="decimal" step="0.5" value={timeSpent} onChange={(e) => {
                const v = e.target.value;
                onTimeSpentChange(v);
                const newSpent = parseFloat(v) || 0;
                onTimeRemainingChange(Math.max(orig - newSpent, 0).toString());
              }} className="h-9 text-[13px]" placeholder="0" />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-medium text-slate-500">{t("remainingHours")}</Label>
              <Input type="number" inputMode="decimal" step="0.5" value={timeRemaining === "" ? rem.toString() : timeRemaining} onChange={(e) => onTimeRemainingChange(e.target.value)} className="h-9 text-[13px]" placeholder="0" />
            </div>
          </fieldset>
        </div>
      </Section>

      {/* === Card 4: Comments === */}
      <Section title={t("comments")}>
        <CommentsSection subtaskId={subtask.id} uploadTarget={{ kind: "workItem", entityId: subtask.parentStoryId }} />
      </Section>

      {deleteDialog}

      {/* === Meta footer === */}
      <Section>
        <div className="grid grid-cols-2 gap-2 text-[12px] text-slate-500">
          {subtask.reporter && (
            <div>{t("reporter2")}
              <UserCardTrigger userId={subtask.reporter.id} name={subtask.reporter.name}><strong className="text-slate-700 hover:underline">{subtask.reporter.name}</strong></UserCardTrigger>
            </div>
          )}
          {subtask.createdAt && <div>{t("created")} <strong className="text-slate-700">{formatDate(subtask.createdAt, locale)}</strong></div>}
        </div>
      </Section>
    </div>
  );
}

function Row({ label, cellClass, children }: { label: string; cellClass: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-0.5">
      <Label className="w-[110px] shrink-0 text-[12px] font-medium text-slate-500">{label}</Label>
      <div className={`min-w-0 flex-1 ${cellClass}`}>{children}</div>
    </div>
  );
}
