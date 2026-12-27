"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useTransition, useOptimistic } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, ChevronRight, Columns3, Layers, ExternalLink, Link as LinkIcon, ListFilter, Pencil, Search, Trash2, X } from "lucide-react";
import {
  deleteFeedback,
  deleteFeedbacks,
  getFeedbackActivity,
  setFeedbackTargets,
  updateFeedback,
  type FeedbackApproveOptions,
  type FeedbackComment,
  type FeedbackInsight,
  type FeedbackItem,
  type FeedbackPatch,
  type FeedbackStatus,
} from "@/actions/feedback";
import { FeedbackFormPanel } from "@/components/feedback-widget";
import { RichTextEditor } from "@/components/rich-text-editor";
import { feedbackDescriptionHtml } from "@/lib/feedback-description";
import { FEEDBACK_UPLOAD_TARGET, hasRichContent } from "@/lib/rich-media";
import { FEEDBACK_REJECT_REASON_MAX } from "@/lib/feedback-box-model";
import type { FeedbackPermissions } from "@/lib/feedback-space";
import { AssigneePicker } from "./assignee-picker";
import { CommentsTab, InsightsTab } from "./feedback-activity";
import { AssigneeAvatars, PersonAvatar } from "./assignee-avatars";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { ColumnHeader } from "./column-header";
import { ColumnIcon } from "./column-icon";
import { FieldSettings, dotColor } from "./field-settings";
import { FilterPanel, type FilterSection } from "./filter-panel";
import { Popover } from "./popover";
import { SelectPicker, type PickerOption } from "./select-picker";
import { CustomSelect } from "@/components/custom-select";
import { TargetsMultiSelect } from "@/components/projects/targets-multi-select";
import { FEEDBACK_PROJECT_HAS_NO_TARGETS, FEEDBACK_TARGETS_LABEL, type FeedbackTargetRef } from "@/lib/feedback-targets";
import { withCurrentPerson } from "@/lib/system-users";
import { feedbacksInProject } from "@/lib/feedback-project";
import { actionErrorMessage, isActionError } from "@/lib/action-error";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/switch";
import {
  feedbackBulkDeleteTone,
  selectAllState,
  selectableVisibleIds,
  toggleSelectAll,
  toggleSelected,
  type FeedbackBulkDeleteResult,
} from "@/lib/feedback-bulk-delete-model";
import {
  EMPTY_FILTERS,
  KIND,
  STATUS,
  STATUS_VALUES,
  activeFilterCount,
  applyFilters,
  applySort,
  boardColumns,
  columnDef,
  dotValue,
  groupOptions,
  groupRows,
  isColumnFiltered,
  score,
  type ColumnDef,
  type ColumnKey,
  type Filters,
  type GroupKey,
  type ScoreField,
  type Sort,
} from "./feedback-view";
import { Portal } from "./portal";
import { PoScoreBlock, PoScoredMark } from "./feedback-po-score";
import { useTranslations } from "next-intl";

// isAgent: bot AI — chỉ có khi CEO / Admin xem bảng của space OGS (OGS-297), xếp cuối dưới tiêu đề "Agent".
type Users = { id: string; name: string | null; locked: boolean; avatarUrl?: string | null; isAgent?: boolean }[];
type Space = { id: string; key: string; name: string };

const HIDDEN_KEY = "feedback.hiddenColumns";
const GROUP_KEY = "feedback.groupBy";
const DRAWER_W = "md:w-[min(50vw,960px)]";

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeStorage(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode — bỏ qua */
  }
}

function ScoreDots({ value, onChange }: { value: number; onChange?: (v: number) => void }) {
  const tr = useTranslations("components.feedback.feedbackBoard");
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <div className="flex items-center" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={!onChange}
          aria-label={tr("diem", { n })}
          onMouseEnter={() => onChange && setHover(n)}
          onClick={() => onChange?.(n)}
          // Vùng bấm 20px quanh chấm 12px — chấm nhỏ khó click trúng.
          className="flex h-6 w-5 items-center justify-center enabled:cursor-pointer disabled:cursor-default"
        >
          <span className={`h-3 w-3 rounded-full transition-colors ${n <= shown ? dotColor(shown) : "bg-slate-200"}`} />
        </button>
      ))}
    </div>
  );
}

function scoreCls(s: number) {
  if (s >= 10) return "bg-emerald-50 text-emerald-700";
  if (s >= 5) return "bg-blue-50 text-blue-700";
  if (s > 0) return "bg-amber-50 text-amber-700";
  return "text-slate-300";
}

function ScorePill({ f }: { f: FeedbackItem }) {
  const s = score(f);
  return (
    <span className="inline-flex items-center gap-1">
      <span className={`inline-block min-w-[44px] rounded-md px-2 py-1 text-center text-[14px] font-semibold ${scoreCls(s)}`}>{s > 0 ? s : "—"}</span>
      <PoScoredMark f={f} />
    </span>
  );
}

function workItemKey(f: FeedbackItem, fallback: string) {
  const wi = f.workItems[0];
  if (!wi) return null;
  return wi.space && wi.taskNumber ? `${wi.space.key}-${wi.taskNumber}` : fallback;
}

function KindBadge({ type }: { type: string }) {
  const tFeedbackView = useTranslations("components.feedback.feedbackView");
  const kind = KIND(tFeedbackView)[type] ?? { label: type, cls: "border-slate-200 bg-slate-50 text-slate-600" };
  return <span className={`inline-block shrink-0 rounded-md border px-2 py-0.5 text-[12px] font-medium ${kind.cls}`}>{kind.label}</span>;
}

function Person({ id, name, avatarUrl }: { id: string; name: string | null; avatarUrl?: string | null }) {
  return (
    <div className="flex items-center gap-2 whitespace-nowrap text-[13px] text-slate-700">
      <UserCardTrigger userId={id} name={name} className="gap-2">
        <PersonAvatar id={id} name={name} avatarUrl={avatarUrl} size={24} />
        <span className="hover:underline">{name}</span>
      </UserCardTrigger>
    </div>
  );
}

const STATUS_MENU_MIN_WIDTH = 160;
/** Approved / Rejected là QUYẾT ĐỊNH ("issue.decide"); các trạng thái khác là sửa ("issue.edit") — như server. */
const DECISION_STATUSES: ReadonlySet<FeedbackStatus> = new Set<FeedbackStatus>(["APPROVED", "REJECTED"]);

/** Feedback "của mình": mình tạo hoặc là người làm (như feedbackOwners của server). */
function isOwnFeedback(f: FeedbackItem, userId: string): boolean {
  return f.createdBy.id === userId || f.assignee?.id === userId;
}

/** Sửa được feedback này: "issue.edit" (mọi feedback), hoặc "issue.edit_own" với feedback của mình. */
function canEditFeedback(f: FeedbackItem, perms: FeedbackPermissions, userId: string): boolean {
  return perms.canEdit || (perms.canEditOwn && isOwnFeedback(f, userId));
}

/** Xoá được feedback này: "issue.delete" (mọi feedback), hoặc "issue.delete_own" với feedback của mình. */
function canDeleteFeedback(f: FeedbackItem, perms: FeedbackPermissions, userId: string): boolean {
  return perms.canDelete || (perms.canDeleteOwn && isOwnFeedback(f, userId));
}

/** Trạng thái người xem chuyển được từ `current` (luôn gồm chính nó). `editable` = sửa được CHÍNH feedback này. */
function allowedStatuses(current: FeedbackStatus, perms: FeedbackPermissions, editable: boolean): FeedbackStatus[] {
  return STATUS_VALUES.filter((value) => {
    if (value === current) return true;
    if (DECISION_STATUSES.has(value) || DECISION_STATUSES.has(current)) return perms.canDecide;
    return editable;
  });
}

function StatusSelect({ f, perms, editable, onChange }: { f: FeedbackItem; perms: FeedbackPermissions; editable: boolean; onChange: (s: FeedbackStatus) => void }) {
  const tFeedbackView = useTranslations("components.feedback.feedbackView");
  const tr = useTranslations("components.feedback.feedbackBoard");
  const status = STATUS(tFeedbackView).find((o) => o.value === f.status) ?? STATUS(tFeedbackView)[0];
  const allowed = allowedStatuses(f.status, perms, editable);
  const options = STATUS(tFeedbackView).filter((o) => allowed.includes(o.value)).map((o) => ({ value: o.value, label: o.label }));
  const disabled = options.length <= 1;
  // Trigger = pill màu trạng thái; menu = CustomSelect chung (portal → không bị bảng / ngăn chi tiết cắt).
  return (
    <CustomSelect
      value={f.status}
      disabled={disabled}
      onChange={(next) => { if (next !== f.status) onChange(next as FeedbackStatus); }}
      options={options}
      aria-label={tr("status", { label: status.label })}
      menuMinWidth={STATUS_MENU_MIN_WIDTH}
      triggerClassName={`inline-flex min-w-[120px] items-center justify-between gap-1.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-100 ${status.cls}`}
      triggerContent={
        <>
          <span className="truncate">{status.label}</span>
          {!disabled && <ChevronDown size={14} aria-hidden className="shrink-0 opacity-70" />}
        </>
      }
    />
  );
}


/** Ô tick của bảng (cột chọn nhiều để xoá — OGS-269). `mixed` = chọn một phần (ô "Chọn tất cả"). */
function RowCheckbox({ checked, mixed = false, disabled = false, label, title, onChange }: { checked: boolean; mixed?: boolean; disabled?: boolean; label: string; title?: string; onChange: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed;
  }, [mixed]);
  // title đặt ở khung ngoài: ô bị khoá (disabled) không nhận rê chuột ở một số trình duyệt.
  return (
    <span title={title} className="flex h-6 w-6 items-center justify-center">
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        aria-label={label}
        className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-blue-600 disabled:cursor-not-allowed disabled:opacity-40"
      />
    </span>
  );
}

function Count({ n, onClick, label }: { n: number; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      className={`min-w-[32px] rounded-md px-2 py-1 text-[13px] hover:bg-blue-50 hover:text-blue-700 ${n > 0 ? "font-medium text-slate-700" : "text-slate-300"}`}
    >
      {n}
    </button>
  );
}

interface Props {
  feedbacks: FeedbackItem[];
  /** Space chứa bảng feedback (QMSDEV, Execution…) — Approved tạo item trong Backlog của space này. */
  space: Space;
  users: Users;
  products: { id: string; name: string }[];
  /** Form "Thêm vào Discovery" hỏi Product cho User Story (space không phải space phát triển). */
  askProduct: boolean;
  fieldSettings: Record<string, string>;
  /** Quyền của người xem trên bảng (vai trò của space) — ẩn / khoá nút tương ứng; server vẫn kiểm lại. */
  permissions: FeedbackPermissions;
  initialSelectedId: string | null;
  epics: { id: string; title: string; key: string | null }[];
  sprints: { id: string; name: string; status: string }[];
  themes: string[];
  /** Dự án của space — lựa chọn cho cột "Dự án" (EXC-1563). */
  projects: { id: string; name: string }[];
  /**
   * Có = bảng nhúng ở tab Discovery của trang dự án (EXC-1563): chỉ hiện feedback gắn dự án này, Add tự gắn dự án này, đổi dự án
   * của 1 feedback → mục rời bảng ngay. Không có = bảng Feedback của space.
   */
  project?: { id: string; name: string } | null;
  /** Chỉ tiêu của dự án (tab Discovery của dự án — EXC-2088), theo thứ tự của dự án; bảng chung của space: []. */
  projectTargets?: FeedbackTargetRef[];
  /**
   * Agent Dev của space (OGS-297): chỉ có khi CEO / Admin xem bảng của space OGS và Agent Dev là thành viên space → chọn "Đã duyệt" mở hộp
   * có công tắc "Giao Agent Dev" (mặc định bật). null / không có → duyệt thẳng như cũ.
   */
  agentDev?: { id: string; name: string | null } | null;
  me: { id: string; isAdmin: boolean };
}

export function FeedbackBoard({ feedbacks: initial, space, users, products, askProduct, fieldSettings, permissions, initialSelectedId, epics, sprints, themes, projects, project = null, projectTargets = [], agentDev = null, me }: Props) {
  const tlLibText = useTranslations("common.libText");
  const tFeedbackView = useTranslations("components.feedback.feedbackView");
  const tr = useTranslations("components.feedback.feedbackBoard");
  // Cột + Group by "Chỉ tiêu" chỉ ở tab Discovery của dự án (EXC-2088).
  const inProject = project !== null;
  const columns = useMemo(() => boardColumns(tFeedbackView, inProject), [inProject, tFeedbackView]);
  const groupChoices = useMemo(() => groupOptions(tFeedbackView, inProject), [inProject, tFeedbackView]);
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [sort, setSort] = useState<Sort>({ key: "score", dir: "desc" });
  const [groupBy, setGroupByState] = useState<GroupKey>("none");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [groupOpen, setGroupOpen] = useState(false);
  const groupBtnRef = useRef<HTMLButtonElement>(null);
  const closeGroup = useCallback(() => setGroupOpen(false), []);
  const [themeList, setThemeList] = useState(themes);
  useEffect(() => setThemeList(themes), [themes]);
  const [hidden, setHidden] = useState<ColumnKey[]>([]);
  const [descriptions, setDescriptions] = useState(fieldSettings);
  const [settingsCol, setSettingsCol] = useState<ColumnDef | null>(null);

  const [filterOpen, setFilterOpen] = useState(false);
  const [filterFocus, setFilterFocus] = useState<FilterSection | null>(null);
  const [sortOpen, setSortOpen] = useState(false);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const filterBtnRef = useRef<HTMLButtonElement>(null);
  const sortBtnRef = useRef<HTMLButtonElement>(null);
  const fieldsBtnRef = useRef<HTMLButtonElement>(null);
  const closeFilter = useCallback(() => setFilterOpen(false), []);
  const closeSort = useCallback(() => setSortOpen(false), []);
  const closeFields = useCallback(() => setFieldsOpen(false), []);
  const closeSettings = useCallback(() => setSettingsCol(null), []);

  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);
  // Modal thêm riêng của bảng này — ghi vào space đang mở (không dùng modal của nút chat góc màn hình).
  const [addOpen, setAddOpen] = useState(false);
  const [tab, setTab] = useState<"overview" | "comments" | "insights">("overview");
  // Mô tả sửa bằng trình soạn thảo (OGS-8): mô tả cũ chữ thuần → HTML giữ xuống dòng; ảnh đang tải → khoá Save.
  const [edit, setEdit] = useState<{ title: string; description: string; type: FeedbackItem["feedbackType"] } | null>(null);
  const [editUploading, setEditUploading] = useState(false);
  const [isDeleting, startDeleting] = useTransition();
  // Chọn nhiều để xoá (OGS-269): id đã tick; đổi bộ lọc / tìm kiếm → bỏ hết lựa chọn.
  const [checked, setChecked] = useState<string[]>([]);
  const [checkedFilters, setCheckedFilters] = useState<Filters>(EMPTY_FILTERS);
  // Hộp xác nhận đang mở: chụp danh sách id lúc bấm Xoá (số trong câu hỏi không đổi khi đang xoá).
  const [bulkConfirm, setBulkConfirm] = useState<string[] | null>(null);
  const [isBulkDeleting, startBulkDeleting] = useTransition();
  const [activity, setActivity] = useState<{ id: string; comments: FeedbackComment[]; insights: FeedbackInsight[] } | null>(null);

  const loadActivity = useCallback(async (id: string) => {
    try {
      const res = await getFeedbackActivity(id);
      setActivity({ id, ...res });
    } catch {
      setActivity({ id, comments: [], insights: [] });
    }
  }, []);

  // Nạp comment / insight khi mở feedback khác.
  useEffect(() => {
    if (selectedId) loadActivity(selectedId);
  }, [selectedId, loadActivity]);
  const [optimisticItems, setItems] = useOptimistic(initial);
  // Tab dự án: mục vừa đổi sang dự án khác / bỏ trống dự án rời bảng ngay (server cũng chỉ trả feedback của dự án).
  const items = useMemo(() => feedbacksInProject(optimisticItems, project?.id ?? null), [optimisticItems, project?.id]);
  const [, startTransition] = useTransition();
  // Lưu chỉ tiêu nối đuôi nhau: mỗi lần gửi cả bộ mới nhất, lần gửi trước về sau không ghi đè lần sau.
  const targetSaveChain = useRef<Promise<unknown>>(Promise.resolve());

  // Tuỳ chọn riêng từng người (cột ẩn, space hay dùng) — đọc sau mount để không lệch hydrate.
  useEffect(() => {
    setHidden(readStorage<ColumnKey[]>(HIDDEN_KEY, []));
    const g = readStorage<GroupKey>(GROUP_KEY, "none");
    // "Chỉ tiêu" lưu từ tab dự án → bảng chung của space bỏ qua (không có lựa chọn đó).
    if (groupChoices.some((o) => o.key === g)) setGroupByState(g);
  }, [groupChoices]);

  // Đồng bộ ?selected= để copy / gửi link mở đúng feedback. Chạy lại cả khi dữ liệu server đổi,
  // vì refresh sau server action đưa URL về /feedback.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (selectedId) url.searchParams.set("selected", selectedId);
    else url.searchParams.delete("selected");
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [selectedId, initial]);

  const rows = useMemo(() => applySort(tFeedbackView, applyFilters(items, filters), sort), [tFeedbackView, items, filters, sort]);
  const topScore = useMemo(() => (rows.length > 1 ? Math.max(...rows.map(score)) : 0), [rows]);
  const selected = selectedId ? items.find((f) => f.id === selectedId) ?? null : null;
  const selectedEditable = selected !== null && canEditFeedback(selected, permissions, me.id);
  const visibleColumns = columns.filter((c) => !hidden.includes(c.key));
  const filterCount = activeFilterCount(filters);
  const hasAnyFilter = filterCount > 0 || filters.q.trim() !== "";
  const sortLabel = columns.find((c) => c.key === sort.key)?.label ?? "";

  const productOptions: PickerOption[] = products.map((p) => ({ value: p.id, label: p.name }));
  const projectOptions: PickerOption[] = projects.map((p) => ({ value: p.id, label: p.name }));
  const targetOptions = useMemo(() => projectTargets.map((t) => ({ value: t.id, label: t.name })), [projectTargets]);
  const epicOptions: PickerOption[] = epics.map((e) => ({ value: e.id, label: e.title, prefix: e.key ?? undefined }));
  const themeOptions: PickerOption[] = useMemo(() => {
    const names = [...themeList];
    items.forEach((i) => i.category && !names.includes(i.category) && names.push(i.category));
    return names.map((t) => ({ value: t, label: t }));
  }, [items, themeList]);
  const sprintOptions: PickerOption[] = sprints.map((sp) => ({
    value: sp.id,
    label: sp.name,
    prefix: sp.status === "ACTIVE" ? "Active" : "Planned",
  }));
  const groups = useMemo(() => groupRows(tFeedbackView, rows, groupBy, themeList, projectTargets), [tFeedbackView, rows, groupBy, themeList, projectTargets]);

  // Cột ô tick chỉ hiện khi người xem có quyền xoá (của người khác hoặc của mình) — như nút Xoá lẻ.
  const bulkEnabled = permissions.canDelete || permissions.canDeleteOwn;
  if (checkedFilters !== filters) {
    setCheckedFilters(filters);
    if (checked.length > 0) setChecked([]);
  }
  const deletableIds = useMemo(
    () => new Set(items.filter((f) => canDeleteFeedback(f, permissions, me.id)).map((f) => f.id)),
    [items, permissions, me.id],
  );
  // Mục đã tick nhưng vừa bị xoá / mất quyền → không tính.
  const selection = useMemo(() => checked.filter((id) => deletableIds.has(id)), [checked, deletableIds]);
  const visibleSelectable = useMemo(() => selectableVisibleIds(groups, collapsed, (f) => deletableIds.has(f.id)), [groups, collapsed, deletableIds]);
  const allState = selectAllState(selection, visibleSelectable);
  const colCount = visibleColumns.length + (bulkEnabled ? 1 : 0);

  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || filterOpen || sortOpen || fieldsOpen || settingsCol) return;
      // Esc đã được menu CustomSelect (vd Status) dùng → chỉ đóng menu đó.
      if (e.defaultPrevented) return;
      // Đang gõ (sửa feedback / comment / insight) → Esc không đóng ngăn, tránh mất nội dung.
      const el = document.activeElement;
      if (edit || el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) return;
      setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, filterOpen, sortOpen, fieldsOpen, settingsCol, edit]);

  function setGroupBy(g: GroupKey) {
    setGroupByState(g);
    setCollapsed([]);
    writeStorage(GROUP_KEY, g);
  }

  function setHiddenColumns(next: ColumnKey[]) {
    setHidden(next);
    writeStorage(HIDDEN_KEY, next);
  }

  function openFilter(section: FilterSection | null) {
    setFilterFocus(section);
    setFilterOpen(true);
  }

  function openFeedback(id: string | null, openTab: "overview" | "comments" | "insights" = "overview") {
    setTab(openTab);
    setEdit(null);
    if (id !== selectedId) setActivity(null); // cùng feedback thì giữ dữ liệu đã tải
    setSettingsCol(null);
    setSelectedId(id);
  }

  /** Đang hỏi trước khi duyệt (góp ý chưa có việc, có Agent Dev): id góp ý + công tắc "Giao Agent Dev". */
  const [approving, setApproving] = useState<{ id: string; assignAgentDev: boolean } | null>(null);

  /** OGS-326: đang hỏi lý do trước khi chuyển "Không làm" (bắt buộc — máy chủ cũng chặn lý do trống). */
  const [rejecting, setRejecting] = useState<{ id: string; reason: string; error: boolean } | null>(null);

  /**
   * Đổi trạng thái từ ô Trạng thái: "Đã duyệt" lần đầu + có Agent Dev → hỏi giao Agent Dev; "Không làm" → hỏi lý do (gửi người gửi góp
   * ý); còn lại lưu ngay.
   */
  function changeStatus(f: FeedbackItem, status: FeedbackStatus) {
    if (status === "REJECTED" && f.status !== "REJECTED") {
      setRejecting({ id: f.id, reason: "", error: false });
      return;
    }
    if (status === "APPROVED" && agentDev && f.workItems.length === 0) {
      setApproving({ id: f.id, assignAgentDev: true });
      return;
    }
    handleUpdate(f.id, { status });
  }

  function confirmReject() {
    if (!rejecting) return;
    const reason = rejecting.reason.trim();
    if (!reason) {
      setRejecting({ ...rejecting, error: true });
      return;
    }
    handleUpdate(rejecting.id, { status: "REJECTED", rejectReason: reason });
    setRejecting(null);
  }

  function confirmApprove() {
    if (!approving) return;
    handleUpdate(approving.id, { status: "APPROVED" }, approving.assignAgentDev ? { assignAgentDev: true } : undefined);
    setApproving(null);
  }

  function handleUpdate(id: string, data: FeedbackPatch, options?: FeedbackApproveOptions) {
    // Theme mới gõ từ ô chọn → thêm vào danh sách ngay (ngoài updater của useOptimistic: updater chạy lúc render).
    const newTheme = data.category;
    if (newTheme && !themeList.includes(newTheme)) setThemeList((l) => [...l, newTheme]);
    startTransition(async () => {
      setItems((prev) =>
        prev.map((f) => {
          if (f.id !== id) return f;
          const next: FeedbackItem = { ...f };
          if (data.status !== undefined) next.status = data.status;
          if (data.title !== undefined) next.title = data.title.trim();
          if ("description" in data) next.description = data.description?.trim() || null;
          if (data.feedbackType !== undefined) next.feedbackType = data.feedbackType;
          for (const field of ["reach", "impact", "effort"] as const) if (data[field] !== undefined) next[field] = data[field]!;
          // Người chỉnh tay điểm → lần chấm cuối là người (như server: Agent PO thôi chấm lại mục này).
          if (data.reach !== undefined || data.impact !== undefined || data.effort !== undefined) {
            next.scoredAt = new Date();
            next.scoredBy = { id: me.id, name: users.find((u) => u.id === me.id)?.name ?? null, isBot: false };
          }
          if ("assigneeId" in data) next.assignee = users.find((u) => u.id === data.assigneeId) ?? null;
          if (options?.assignAgentDev && agentDev) next.assignee = { id: agentDev.id, name: agentDev.name };
          if ("productId" in data) next.product = products.find((p) => p.id === data.productId) ?? null;
          if ("projectId" in data) {
            next.project = projects.find((p) => p.id === data.projectId) ?? null;
            // Đổi / bỏ dự án → chỉ tiêu của dự án cũ bị bỏ (như server — EXC-2088).
            if ((data.projectId ?? null) !== (f.project?.id ?? null)) next.targets = [];
          }
          if ("epicId" in data) {
            const e = epics.find((x) => x.id === data.epicId);
            next.epic = e ? { id: e.id, title: e.title, taskNumber: null } : null;
          }
          if ("category" in data) next.category = data.category ?? null;
          if ("targetMonth" in data) next.targetMonth = data.targetMonth ?? null;
          if ("sprintId" in data) {
            const sp = sprints.find((x) => x.id === data.sprintId);
            next.sprint = sp ? { id: sp.id, name: sp.name, status: sp.status } : null;
          }
          return next;
        }),
      );
      try {
        const res = await updateFeedback(id, data, options);
        if (res.workItemKey) toast.success(tr("daChuyenVaoBacklog", { workItemKey: res.workItemKey }));
        if (project && "projectId" in data && data.projectId !== project.id) toast.success(tr("feedbackDaRoiDuAn", { name: project.name }));
      } catch (e) {
        toast.error(actionErrorMessage(e, tr("capNhatThatBai")));
      }
    });
  }

  /** Tick / bỏ tick chỉ tiêu → lưu ngay cả bộ; lỗi → báo và ô trở về giá trị cũ (optimistic tự hoàn khi transition xong). */
  function handleTargets(id: string, targetIds: string[]) {
    startTransition(async () => {
      setItems((prev) => prev.map((f) => (f.id === id ? { ...f, targets: projectTargets.filter((t) => targetIds.includes(t.id)) } : f)));
      const save = targetSaveChain.current.then(() => setFeedbackTargets({ feedbackId: id, targetIds }));
      targetSaveChain.current = save.catch(() => undefined);
      try {
        await save;
      } catch (e) {
        // Lý do chỉ kèm khi server nói rõ (ActionError tiếng Việt) — lỗi mạng / lỗi lạ không để câu tiếng Anh lọt ra.
        const reason = isActionError(e) ? actionErrorMessage(e, "") : "";
        toast.error(tlLibText("FEEDBACK_TARGETS_SAVE_FAILED"), reason ? { description: reason } : undefined);
      }
    });
  }

  function handleDelete(f: FeedbackItem) {
    const linked = f.workItems.length > 0 ? tr("workItemTrongBacklogVan", { value: workItemKey(f, tr("viecChuaCoMa")) ?? "" }) : "";
    if (!confirm(tr("xoaFeedbackBinhLuanVa", { title: f.title, linked }))) return;
    startDeleting(async () => {
      try {
        await deleteFeedback(f.id);
        setSelectedId(null);
        toast.success(tr("daXoaFeedback"));
      } catch (e) {
        toast.error(e instanceof Error ? e.message : tr("xoaThatBai"));
      }
    });
  }

  function bulkDeleteMessage(res: FeedbackBulkDeleteResult): string {
    const deleted = res.deletedIds.length;
    if (res.denied === 0 && res.missing === 0) return tr("bulkDeleted", { n: deleted });
    const base = res.denied > 0 ? tr("bulkDeletedPartial", { deleted, denied: res.denied }) : tr("bulkDeletedCount", { n: deleted });
    return res.missing > 0 ? `${base}, ${tr("bulkMissing", { n: res.missing })}` : base;
  }

  /** Xoá các mục đã tick (sau khi xác nhận). Xong → ẩn thanh thao tác, xoá trắng lựa chọn; lỗi cả lô → giữ lựa chọn. */
  function handleBulkDelete() {
    const ids = bulkConfirm ?? [];
    if (ids.length === 0) return;
    startBulkDeleting(async () => {
      try {
        const res = await deleteFeedbacks(ids);
        setChecked([]);
        if (selectedId && res.deletedIds.includes(selectedId)) setSelectedId(null);
        const tone = feedbackBulkDeleteTone(res);
        const message = bulkDeleteMessage(res);
        if (tone === "success") toast.success(message);
        else if (tone === "warning") toast.warning(message);
        else toast.error(message);
      } catch (e) {
        toast.error(actionErrorMessage(e, tr("xoaThatBai")));
      } finally {
        setBulkConfirm(null);
      }
    });
  }

  function handleScore(f: FeedbackItem, field: ScoreField, v: number) {
    handleUpdate(f.id, f.status === "NEW" ? { [field]: v, status: "REVIEWING" } : { [field]: v });
  }

  function renderCell(col: ColumnKey, f: FeedbackItem) {
    const editable = canEditFeedback(f, permissions, me.id);
    switch (col) {
      case "kind":
        return <KindBadge type={f.feedbackType} />;
      case "product":
        return (
          <SelectPicker compact value={f.product?.id ?? null} options={productOptions} placeholder="—" disabled={!editable}
            onChange={(v) => handleUpdate(f.id, { productId: v })} />
        );
      case "project":
        return (
          <SelectPicker compact value={f.project?.id ?? null} options={projectOptions} placeholder="—" disabled={!editable}
            onChange={(v) => handleUpdate(f.id, { projectId: v })} />
        );
      case "target":
        return (
          <TargetsMultiSelect
            options={targetOptions}
            selected={f.targets.map((t) => t.id)}
            hint={null}
            disabled={!editable}
            onChange={(next) => handleTargets(f.id, next)}
            label={tlLibText("FEEDBACK_TARGETS_LABEL")}
            emptyText={tlLibText("FEEDBACK_PROJECT_HAS_NO_TARGETS")}
            placeholder="—"
          />
        );
      case "epic":
        return (
          <SelectPicker compact value={f.epic?.id ?? null} options={epicOptions} placeholder="—" disabled={!editable}
            onChange={(v) => handleUpdate(f.id, { epicId: v })} />
        );
      case "theme":
        return (
          <SelectPicker compact allowCreate value={f.category} options={themeOptions} placeholder="—" disabled={!editable}
            onChange={(v) => handleUpdate(f.id, { category: v })} />
        );
      case "insights":
        return <Count n={f._count.insights} onClick={() => openFeedback(f.id, "insights")} label={tr("xemInsight")} />;
      case "comments":
        return <Count n={f._count.comments} onClick={() => openFeedback(f.id, "comments")} label={tr("xemBinhLuan")} />;
      case "reach":
      case "impact":
      case "effort":
        return <ScoreDots value={dotValue(f, col)} onChange={editable ? (v) => handleScore(f, col, v) : undefined} />;
      case "score":
        return <ScorePill f={f} />;
      case "status":
        return <StatusSelect f={f} perms={permissions} editable={editable} onChange={(st) => changeStatus(f, st)} />;
      case "sprint":
        return (
          <SelectPicker compact value={f.sprint?.id ?? null} options={sprintOptions} placeholder="—" disabled={!editable}
            onChange={(v) => handleUpdate(f.id, { sprintId: v })} />
        );
      case "assignee":
        // Người đang giao không còn trong danh sách chọn (tài khoản hệ thống) → vẫn hiện đúng tên.
        return <AssigneePicker value={f.assignee?.id ?? null} users={withCurrentPerson<{ id: string; name: string | null; locked?: boolean; avatarUrl?: string | null }>(users, f.assignee)} disabled={!editable} onChange={(id) => handleUpdate(f.id, { assigneeId: id })} />;
      case "reporter":
        return <Person id={f.createdBy.id} name={f.createdBy.name} avatarUrl={f.createdBy.avatarUrl} />;
      case "created":
        return <span className="whitespace-nowrap text-[13px] text-slate-600">{new Date(f.createdAt).toLocaleDateString("vi-VN")}</span>;
      default:
        return null;
    }
  }

  const cellWidth: Partial<Record<ColumnKey, string>> = {
    title: "min-w-[340px] max-w-[460px]",
    kind: "min-w-[100px]",
    product: "min-w-[170px]",
    project: "min-w-[180px]",
    target: "min-w-[200px] max-w-[280px]",
    theme: "min-w-[160px]",
    epic: "min-w-[200px]",
    insights: "min-w-[110px]",
    comments: "min-w-[120px]",
    reach: "min-w-[140px]",
    impact: "min-w-[140px]",
    effort: "min-w-[140px]",
    score: "min-w-[100px]",
    status: "min-w-[150px]",
    sprint: "min-w-[190px]",
    assignee: "min-w-[200px]",
    reporter: "min-w-[180px]",
    created: "min-w-[120px]",
  };

  return (
    <div className={`space-y-4 transition-[padding] ${selected ? "md:pr-[calc(min(50vw,960px)-8px)]" : settingsCol ? "sm:pr-[432px]" : ""}`}>

      {/* Thanh công cụ */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={filters.q}
            onChange={(e) => setFilters({ ...filters, q: e.target.value })}
            placeholder={tr("searchFeedback")}
            aria-label={tr("searchFeedback")}
            className="h-9 w-[240px] rounded-lg border border-slate-200 bg-white pl-8 pr-2 text-[13px] outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
          />
        </div>
        <button
          ref={filterBtnRef}
          type="button"
          onClick={() => (filterOpen ? setFilterOpen(false) : openFilter(null))}
          className={`flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium ${
            filterCount ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
          }`}
        >
          <ListFilter size={15} /> {tr("filter")}
          {filterCount > 0 && <span className="rounded-full bg-blue-600 px-1.5 text-[11px] font-semibold text-white">{filterCount}</span>}
        </button>
        <button
          ref={sortBtnRef}
          type="button"
          onClick={() => setSortOpen((v) => !v)}
          className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 hover:border-slate-300"
        >
          <ArrowUpDown size={15} /> {tr("sort", { sortLabel })}
          {sort.dir === "asc" ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
        </button>
        <button
          ref={fieldsBtnRef}
          type="button"
          onClick={() => setFieldsOpen((v) => !v)}
          className={`flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium ${
            visibleColumns.length < columns.length ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
          }`}
        >
          <Columns3 size={15} /> {tr("fields")}
          {visibleColumns.length < columns.length && <span className="text-[11px] opacity-80">({visibleColumns.length}/{columns.length})</span>}
        </button>
        <button
          ref={groupBtnRef}
          type="button"
          onClick={() => setGroupOpen((v) => !v)}
          className={`flex h-9 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium ${
            groupBy !== "none" ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
          }`}
        >
          <Layers size={15} /> {tr("groupBy")}{groupBy !== "none" && `: ${groupChoices.find((o) => o.key === groupBy)?.label}`}
        </button>
        {hasAnyFilter && (
          <button
            type="button"
            onClick={() => setFilters(EMPTY_FILTERS)}
            className="flex h-9 items-center gap-1 rounded-lg px-2 text-[13px] text-slate-500 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={14} /> {tr("clearFilters")}
          </button>
        )}
        <div className="ml-auto flex items-center gap-3">
          <span className="text-[12px] text-slate-400">
            {rows.length === items.length ? tr("items", { length: items.length }) : tr("items2", { length: rows.length, length2: items.length })}
          </span>
          <AssigneeAvatars items={items} selected={filters.assignees} onChange={(assignees) => setFilters({ ...filters, assignees })} />
          {permissions.canCreate && (
            <button
              onClick={() => setAddOpen(true)}
              className="flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-[13px] font-semibold text-white shadow-sm hover:bg-blue-700"
            >
              <span className="text-[16px] leading-none">+</span> {tr("add")}
            </button>
          )}
        </div>
      </div>

      {/* Lọc nhanh theo trạng thái (chọn được nhiều) */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setFilters({ ...filters, statuses: [] })}
          className={`rounded-lg border px-3 py-1 text-[12px] font-medium transition-colors ${
            filters.statuses.length === 0 ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
          }`}
        >
          {tr("tatCa")} <span className="ml-0.5 opacity-70">{items.length}</span>
        </button>
        {STATUS(tFeedbackView).map((s) => {
          const on = filters.statuses.includes(s.value);
          return (
            <button
              key={s.value}
              onClick={() => setFilters({ ...filters, statuses: on ? filters.statuses.filter((v) => v !== s.value) : [...filters.statuses, s.value] })}
              className={`rounded-lg border px-3 py-1 text-[12px] font-medium transition-colors ${
                on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
              }`}
            >
              {s.label} <span className="ml-0.5 opacity-70">{items.filter((f) => f.status === s.value).length}</span>
            </button>
          );
        })}
      </div>

      {/* Thanh thao tác khi đã tick ít nhất 1 dòng (OGS-269) */}
      {bulkEnabled && selection.length > 0 && (
        <div role="toolbar" aria-label={tr("bulkToolbar")} className="flex flex-wrap items-center gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-2">
          <span className="text-[13px] font-semibold text-blue-800">{tr("bulkSelected", { n: selection.length })}</span>
          <button
            type="button"
            onClick={() => setBulkConfirm(selection)}
            disabled={isBulkDeleting}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-[13px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
          >
            <Trash2 size={14} /> {tr("bulkDelete")}
          </button>
          <button
            type="button"
            onClick={() => setChecked([])}
            disabled={isBulkDeleting}
            className="flex h-8 items-center gap-1 rounded-lg px-2 text-[13px] text-slate-600 hover:bg-white hover:text-slate-800 disabled:opacity-50"
          >
            <X size={14} /> {tr("bulkClear")}
          </button>
        </div>
      )}

      {/* Bảng — cột ô tick + Summary dính bên trái khi cuộn ngang */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-separate border-spacing-0 text-[14px]">
            <thead>
              <tr className="text-left text-[13px] font-medium text-slate-500">
                {bulkEnabled && (
                  <th className="sticky left-0 z-20 w-10 min-w-10 max-w-10 border-b border-slate-200 bg-slate-50 px-2 py-2">
                    <RowCheckbox
                      checked={allState === "all"}
                      mixed={allState === "some"}
                      disabled={visibleSelectable.length === 0 || isBulkDeleting}
                      label={tr("bulkSelectAll")}
                      title={tr("bulkSelectAll")}
                      onChange={() => setChecked((c) => toggleSelectAll(c.filter((id) => deletableIds.has(id)), visibleSelectable))}
                    />
                  </th>
                )}
                {visibleColumns.map((col) => (
                  <th
                    key={col.key}
                    className={`border-b border-slate-200 bg-slate-50 px-3 py-2 ${cellWidth[col.key] ?? ""} ${
                      col.key === "title" ? `sticky ${bulkEnabled ? "left-10" : "left-0"} z-20 border-r` : "border-l border-slate-100"
                    }`}
                  >
                    <ColumnHeader
                      column={col}
                      sort={sort}
                      filtered={isColumnFiltered(filters, col.key)}
                      onSort={setSort}
                      onFilter={() => openFilter(col.key as FilterSection)}
                      onSettings={() => {
                        setSelectedId(null);
                        setSettingsCol(col);
                      }}
                      onHide={() => setHiddenColumns([...hidden, col.key])}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={colCount} className="px-5 py-12 text-center text-[13px] text-slate-400">
                    {items.length === 0 ? tr("chuaCoFeedbackNao") : tr("khongCoFeedbackNaoKhop")}
                  </td>
                </tr>
              )}
              {groups.map((group) => {
                const isCollapsed = collapsed.includes(group.key);
                return (
                <Fragment key={group.key}>
                {groupBy !== "none" && (
                  <tr>
                    <td colSpan={colCount} className="border-b border-slate-200 bg-slate-50/80 p-0">
                      <button
                        type="button"
                        onClick={() => setCollapsed((c) => (isCollapsed ? c.filter((k) => k !== group.key) : [...c, group.key]))}
                        className="sticky left-0 flex items-center gap-2 px-4 py-2 text-[13px] font-semibold text-slate-700 hover:text-slate-900"
                      >
                        {isCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                        {groupBy === "kind" ? <KindBadge type={group.key} /> : <span>{group.label}</span>}
                        <span className="rounded-full bg-slate-200/70 px-2 text-[11px] font-medium text-slate-600">{group.items.length}</span>
                      </button>
                    </td>
                  </tr>
                )}
                {!isCollapsed && group.items.map((f) => {
                const isSelected = f.id === selectedId;
                const isChecked = selection.includes(f.id);
                const canTick = deletableIds.has(f.id);
                const bg = isSelected ? "bg-blue-50" : isChecked ? "bg-blue-50/50" : "bg-white group-hover/row:bg-slate-50";
                return (
                  <tr key={f.id} className="group/row">
                    {bulkEnabled && (
                      <td className={`sticky left-0 z-10 w-10 min-w-10 max-w-10 border-b border-slate-100 px-2 py-2.5 ${bg}`}>
                        <RowCheckbox
                          checked={isChecked}
                          disabled={!canTick || isBulkDeleting}
                          label={tr("bulkSelectRow", { title: f.title })}
                          title={canTick ? undefined : tr("bulkNoPermission")}
                          onChange={() => setChecked((c) => toggleSelected(c, f.id))}
                        />
                      </td>
                    )}
                    {visibleColumns.map((col) =>
                      col.key === "title" ? (
                        <td
                          key="title"
                          className={`sticky ${bulkEnabled ? "left-10" : "left-0"} z-10 border-b border-r border-slate-100 px-4 py-2.5 ${bg} ${cellWidth.title} ${isSelected ? "shadow-[inset_3px_0_0_var(--brand-600)]" : ""}`}
                        >
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => openFeedback(isSelected ? null : f.id)}
                              title={f.title}
                              className={`min-w-0 flex-1 truncate text-left font-medium hover:text-blue-700 hover:underline ${isSelected ? "text-blue-700" : "text-slate-900"}`}
                            >
                              {f.title}
                            </button>
                            {score(f) > 0 && score(f) === topScore && (
                              <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">TOP</span>
                            )}
                          </div>
                        </td>
                      ) : (
                        <td key={col.key} className={`border-b border-l border-slate-100 px-3 py-2 ${bg} ${col.center ? "text-center" : ""}`}>
                          <div className={col.center ? "flex justify-center" : ""}>{renderCell(col.key, f)}</div>
                        </td>
                      ),
                    )}
                  </tr>
                );
              })}
                </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Chi tiết: ngăn trượt sát mép phải, cao hết màn hình (kiểu Jira) */}
      {selected && (
        <Portal>
        <aside
          aria-label={tr("feedbackDetail")}
          data-fab-avoid
          className={`fixed bottom-0 right-0 top-14 md:top-16 z-30 flex w-full flex-col border-l border-slate-200 bg-white shadow-[-12px_0_32px_-16px_rgba(15,23,42,0.25)] ${DRAWER_W}`}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 px-8 pb-2 pt-5">
            <div className="flex min-w-0 items-center gap-2 text-[14px] text-slate-500">
              <span>{tr("feedback")}</span>
              <span className="text-slate-300">/</span>
              <KindBadge type={selected.feedbackType} />
              {workItemKey(selected, tr("viecChuaCoMa")) && (
                <>
                  <span className="text-slate-300">/</span>
                  <span className="text-slate-600">{workItemKey(selected, tr("viecChuaCoMa"))}</span>
                </>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {selectedEditable && (
                <button
                  onClick={() => {
                    setTab("overview");
                    setEdit({ title: selected.title, description: feedbackDescriptionHtml(selected.description), type: selected.feedbackType });
                  }}
                  title={tr("suaFeedback")}
                  aria-label={tr("suaFeedback")}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                >
                  <Pencil size={15} />
                </button>
              )}
              {canDeleteFeedback(selected, permissions, me.id) && (
                <button
                  onClick={() => handleDelete(selected)}
                  disabled={isDeleting}
                  title={tr("xoaFeedback")}
                  aria-label={tr("xoaFeedback")}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                >
                  <Trash2 size={15} />
                </button>
              )}
              <button
                onClick={() => {
                  navigator.clipboard?.writeText(`${window.location.origin}/spaces/${space.id}/feedback?selected=${selected.id}`);
                  toast.success(tr("daCopyLinkFeedback"));
                }}
                title={tr("copyLink")}
                aria-label={tr("copyLink")}
                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700"
              >
                <LinkIcon size={16} />
              </button>
              <button
                onClick={() => setSelectedId(null)}
                title={tr("dongEsc")}
                aria-label={tr("dong")}
                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700"
              >
                <X size={18} />
              </button>
            </div>
          </div>

          <div className="shrink-0 px-8">
            {edit ? (
              <input
                autoFocus
                value={edit.title}
                onChange={(e) => setEdit({ ...edit, title: e.target.value })}
                maxLength={200}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-[22px] font-bold leading-tight text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
              />
            ) : (
              <h2
                onDoubleClick={() => selectedEditable && setEdit({ title: selected.title, description: feedbackDescriptionHtml(selected.description), type: selected.feedbackType })}
                className="mt-1 text-[26px] font-bold leading-tight text-slate-900"
              >
                {selected.title}
              </h2>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-3 border-b border-slate-200 pb-4">
              <StatusSelect f={selected} perms={permissions} editable={selectedEditable} onChange={(st) => changeStatus(selected, st)} />
              {selected.workItems[0]?.spaceId ? (
                <Link
                  href={`/spaces/${selected.workItems[0].spaceId}`}
                  className="flex items-center gap-1.5 rounded-md bg-slate-50 px-2.5 py-1.5 text-[13px] font-medium text-blue-700 hover:bg-blue-50"
                >
                  {tr("backlog", { value: workItemKey(selected, tr("viecChuaCoMa")) ?? "" })}
                  <ExternalLink size={13} />
                </Link>
              ) : permissions.canDecide ? (
                <span className="text-[12px] text-slate-400">{tr("chonApprovedDeTuDua", { key: space.key })}</span>
              ) : null}
            </div>
            <div className="mt-4 flex gap-6 border-b border-slate-200">
              {(
                [
                  ["overview", "Overview", null],
                  ["comments", "Comments", selected._count.comments],
                  ["insights", "Insights", selected._count.insights],
                ] as const
              ).map(([key, label, n]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  className={`-mb-px border-b-2 px-1 pb-2.5 text-[15px] font-medium ${tab === key ? "border-blue-600 text-blue-700" : "border-transparent text-slate-600 hover:text-slate-900"}`}
                >
                  {label}
                  {n != null && n > 0 && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 text-[11px] text-slate-600">{n}</span>}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-8 pb-24 pt-5">
            {tab === "comments" ? (
              activity?.id === selected.id ? (
                <CommentsTab feedbackId={selected.id} comments={activity.comments} me={me} perms={permissions} onChanged={() => loadActivity(selected.id)} />
              ) : (
                <p className="text-[13px] text-slate-400">{tr("dangTai")}</p>
              )
            ) : tab === "insights" ? (
              activity?.id === selected.id ? (
                <InsightsTab feedbackId={selected.id} insights={activity.insights} me={me} perms={permissions} onChanged={() => loadActivity(selected.id)} />
              ) : (
                <p className="text-[13px] text-slate-400">{tr("dangTai")}</p>
              )
            ) : (
            <>
            <section>
              {edit ? (
                <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/30 p-4">
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(KIND(tFeedbackView)).map(([value, k]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setEdit({ ...edit, type: value as FeedbackItem["feedbackType"] })}
                        className={`rounded-md border px-3 py-1 text-[13px] font-medium ${edit.type === value ? k.cls + " ring-1 ring-current" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"}`}
                      >
                        {k.label}
                      </button>
                    ))}
                  </div>
                  <RichTextEditor
                    value={edit.description}
                    onChange={(html) => setEdit((cur) => (cur ? { ...cur, description: html } : cur))}
                    placeholder={tr("moTaDanCtrlV")}
                    upload={FEEDBACK_UPLOAD_TARGET}
                    onUploadingChange={setEditUploading}
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={!edit.title.trim() || editUploading}
                      title={editUploading ? tr("doiAnhTaiLenXong") : undefined}
                      onClick={() => {
                        handleUpdate(selected.id, {
                          title: edit.title,
                          description: hasRichContent(edit.description) ? edit.description : "",
                          feedbackType: edit.type,
                        });
                        setEdit(null);
                      }}
                      className="rounded-md bg-blue-600 px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {tr("save")}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEdit(null);
                        setEditUploading(false);
                      }}
                      className="rounded-md px-3 py-1.5 text-[13px] text-slate-600 hover:bg-slate-100"
                    >
                      {tr("cancel")}
                    </button>
                  </div>
                </div>
              ) : selected.description ? (
                // Có định dạng + ảnh (OGS-8); chữ thuần cũ → đoạn giữ xuống dòng. RichTextEditor chỉ đọc = bộ lọc thẻ / ảnh như mô tả việc.
                <div key={selected.id} className="break-words text-slate-800">
                  <RichTextEditor value={feedbackDescriptionHtml(selected.description)} readOnly />
                </div>
              ) : (
                <p className="text-[14px] italic text-slate-400">{tr("khongCoMoTa")}</p>
              )}
            </section>

            <section className="mt-8">
              <h3 className="mb-3 text-[14px] font-semibold text-slate-900">{tr("fields")}</h3>
              <div className="grid grid-cols-[150px_1fr] items-center gap-x-4 gap-y-2.5 rounded-lg border border-slate-200 p-4 text-[13px]">
                {columns.filter((c) => c.key !== "title").map((c) => (
                  <div key={c.key} className="contents">
                    <span className="flex items-center gap-1.5 text-slate-500">
                      <ColumnIcon column={c.key} size={13} />
                      {c.label}
                    </span>
                    <div className="min-w-0 max-w-[320px]">
                      {c.key === "score" ? <ScorePill f={selected} /> : renderCell(c.key, selected)}
                    </div>
                    {/* Dưới 3 điểm + Score: lý do / spec của Agent PO. */}
                    {c.key === "score" && <PoScoreBlock key={selected.id} f={selected} />}
                  </div>
                ))}
              </div>
            </section>
            </>
            )}
          </div>
        </aside>
        </Portal>
      )}

      <ConfirmDialog
        open={bulkConfirm !== null}
        variant="danger"
        title={tr("bulkConfirmTitle", { n: bulkConfirm?.length ?? 0 })}
        description={tr("bulkConfirmDescription")}
        confirmLabel={tr("bulkDelete")}
        cancelLabel={tr("bulkCancel")}
        busy={isBulkDeleting}
        busyLabel={tr("bulkDeleting")}
        onConfirm={handleBulkDelete}
        onCancel={() => setBulkConfirm(null)}
      />

      {/* OGS-297: chọn "Đã duyệt" (CEO / Admin, space OGS có Agent Dev) → hỏi giao Agent Dev, mặc định bật. */}
      <ConfirmDialog
        open={approving !== null}
        title={tr("duyetGopYTieuDe")}
        description={tr("duyetGopYMoTa", { key: space.key })}
        confirmLabel={tr("duyet")}
        onConfirm={confirmApprove}
        onCancel={() => setApproving(null)}
      >
        {approving && agentDev && (
          <div data-approve-agent-dev className="mt-4 flex items-start justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2.5">
            <div className="min-w-0">
              <p id="feedback-approve-agent-dev" className="text-[13px] font-medium text-slate-900">{tr("giaoAgentDev")}</p>
              <p className="mt-0.5 text-[12px] leading-relaxed text-slate-500">{tr("giaoAgentDevGoiY", { name: agentDev.name ?? "—" })}</p>
            </div>
            <Switch
              checked={approving.assignAgentDev}
              onChange={(on) => setApproving((cur) => (cur ? { ...cur, assignAgentDev: on } : cur))}
              aria-labelledby="feedback-approve-agent-dev"
              className="mt-0.5"
            />
          </div>
        )}
      </ConfirmDialog>

      {/* OGS-326: chọn "Không làm" → bắt buộc nhập lý do; lý do vào luồng trả lời góp ý và gửi người gửi. */}
      <ConfirmDialog
        open={rejecting !== null}
        title={tr("khongLamTieuDe")}
        description={tr("khongLamMoTa")}
        confirmLabel={tr("khongLamXacNhan")}
        onConfirm={confirmReject}
        onCancel={() => setRejecting(null)}
      >
        {rejecting && (
          <div data-reject-reason className="mt-4">
            <label htmlFor="feedback-reject-reason" className="text-[13px] font-medium text-slate-900">
              {tr("khongLamLyDo")} <span className="text-red-600">*</span>
            </label>
            <textarea
              id="feedback-reject-reason"
              autoFocus
              rows={3}
              maxLength={FEEDBACK_REJECT_REASON_MAX}
              value={rejecting.reason}
              onChange={(e) => setRejecting((cur) => (cur ? { ...cur, reason: e.target.value, error: cur.error && !e.target.value.trim() } : cur))}
              placeholder={tr("khongLamLyDoGoiY")}
              aria-invalid={rejecting.error}
              aria-required
              aria-describedby={rejecting.error ? "feedback-reject-reason-error" : undefined}
              className={`mt-1.5 block w-full resize-y rounded-lg border px-3 py-2 text-[14px] leading-relaxed outline-none placeholder:text-slate-400 focus:ring-2 ${
                rejecting.error ? "border-red-400 focus:border-red-400 focus:ring-red-100" : "border-slate-300 focus:border-blue-500 focus:ring-blue-500/20"
              }`}
            />
            {rejecting.error && (
              <p id="feedback-reject-reason-error" role="alert" className="mt-1 text-[12px] text-red-600">
                {tr("khongLamThieuLyDo")}
              </p>
            )}
          </div>
        )}
      </ConfirmDialog>

      <FeedbackFormPanel
        open={addOpen}
        onClose={() => setAddOpen(false)}
        spaceId={space.id}
        projectId={project?.id}
        title={tr("themVaoDiscovery", { value: project ? project.name : space.name })}
        successMessage={tr("daThemVaoDiscovery")}
        products={askProduct ? products : undefined}
      />

      {settingsCol && (
        <FieldSettings
          spaceId={space.id}
          column={settingsCol}
          description={descriptions[settingsCol.key] || columnDef(tFeedbackView, settingsCol.key).description}
          permissions={permissions}
          onClose={closeSettings}
          onSaved={(key, text) => setDescriptions((d) => ({ ...d, [key]: text }))}
          themes={themeList}
          themeUsage={Object.fromEntries(themeList.map((t) => [t, items.filter((i) => i.category === t).length]))}
        />
      )}

      {filterOpen && (
        <Popover anchorRef={filterBtnRef} onClose={closeFilter} width={300} maxHeight={500}>
          <FilterPanel filters={filters} items={items} focus={filterFocus} onChange={setFilters} />
        </Popover>
      )}

      {sortOpen && (
        <Popover anchorRef={sortBtnRef} onClose={closeSort} width={240} maxHeight={480}>
          <div className="flex border-b border-slate-100 p-2">
            {(["desc", "asc"] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => setSort({ ...sort, dir })}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-[12px] font-medium ${
                  sort.dir === dir ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {dir === "asc" ? <ArrowUp size={13} /> : <ArrowDown size={13} />}
                {dir === "asc" ? tr("ascending") : tr("descending")}
              </button>
            ))}
          </div>
          <div className="min-h-0 overflow-y-auto py-1">
            {columns.filter((c) => c.sortable).map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => {
                  setSort({ ...sort, key: c.key as Sort["key"] });
                  closeSort();
                }}
                className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-slate-100 ${sort.key === c.key ? "font-semibold text-blue-700" : "text-slate-700"}`}
              >
                <ColumnIcon column={c.key} size={13} />
                {c.label}
              </button>
            ))}
          </div>
        </Popover>
      )}

      {groupOpen && (
        <Popover anchorRef={groupBtnRef} onClose={closeGroup} width={200} maxHeight={320}>
          <div className="border-b border-slate-100 px-4 py-2.5 text-[13px] font-semibold text-slate-900">{tr("groupBy")}</div>
          <div className="py-1">
            {groupChoices.map((o) => (
              <button
                key={o.key}
                type="button"
                onClick={() => {
                  setGroupBy(o.key);
                  closeGroup();
                }}
                className={`flex w-full items-center justify-between px-4 py-1.5 text-left text-[13px] hover:bg-slate-100 ${groupBy === o.key ? "font-semibold text-blue-700" : "text-slate-700"}`}
              >
                {o.label}
                {groupBy === o.key && <Check size={14} />}
              </button>
            ))}
          </div>
        </Popover>
      )}

      {fieldsOpen && (
        <Popover anchorRef={fieldsBtnRef} onClose={closeFields} width={240} maxHeight={480}>
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
            <span className="text-[13px] font-semibold text-slate-900">{tr("fields")}</span>
            <button
              type="button"
              disabled={visibleColumns.length === columns.length}
              onClick={() => setHiddenColumns([])}
              className="text-[12px] font-medium text-blue-600 hover:underline disabled:text-slate-300 disabled:no-underline"
            >
              {tr("showAll")}
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto py-1">
            {columns.map((c) => {
              const shown = !hidden.includes(c.key);
              return (
                <button
                  key={c.key}
                  type="button"
                  disabled={!c.hideable}
                  onClick={() => setHiddenColumns(shown ? [...hidden, c.key] : hidden.filter((k) => k !== c.key))}
                  className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-100 disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent"
                >
                  <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${shown ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white"}`}>
                    {shown && <Check size={11} strokeWidth={3} />}
                  </span>
                  <ColumnIcon column={c.key} size={13} />
                  {c.label}
                </button>
              );
            })}
          </div>
        </Popover>
      )}

    </div>
  );
}
