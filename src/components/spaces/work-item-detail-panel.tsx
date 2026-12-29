"use client";

import { TaskTargetLine } from "@/components/spaces/task-target-line";
import React, { useState, useEffect, useMemo } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { toastActionError } from "@/lib/toast-helpers";
import { updateWorkItem, validateRequiredFields } from "@/actions/work-items";
import { getFieldLayoutForPanel } from "@/actions/field-layout";
import { getProducts } from "@/actions/lookups";
import { searchLinkableItems, createWorkItemLink, deleteWorkItemLink } from "@/actions/work-item-links";
import { setCustomFieldValue } from "@/actions/custom-fields";
import { CustomSelect } from "@/components/custom-select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { WORK_ITEM_STATUS_BADGE, PRIORITY_BADGE } from "@/lib/constants";
import { formatDate } from "@/lib/format-date";
import { isBugWorkItemTypeName } from "@/lib/bug-rules";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { BugResolveSection } from "@/components/spaces/bug-resolve-section";
import { ChildItemLink } from "@/components/spaces/child-item-link";
import { WorkItemTestCases } from "@/components/spaces/work-item-test-cases";
import { SubtasksSection, type SubtaskRow } from "@/components/spaces/subtasks-section";
import { TaskPlanSection } from "@/components/spaces/task-plan-section";
import { WorkItemRecurrenceRow } from "@/components/spaces/work-item-recurrence-row";
import { WorkItemSprintHistory } from "@/components/spaces/work-item-sprint-history";
import { TaskProgressRow } from "@/components/spaces/task-progress-field";
import { WorkItemReposRow } from "@/components/spaces/work-item-repos-field";
import { WorkItemAgentGuide } from "@/components/spaces/work-item-agent-guide";
import { WorkItemCodeReview } from "@/components/spaces/work-item-code-review";
import { WorkItemHumanStep } from "@/components/spaces/work-item-human-step";
import { AiPipelineChip } from "@/components/spaces/ai-pipeline-chip";
import { WorkItemRiskFlag } from "@/components/spaces/work-item-risk-flag";
import { WaitingSection } from "@/components/work-waiting/waiting-section";
import { waitingOfRow } from "@/lib/work-waiting-model";
import { usesRiskFlag, type RiskFlagChange } from "@/lib/work-item-risk-model";
import { historyDisplayValue, historyFieldKey } from "@/lib/work-item-history-model";

const PRIORITY_LABEL = (tr: Translate): Record<string, string> => ({ CRITICAL: tr("critical"), HIGH: tr("high"), MEDIUM: tr("medium"), LOW: tr("low") });
import { CommentsSection } from "@/components/comments-section";
import { RichTextEditor } from "@/components/rich-text-editor";
import { DEAL_DATE_FIELDS, DEAL_HIDDEN_COMMON_FIELDS, SYSTEM_FIELDS, type FieldLayoutItem } from "@/lib/field-layout-constants";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { FIELD_LABEL_CLASS, FIELD_LABEL_WIDTH_CLASS, PanelSection as Section } from "@/components/panel/panel-kit";
import { PlanEditHint } from "@/components/spaces/plan-edit-hint";
import { InlineTitle } from "@/components/panel/inline-title";
import { PrivateWorkBadge, PrivateWorkToggle } from "@/components/spaces/private-work-toggle";
import { privateAssigneeBlocked } from "@/lib/private-work-model";
import { EpicGoalPicker } from "@/components/goals/link-epic-dialog";
import { DealCampaignsLine } from "@/components/crm/campaign/deal-campaigns-line";
import { DEAL_LEAD_FIELD_KEYS, useDealLeadFields } from "@/components/crm/deal-lead-fields";
import { WorkItemActionsMenu, WorkItemCopyLinkButton } from "@/components/spaces/work-item-actions-menu";
import { useSpaceCan, useSpaceCanOn } from "@/components/spaces/space-permissions-context";
import { IntakeLozenge, useWorkItemIntakeDecision, WorkItemIntakeBar, type WorkItemIntakeController } from "@/components/spaces/intake/work-item-intake-bar";
import { isIntakeDecision, isWorkItemIntake, type WorkItemIntake } from "@/lib/intake";
import { withCurrentPerson } from "@/lib/system-users";
import { humansOnly, withAgentGroup } from "@/lib/people-options";
import { MANAGER_FIELD_KEY, useManagerFieldRenderer, type FieldRenderer } from "@/components/spaces/work-item-manager-field";
import { AgentChecksRows } from "@/components/spaces/agent-checks-field";
import { CHECK_AGENTS_ENABLED } from "@/lib/agent/run-checks-model";
import { WorkItemDemoVideoRow } from "@/components/spaces/work-item-demo-video-row";
import { WorkItemAgentStartRow } from "@/components/spaces/work-item-agent-start-row";
import { AgentWorkflowRow } from "@/components/spaces/agent-workflow-field";
import { usesManager } from "@/lib/work-item-manager-model";
import { PROJECT_FIELD_LABEL, TARGETS_FIELD_LABEL, useWorkItemProjectFields } from "@/components/projects/work-item-project-fields";
import { PROJECT_FIELD_KEY, TARGETS_FIELD_KEY, placeProjectFields } from "@/lib/projects/work-item-targets-model";
import { STATUS_OPTIONS, statusBadge, statusDot, } from "@/lib/work-item-status";
import { CompleteTaskButton } from "@/components/complete-task/complete-task-button";
import { refreshCompleteMode } from "@/components/complete-task/complete-eligibility";
import { TaskReviewHead } from "@/components/task-review/task-review-head";
import { TaskBatchProgress } from "@/components/task-batch/task-batch-progress";
import { TaskSubmitButton } from "@/components/task-review/task-submit-button";
import { TaskResultForm } from "@/components/task-review/task-result-form";
import { reviewStatusOptions, usesTaskReview } from "@/lib/task-review-model";
import type { WorkItemStatus } from "@prisma/client";
import { BlockedReasonDialog } from "@/components/spaces/task-fields/blocked-reason-dialog";
import { TaskExtraSection, type TaskExtraValues } from "@/components/spaces/task-fields/task-extra-section";
import { WorkReminderRow } from "@/components/spaces/task-fields/work-reminder-row";
import { MilestoneSections } from "@/components/projects/milestone-sections";
import { TaskCode } from "@/components/spaces/task-fields/task-code";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { useAppLocale } from "@/components/i18n/use-format";
import { compactAssignee, compactDetailFields, compactFormActive, compactToggleKind, isCompactWorkItem } from "@/lib/work-item-compact-form-model";
import { dueValueOf, type DuePatch, type DueValue } from "@/lib/work-item-deadline-model";
import { DeadlineInput } from "@/components/spaces/task-fields/deadline-input";
import { LinksField } from "@/components/spaces/task-fields/links-field";
import type { WorkItemCompactContext } from "@/actions/work-items";
import { HrFinFieldsSection } from "@/components/hr-fin/hr-fin-fields-section";
import { SensitiveNumberWarning } from "@/components/hr-fin/sensitive-number-warning";
import { isHrFinSpaceType, workStatusNamespace } from "@/lib/hr-fin/hr-fin-model";
import { RolloverBadge } from "@/components/task-row/rollover-badge";
import { WorkItemLabels } from "@/components/spaces/work-item-labels";
import type { LabelItem } from "@/lib/work-item-labels-model";
import { creationSourceText, type CreationSource } from "@/lib/work-item-source-model";

interface TestCase { id: string; tcNumber: number; title: string; status: string; product: { name: string } | null }
interface WorkItemType { id: string; name: string; icon: string; color: string }
interface LinkedBug { id: string; status: string; severity: string; environment: string }

interface Story extends TaskExtraValues {
  /** Mã hiển thị TASK-#### (OGS-35); null = chưa đánh số. */
  taskCode?: string | null;
  id: string; title: string; description: string | null; status: string; priority: string;
  points: number; estimate: number | null; taskNumber: number | null; createdAt: Date;
  timeSpent?: number; timeRemaining?: number | null;
  /** % tiến độ nhập tay (việc không có subtask) — null = chưa cập nhật. */
  progress?: number | null;
  /** Cờ rủi ro người tự gắn (Story / Task — EXC-1553). Thiếu → không cờ. */
  atRisk?: boolean;
  /** Mô tả rủi ro (EXC-1786) — null = chưa ghi (việc cũ gắn cờ từ bản 1). */
  riskNote?: string | null;
  deadline: Date | string | null;
  /** OGS-312: số lần hệ thống tự dời Ngày làm (startDate) — nhãn "dời N lần" cạnh ô Ngày làm khi ≥ 1. */
  rolloverCount?: number;
  /** OGS-311: "Đang chờ" (getWorkItem) — thiếu = không chờ. */
  waitingForUserId?: string | null;
  waitingForName?: string | null;
  waitingWhat?: string | null;
  waitingFollowUpDate?: Date | string | null;
  waitingForUser?: { id: string; name: string } | null;
  /** Hạn có giờ (OGS-61) — có thì ô Hạn hiện cả giờ (OGS-152). */
  deadlineAt?: Date | string | null;
  parent: { id: string; title: string; product?: { id: string; name: string } | null } | null;
  goal: { id: string; title: string } | null;
  /** OGS-267: người xem được xem Goals (chỉ CEO — getWorkItem). false → ẩn ô Goal. */
  canViewGoals?: boolean;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  reporter: { id: string; name: string; avatarUrl?: string | null } | null;
  /** OGS-348: "Nguồn tạo" (getWorkItem) — null / thiếu = không rõ → ẩn dòng (như "Người báo cáo"). */
  creationSource?: CreationSource | null;
  /** Người phụ trách (người thật chịu trách nhiệm việc giao agent) — US / Task / Bug; Epic không có. */
  manager?: { id: string; name: string; avatarUrl?: string | null } | null;
  /** Owner — cũng tính "của mình" khi kiểm quyền sửa. */
  ownerId?: string | null;
  /** OGS-132: loại space / người làm là agent / người xem là Admin hệ thống (getWorkItem) → form gọn cho Task của staff. */
  compactContext?: WorkItemCompactContext;
  /** Khách hàng của việc (Deal; Task ở space CRM — OGS-132). */
  customer?: { id: string; name: string; company?: string | null } | null;
  /**
   * OGS-174: false = người xem không mở được hồ sơ khách của việc (Staff được giao việc của khách team khác) → chỉ hiện tên khách
   * dạng chữ thường, không link, ẩn khối Deal (getWorkItem). Không có = như cũ.
   */
  customerOpenable?: boolean;
  /** Việc Riêng tư (OGS-175) — chỉ người tạo thấy. */
  isPrivate?: boolean;
  /** Người xem là người tạo việc (getWorkItem) → thấy / đổi được ô "Riêng tư". Thiếu → ẩn ô. */
  viewerIsCreator?: boolean;
  sprint: { id: string; name: string } | null;
  release: { id: string; name: string } | null;
  workItemType: WorkItemType | null;
  linkedBug: LinkedBug | null;
  /** OGS-333: nhãn đang gắn (getWorkItem) — ô Nhãn của khung chi tiết. Thiếu = chưa có nhãn. */
  labels?: LabelItem[];
  /** Discovery: khác ACCEPTED = chưa vào Backlog (Cần quyết định / Tiếp theo / Để sau / Không làm; thiếu → ACCEPTED). */
  intake?: WorkItemIntake;
  subtasks: SubtaskRow[];
  testCases: TestCase[];
  // Work item con (parentId = item này) — vd story/task/bug dưới 1 epic. Khác subtasks.
  children?: {
    id: string; title: string; status: string; priority: string; points: number;
    taskNumber: number | null;
    taskCode?: string | null;
    assignee: { id: string; name: string; avatarUrl?: string | null } | null;
    workItemType: { id: string; name: string; icon: string; color: string } | null;
  }[];
}

interface WorkItemLinkOut {
  id: string; linkType: string;
  targetWorkItem: { id: string; title: string; status: string; taskNumber: number | null; workItemType: { name: string; color: string } | null; space: { id: string; name: string; key: string } | null } | null;
  targetBug: { id: string; title: string; status: string; severity: string; space: { id: string; name: string } | null } | null;
  targetTestCase: { id: string; title: string; status: string; space: { id: string; name: string } | null } | null;
}
interface WorkItemLinkIn {
  id: string; linkType: string;
  source: { id: string; title: string; status: string; taskNumber: number | null; workItemType: { name: string; color: string } | null; space: { id: string; name: string; key: string } | null };
}

interface Props {
  item: Story & { linksFrom?: WorkItemLinkOut[]; linksTo?: WorkItemLinkIn[] };
  /** isAgent = bot AI: chỉ ô người làm (việc + subtask) có nhóm "Agent"; ô người tạo chỉ người thật. */
  members: { id: string; name: string; avatarUrl?: string | null; isAgent?: boolean }[];
  epics: { id: string; title: string }[];
  workItemTypes: { id: string; name: string; icon: string; color: string }[];
  sprints?: { id: string; name: string }[];
  releases?: { id: string; name: string }[];
  /** Space CRM: pipeline stage + khách hàng cho ô Stage / Customer của Deal. */
  stages?: { id: string; name: string; color?: string }[];
  customers?: { id: string; name: string; company?: string | null }[];
  spaceId: string;
  spaceKey?: string;
  fieldLayout?: FieldLayoutItem[];
  /** Việc thuộc dự án người xem là PIC / người tạo / người tham gia → sửa như việc của mình (server vẫn kiểm). */
  projectEditor?: boolean;
  onOpenItem?: (workItemId: string) => void;
  onOpenSubtask?: (subtask: SubtaskRow) => void;
  /** Sau khi xoá item (menu •••): parent đóng panel. Không truyền → trang chi tiết về backlog, chỗ khác hiện "đã xoá". */
  onDeleted?: () => void;
  /** Gắn / gỡ / sửa cờ rủi ro xong — danh sách giữ dữ liệu ở client (Calendar) vá dòng ngay (EXC-1885). */
  onRiskFlagChange?: (change: RiskFlagChange) => void;
  /** OGS-132: form gọn bật / tắt (đổi người làm, Admin bấm "Hiện trường nâng cao") — trang chi tiết ẩn / hiện Interactive Spec theo. */
  onCompactChange?: (compact: boolean) => void;
}

export function WorkItemDetailPanel({ item, members, epics, workItemTypes, sprints = [], releases = [], stages = [], customers = [], spaceId, spaceKey = "", fieldLayout: fieldLayoutProp, projectEditor = false, onOpenItem, onOpenSubtask, onDeleted, onRiskFlagChange, onCompactChange }: Props) {
  const locale = useAppLocale();
  // OGS-148: space HR & FIN đổi tên hiển thị trạng thái (Hoàn thành, Tạm hoãn) — enum giữ nguyên.
  const tlWorkStatus = useTranslations(workStatusNamespace(item.compactContext?.spaceType));
  const isHrFin = isHrFinSpaceType(item.compactContext?.spaceType);
  const tWorkItemProjectFields = useTranslations("components.projects.workItemProjectFields");
  const tr = useTranslations("components.spaces.workItemDetailPanel");
  const router = useRouter();
  const pathname = usePathname();
  const canOn = useSpaceCanOn(spaceId);
  const can = useSpaceCan(spaceId);
  const [deletedKey, setDeletedKey] = useState<string | null>(null);
  function handleDeleted(info: { key: string | null; title: string }) {
    if (onDeleted) { onDeleted(); router.refresh(); return; }
    // Trang chi tiết của chính item → về backlog của space (replace: Back không quay lại trang 404).
    if (pathname?.includes(`/work-items/${item.id}`)) { router.replace(`/spaces/${spaceId}`); return; }
    setDeletedKey(info.key ?? info.title);
    router.refresh();
  }
  const [saving, setSaving] = useState(false);
  // Discovery: item chưa vào Backlog → thanh intake trên đầu, ẩn sprint / version, ô Status thành ô quyết định.
  const intakeCtl = useWorkItemIntakeDecision({
    workItemId: item.id,
    initialIntake: item.intake,
    typeName: item.workItemType?.name ?? null,
    onChanged: () => router.refresh(),
  });
  const inDelivery = intakeCtl.intake === "ACCEPTED";
  const [status, setStatus] = useState(item.status);
  // OGS-314: máy chủ trả trạng thái mới (router.refresh khi việc đổi ở máy khác / quay lại tab) → ô Trạng thái theo (mẫu "adjust state on
  // prop change" — chỉ khi trạng thái của máy chủ đổi, không đè lựa chọn đang lưu).
  const [serverStatus, setServerStatus] = useState(item.status);
  if (serverStatus !== item.status) {
    setServerStatus(item.status);
    setStatus(item.status);
  }
  const [reporterId, setReporterId] = useState(item.reporter?.id ?? "");
  const [releaseId, setReleaseId] = useState(item.release?.id ?? "");

  // Initial synchronous layout from SYSTEM_FIELDS defaults (matches final layout 1:1 when
  // no saved overrides exist) — avoids flash between static fallback and async-loaded layout
  const initialLayout = useMemo<FieldLayoutItem[]>(
    () => SYSTEM_FIELDS.map((sf, i) => ({
      fieldKey: sf.key, name: sf.name, type: sf.type, section: sf.section,
      sortOrder: i, icon: sf.icon, isCustom: false, width: sf.width,
    })),
    []
  );
  const [loadedLayout, setLoadedLayout] = useState<FieldLayoutItem[] | undefined>(fieldLayoutProp ?? initialLayout);
  useEffect(() => {
    if (!fieldLayoutProp && spaceId) {
      getFieldLayoutForPanel(spaceId, item.workItemType?.id ?? null).then(setLoadedLayout);
    }
  }, [fieldLayoutProp, spaceId, item.workItemType?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const fieldLayout = fieldLayoutProp ?? loadedLayout;
  // Products fetched in-panel (ô Product của Story / Task / Bug).
  const [productOptions, setProductOptions] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    getProducts().then((ps) => setProductOptions(ps.map((p) => ({ id: p.id, name: p.name }))));
  }, []);
  const [priority, setPriority] = useState(item.priority);
  const [assigneeId, setAssigneeId] = useState(item.assignee?.id ?? "");
  // Sửa item: "Sửa việc của người khác", hoặc "Sửa việc của mình" khi mình là reporter / assignee (theo ô đang chọn) /
  // owner — hoặc việc thuộc dự án mình tham gia (projectEditor). Không được → title + fieldset khoá mọi ô sửa (server vẫn kiểm).
  const owners = { reporterId: reporterId || null, assigneeId: assigneeId || null, ownerId: item.ownerId ?? null };
  const byProject = projectEditor && canOn("issue.edit_own");
  const canEditItem = byProject || canOn("issue.edit", owners);
  // OGS-152: Task → đầu trang (ngay dưới tên việc) là Người làm · Hạn (ngày + giờ) · Việc cần làm (Mô tả) · Kết quả (link kết quả).
  const isTaskItem = /^task$/i.test((item.workItemType?.name ?? "").trim());
  const [epicId, setEpicId] = useState(item.parent?.id ?? "");
  // OGS-132: Task của staff (space CRM / người làm là người thật) → form gọn: ẩn ô agent / Scrum (dữ liệu giữ nguyên). Đổi người làm
  // là đổi form ngay. Admin hệ thống bấm "Hiện trường nâng cao" → hiện lại đủ (không lưu lựa chọn).
  const ctx = item.compactContext;
  const compactRule = isCompactWorkItem(
    { typeName: item.workItemType?.name },
    // spaceKey thiếu (ngữ cảnh cũ) → undefined = theo luật cũ; có → Task ở space khác OGS luôn gọn (OGS-152).
    { type: ctx?.spaceType, key: ctx ? ctx.spaceKey : undefined },
    compactAssignee(
      assigneeId,
      [...(ctx?.agentUserIds ?? []).map((id) => ({ id, isAgent: true })), ...members],
      item.assignee ? { id: item.assignee.id, isAgent: ctx?.assigneeIsAgent ?? false } : null,
    ),
  );
  // OGS-153: Người duyệt (đổi ở mục Phối hợp & kết quả / hộp Gửi duyệt) → luồng Gửi duyệt: nút Gửi duyệt mở hộp kết quả, dropdown trạng
  // thái bỏ "Chờ duyệt", khối "Đã gửi cho … / Cần sửa …" ở đầu task. Task Agent / space HR & FIN không theo luồng.
  const [reviewerId, setReviewerId] = useState(item.reviewerId ?? "");
  // Màn cha tải lại việc (vd vừa đổi Người duyệt trong hộp Gửi duyệt) → theo giá trị mới.
  const [reviewerFromItem, setReviewerFromItem] = useState(item.reviewerId ?? "");
  if ((item.reviewerId ?? "") !== reviewerFromItem) {
    setReviewerFromItem(item.reviewerId ?? "");
    setReviewerId(item.reviewerId ?? "");
  }
  const reviewFlow = usesTaskReview({
    reviewerId,
    assigneeIsAgent: !!assigneeId && (ctx?.agentUserIds ?? []).includes(assigneeId),
    spaceType: ctx?.spaceType,
  });
  // OGS-172: việc của người (không phải Agent AI) → khối duyệt 2 cấp / Trình / Lưu kết quả (chỉ khi chưa Chờ duyệt / chưa đóng). Lưu
  // kết quả xong → ô Link kết quả theo bản mới.
  const assigneeIsAgent = !!assigneeId && (ctx?.agentUserIds ?? []).includes(assigneeId);
  const [savedResultLinks, setSavedResultLinks] = useState<string[] | null>(null);
  const onResultSaved = (links: string[]) => { setSavedResultLinks(links); router.refresh(); };
  const resultForm = !assigneeIsAgent && status !== "IN_REVIEW" && status !== "DONE" && status !== "CANCELLED" && <TaskResultForm key={`result-form:${item.id}`} workItemId={item.id} onSaved={onResultSaved} />;
  const onReviewerChanged = (next: string) => {
    setReviewerId(next);
    refreshCompleteMode({ kind: "item", id: item.id });
  };
  const [showAdvanced, setShowAdvanced] = useState(false);
  const compact = compactFormActive(compactRule, showAdvanced);
  // Nút mở lại nhóm ô ẩn (không lưu): Admin hệ thống — "Hiện trường nâng cao" (như cũ); người sửa được việc — "Thêm trường" (OGS-152).
  const toggleKind = compactToggleKind(compactRule, { isSystemAdmin: !!ctx?.viewerIsSystemAdmin, canEdit: canEditItem });
  useEffect(() => { onCompactChange?.(compact); }, [compact]); // eslint-disable-line react-hooks/exhaustive-deps
  // EXC-1791: Dự án + Chỉ tiêu phục vụ (Epic / Story / Task, space có mục Dự án). Story / Task: ô Dự án lọc ô Epic; đổi dự án mà Epic
  // đang chọn không thuộc dự án mới → xoá trống ô Epic (chưa lưu — dự án chỉ lưu khi chọn Epic).
  const projectFields = useWorkItemProjectFields({ workItemId: item.id, epicId, onClearEpic: () => setEpicId(""), readOnly: !canEditItem || compact });
  const [estimate, setEstimate] = useState(item.estimate?.toString() ?? "");
  const [timeSpent, setTimeSpent] = useState(item.timeSpent?.toString() ?? "");
  const [timeRemaining, setTimeRemaining] = useState(item.timeRemaining?.toString() ?? "");
  const [points, setPoints] = useState(item.points.toString());
  const [description, setDescription] = useState(item.description ?? "");
  const [savedDescription, setSavedDescription] = useState(item.description ?? "");
  const [editingDescription, setEditingDescription] = useState(false);
  // OGS-152: Hạn = ngày + giờ (giờ trống → 23:59, chỉ hiện ngày). `deadline` = phần ngày (Kế hoạch, Nhắc hạn dùng).
  const [due, setDue] = useState<DueValue>(() => dueValueOf(item));
  const deadline = due.date;
  const [startDate, setStartDate] = useState((item as Story & { startDate?: Date | string | null }).startDate ? new Date((item as Story & { startDate?: Date | string | null }).startDate as string).toISOString().split("T")[0] : "");
  // CRM / Deal: Doanh thu dự kiến, Win %, Stage, Customer, Ngày lắp đặt (chỉ hiện với loại "Deal").
  type DealItem = { productId?: string | null; affectsVersion?: { id: string } | null; dealValue?: number | null; probability?: number | null; stage?: { id: string } | null; customer?: { id: string } | null; installDate?: Date | string | null };
  const extra = item as unknown as DealItem;
  const [productId, setProductId] = useState(extra.productId ?? "");
  const [dealValue, setDealValue] = useState(extra.dealValue?.toString() ?? "");
  const [probability, setProbability] = useState(extra.probability?.toString() ?? "50");
  const [stageId, setStageId] = useState(extra.stage?.id ?? "");
  const [customerId, setCustomerId] = useState(extra.customer?.id ?? "");
  const [installDate, setInstallDate] = useState(extra.installDate ? new Date(extra.installDate).toISOString().split("T")[0] : "");
  // Extended Jira-like state
  const [affectsVersionId, setAffectsVersionId] = useState(extra.affectsVersion?.id ?? "");

  // Auto-save: update local state immediately, persist in background
  // revert: server từ chối (quyền / gate Done…) → trả ô về giá trị cũ, không hiện giá trị chưa lưu.
  async function autoSave(patch: Record<string, unknown>, revert?: () => void) {
    try { await updateWorkItem(item.id, patch); router.refresh(); }
    catch (err) { revert?.(); toastActionError(err); }
  }
  // Bị chặn (OGS-35): hỏi lý do trước (bắt buộc) rồi mới lưu cùng trạng thái.
  const [blockedDialog, setBlockedDialog] = useState(false);
  const onStatusChange       = (v: string) => {
    if (v === "BLOCKED") { setBlockedDialog(true); return; }
    const prev = status; setStatus(v); autoSave({ status: v }, () => setStatus(prev));
  };
  const saveBlocked = (reason: string) => {
    setBlockedDialog(false);
    const prev = status; setStatus("BLOCKED"); autoSave({ status: "BLOCKED", blockedReason: reason }, () => setStatus(prev));
  };
  const onPriorityChange     = (v: string) => { const prev = priority; setPriority(v); autoSave({ priority: v }, () => setPriority(prev)); };
  const onAssigneeChange     = (v: string) => { const prev = assigneeId; setAssigneeId(v); autoSave({ assigneeId: v || null }, () => setAssigneeId(prev)); };
  const onReporterChange     = (v: string) => { const prev = reporterId; setReporterId(v); autoSave({ reporterId: v || null }, () => setReporterId(prev)); };
  // OGS-175: Riêng tư — chỉ người tạo đổi; bật mà người làm là người khác → báo ngay dưới ô (máy chủ cũng chặn).
  const [isPrivate, setIsPrivate] = useState(!!item.isPrivate);
  const privateBlocked = privateAssigneeBlocked({ isPrivate, assigneeId, ownerId: reporterId || null });
  const onPrivateChange      = (v: boolean) => {
    const prev = isPrivate; setIsPrivate(v);
    if (privateAssigneeBlocked({ isPrivate: v, assigneeId, ownerId: reporterId || null })) return;
    autoSave({ isPrivate: v }, () => setIsPrivate(prev));
  };
  const onEpicChange         = (v: string) => { const prev = epicId; setEpicId(v); void autoSave({ parentId: v || null }, () => setEpicId(prev)).then(projectFields.reload); };
  const onReleaseChange      = (v: string) => { const prev = releaseId; setReleaseId(v); autoSave({ releaseId: v || null }, () => setReleaseId(prev)); };
  const onEstimateChange     = (v: string) => { setEstimate(v);                autoSave({ estimate: v ? parseFloat(v) : null }); };
  const onPointsChange       = (v: string) => { setPoints(v);                  autoSave({ points: v ? parseInt(v) : 0 }); };
  async function onDueSave(patch: DuePatch, next: DueValue): Promise<boolean> {
    const prev = due;
    setDue(next);
    try { await updateWorkItem(item.id, { ...patch }); router.refresh(); return true; }
    catch (err) { setDue(prev); toastActionError(err); return false; }
  }
  const onStartDateChange    = (v: string) => { setStartDate(v);               autoSave({ startDate: v || null }); };
  const onTimeSpentChange    = (v: string) => { setTimeSpent(v);               autoSave({ timeSpent: v ? parseFloat(v) : 0 }); };
  const onTimeRemainingChange = (v: string) => { setTimeRemaining(v);          autoSave({ timeRemaining: v ? parseFloat(v) : null }); };
  const onProductChange      = (v: string) => { setProductId(v);               autoSave({ productId: v || null }); };
  const onDealValueChange    = (v: string) => { setDealValue(v);               autoSave({ dealValue: v ? parseFloat(v) : null }); };
  const onProbabilityChange  = (v: string) => { setProbability(v);             autoSave({ probability: v ? parseInt(v) : null }); };
  const onInstallDateChange  = (v: string) => { setInstallDate(v);             autoSave({ installDate: v || null }); };
  const onStageChange        = (v: string) => { const prev = stageId; setStageId(v); autoSave({ stageId: v || null }, () => setStageId(prev)); };
  const onCustomerChange     = (v: string) => { const prev = customerId; setCustomerId(v); autoSave({ customerId: v || null }, () => setCustomerId(prev)); };
  const onAffectsVersionChange = (v: string) => { const prev = affectsVersionId; setAffectsVersionId(v); autoSave({ affectsVersionId: v || null }, () => setAffectsVersionId(prev)); };
  const isDealItem = item.workItemType?.name === "Deal";
  // Kế hoạch (mốc thời gian → Calendar) cho story / task / bug; Epic dùng khoảng ngày riêng, Deal không dùng.
  const isEpicItem = (item.workItemType?.name ?? "").toLowerCase() === "epic";
  const showPlan = !isDealItem && !isEpicItem;
  // Field khai thác lead (chỉ Deal): Gross Profit, Nguồn lead, Người mang lead về, Đối tác, Ngày cọc.
  const { renderers: leadRenderers } = useDealLeadFields({
    item: item as unknown as Parameters<typeof useDealLeadFields>[0]["item"],
    spaceId, isDeal: isDealItem, members: humansOnly(members), autoSave,
  });
  const managerRenderers = useManagerFieldRenderer({
    enabled: usesManager(item.workItemType?.name), manager: item.manager, members, autoSave,
  });
  const extraRenderers = useMemo<Record<string, FieldRenderer>>(() => ({
    ...leadRenderers,
    ...managerRenderers,
    ...(projectFields.enabled ? {
      [PROJECT_FIELD_KEY]: { label: PROJECT_FIELD_LABEL(tWorkItemProjectFields), render: () => projectFields.projectField, hasValue: () => true },
      [TARGETS_FIELD_KEY]: { label: TARGETS_FIELD_LABEL(tWorkItemProjectFields), render: () => projectFields.targetsField, hasValue: () => true },
    } : {}),
  }), [leadRenderers, managerRenderers, projectFields.enabled, projectFields.projectField, projectFields.targetsField, tWorkItemProjectFields]);

  // Required field validation — block DONE transition if missing
  const [missingRequired, setMissingRequired] = useState<string[]>([]);
  useEffect(() => {
    validateRequiredFields(item.id).then((r) => setMissingRequired(r.ok ? [] : r.missing));
  }, [item.id]);
  const guardedStatusChange = (v: string) => {
    if (v === "DONE" && missingRequired.length > 0) {
      toast.error(tr("requiredFieldsMissing", { value: missingRequired.join(", ") }));
      return;
    }
    onStatusChange(v);
  };

  // Tiêu đề: sửa tại chỗ + Save (InlineTitle giữ bản đã lưu; lỗi ném lên để toast + giữ chế độ sửa).
  async function saveTitle(title: string) {
    await updateWorkItem(item.id, { title });
    router.refresh();
  }

  // Description is NOT auto-saved — needs explicit Save / Cancel
  const descriptionDirty = description !== savedDescription;
  async function saveDescription() {
    setSaving(true);
    try {
      await updateWorkItem(item.id, { description: description || null });
      setSavedDescription(description);
      setEditingDescription(false);
      toast.success(tr("descriptionSaved")); router.refresh();
    } catch (err) { toastActionError(err); }
    finally { setSaving(false); }
  }
  function cancelDescription() { setDescription(savedDescription); setEditingDescription(false); }

  const [typeMenuOpen, setTypeMenuOpen] = useState(false);
  const isBugType = isBugWorkItemTypeName(item.workItemType?.name);

  async function handleChangeType(typeId: string) {
    setTypeMenuOpen(false);
    try {
      await updateWorkItem(item.id, { typeId });
      toast.success(tr("typeChanged")); router.refresh();
    } catch (err) { toastActionError(err); }
  }

  const [epicPickerOpen, setEpicPickerOpen] = useState(false);

  async function handleSetEpic(newEpicId: string) {
    setEpicPickerOpen(false);
    setEpicId(newEpicId);
    try {
      await updateWorkItem(item.id, { parentId: newEpicId || null });
      toast.success(newEpicId ? tr("epicSet") : tr("epicRemoved")); router.refresh();
    } catch (err) { toastActionError(err); }
  }

  const layoutFieldsCommon = {
    layout: fieldLayout,
    extraRenderers,
    status, setStatus: guardedStatusChange,
    priority, setPriority: onPriorityChange,
    assigneeId, setAssigneeId: onAssigneeChange,
    epicId, setEpicId: onEpicChange,
    estimate, setEstimate: onEstimateChange,
    points, setPoints: onPointsChange,
    description, setDescription,
    due, onDueSave,
    startDate, setStartDate: onStartDateChange,
    reporterId, setReporterId: onReporterChange,
    releaseId, setReleaseId: onReleaseChange,
    timeSpent, setTimeSpent: onTimeSpentChange,
    timeRemaining, setTimeRemaining: onTimeRemainingChange,
    productId, onProductChange, productOptions,
    dealValue, setDealValue, onDealValueChange,
    probability, setProbability, onProbabilityChange,
    installDate, onInstallDateChange,
    stageId, onStageChange,
    customerId, onCustomerChange,
    affectsVersionId, onAffectsVersionChange,
    members, epics: projectFields.filterEpics(epics), releases, stages, customers, item, intakeCtl, spaceId,
    // OGS-333: ô Nhãn — gắn / gỡ = quyền sửa việc; tạo nhãn mới = quyền tạo của space (server kiểm lại).
    canEdit: canEditItem, canCreateLabel: can("issue.create"),
    projectFieldKind: projectFields.enabled ? projectFields.kind : null,
    // Form gọn: ô Khách hàng chỉ khi space CRM (khách thuộc space đó) hoặc việc đã gắn khách.
    compact: compact ? { showCustomer: ctx?.spaceType === "CRM" || !!customerId } : null,
    reviewFlow,
  };

  // Nội dung mục Mô tả — dùng chung cho việc có / không có cờ rủi ro (WorkItemRiskFlag bọc ngoài khi là Story / Task).
  const descriptionBody = (
    <>
      {editingDescription ? (
        <>
          <RichTextEditor value={description} onChange={setDescription} autoFocus upload={{ kind: "workItem", entityId: item.id }} />
          {/* OGS-148: mô tả việc HR & FIN có dãy giống số tài khoản / CCCD → cảnh báo vàng (vẫn lưu được). */}
          {isHrFin && <SensitiveNumberWarning text={description} className="mt-2" />}
          {/* Sticky: mô tả dài vẫn thấy nút Save trong side panel (không phải cuộn tìm). */}
          <div className="sticky bottom-0 z-10 -mx-1 mt-2 flex items-center gap-2 bg-white px-1 py-2">
            <Button onClick={saveDescription} disabled={saving || !descriptionDirty} className="h-8 bg-blue-600 px-3 text-[12px] font-medium hover:bg-blue-700 disabled:opacity-50">{saving ? tr("saving") : tr("save")}</Button>
            <button onClick={cancelDescription} className="text-[12px] text-slate-500 hover:text-slate-700">{tr("cancel")}</button>
          </div>
        </>
      ) : (
        <button onClick={() => setEditingDescription(true)}
          className="-mx-1 block w-[calc(100%+0.5rem)] min-w-0 rounded-lg border border-transparent px-2 py-2 text-left text-[15px] text-slate-700 transition-colors hover:border-slate-200 hover:bg-slate-50 min-h-[56px]">
          {savedDescription
            ? <RichTextEditor value={savedDescription} readOnly />
            : <span className="text-slate-400">{tr("addADescription")}</span>}
        </button>
      )}
      {!editingDescription && isHrFin && <SensitiveNumberWarning text={savedDescription} className="mt-1" />}
    </>
  );

  // Nhắc hạn + mục Người phối hợp / duyệt / link: vị trí khác nhau giữa form đầy đủ và form gọn (OGS-132).
  const reminderRow = <WorkReminderRow key={`reminder:${item.id}`} workItemId={item.id} refreshKey={`${due.date}|${due.time}|${assigneeId}|${status}`} />;
  const taskExtra = (
    <TaskExtraSection key={`extra:${item.id}:${item.reviewerId ?? ""}`} item={item} status={status} members={humansOnly(members)} readOnly={!canEditItem}
      autoSave={autoSave} onEditBlockedReason={() => setBlockedDialog(true)} hideResultLinks={isTaskItem}
      onReviewerChange={onReviewerChanged} />
  );
  // Mục Mô tả (Task: "Việc cần làm" ở đầu trang — giữ nhãn Mô tả).
  const descriptionSection = usesRiskFlag(item.workItemType?.name) ? (
    <WorkItemRiskFlag key={item.id} workItemId={item.id} initialAtRisk={item.atRisk ?? false} initialRiskNote={item.riskNote ?? null}
      readOnly={!canEditItem} onSaved={(saved) => { onRiskFlagChange?.({ workItemId: item.id, ...saved }); router.refresh(); }}>
      {({ aside, block }) => (
        <Section title={tr("description")} aside={aside}>
          {block}
          {descriptionBody}
        </Section>
      )}
    </WorkItemRiskFlag>
  ) : (
    <Section title={tr("description")}>{descriptionBody}</Section>
  );

  if (deletedKey) {
    return (
      <div className="flex flex-col items-center justify-center gap-1 bg-white px-4 py-16 text-center">
        <p className="text-[14px] font-semibold text-slate-700">{tr("daXoa", { deletedKey })}</p>
        <p className="text-[12px] text-slate-500">{tr("mucNayKhongConTon")}</p>
      </div>
    );
  }

  return (
    <div className="space-y-1 bg-white p-4">
      {/* === Discovery: chưa vào Backlog → lozenge · ai đề xuất · bao lâu · Làm ngay / Tiếp theo / Để sau / Không làm… === */}
      <WorkItemIntakeBar ctl={intakeCtl} />

      {/* === Hero (flat, no card) === */}
      <div className="space-y-2.5 pb-1">
        {/* OGS-262: điện thoại — chip (mã, trạng thái, giai đoạn AI, độ ưu tiên) 1 hàng cuộn ngang, không xuống dòng; "Mở trang" và "…"
            đứng riêng ở góc phải trên. Máy tính: chip vẫn xuống dòng khi hẹp (khung bên cạnh), nút ở góc phải như cũ. */}
        <div className="flex items-start gap-2">
          <div data-wi-chips
            className="os-no-scrollbar flex min-h-8 min-w-0 flex-1 flex-wrap items-center gap-2 max-md:flex-nowrap max-md:overflow-x-auto max-md:overflow-y-hidden max-md:overscroll-x-contain max-md:touch-pan-x max-md:whitespace-nowrap max-md:[&>*]:shrink-0">
          <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1 ring-1 ring-inset ring-slate-200">
            <WorkItemTypeIcon type={item.workItemType} size={14} />
            <TaskCode taskCode={item.taskCode} className="font-mono text-[12px] font-bold tracking-tight text-slate-600" />
            {!item.taskCode && <span className="font-mono text-[12px] text-slate-400">—</span>}
          </span>
          {/* OGS-324: sao chép liên kết việc 1 lần bấm (cùng hàm với mục trong menu "•••"). */}
          <WorkItemCopyLinkButton workItemId={item.id} spaceId={spaceId} />
          {inDelivery ? (
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[12px] font-semibold ${statusBadge(status)}`}>
              <span className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />
              {tlWorkStatus(status)}
            </span>
          ) : (
            <IntakeLozenge intake={intakeCtl.intake} />
          )}
          {/* Giai đoạn việc agent làm (Chờ duyệt / Chờ phát hành… — tooltip = bước AI chi tiết), ngay cạnh status. */}
          {!isDealItem && <AiPipelineChip key={item.id} target={{ workItemId: item.id }} />}
          {priority && PRIORITY_LABEL(tr)[priority] && (
            <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[12px] font-semibold ${PRIORITY_BADGE[priority] ?? "border-slate-200 bg-slate-100 text-slate-500"}`}>{PRIORITY_LABEL(tr)[priority]}</span>
          )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <a href={`/spaces/${spaceId}/work-items/${item.id}`} target="_blank" rel="noopener noreferrer" title={tr("moTrangChiTiet")}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-slate-200 px-2 py-1 text-[12px] font-medium text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700">
              {tr("moTrang")}
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17L17 7M9 7h8v8" /></svg>
            </a>
            <WorkItemActionsMenu workItemId={item.id} spaceId={spaceId} onDeleted={handleDeleted}
              onIntakeChanged={(next) => { intakeCtl.applyExternal(next); router.refresh(); }} />
          </div>
        </div>
        <div className="flex items-start gap-1.5">
          {item.isPrivate && <PrivateWorkBadge className="mt-1.5" />}
          <div className="min-w-0 flex-1">
            <InlineTitle title={item.title} onSave={saveTitle} readOnly={!canEditItem} textClassName="text-[20px] font-bold leading-tight tracking-[-0.01em] text-slate-900" />
          </div>
        </div>
        {/* OGS-171: Không gian · Khách · Nhãn · Dự án · Dịch vụ (cùng bản ghi với mọi danh sách). */}
        <TaskTargetLine workItemId={item.id} />
        {item.viewerIsCreator && (
          <PrivateWorkToggle checked={isPrivate} onChange={onPrivateChange} disabled={!canEditItem} assigneeBlocked={privateBlocked} />
        )}
        {/* OGS-152: Task — ngay dưới tên việc: Người làm · Hạn (ngày + giờ) · Việc cần làm (Mô tả) · Kết quả. */}
        {isTaskItem && (
          <fieldset disabled={!canEditItem} className="min-w-0 space-y-1" data-task-head>
            <LayoutFields {...layoutFieldsCommon} forceKeys={["sys:assignee", "sys:deadline"]} />
            {descriptionSection}
            <Section title={tr("ketQua")}>
              <TaskResultLinks key={`result:${item.id}:${savedResultLinks?.join("|") ?? ""}`} initial={savedResultLinks ?? item.resultLinks ?? []} label={tr("ketQua")} readOnly={!canEditItem} autoSave={autoSave} />
              {inDelivery && resultForm}
            </Section>
          </fieldset>
        )}
        {/* OGS-136: nút chính "Đánh dấu hoàn thành" / "Gửi duyệt" — chỉ người làm / người phụ trách / Admin, không phải việc của Agent. */}
        {inDelivery && !isDealItem && (
          <div className="flex flex-wrap items-center gap-2">
            <CompleteTaskButton
              task={{ kind: "item", id: item.id, status: status as WorkItemStatus, title: item.title }}
              variant="primary"
              onCompleted={(change) => { setStatus(change.to); router.refresh(); }}
              onUndone={(change) => { setStatus(change.to); router.refresh(); }}
            />
            {/* OGS-172: việc chưa có Người duyệt → nút phụ "Trình duyệt" (chọn Người duyệt cấp 1 trong hộp). */}
            {!assigneeIsAgent && (
              <TaskSubmitButton workItemId={item.id} title={item.title} status={status}
                onSubmitted={(to) => { setStatus(to); refreshCompleteMode({ kind: "item", id: item.id }); router.refresh(); }} />
            )}
          </div>
        )}
        {/* OGS-172: việc HR & FIN (không có khối đầu trang của Task) — khối Kết quả ngay dưới nút Trình duyệt. */}
        {inDelivery && !isDealItem && !isTaskItem && isHrFin && resultForm}
        {/* OGS-153 / OGS-172: khối "Duyệt 2 cấp" (Cấp 1 · Manager, Cấp 2 · CEO, Duyệt / Trả sửa), hoặc hộp "Cần sửa" sau khi bị trả. */}
        {inDelivery && !isDealItem && !assigneeIsAgent && (
          <TaskReviewHead key={`review:${item.id}`} workItemId={item.id} refreshKey={`${status}|${reviewerId}`}
            onDecided={(next) => { setStatus(next); router.refresh(); }} />
        )}
        {/* OGS-370: việc thuộc đợt Giao đồng loạt → "Đợt giao: x/y xong" (bấm ra người + trạng thái). Biết chắc không thuộc đợt → không hỏi. */}
        {inDelivery && !isDealItem && (item as { batchId?: string | null }).batchId !== null && (
          <TaskBatchProgress key={`batch:${item.id}`} workItemId={item.id} refreshKey={status} />
        )}
        {/* Việc PO đề xuất chờ duyệt + người xem là người duyệt → sửa / giao việc = Duyệt. */}
        <PlanEditHint workItemId={item.id} planState={(item as { planState?: string | null }).planState} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-slate-500">
          {inDelivery && item.sprint && !compact && (
            <span className="inline-flex items-center gap-1.5">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M2 12a10 10 0 1020 0 10 10 0 00-20 0z" /><path d="M12 6v6l4 2" /></svg>
              <span className="font-medium text-slate-600">{item.sprint.name}</span>
            </span>
          )}
          {item.assignee && !isTaskItem && (
            <UserCardTrigger userId={item.assignee.id} name={item.assignee.name} className="gap-1.5">
              <UserAvatar name={item.assignee.name} avatarUrl={item.assignee.avatarUrl} className="flex h-4 w-4 items-center justify-center rounded-full bg-blue-500 text-[7px] font-bold text-white" />
              <span className="font-medium text-slate-600 hover:underline">{item.assignee.name}</span>
            </UserCardTrigger>
          )}
        </div>
      </div>

      {/* === Duyệt code: chỉ hiện khi việc ở "Chờ duyệt code" / "Đang gộp code" / "Xong"; ngoài fieldset — quyền duyệt do server tính === */}
      {!isDealItem && <WorkItemCodeReview key={item.id} target={{ workItemId: item.id }} onStatusChange={setStatus} />}
      {!isDealItem && <WorkItemHumanStep key={`step:${item.id}`} target={{ workItemId: item.id }} />}

      {/* === Description === (không sửa được item này → fieldset khoá mọi nút / ô sửa; server vẫn kiểm) */}
      <fieldset disabled={!canEditItem} className="min-w-0 space-y-1">
      {/* Cờ rủi ro (Story / Task — EXC-1786): nhãn ở đầu mục Mô tả, mô tả rủi ro / ô nhập nằm trên nội dung Mô tả. Task: đã ở đầu trang. */}
      {!isTaskItem && descriptionSection}

      {/* === Hướng dẫn chi tiết cho Agent (dưới Mô tả): người giao viết cách làm, bot đọc nguyên văn — work-item-agent-guide.tsx === */}
      {!isDealItem && !compact && <WorkItemAgentGuide key={`guide:${item.id}`} workItemId={item.id} />}

      {/* === Card 2: Item details (everything except description + time tracking) === */}
      <Section title={tr("details")}>
        <LayoutFields {...layoutFieldsCommon} excludeKeys={isTaskItem ? ["sys:description", "sys:timeSpent", "sys:assignee", "sys:deadline"] : ["sys:description", "sys:timeSpent"]} />
        {/* Form gọn (OGS-132): Nhắc hạn đứng ngay sau Hạn chót, rồi % tiến độ. */}
        {compact && inDelivery && reminderRow}
        {/* OGS-215: form gọn chỉ hiện ô Lặp lại khi việc đang có lặp (để sửa / dừng được). */}
        {compact && inDelivery && showPlan && <WorkItemRecurrenceRow key={`rec:${item.id}`} workItemId={item.id} hideWhenNone />}
        {/* % tiến độ (như Công việc tuần: không Epic / Discovery): có subtask → theo checklist, không → nhập tay. */}
        {showPlan && inDelivery && (
          <TaskProgressRow task={{ kind: "item", id: item.id }} status={status} progress={item.progress} subtasks={item.subtasks}
            onSaved={(result) => setStatus(result.status)} />
        )}
        {!compact && (
          <>
            {/* Repo việc đụng tới (agent làm nhiều repo) — tự ẩn khi chưa có repo nào đang dùng. */}
            {!isDealItem && <WorkItemReposRow key={item.id} workItemId={item.id} />}
            {/* Quy trình agent của việc + chạy / bỏ qua Agent UI/UX + Agent Tester (US / Task / Bug — không Epic). */}
            {showPlan && <AgentWorkflowRow key={`wf:${item.id}`} target={{ workItemId: item.id }} />}
            {showPlan && CHECK_AGENTS_ENABLED && <AgentChecksRows key={`checks:${item.id}`} target={{ workItemId: item.id }} />}
            {/* Có cho agent quay video demo việc này không (mặc định không) — work-item-demo-video-row.tsx. */}
            {showPlan && <WorkItemDemoVideoRow key={`demo:${item.id}`} workItemId={item.id} />}
            {/* Hẹn giờ agent bắt đầu làm việc này (trống = làm ngay) — work-item-agent-start-row.tsx. */}
            {showPlan && <WorkItemAgentStartRow key={`start:${item.id}`} workItemId={item.id} />}
            {/* OGS-66: nhắc hạn trong app (09:00 giờ VN ngày đến hạn, gửi PIC) — người nhận, giờ nhắc, trạng thái gửi / đọc. */}
            {inDelivery && reminderRow}
            {/* OGS-215: lặp lại theo kỳ — xem / sửa / dừng lặp (work-item-recurrence-row.tsx). */}
            {inDelivery && showPlan && <WorkItemRecurrenceRow key={`rec:${item.id}`} workItemId={item.id} />}
          </>
        )}
      </Section>
      </fieldset>
      {/* OGS-132 / OGS-152: hiện / ẩn lại các ô đã ẩn của form gọn trên màn đang mở (không lưu) — Admin hệ thống: "Hiện trường nâng
          cao"; người sửa được việc: "Thêm trường". */}
      {toggleKind && (
        <div className="px-1 pb-1">
          <button type="button" onClick={() => setShowAdvanced((v) => !v)} aria-pressed={showAdvanced} data-compact-toggle={toggleKind}
            className="text-[12px] font-medium text-blue-600 hover:text-blue-700 hover:underline">
            {toggleKind === "admin"
              ? (showAdvanced ? tr("anTruongNangCao") : tr("hienTruongNangCao"))
              : (showAdvanced ? tr("anBotTruong") : tr("themTruong"))}
          </button>
        </div>
      )}

      {/* === OGS-148: Kỳ / Nhóm / Link tài liệu / Nhân viên liên quan (space HR & FIN) === */}
      {isHrFin && (
        <HrFinFieldsSection key={`hrfin:${item.id}`} item={item as Parameters<typeof HrFinFieldsSection>[0]["item"]} spaceId={spaceId}
          readOnly={!canEditItem} autoSave={autoSave} />
      )}

      {/* === OGS-66: mốc (Epic thuộc dự án) — Bàn giao + Khách nghiệm thu + nút Tạo việc cho Finance === */}
      {isEpicItem && <MilestoneSections key={`milestone:${item.id}`} epicId={item.id} />}

      {/* === OGS-311: Đang chờ (ai / chờ gì / ngày follow-up) + nút Đã nhận — Task / Story / việc thường (không Epic, không Deal) === */}
      {showPlan && (
        <Section>
          <WaitingSection workItemId={item.id} status={status as WorkItemStatus} waiting={waitingOfRow(item)} canEdit={canEditItem} onChanged={() => router.refresh()} />
        </Section>
      )}

      {/* === OGS-35: người phối hợp / người duyệt / link đầu vào – kết quả / nhắc việc / lý do bị chặn (Story / Task / Bug) === */}
      {showPlan && !compact && taskExtra}
      <BlockedReasonDialog open={blockedDialog} initialReason={item.blockedReason ?? ""} onCancel={() => setBlockedDialog(false)} onConfirm={saveBlocked} />

      {/* === Sprint: các sprint việc đã đi qua (việc dở bị kéo sang sprint sau vẫn giữ vết), gỡ được nếu ghi sai === */}
      {inDelivery && !isDealItem && !compact && (
        <WorkItemSprintHistory workItemId={item.id} currentSprintId={item.sprint?.id ?? null} canEdit={canEditItem} />
      )}

      {/* === Kế hoạch: Start → Due + Estimate → tự chia khung giờ lên Calendar của người tạo === */}
      {showPlan && !compact && (
        <TaskPlanSection
          task={{ kind: "item", id: item.id }}
          startDate={startDate}
          deadline={deadline}
          estimate={parseFloat(estimate) || null}
          blockedReason={inDelivery ? null : intakeCtl.intake === "DECLINED" ? tr("viecDaBiKhongLam") : tr("viecDangODiscoveryBam")}
        />
      )}

      {/* === Bug: Root Cause / Solution / Expected Solve Date (bắt buộc trước khi Done nếu có Bug liên kết) === */}
      {isBugType && (
        <BugResolveSection
          workItemId={item.id}
          canEdit={canEditItem}
          onSave={async (patch) => {
            try { await updateWorkItem(item.id, patch); router.refresh(); }
            catch (err) { toastActionError(err); throw err; }
          }}
        />
      )}

      {/* === Deal: chiến dịch đã chuyển khách thành deal này === */}
      {isDealItem && <DealCampaignsLine dealId={item.id} spaceId={spaceId} />}

      {/* === Card 3: Time tracking (Deal không dùng) === */}
      {!isDealItem && !compact && (
        <Section title={tr("timeTracking")}>
          <fieldset disabled={!canEditItem} className="min-w-0">
          <LayoutFields {...layoutFieldsCommon} onlyKeys={["sys:timeSpent"]} />
          </fieldset>
        </Section>
      )}

      {/* === Child work items (parentId = item này; vd story/task/bug dưới 1 epic) === */}
      {(item.children?.length ?? 0) > 0 && (
        <Section title={tr("childWorkItems", { length: item.children!.length })}>
          <div className="space-y-1">
            {item.children!.map((c) => (
              // Avatar PIC là nút hồ sơ riêng, đứng cạnh link của hàng (không lồng nút trong <a>).
              <div key={c.id} className="flex w-full items-center rounded-lg border border-slate-100 transition-colors hover:bg-slate-50">
                <ChildItemLink spaceId={spaceId} itemId={c.id} onOpen={onOpenItem} title={tr("mo", { title: c.title })}
                  className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg py-2 pl-3 text-left ${c.assignee ? "pr-2" : "pr-3"}`}>
                  <WorkItemTypeIcon type={c.workItemType} size={14} />
                  <TaskCode taskCode={c.taskCode} className="shrink-0 font-mono text-[10px] text-slate-400" />
                  <span className={`flex-1 truncate text-[12px] ${c.status === "DONE" ? "text-slate-400 line-through" : "text-slate-700"}`}>{c.title}</span>
                  <span className={`inline-flex shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${WORK_ITEM_STATUS_BADGE[c.status] ?? ""}`}>{tlWorkStatus.has(c.status) ? tlWorkStatus(c.status) : c.status.replace(/_/g, " ")}</span>
                </ChildItemLink>
                {c.assignee && (
                  <UserCardTrigger userId={c.assignee.id} name={c.assignee.name} className="mr-3 shrink-0">
                    <UserAvatar name={c.assignee.name} avatarUrl={c.assignee.avatarUrl} className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-500 text-[7px] font-bold text-white" title={c.assignee.name} />
                  </UserCardTrigger>
                )}
              </div>
            ))}
          </div>
        </Section>
      )}

      {/* === Card 4: Subtasks (ẩn với Epic không có subtask — epic dùng "Child work items") === */}
      {((item.workItemType?.name ?? "").toLowerCase() !== "epic" || item.subtasks.length > 0) && (
        <Section>
          <SubtasksSection subtasks={item.subtasks} parent={{ id: item.id, title: item.title, taskNumber: item.taskNumber, taskCode: item.taskCode, manager: item.manager ?? null, ...owners }}
            parentEditable={byProject} members={members} spaceId={spaceId} spaceKey={spaceKey} onOpenSubtask={onOpenSubtask} />
        </Section>
      )}

      {/* Form gọn (OGS-132): Đính kèm & link (người phối hợp / duyệt, link đầu vào – kết quả…) đứng sau Việc con. */}
      {showPlan && compact && taskExtra}

      {/* === Card 6 + 6b: Linked work, Test cases (gắn có sẵn + tạo mới ngay trên work item) === */}
      {!isDealItem && (
        <>
          <Section title={tr("linkedWork")}>
            <LinkedItemsSection item={item} spaceId={spaceId} router={router} onOpenItem={onOpenItem} />
          </Section>
          {!compact && (
            <Section title={tr("testCases")}>
              <WorkItemTestCases workItemId={item.id} spaceId={spaceId} linked={item.testCases} />
            </Section>
          )}
        </>
      )}

      {/* === Card 7: Comments === */}
      <Section title={tr("activity")}>
        <ActivityTabs item={item} members={members} epics={epics} />
      </Section>

      {/* Meta footer */}
      <Section>
        <div className="grid grid-cols-2 gap-2 text-[13px] text-slate-500">
          {item.reporter && (
            <div>{tr("reporter")}
              <UserCardTrigger userId={item.reporter.id} name={item.reporter.name}><strong className="text-slate-700 hover:underline">{item.reporter.name}</strong></UserCardTrigger>
            </div>
          )}
          <div>{tr("created")} <strong className="text-slate-700">{formatDate(item.createdAt, locale)}</strong></div>
          {item.creationSource && (
            <div data-creation-source>{tr("createdVia")} <strong className="text-slate-700">{creationSourceText(item.creationSource, tr("aiConnection"))}</strong></div>
          )}
        </div>
      </Section>
    </div>
  );
}

// ========== Kết quả (OGS-152) ==========

/** "Kết quả" ở đầu trang Task: link kết quả đang có (WorkItem.resultLinks — OGS-35), lưu ngay; lỗi → trả về danh sách cũ. */
function TaskResultLinks({ initial, label, readOnly, autoSave }: {
  initial: readonly string[];
  label: string;
  readOnly: boolean;
  autoSave: (patch: Record<string, unknown>, revert?: () => void) => Promise<void>;
}) {
  const [links, setLinks] = useState<string[]>([...initial]);
  return (
    <LinksField label={label} value={links} disabled={readOnly}
      onSave={(next) => { const prev = links; setLinks(next); void autoSave({ resultLinks: next }, () => setLinks(prev)); }} />
  );
}

// ========== Discovery (intake) trong ô Status ==========

const SEND_BACK_OPTION = "__intake:SEND_BACK";
const INTAKE_OPTION_PREFIX = "__intake:";
const INTAKE_CURRENT_OPTION = "__intake:current";
const NOT_IN_DELIVERY_HINT = (tr: Translate) => (tr("coSauKhiLamNgay"));
/** Chip ô Status khi chưa vào Backlog (chuỗi literal đầy đủ để Tailwind JIT thấy). */
const INTAKE_STATUS_CLASS = (tr: Translate): Record<WorkItemIntake, string> => ({
  PROPOSED: "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-violet-200 [&_button]:bg-violet-50 [&_button]:text-violet-700 [&_button]:font-semibold [&_button:hover]:bg-violet-100",
  NEXT: "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-teal-200 [&_button]:bg-teal-50 [&_button]:text-teal-700 [&_button]:font-semibold [&_button:hover]:bg-teal-100",
  LATER: "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-amber-200 [&_button]:bg-amber-50 [&_button]:text-amber-800 [&_button]:font-semibold [&_button:hover]:bg-amber-100",
  ACCEPTED: "",
  DECLINED: "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-slate-200 [&_button]:bg-slate-100 [&_button]:text-slate-600 [&_button]:font-semibold [&_button:hover]:bg-slate-200/70",
});

/** Ô Status của item chưa vào Backlog: trạng thái Discovery hiện tại + các quyết định người xem bấm được. */
function IntakeStatusSelect({ ctl }: { ctl: WorkItemIntakeController }) {
  const tlIntakeLozenge = useTranslations("common.intake.lozenge");
  const tlIntake = useTranslations("common.intake");
  const tlIntakeHint = useTranslations("common.intake.hint");
  const tlIntakeLabel = useTranslations("common.intake.label");
  const tr = useTranslations("components.spaces.workItemDetailPanel");
  const options = [
    { value: INTAKE_CURRENT_OPTION, label: tlIntakeLozenge(ctl.intake) },
    ...ctl.actions
      .filter((a) => a.enabled)
      .map((a) => ({ value: `${INTAKE_OPTION_PREFIX}${a.decision}`, label: a.decision === "DECLINE" ? `${tlIntake("decision.DECLINE")}…` : tlIntake(`decision.${a.decision}`) })),
  ];
  function onChange(value: string) {
    const decision = value.slice(INTAKE_OPTION_PREFIX.length);
    if (decision === "DECLINE") ctl.requestDecline();
    else if (isIntakeDecision(decision)) void ctl.decide(decision);
  }
  const noPermission = ctl.info !== null && !ctl.info.canEdit;
  return (
    <div title={noPermission ? tlIntake("INTAKE_NO_PERMISSION_HINT") : tlIntakeHint(ctl.intake)}>
      <CustomSelect value={INTAKE_CURRENT_OPTION} onChange={onChange} options={options}
        disabled={options.length === 1 || ctl.busy !== null} aria-label={tr("status", { value: tlIntakeLabel(ctl.intake) })} />
    </div>
  );
}

// ========== Layout-driven Fields ==========

// Default field order when no layout config is provided
const DEFAULT_CONTEXT_FIELDS = ["sys:status", "sys:priority", "sys:assignee", "sys:reporter", "sys:epic", "sys:release", "sys:estimate", "sys:points", "sys:startDate", "sys:deadline", "sys:timeSpent"];

/**
 * OGS-262: hàng trường dưới md xếp nhãn trên / giá trị dưới. Hạn chót = ô ngày (≥ 128px) + ô giờ (104px) ≈ 238px, mà phần giá trị sau
 * nhãn 120px chỉ còn ~169px (khung 375px) / ~224px (430px) → để cạnh nhãn thì ô giờ rơi xuống dòng 2, hàng cao gấp đôi và lệch.
 */
const MOBILE_STACKED_FIELD_KEYS: ReadonlySet<string> = new Set(["sys:deadline"]);

function LayoutFields({ layout, extraRenderers, excludeKeys, onlyKeys, forceKeys, status, setStatus, priority, setPriority, assigneeId, setAssigneeId, epicId, setEpicId, estimate, setEstimate, points, setPoints, description, setDescription, due, onDueSave, startDate, setStartDate, reporterId, setReporterId, releaseId, setReleaseId, timeSpent, setTimeSpent, timeRemaining, setTimeRemaining, productId, onProductChange, productOptions, dealValue, setDealValue, onDealValueChange, probability, setProbability, onProbabilityChange, installDate, onInstallDateChange, stageId, onStageChange, customerId, onCustomerChange, affectsVersionId, onAffectsVersionChange, members, epics, releases, stages, customers, item, intakeCtl, spaceId, projectFieldKind, compact = null, reviewFlow = false, canEdit = false, canCreateLabel = false }: {
  layout?: FieldLayoutItem[];
  /** OGS-333: người xem sửa được việc → ô Nhãn có nút thêm / gỡ. */
  canEdit?: boolean;
  /** OGS-333: người xem tạo được nhãn trong space → ô Nhãn có "Tạo nhãn". */
  canCreateLabel?: boolean;
  /** OGS-153: việc theo luồng Gửi duyệt → dropdown trạng thái không có "Chờ duyệt" (vào bằng nút Gửi duyệt). */
  reviewFlow?: boolean;
  /** OGS-132: form gọn → chỉ các ô giữ, đúng thứ tự (lib/work-item-compact-form-model.ts); null = đầy đủ. */
  compact?: { showCustomer: boolean } | null;
  /** EXC-1791: có → chèn ô Dự án + Chỉ tiêu (renderer ở extraRenderers). */
  projectFieldKind?: "epic" | "story" | null;
  /** Renderer bổ sung (Người phụ trách, Dự án / Chỉ tiêu). */
  extraRenderers?: Record<string, FieldRenderer>;
  excludeKeys?: string[];
  onlyKeys?: string[];
  /** OGS-152: đúng các ô này, đúng thứ tự (không theo bố cục đã lưu) — khối đầu trang của Task. */
  forceKeys?: string[];
  status: string; setStatus: (v: string) => void;
  priority: string; setPriority: (v: string) => void;
  assigneeId: string; setAssigneeId: (v: string) => void;
  epicId: string; setEpicId: (v: string) => void;
  estimate: string; setEstimate: (v: string) => void;
  points: string; setPoints: (v: string) => void;
  description: string; setDescription: (v: string) => void;
  due: DueValue; onDueSave: (patch: DuePatch, next: DueValue) => Promise<boolean>;
  startDate: string; setStartDate: (v: string) => void;
  reporterId: string; setReporterId: (v: string) => void;
  releaseId: string; setReleaseId: (v: string) => void;
  timeSpent: string; setTimeSpent: (v: string) => void;
  timeRemaining: string; setTimeRemaining: (v: string) => void;
  productId: string; onProductChange: (v: string) => void; productOptions: { id: string; name: string }[];
  dealValue: string; setDealValue: (v: string) => void; onDealValueChange: (v: string) => void;
  probability: string; setProbability: (v: string) => void; onProbabilityChange: (v: string) => void;
  installDate: string; onInstallDateChange: (v: string) => void;
  stageId: string; onStageChange: (v: string) => void;
  customerId: string; onCustomerChange: (v: string) => void;
  affectsVersionId: string; onAffectsVersionChange: (v: string) => void;
  members: { id: string; name: string; avatarUrl?: string | null; isAgent?: boolean }[];
  epics: { id: string; title: string }[];
  releases: { id: string; name: string }[];
  stages: { id: string; name: string; color?: string }[];
  customers: { id: string; name: string; company?: string | null }[];
  spaceId: string;
  item: Story;
  intakeCtl: WorkItemIntakeController;
}) {
  const tlIntakeDecision = useTranslations("common.intake.decision");
  const tlWorkStatus = useTranslations(workStatusNamespace(item.compactContext?.spaceType));
  const tr = useTranslations("components.spaces.workItemDetailPanel");
  const inDelivery = intakeCtl.intake === "ACCEPTED";
  // Build field renderer map
  const fieldRenderers: Record<string, FieldRenderer> = {
    "sys:status": {
      label: tr("status2"),
      render: () => {
        if (!inDelivery) return <IntakeStatusSelect ctl={intakeCtl} />;
        const dot = statusDot(status);
        // Item đã quyết định làm, đủ điều kiện (To do, chưa sprint / version / lịch) → thêm "Đưa về Discovery" cuối danh sách.
        const canSendBack = intakeCtl.actions.some((a) => a.decision === "SEND_BACK" && a.enabled);
        return (
          <div className="relative">
            <span className={`absolute left-2.5 top-1/2 -translate-y-1/2 z-10 h-2 w-2 rounded-full ${dot} pointer-events-none`} />
            <div className="[&_button]:pl-6">
              <CustomSelect value={status}
                onChange={(v) => (v === SEND_BACK_OPTION ? void intakeCtl.decide("SEND_BACK") : setStatus(v))}
                options={[
                  ...reviewStatusOptions(STATUS_OPTIONS, { reviewFlow, status }).map((o) => ({ ...o, label: tlWorkStatus(o.value || "none") })),
                  ...(canSendBack ? [{ value: SEND_BACK_OPTION, label: `↩ ${tlIntakeDecision("SEND_BACK")}` }] : []),
                ]} />
            </div>
          </div>
        );
      },
      hasValue: () => true,
    },
    "sys:priority": {
      label: tr("priority"),
      render: () => {
        const icon = priority === "HIGH" ? { ch: "↑", color: "text-red-500" } : priority === "LOW" ? { ch: "↓", color: "text-blue-400" } : { ch: "=", color: "text-amber-500" };
        return (
          <div className="relative">
            <span className={`absolute left-2.5 top-1/2 -translate-y-1/2 z-10 text-[14px] font-bold ${icon.color} pointer-events-none leading-none`}>{icon.ch}</span>
            <div className="[&_button]:pl-6">
              <CustomSelect value={priority} onChange={setPriority} options={[
                { value: "HIGH", label: tr("high") }, { value: "MEDIUM", label: tr("medium") }, { value: "LOW", label: tr("low") },
              ]} />
            </div>
          </div>
        );
      },
      hasValue: () => true,
    },
    "sys:assignee": {
      label: tr("assignee"),
      // Người đang giao không còn trong danh sách chọn (tài khoản hệ thống / đã rời space) → vẫn hiện đúng tên.
      render: () => <CustomSelect value={assigneeId} onChange={setAssigneeId} placeholder={tr("unassigned")}
        options={[{ value: "", label: tr("unassigned") }, ...withAgentGroup(withCurrentPerson(members, item.assignee), (m) => ({ value: m.id, label: m.name, leading: <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className="h-5 w-5 rounded-full bg-blue-500 text-[8px] font-bold text-white" /> }))]} />,
      hasValue: () => !!assigneeId,
    },
    "sys:epic": {
      label: tr("epic"),
      render: () => <CustomSelect value={epicId} onChange={setEpicId} placeholder={tr("none")}
        options={[{ value: "", label: tr("noEpic") }, ...epics.map((e) => ({ value: e.id, label: e.title }))]} />,
      hasValue: () => !!epicId,
    },
    // Goal v2: chỉ Epic — tự tải goal đang mở + lưu qua setEpicGoal (không qua updateWorkItem).
    "sys:goal": {
      label: tr("goal"),
      render: () => <EpicGoalPicker key={item.id} epicId={item.id} goal={item.goal} />,
      hasValue: () => !!item.goal,
    },
    "sys:estimate": {
      label: tr("estimateHours"),
      render: () => <Input type="number" inputMode="decimal" step="0.5" value={estimate} onChange={(e) => setEstimate(e.target.value)} className="h-9 text-[13px]" placeholder="0" />,
      hasValue: () => !!estimate && estimate !== "0",
    },
    "sys:points": {
      label: tr("storyPoints"),
      render: () => <CustomSelect value={points} onChange={setPoints} placeholder="—" options={[
        { value: "0", label: "—" },
        { value: "1", label: "1" }, { value: "2", label: "2" }, { value: "3", label: "3" },
        { value: "5", label: "5" }, { value: "8", label: "8" }, { value: "13", label: "13" },
      ]} />,
      hasValue: () => !!points && points !== "0",
    },
    "sys:description": {
      label: tr("description"),
      render: () => <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder={tr("addADescription")} className="text-[13px]" />,
      hasValue: () => !!description,
      defaultWidth: "full",
    },
    "sys:reporter": {
      label: tr("reporter2"),
      render: () => <CustomSelect value={reporterId} onChange={setReporterId} placeholder={tr("unassigned")}
        options={[{ value: "", label: tr("unassigned") }, ...withCurrentPerson(humansOnly(members), item.reporter).map((m) => ({ value: m.id, label: m.name, leading: <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className="h-5 w-5 rounded-full bg-blue-500 text-[8px] font-bold text-white" /> }))]} />,
      hasValue: () => !!reporterId,
    },
    "sys:startDate": {
      label: tr("startDate"),
      render: () => (
        <div className="flex min-w-0 flex-col gap-1">
          <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)}
            className="h-9 text-[13px]" />
          {/* OGS-312: việc chưa xong đã tự dời Ngày làm N lần. */}
          <RolloverBadge count={item.rolloverCount} />
        </div>
      ),
      hasValue: () => !!startDate,
    },
    // OGS-152: ngày + giờ (giờ trống → hạn 23:59).
    "sys:deadline": {
      label: tr("dueDate"),
      render: () => <DeadlineInput value={due} onSave={onDueSave} inputClassName="h-8 text-[13px]" />,
      hasValue: () => !!due.date,
    },
    "sys:release": {
      label: tr("fixVersions"),
      // Chưa quyết định làm → chưa gắn version được (server cũng chặn).
      render: () => inDelivery
        ? <CustomSelect value={releaseId} onChange={setReleaseId} placeholder={tr("noRelease")}
            options={[{ value: "", label: tr("noRelease") }, ...releases.map((r) => ({ value: r.id, label: r.name }))]} />
        : <span className="block px-2 py-1.5 text-[13px] text-slate-500 max-md:text-[16px]">{NOT_IN_DELIVERY_HINT(tr)}</span>,
      hasValue: () => !!releaseId,
    },
    // OGS-333: nhãn đã gắn + gắn / gỡ / tạo nhãn ngay tại ô (không đổi tên / màu / xoá nhãn của space).
    "sys:labels": {
      label: tr("labels"),
      render: () => <WorkItemLabels key={item.id} workItemId={item.id} spaceId={spaceId} assigned={item.labels ?? []}
        readOnly={!canEdit} canCreate={canCreateLabel} />,
      // Bố cục mặc định để sys:labels ở phần "hidden" (chỉ hiện khi hasValue) → người có quyền sửa luôn thấy ô để gắn nhãn
      // đầu tiên (đây là nơi duy nhất gắn nhãn trên giao diện); người chỉ xem thấy ô khi việc đã có nhãn.
      hasValue: () => canEdit || (item.labels?.length ?? 0) > 0,
      plain: true,
    },
    // Story / Task / Bug (không phải Epic): sản phẩm riêng của việc — chưa gắn thì theo Epic cha (owner 2026-10-30:
    // việc không thuộc epic nào vẫn phải hiện ở Calendar → Theo sản phẩm).
    "sys:itemProduct": {
      label: tr("product"),
      render: () => {
        const inherited = epicId && epicId === item.parent?.id ? item.parent.product : null;
        const none = inherited ? tr("theoEpicTen", { name: inherited.name }) : epicId ? tr("theoEpic") : tr("khongGan");
        return (
          <CustomSelect value={productId} onChange={onProductChange} placeholder={none}
            options={[{ value: "", label: none }, ...productOptions.map((p) => ({ value: p.id, label: p.name }))]} />
        );
      },
      hasValue: () => true,
    },
    "sys:dealValue": {
      label: tr("giaTriDuKien"),
      render: () => <Input type="number" inputMode="decimal" step="0.01" value={dealValue}
        onChange={(e) => setDealValue(e.target.value)}
        onBlur={(e) => onDealValueChange(e.target.value)}
        className="h-9 text-[13px]" placeholder="0" />,
      hasValue: () => !!dealValue && dealValue !== "0",
    },
    "sys:probability": {
      label: tr("win"),
      render: () => <Input type="number" inputMode="decimal" min="0" max="100" value={probability}
        onChange={(e) => setProbability(e.target.value)}
        onBlur={(e) => onProbabilityChange(e.target.value)}
        className="h-9 text-[13px]" placeholder="50" />,
      hasValue: () => !!probability,
    },
    "sys:stage": {
      label: tr("stage"),
      render: () => <CustomSelect value={stageId} onChange={onStageChange} placeholder={tr("noStage")}
        options={[{ value: "", label: tr("noStage") }, ...stages.map((s) => ({ value: s.id, label: s.name }))]} />,
      hasValue: () => !!stageId,
    },
    "sys:customer": {
      label: tr("customer"),
      // Bấm "Xem" → mở trang khách hàng ở tab mới. OGS-174: khách ngoài phạm vi → chỉ tên khách, không đổi được, không link.
      render: () => item.customerOpenable === false ? (
        <span className="block truncate py-1.5 text-[13px] font-medium text-slate-700 max-md:text-[16px]" data-customer-minimal>
          {item.customer ? (item.customer.company ? `${item.customer.name} (${item.customer.company})` : item.customer.name) : tr("noCustomer")}
        </span>
      ) : (
        <div className="flex min-w-0 items-center gap-1">
          <div className="min-w-0 flex-1">
            <CustomSelect value={customerId} onChange={onCustomerChange} placeholder={tr("noCustomer")}
              options={[{ value: "", label: tr("noCustomer") }, ...withCurrentPerson(customers, item.customer).map((c) => ({ value: c.id, label: c.company ? `${c.name} (${c.company})` : c.name }))]} />
          </div>
          {customerId && spaceId && (
            <Link href={`/spaces/${spaceId}/customers/${customerId}`} target="_blank" rel="noopener noreferrer"
              title={tr("moTrangKhachHangO")} aria-label={tr("moTrangKhachHangO")}
              className="flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-[12px] font-medium text-cyan-700 hover:bg-cyan-50 hover:underline max-md:h-10 max-md:text-[14px]">
              {tr("xem")}
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M7 17 17 7M8 7h9v9" />
              </svg>
            </Link>
          )}
        </div>
      ),
      hasValue: () => !!customerId,
    },
    "sys:installDate": {
      label: tr("ngayLapDat"),
      render: () => <Input type="date" value={installDate} onChange={(e) => onInstallDateChange(e.target.value)} className="h-9 text-[13px]" />,
      hasValue: () => !!installDate,
    },
    "sys:affectsVersion": {
      label: tr("affectsVersion"),
      render: () => <CustomSelect value={affectsVersionId} onChange={onAffectsVersionChange} placeholder="—"
        options={[{ value: "", label: "—" }, ...releases.map((r) => ({ value: r.id, label: r.name }))]} />,
      hasValue: () => !!affectsVersionId,
    },
    "sys:timeSpent": {
      label: "",
      render: () => {
        const orig = parseFloat(estimate) || 0;
        const spent = parseFloat(timeSpent) || 0;
        const rem = timeRemaining !== "" ? parseFloat(timeRemaining) || 0 : Math.max(orig - spent, 0);
        const total = spent + rem;
        const pct = total > 0 ? Math.min((spent / total) * 100, 100) : 0;
        return (
          <div className="space-y-2 [&_input]:!border-slate-200 [&_input]:!bg-white">
            <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
              <div className="h-full w-full bg-blue-500 transition-transform" style={{ transform: `scaleX(${pct / 100})`, transformOrigin: "left" }} />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500">
              <span>{tr("hLogged", { spent })}</span>
              <span>{tr("hRemaining", { rem })}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="space-y-1">
                <Label className={FIELD_LABEL_CLASS}>{tr("loggedHours")}</Label>
                <Input type="number" inputMode="decimal" step="0.5" value={timeSpent} onChange={(e) => {
                  const v = e.target.value;
                  setTimeSpent(v);
                  const newSpent = parseFloat(v) || 0;
                  setTimeRemaining(Math.max(orig - newSpent, 0).toString());
                }} className="h-9 text-[13px] !bg-white !border-slate-200" placeholder="0" />
              </div>
              <div className="space-y-1">
                <Label className={FIELD_LABEL_CLASS}>{tr("remainingHours")}</Label>
                <Input type="number" inputMode="decimal" step="0.5" value={timeRemaining === "" ? rem.toString() : timeRemaining} onChange={(e) => setTimeRemaining(e.target.value)} className="h-9 text-[13px] !bg-white !border-slate-200" placeholder="0" />
              </div>
            </div>
          </div>
        );
      },
      hasValue: () => !!timeSpent || !!timeRemaining,
      defaultWidth: "full",
    },
  };

  if (extraRenderers) Object.assign(fieldRenderers, extraRenderers);

  // Add dynamic custom field renderers from layout
  if (layout) {
    const customValues = (item as unknown as { customFieldValues?: { customField: { id: string; name: string; type: string; options: string | null }; value: string }[] }).customFieldValues ?? [];
    const valueMap = new Map(customValues.map((v) => [v.customField.id, v.value]));
    layout.filter((f) => f.isCustom && f.customFieldId).forEach((f) => {
      const cfId = f.customFieldId!;
      const currentValue = valueMap.get(cfId) ?? "";
      fieldRenderers[f.fieldKey] = {
        label: f.name,
        render: () => <CustomFieldInput workItemId={item.id} customFieldId={cfId} type={f.type} options={f.options} value={currentValue} />,
        hasValue: () => !!currentValue,
        defaultWidth: "full",
      };
    });
  }

  // Determine field order
  let allFields: { fieldKey: string; isFullWidth: boolean }[] = [];
  if (!layout) {
    allFields = DEFAULT_CONTEXT_FIELDS.map((key) => ({ fieldKey: key, isFullWidth: fieldRenderers[key]?.defaultWidth === "full" }));
    if (!allFields.some((f) => f.fieldKey === "sys:description")) allFields.unshift({ fieldKey: "sys:description", isFullWidth: true });
  } else {
    const descriptionFields = layout.filter((f) => f.section === "description").sort((a, b) => a.sortOrder - b.sortOrder);
    const contextFields = layout.filter((f) => f.section === "details").sort((a, b) => a.sortOrder - b.sortOrder);
    const hiddenFields = layout.filter((f) => f.section === "hidden").sort((a, b) => a.sortOrder - b.sortOrder);
    const visibleHidden = hiddenFields.filter((f) => fieldRenderers[f.fieldKey]?.hasValue() ?? false);
    allFields = [...descriptionFields, ...contextFields, ...visibleHidden].map((f) => ({ fieldKey: f.fieldKey, isFullWidth: f.width === "full" }));
  }
  if (excludeKeys) allFields = allFields.filter((f) => !excludeKeys.includes(f.fieldKey));
  if (onlyKeys) allFields = allFields.filter((f) => onlyKeys.includes(f.fieldKey));

  // Product của Story / Task / Bug: luôn hiện (không phụ thuộc layout đã lưu), ngay sau Epic.
  // Field RIÊNG của CRM deal chỉ hiện cho work item loại "Deal" — tránh lộ field deal lên Story / Task / Bug.
  if (item.workItemType?.name !== "Deal") {
    const DEAL_FIELD_KEYS = ["sys:dealValue", "sys:quantity", "sys:product", "sys:currency", "sys:probability", "sys:stage", "sys:customer", "sys:paymentDate", "sys:installDate", ...DEAL_LEAD_FIELD_KEYS];
    allFields = allFields.filter((f) => !DEAL_FIELD_KEYS.includes(f.fieldKey));
  }
  // OGS-174: khách ngoài phạm vi (ngữ cảnh tối thiểu) → ẩn khối Deal, chỉ giữ tên khách.
  if (item.customerOpenable === false) {
    const DEAL_BLOCK_KEYS = ["sys:dealValue", "sys:quantity", "sys:product", "sys:currency", "sys:probability", "sys:stage", "sys:paymentDate", "sys:installDate", ...DEAL_LEAD_FIELD_KEYS];
    allFields = allFields.filter((f) => !DEAL_BLOCK_KEYS.includes(f.fieldKey));
  }
  if (item.workItemType?.name === "Deal") allFields = dealFieldOrder(allFields);
  if (item.workItemType?.name !== "Deal" && item.workItemType?.name !== "Epic" && !onlyKeys && !excludeKeys?.includes("sys:itemProduct")) {
    const anchor = ["sys:epic", "sys:assignee", "sys:status"].map((k) => allFields.findIndex((f) => f.fieldKey === k)).find((i) => i >= 0);
    const at = anchor === undefined ? allFields.length : anchor + 1;
    allFields = [...allFields.slice(0, at), { fieldKey: "sys:itemProduct", isFullWidth: false }, ...allFields.slice(at)];
  }
  // Người phụ trách (US / Task / Bug): luôn hiện ngay dưới Assignee, không phụ thuộc bố cục đã lưu (có renderer = loại dùng ô này).
  if (fieldRenderers[MANAGER_FIELD_KEY] && !onlyKeys && !excludeKeys?.includes(MANAGER_FIELD_KEY) && !allFields.some((f) => f.fieldKey === MANAGER_FIELD_KEY)) {
    // Task (OGS-152): ô Người làm đã lên đầu trang → Người phụ trách đứng đầu mục Chi tiết.
    const anchor = allFields.findIndex((f) => f.fieldKey === "sys:assignee");
    const at = anchor < 0 ? (excludeKeys?.includes("sys:assignee") ? 0 : allFields.length) : anchor + 1;
    allFields = [...allFields.slice(0, at), { fieldKey: MANAGER_FIELD_KEY, isFullWidth: false }, ...allFields.slice(at)];
  }
  if (projectFieldKind && fieldRenderers[PROJECT_FIELD_KEY] && !onlyKeys && !excludeKeys?.includes(PROJECT_FIELD_KEY)) {
    allFields = placeProjectFields(allFields, projectFieldKind, (fieldKey) => ({ fieldKey, isFullWidth: false }));
  }
  // Form gọn (OGS-132): chỉ các ô giữ theo đúng thứ tự spec (+ ô tuỳ chỉnh của space) — Epic / Product / Estimate / Points /
  // Fix Versions / Chỉ tiêu / Người báo cáo ẩn (dữ liệu giữ nguyên).
  if (compact && !onlyKeys) {
    const customKeys = new Set((layout ?? []).filter((f) => f.isCustom).map((f) => f.fieldKey));
    allFields = compactDetailFields(
      allFields,
      (key) => !excludeKeys?.includes(key) && !!fieldRenderers[key] && (key !== "sys:customer" || compact.showCustomer) && (key !== PROJECT_FIELD_KEY || !!projectFieldKind),
      (fieldKey) => ({ fieldKey, isFullWidth: false }),
      (f) => customKeys.has(f.fieldKey),
    );
  }
  // Goal chỉ gắn với Epic ("Epic" = EPIC_TYPE_NAME; không import được vì file đó dùng db) —
  // ẩn cả khi layout mặc định chưa tải xong / layout cũ còn lưu sys:goal cho story/task/bug.
  // OGS-267: Goals chỉ CEO — người khác không thấy ô Goal.
  if (item.workItemType?.name !== "Epic" || item.canViewGoals === false) allFields = allFields.filter((f) => f.fieldKey !== "sys:goal");
  if (forceKeys) allFields = forceKeys.filter((key) => !!fieldRenderers[key]).map((fieldKey) => ({ fieldKey, isFullWidth: false }));

  // OGS-262 / OGS-279: thang cỡ chữ điện thoại (dưới md) — nhãn 13px (FIELD_LABEL_CLASS, mọi màn), giá trị 16px (= cỡ tối thiểu của ô nhập trên iPhone để
  // không tự phóng to), ô / nút cao 40px → mọi hàng trường cao bằng nhau. Máy tính: nhãn 13px, giá trị 13px, ô 32px.
  // [&_input]:text-[16px] thắng cỡ chữ ô tự ghi (vd ô giờ của Hạn chót text-[13px]) vì bộ chọn con cụ thể hơn 1 lớp.
  const mobileValueClass = "max-md:text-[16px] max-md:[&_button]:h-10 max-md:[&_button]:text-[16px] max-md:[&_input]:h-10 max-md:[&_input]:text-[16px]";
  // Jira-style: minimal chrome on inputs — no border/bg until hover/focus
  const ghostClass = "[&_button]:h-8 [&_button]:border-transparent [&_button]:bg-transparent [&_button]:px-2 [&_button:hover]:bg-slate-100 [&_input]:h-8 [&_input]:border-transparent [&_input]:bg-transparent [&_input]:px-2 [&_input:hover]:bg-slate-100 [&_input:focus]:bg-white [&_input:focus]:border-blue-400 [&_textarea]:border-transparent [&_textarea]:bg-transparent [&_textarea:hover]:bg-slate-100 [&_textarea:focus]:bg-white [&_textarea:focus]:border-blue-400";

  // Per-field colored chip classes (full literal strings so Tailwind JIT picks them up)
  const COLOR_CLASS = {
    statusDone:       "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-green-200 [&_button]:bg-green-100 [&_button]:text-green-800 [&_button]:font-semibold [&_button:hover]:bg-green-200/70",
    statusInProgress: "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-blue-200 [&_button]:bg-blue-100 [&_button]:text-blue-800 [&_button]:font-semibold [&_button:hover]:bg-blue-200/70",
    statusTodo:       "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-slate-200 [&_button]:bg-slate-100 [&_button]:text-slate-700 [&_button]:font-semibold [&_button:hover]:bg-slate-200/70",
    epic:             "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-violet-200 [&_button]:bg-violet-100 [&_button]:text-violet-800 [&_button]:font-semibold [&_button:hover]:bg-violet-200/70",
    assignee:         "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-blue-200 [&_button]:bg-blue-50 [&_button]:text-blue-800 [&_button]:font-semibold [&_button:hover]:bg-blue-100",
    release:          "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-amber-200 [&_button]:bg-amber-100 [&_button]:text-amber-800 [&_button]:font-semibold [&_button:hover]:bg-amber-200/70",
    stage:            "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-indigo-200 [&_button]:bg-indigo-100 [&_button]:text-indigo-800 [&_button]:font-semibold [&_button:hover]:bg-indigo-200/70",
    customer:         "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-cyan-200 [&_button]:bg-cyan-50 [&_button]:text-cyan-800 [&_button]:font-semibold [&_button:hover]:bg-cyan-100",
  } as const;
  function colorClassFor(key: string): string | null {
    if (key === "sys:status" && !inDelivery) return INTAKE_STATUS_CLASS(tr)[intakeCtl.intake];
    if (key === "sys:status") {
      if (status === "DONE") return COLOR_CLASS.statusDone;
      if (status === "IN_PROGRESS" || status === "IN_REVIEW") return COLOR_CLASS.statusInProgress;
      return COLOR_CLASS.statusTodo;
    }
    if (key === "sys:epic") return COLOR_CLASS.epic;
    if (key === "sys:assignee") return COLOR_CLASS.assignee;
    if (key === "sys:release") return COLOR_CLASS.release;
    if (key === "sys:stage") return COLOR_CLASS.stage;
    if (key === "sys:customer") return COLOR_CLASS.customer;
    return null;
  }

  return (
    <div className="space-y-1">
      {allFields.map((f) => {
        const fr = fieldRenderers[f.fieldKey];
        if (!fr) return null;
        const isFull = f.isFullWidth;
        if (isFull) {
          return (
            <div key={f.fieldKey} className="rounded-lg px-1 py-2 transition-colors duration-150 hover:bg-slate-50/70">
              {fr.label && <Label className={`mb-1 block ${FIELD_LABEL_CLASS}`}>{fr.label}</Label>}
              <div className={fr.plain ? undefined : `${ghostClass} ${mobileValueClass}`}>{fr.render()}</div>
            </div>
          );
        }
        const cellClass = colorClassFor(f.fieldKey) ?? ghostClass;
        // OGS-262: hàng không vừa 1 dòng sau nhãn trên điện thoại → dưới md xếp nhãn trên, giá trị cả bề ngang ở dưới (như hàng full-width),
        // để không bị gãy giữa chừng thành 2 dòng lệch. Máy tính giữ nhãn trái như cũ.
        const stacked = MOBILE_STACKED_FIELD_KEYS.has(f.fieldKey);
        return (
          <div key={f.fieldKey} data-field-row
            className={`flex items-center gap-3 rounded-lg px-1 py-1.5 transition-colors duration-150 hover:bg-slate-50/70 ${stacked ? "max-md:flex-col max-md:items-stretch max-md:gap-1 max-md:py-2" : "max-md:min-h-12 max-md:py-1"}`}>
            <Label className={`${FIELD_LABEL_WIDTH_CLASS} shrink-0 ${FIELD_LABEL_CLASS} ${stacked ? "max-md:w-auto" : ""}`}>{fr.label}</Label>
            <div className={fr.plain ? "min-w-0 flex-1" : `min-w-0 flex-1 ${cellClass} ${mobileValueClass}`}>{fr.render()}</div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Deal: bỏ field không dùng (Số lượng, Product, Currency, Ngày thanh toán, Sản phẩm, Dòng hàng, Ngày nhận lead, mốc lead,
 * Due Date) — kể cả khi layout đã lưu còn chúng — và gom 3 ngày Start Date → Ngày cọc → Ngày lắp đặt đứng cạnh nhau
 * (tại vị trí ngày đầu tiên trong layout).
 */
function dealFieldOrder<T extends { fieldKey: string; isFullWidth: boolean }>(fields: T[]): { fieldKey: string; isFullWidth: boolean }[] {
  const dates: readonly string[] = DEAL_DATE_FIELDS;
  const hidden = new Set(["sys:quantity", "sys:product", "sys:currency", "sys:paymentDate", "sys:sku", "sys:dealItems", "sys:leadDate", "sys:leadMilestones", ...DEAL_HIDDEN_COMMON_FIELDS]);
  const kept = fields.filter((f) => !hidden.has(f.fieldKey));
  const firstDate = kept.findIndex((f) => dates.includes(f.fieldKey));
  const rest = kept.filter((f) => !dates.includes(f.fieldKey));
  const at = firstDate < 0 ? rest.length : kept.slice(0, firstDate).filter((f) => !dates.includes(f.fieldKey)).length;
  return [...rest.slice(0, at), ...DEAL_DATE_FIELDS.map((fieldKey) => ({ fieldKey, isFullWidth: false })), ...rest.slice(at)];
}

// ========== Linked Items Section ==========
const LINK_TYPE_LABELS = (tr: Translate): Record<string, string> => ({
  RELATES_TO: tr("relatesTo2"),
  BLOCKS: tr("blocks2"),
  BLOCKED_BY: tr("isBlockedBy"),
  DUPLICATES: tr("trungVoi"),
  DUPLICATED_BY: tr("isDuplicatedBy"),
});
/** Loại liên kết chọn được khi thêm link (form "Linked work items"). */
const LINK_TYPE_OPTIONS = (tr: Translate) => ([
  { value: "RELATES_TO", label: tr("relatesTo") },
  { value: "BLOCKS", label: tr("blocks") },
  { value: "BLOCKED_BY", label: tr("blockedBy") },
  { value: "DUPLICATES", label: tr("duplicates") },
  { value: "DUPLICATED_BY", label: tr("duplicatedBy") },
  { value: "CLONES", label: tr("clones") },
  { value: "CLONED_BY", label: tr("clonedBy") },
  { value: "CAUSES", label: tr("causes") },
  { value: "CAUSED_BY", label: tr("causedBy") },
]);

// ========== Activity Tabs (Comments + History merged) ==========

/**
 * OGS-279: dòng lịch sử theo ngôn ngữ tài khoản — tên trường (lib/work-item-history-model.ts → components.spaces.workItemHistory), giá trị
 * trạng thái / độ ưu tiên / người / nhóm việc đổi sang chữ dễ đọc; intake (mã enum) → "Cần quyết định" / "Tiếp theo"… Không tra được →
 * giữ nguyên giá trị đã lưu (không sửa dữ liệu cũ).
 */
function ActivityTabs({ item, members, epics }: { item: Story; members: Props["members"]; epics: Props["epics"] }) {
  const locale = useAppLocale();
  const tr = useTranslations("components.spaces.workItemDetailPanel");
  const th = useTranslations("components.spaces.workItemHistory");
  const tIntake = useTranslations("common.intake");
  const tlWorkStatus = useTranslations(workStatusNamespace(item.compactContext?.spaceType));
  const [tab, setTab] = useState<"comments" | "history" | "all">("comments");
  const activities = (item as unknown as { activities?: Array<{ id: string; field: string; oldValue: string | null; newValue: string | null; createdAt: Date; user: { id: string; name: string; avatarUrl?: string | null } }> }).activities ?? [];
  const people = new Map<string, string>(members.map((m) => [m.id, m.name]));
  for (const p of [item.assignee, item.reporter, item.manager]) if (p) people.set(p.id, p.name);
  const epicTitles = new Map<string, string>(epics.map((e) => [e.id, e.title]));
  if (item.parent) epicTitles.set(item.parent.id, item.parent.title);
  const priorityLabels = PRIORITY_LABEL(tr);
  const lookup = {
    status: (v: string) => (tlWorkStatus.has(v) ? tlWorkStatus(v) : null),
    priority: (v: string) => priorityLabels[v] ?? null,
    person: (id: string) => people.get(id) ?? null,
    epic: (id: string) => epicTitles.get(id) ?? null,
  };
  const fieldLabel = (field: string) => {
    const key = historyFieldKey(field);
    return key ? th(key) : field;
  };
  const valueText = (field: string, value: string) =>
    field === "intake" && isWorkItemIntake(value) ? tIntake(`label.${value}`) : historyDisplayValue(field, value, lookup);
  return (
    <div>
      <div className="flex items-center gap-1 border-b border-slate-200 mb-3">
        {(["comments", "history", "all"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)}
            className={`border-b-2 px-3 py-2 text-[13px] font-semibold transition-colors ${tab === t ? "border-blue-500 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-700"}`}>
            {t === "comments" ? tr("comments") : t === "history" ? tr("history", { length: activities.length }) : tr("all")}
          </button>
        ))}
      </div>
      {(tab === "comments" || tab === "all") && <CommentsSection workItemId={item.id} />}
      {(tab === "history" || tab === "all") && (
        <div className="space-y-2 mt-3">
          {activities.length === 0 && <p className="py-6 text-center text-[13px] text-slate-400">{tr("noActivityYet")}</p>}
          {activities.map((a) => (
            <div key={a.id} className="flex items-start gap-2 py-1.5 text-[13px]">
              <UserCardTrigger userId={a.user.id} name={a.user.name} className="shrink-0">
                <UserAvatar name={a.user.name} avatarUrl={a.user.avatarUrl} className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[9px] font-bold text-slate-600" />
              </UserCardTrigger>
              <div className="flex-1 min-w-0 break-words">
                <UserCardTrigger userId={a.user.id} name={a.user.name}><span className="font-medium text-slate-700 hover:underline">{a.user.name}</span></UserCardTrigger>
                <span className="text-slate-500"> {tr("changed")} </span>
                <span className="font-medium text-slate-700">{fieldLabel(a.field)}</span>
                {a.oldValue && <span className="text-slate-500"> {tr("from")} <span className="rounded bg-slate-100 px-1 text-[12px] text-slate-700">{valueText(a.field, a.oldValue)}</span></span>}
                {a.newValue && <span className="text-slate-500"> {tr("to")} <span className="rounded bg-blue-50 px-1 text-[12px] text-blue-700">{valueText(a.field, a.newValue)}</span></span>}
                <div className="mt-0.5 text-[12px] text-slate-500">{formatDate(a.createdAt, locale)}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LinkedItemsSection({ item, spaceId, router }: {
  item: Props["item"];
  spaceId: string;
  router: ReturnType<typeof useRouter>;
  onOpenItem?: (id: string) => void;
}) {
  const tr = useTranslations("components.spaces.workItemDetailPanel");
  const [adding, setAdding] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Awaited<ReturnType<typeof searchLinkableItems>> | null>(null);
  const [linkType, setLinkType] = useState("RELATES_TO");
  const [searching, setSearching] = useState(false);

  const outgoing = item.linksFrom ?? [];
  const incoming = item.linksTo ?? [];
  const allLinks = [...outgoing.map((l) => ({ ...l, direction: "out" as const })), ...incoming.map((l) => ({ ...l, direction: "in" as const }))];
  const hasLinks = allLinks.length > 0 || !!item.linkedBug;

  async function handleSearch(q: string) {
    setSearchQuery(q);
    if (q.length < 2) { setSearchResults(null); return; }
    setSearching(true);
    try {
      const results = await searchLinkableItems(q, item.id);
      setSearchResults(results);
    } catch { setSearchResults(null); }
    finally { setSearching(false); }
  }

  async function handleLink(targetType: "story" | "bug" | "testcase", targetId: string) {
    try {
      await createWorkItemLink({
        sourceId: item.id,
        linkType,
        ...(targetType === "story" ? { targetWorkItemId: targetId } : {}),
        ...(targetType === "bug" ? { targetBugId: targetId } : {}),
        ...(targetType === "testcase" ? { targetTestCaseId: targetId } : {}),
      });
      toast.success(tr("linked")); setAdding(false); setSearchQuery(""); setSearchResults(null); router.refresh();
    } catch (err) { toastActionError(err); }
  }

  async function handleUnlink(linkId: string) {
    try { await deleteWorkItemLink(linkId); toast.success(tr("unlinked")); router.refresh(); }
    catch { /* ignore */ }
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <Label className="text-[11px] font-medium text-slate-500">{tr("linkedWorkItems")}</Label>
        <button onClick={() => setAdding(!adding)}
          className="flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors" title={tr("addLinkedItem")}>
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
        </button>
      </div>

      {/* Add link form */}
      {adding && (
        <div className="mb-3 rounded-lg border border-blue-200 bg-blue-50/30 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <div className="w-[140px] shrink-0">
              <CustomSelect size="sm" value={linkType} onChange={setLinkType} options={LINK_TYPE_OPTIONS(tr)} aria-label={tr("linkType")} />
            </div>
            <input placeholder={tr("searchItemsAcrossAllSpaces")} value={searchQuery} onChange={(e) => handleSearch(e.target.value)}
              className="flex-1 h-8 rounded border border-slate-200 bg-white px-2 text-[12px] placeholder:text-slate-400 focus:border-blue-400 focus:outline-none" autoFocus />
            <button onClick={() => { setAdding(false); setSearchQuery(""); setSearchResults(null); }}
              className="text-[11px] text-slate-400 hover:text-slate-600">{tr("cancel")}</button>
          </div>
          {/* Search results */}
          {searchResults && (
            <div className="max-h-[200px] overflow-auto rounded-lg border border-slate-200 bg-white">
              {searchResults?.workItems.length === 0 && searchResults.bugs.length === 0 && (
                <p className="py-4 text-center text-[12px] text-slate-400">{tr("noItemsFound")}</p>
              )}
              {searchResults?.workItems.map((s) => (
                <button key={s.id} onClick={() => handleLink("story", s.id)}
                  className="flex w-full items-center gap-2 border-b border-slate-50 px-3 py-2 text-left hover:bg-blue-50 transition-colors">
                  <WorkItemTypeIcon type={s.workItemType ? { id: "", ...s.workItemType, icon: "" } : null} size={14} />
                  {s.taskCode && <span className="text-[11px] text-slate-500 shrink-0">{s.taskCode}</span>}
                  <span className="flex-1 text-[12px] text-slate-700 truncate">{s.title}</span>
                  <span className="text-[11px] text-slate-500 shrink-0">{s.space?.name}</span>
                </button>
              ))}
              {searchResults.bugs.map((b) => (
                <button key={b.id} onClick={() => handleLink("bug", b.id)}
                  className="flex w-full items-center gap-2 border-b border-slate-50 px-3 py-2 text-left hover:bg-red-50 transition-colors">
                  <WorkItemTypeIcon type={{ id: "", name: "Bug", icon: "", color: "#ef4444" }} size={14} />
                  <span className="flex-1 text-[12px] text-slate-700 truncate">{b.title}</span>
                  <span className="text-[10px] text-red-500 shrink-0">{b.severity}</span>
                  <span className="text-[11px] text-slate-500 shrink-0">{b.space?.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Existing links */}
      <div className="space-y-1.5">
        {/* Outgoing links from DB */}
        {outgoing.map((link) => {
          const target = link.targetWorkItem ?? link.targetBug ?? link.targetTestCase;
          if (!target) return null;
          const isStory = !!link.targetWorkItem;
          const isBug = !!link.targetBug;
          const spaceName = (link.targetWorkItem?.space ?? link.targetBug?.space ?? link.targetTestCase?.space)?.name;
          return (
            <div key={link.id} className="group flex items-center gap-2 rounded-lg border border-slate-100 px-3 py-2 hover:bg-slate-50 transition-colors">
              <span className="text-[11px] text-slate-500 shrink-0">{LINK_TYPE_LABELS(tr)[link.linkType] ?? link.linkType}</span>
              {isStory && <WorkItemTypeIcon type={link.targetWorkItem?.workItemType ? { id: "", ...link.targetWorkItem.workItemType, icon: "" } : null} size={14} />}
              {isBug && <WorkItemTypeIcon type={{ id: "", name: "Bug", icon: "", color: "#ef4444" }} size={14} />}
              {!isStory && !isBug && <svg width="14" height="14" viewBox="0 0 16 16" className="shrink-0"><rect x="1" y="1" width="14" height="14" rx="2" fill="#8b5cf6" /><path d="M4.5 8l2.5 2.5 4.5-5" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" /></svg>}
              {isStory && link.targetWorkItem?.space ? (
                <a href={`/spaces/${link.targetWorkItem.space.id}/work-items/${link.targetWorkItem.id}`} target="_blank" rel="noopener noreferrer" title={tr("moTabMoi")}
                  className="flex-1 text-[12px] text-blue-600 truncate text-left hover:underline">{target.title}</a>
              ) : (
                <span className="flex-1 text-[12px] text-slate-600 truncate text-left">{target.title}</span>
              )}
              {spaceName && <span className="text-[11px] text-slate-500 shrink-0">{spaceName}</span>}
              <button onClick={() => handleUnlink(link.id)}
                className="opacity-0 group-hover:opacity-100 flex h-4 w-4 items-center justify-center rounded text-slate-400 hover:text-red-500 transition-all" title={tr("removeLink")}>
                <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg>
              </button>
            </div>
          );
        })}

        {/* Incoming links */}
        {incoming.map((link) => (
          <div key={link.id} className="group flex items-center gap-2 rounded-lg border border-slate-100 px-3 py-2 hover:bg-slate-50 transition-colors">
            <span className="text-[11px] text-slate-500 shrink-0">{link.linkType === "BLOCKS" ? tr("blockedBy2") : link.linkType === "BLOCKED_BY" ? tr("blocks2") : LINK_TYPE_LABELS(tr)[link.linkType]}</span>
            <WorkItemTypeIcon type={link.source.workItemType ? { id: "", ...link.source.workItemType, icon: "" } : null} size={14} />
            <a href={link.source.space ? `/spaces/${link.source.space.id}/work-items/${link.source.id}` : "#"} target="_blank" rel="noopener noreferrer" title={tr("moTabMoi")}
              className="flex-1 text-[12px] text-blue-600 truncate text-left hover:underline">{link.source.title}</a>
            {link.source.space && <span className="text-[11px] text-slate-500 shrink-0">{link.source.space.name}</span>}
            <button onClick={() => handleUnlink(link.id)}
              className="opacity-0 group-hover:opacity-100 flex h-4 w-4 items-center justify-center rounded text-slate-400 hover:text-red-500 transition-all" title={tr("removeLink")}>
              <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg>
            </button>
          </div>
        ))}

        {/* Test case hiển thị ở mục "Test Cases" riêng (không lặp ở đây). */}

        {/* Legacy linked bug */}
        {item.linkedBug && (
          <Link href={`/bugs/${item.linkedBug.id}`} className="flex items-center gap-2 rounded-lg border border-red-100 bg-red-50/50 px-3 py-2 hover:bg-red-50 transition-colors">
            <span className="text-[10px] text-red-400 shrink-0">{tr("linkedBug")}</span>
            <WorkItemTypeIcon type={{ id: "", name: "Bug", icon: "", color: "#ef4444" }} size={14} />
            <span className="flex-1 text-[12px] text-red-600">{item.linkedBug.severity} · {item.linkedBug.environment}</span>
            <span className="inline-flex rounded-full border border-red-200 bg-red-100 px-1.5 py-0.5 text-[9px] font-semibold text-red-700">{item.linkedBug.status.replace(/_/g, " ")}</span>
          </Link>
        )}

        {!hasLinks && !adding && (
          <button onClick={() => setAdding(true)}
            className="flex w-full flex-col items-center gap-1.5 rounded-lg py-6 text-[13px] text-slate-400 transition-colors duration-150 hover:bg-slate-50/70 hover:text-blue-600">
            <svg width="20" height="20" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="opacity-40"><path d="M8 3v10M3 8h10" /></svg>
            {tr("addLinkedWorkItem")}
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Custom Fields Section ──────────────────────────────────
function CustomFieldInput({ workItemId, customFieldId, type, options, value }: {
  workItemId: string;
  customFieldId: string;
  type: string;
  options?: string[];
  value: string;
}) {
  const tr = useTranslations("components.spaces.workItemDetailPanel");
  const router = useRouter();
  const [local, setLocal] = useState(value);
  const [pending, startTransition] = React.useTransition();
  // Only sync from prop when not in an optimistic pending state — avoids revert flicker
  useEffect(() => { if (!pending) setLocal(value); }, [value, pending]);

  function save(next: string) {
    if (next === local) return;
    setLocal(next); // optimistic
    startTransition(async () => {
      try {
        await setCustomFieldValue(workItemId, customFieldId, next);
        router.refresh();
      } catch {
        toast.error(tr("failed"));
        setLocal(value); // revert
      }
    });
  }

  if (type === "SELECT") {
    return (
      <CustomSelect value={local} onChange={save}
        options={[{ value: "", label: "—" }, ...(options ?? []).map((o) => ({ value: o, label: o }))]} />
    );
  }
  if (type === "MULTI_SELECT") {
    const selected = local ? local.split(",") : [];
    return (
      <div className="flex flex-wrap gap-1">
        {(options ?? []).map((opt) => {
          const on = selected.includes(opt);
          return (
            <button key={opt} onClick={() => {
              const next = on ? selected.filter((s) => s !== opt) : [...selected, opt];
              save(next.join(","));
            }}
              className={`rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${on ? "bg-blue-100 border-blue-300 text-blue-700" : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
              {opt}
            </button>
          );
        })}
      </div>
    );
  }
  if (type === "CHECKBOX") {
    return (
      <input type="checkbox" checked={local === "true"}
        onChange={(e) => save(String(e.target.checked))}
        className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500" />
    );
  }
  return (
    <Input
      type={type === "NUMBER" ? "number" : type === "DATE" ? "date" : type === "URL" ? "url" : "text"}
      value={local}
      onChange={(e) => setLocal(e.target.value)}
      onBlur={() => save(local)}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      placeholder="—"
      className="h-8 text-[13px]"
    />
  );
}
