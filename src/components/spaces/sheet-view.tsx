"use client";

import { useState, useEffect, useRef, useCallback, lazy, Suspense } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { updateSheet, deleteSheet, previewJQL, createSheet, updateUserView } from "@/actions/sheets";
import { updateWorkItem, getWorkItem } from "@/actions/work-items";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { WORK_ITEM_STATUS_BADGE } from "@/lib/constants";
import { WORK_ITEM_STATUSES, isWorkStatus, statusDot } from "@/lib/work-item-status";
import { SidePanel } from "@/components/side-panel";
import { useSpaceCan, useSpaceCanOn } from "@/components/spaces/space-permissions-context";
import { ItemPanelBreadcrumb } from "@/components/spaces/item-panel-breadcrumb";
import { formatDate } from "@/lib/format-date";
import { UserAvatar } from "@/components/ui/user-avatar";
import { OptionAvatar, EmptyOptionAvatar } from "@/components/ui/person-option";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { JQLInput, buildJQLFields } from "@/components/spaces/jql-input";
import { TooltipIcon } from "@/components/ui/tooltip-icon";
import { ManageColumnsModal } from "@/components/spaces/manage-columns-modal";
import { SheetHeaderCell, type HeaderPopoverKind } from "@/components/spaces/sheet/sheet-header-cell";
import { naturalCompare } from "@/components/spaces/sheet/natural-compare";
import { actionErrorMessage } from "@/lib/action-error";
import { DEAL_SHEET_COLUMNS, dealSumUp, renderDealCell, type DealSheetOptions } from "@/components/crm/sheet-deal-cells";
import { downloadCsv, toCsv } from "@/components/sales/reports/report-csv";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Lazy: panel kéo @tiptap (~250-300KB) — chỉ tải khi mở panel, không nạp vào First Load JS của sheet.
const WorkItemDetailPanel = lazy(() => import("@/components/spaces/work-item-detail-panel").then((m) => ({ default: m.WorkItemDetailPanel })));

// Sheet không có hộp nhập lý do → không đổi sang Bị chặn ở đây (đổi ở panel / Backlog / Board).

const SHEET_STATUSES = WORK_ITEM_STATUSES.filter((s) => s !== "BLOCKED");
/** Giá trị lọc (mã) của cột Assignee khi chưa gán — nhãn hiển thị lấy từ bộ chữ (sheetView.unassigned). */
const UNASSIGNED_FILTER_VALUE = "__unassigned__";

/** Avatar trước một giá trị lọc của cột người (chưa giao = vòng nét đứt). */
function personFilterAvatar(name: string, avatarUrl: string | null | undefined, isUnassigned: boolean) {
  return isUnassigned ? <EmptyOptionAvatar /> : <OptionAvatar name={name} avatarUrl={avatarUrl} />;
}

/** Độ ưu tiên chọn được trong sheet (mã; nhãn lấy từ common.priority). */
const SHEET_PRIORITIES = ["HIGH", "MEDIUM", "LOW"] as const;
type PriorityCode = "CRITICAL" | (typeof SHEET_PRIORITIES)[number];
function isPriorityCode(p: string | null | undefined): p is PriorityCode {
  return p === "CRITICAL" || p === "HIGH" || p === "MEDIUM" || p === "LOW";
}

const PRIORITY_ICON: Record<string, { icon: string; color: string }> = {
  HIGH: { icon: "↑", color: "text-red-500" },
  MEDIUM: { icon: "=", color: "text-amber-500" },
  LOW: { icon: "↓", color: "text-blue-400" },
};

const ALL_COLUMNS = (t: Translate, tDeal: Translate): { key: string; label: string; width: number }[] => ([
  { key: "type", label: t("type"), width: 50 },
  { key: "key", label: t("key"), width: 80 },
  { key: "summary", label: t("summary"), width: 300 },
  { key: "dealValue", label: t("value"), width: 120 },
  { key: "stage", label: t("stage"), width: 120 },
  { key: "customer", label: t("customer"), width: 150 },
  { key: "probability", label: t("win"), width: 70 },
  { key: "description", label: t("description"), width: 200 },
  { key: "assignee", label: t("assignee"), width: 130 },
  { key: "reporter", label: t("reporter"), width: 130 },
  { key: "status", label: t("status"), width: 100 },
  { key: "priority", label: t("priority"), width: 70 },
  { key: "points", label: t("stPts"), width: 70 },
  { key: "estimate", label: t("originalEstimate"), width: 100 },
  { key: "timeSpent", label: t("timeSpent"), width: 90 },
  { key: "timeRemaining", label: t("remaining"), width: 90 },
  { key: "deadline", label: t("dueDate"), width: 100 },
  { key: "epic", label: t("epic"), width: 120 },
  { key: "sprint", label: t("sprint"), width: 100 },
  { key: "environment", label: t("env"), width: 90 },
  { key: "severity", label: t("severity"), width: 90 },
  { key: "subtasks", label: t("subtasks"), width: 70 },
  { key: "comments", label: t("comments"), width: 70 },
  { key: "updatedAt", label: t("updated"), width: 100 },
  { key: "createdAt", label: t("created"), width: 100 },
  // Deal (space CRM) — src/components/crm/sheet-deal-cells.tsx
  ...DEAL_SHEET_COLUMNS(tDeal),
]);

const FIELD_ICONS: Record<string, string> = {
  type: "▣", key: "🔗", summary: "T", description: "T",
  assignee: "👤", reporter: "👤", status: "⊞", priority: "≡",
  points: "123", estimate: "⏱", timeSpent: "⏱", timeRemaining: "⏱", deadline: "📅", epic: "◈",
  sprint: "◎", environment: "🌐", severity: "⚡",
  subtasks: "#", comments: "#", updatedAt: "⏱", createdAt: "⏱",
};

/** Cột cố định của sheet: không ẩn / xoá được. */
const LOCKED_COLUMNS = ["type", "key", "summary"];

interface WorkItemType { id: string; name: string; icon: string; color: string }
interface Item {
  id: string; title: string; description: string | null; status: string; priority: string;
  points: number; estimate: number | null; timeSpent: number; timeRemaining: number | null; taskNumber: number | null;
  deadline: Date | string | null; updatedAt: Date; createdAt: Date;
  environment: string | null; severity: string | null;
  dealValue: number | null; currency: string | null; probability: number | null;
  stage: { id: string; name: string; color: string; phase?: "LEAD" | "QUALIFIED" | "WON" | "LOST" } | null;
  customer: { id: string; name: string; company: string | null } | null;
  // Deal — khai thác lead
  profit?: number | null;
  externalKey?: string | null;
  leadDate?: Date | string | null;
  leadSource?: { id: string; name: string } | null;
  leadBy?: { id: string; name: string } | null;
  workItemType: WorkItemType | null;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  reporter: { id: string; name: string; avatarUrl?: string | null } | null;
  // Cột scalar (getSheetWorkItems dùng include) → biết việc có phải "của mình" (quyền "Sửa việc của mình").
  reporterId?: string | null;
  assigneeId?: string | null;
  ownerId?: string | null;
  parent: { id: string; title: string } | null;
  sprint: { id: string; name: string } | null;
  product: { id: string; name: string } | null;
  _count: { subtasks: number; comments: number };
  customFieldValues?: { customField: { id: string; name: string; type: string }; value: string }[];
}
interface CustomFieldDef { id: string; name: string; type: string; options: string[] }
interface Sheet {
  id: string; name: string; jql: string; columns: string; hiddenColumns: string;
  spaceId: string; isDefault: boolean;
}
interface UserView {
  jql: string; filter: string; sortConfig: string;
  groupBy: string | null; showSumUp: boolean;
}
interface SheetMeta { id: string; name: string; isDefault: boolean }
interface Epic { id: string; title: string; status: string }
interface Member { id: string; name: string; avatarUrl?: string | null }

// ─── Group Section ──────────────────────────────────────────
function GroupSection({ label, count, children }: { label: string; count: number; children: React.ReactNode }) {
  const t = useTranslations("components.spaces.sheetView");
  const [open, setOpen] = useState(true);
  return (
    <>
      <tr className="bg-slate-50 cursor-pointer hover:bg-slate-100" onClick={() => setOpen(!open)}>
        <td colSpan={100} className="border border-slate-200 px-3 py-2">
          <div className="flex items-center gap-2">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"
              className={`transition-transform ${open ? "rotate-90" : ""}`}>
              <path d="M6 4l4 4-4 4" />
            </svg>
            <span className="text-[13px] font-semibold text-slate-700">{label}</span>
            <span className="text-[11px] text-slate-400">{t("workItem", { count, value: count !== 1 ? "s" : "" })}</span>
          </div>
        </td>
      </tr>
      {open && children}
    </>
  );
}

// ─── Main Component ─────────────────────────────────────────
export function SheetView({ sheet, userView, sheets, items, total = items.length, page = 1, pageSize = 100, members, workItemTypes, epics, customFields = [], spaceId, spaceKey, dealOptions = null, toolbarExtra }: {
  sheet: Sheet; userView: UserView; sheets: SheetMeta[]; items: Item[]; total?: number; page?: number; pageSize?: number;
  members: Member[]; workItemTypes: WorkItemType[];
  epics: Epic[]; customFields?: CustomFieldDef[]; spaceId: string; spaceKey: string;
  /** Space CRM: danh mục chọn cho cột deal sửa được (stage, khách, sản phẩm, nguồn, người). */
  dealOptions?: DealSheetOptions | null;
  /** Nút thêm cạnh "Sheets" (vd Import deal ở space CRM). */
  toolbarExtra?: React.ReactNode;
}) {
  const tSheetDealCells = useTranslations("components.crm.sheetDealCells");
  const tJqlInput = useTranslations("components.spaces.jqlInput");
  const tIntake = useTranslations("common.intake");
  const t = useTranslations("components.spaces.sheetView");
  const tWorkStatus = useTranslations("common.workStatus");
  const statusText = (s: string | null | undefined): string => (isWorkStatus(s) ? tWorkStatus(s) : (s ?? ""));
  const tPriority = useTranslations("common.priority");
  const priorityText = (p: string | null | undefined): string => (isPriorityCode(p) ? tPriority(p) : (p ?? ""));
  const router = useRouter();
  const canManageSheets = useSpaceCan(spaceId)("sheet.manage");
  // Sửa ô = sửa việc của DÒNG đó: "issue.edit" (mọi việc) hoặc "issue.edit_own" khi là việc của mình (server vẫn kiểm).
  const canOn = useSpaceCanOn(spaceId);
  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Pagination — server-side paged query, preserve other search params on page change
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const pageRangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const pageRangeEnd = Math.min(page * pageSize, total);
  const hasPrevPage = page > 1;
  const hasNextPage = page * pageSize < total;

  function pageHref(targetPage: number): string {
    const next = new URLSearchParams(searchParams.toString());
    if (targetPage <= 1) next.delete("page");
    else next.set("page", String(targetPage));
    const qs = next.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  }

  // Sheet switcher + create
  const [sheetMenuOpen, setSheetMenuOpen] = useState(false);
  const [creatingSheet, setCreatingSheet] = useState(false);
  const [newSheetName, setNewSheetName] = useState("");
  const sheetMenuRef = useRef<HTMLDivElement>(null);

  // Edit mode state — JQL edit uses user's JQL, name edit uses template name
  const [editing, setEditing] = useState(false);
  const [editJql, setEditJql] = useState(userView.jql);
  const [editName, setEditName] = useState(sheet.name);
  const [previewItems, setPreviewItems] = useState<Item[] | null>(null);
  const [applyLoading, setApplyLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [jqlValid, setJqlValid] = useState(true);
  const [jqlError, setJqlError] = useState<string | null>(null);

  // Inline cell edit
  const [editingCell, setEditingCell] = useState<string | null>(null);

  // Column filter
  const [filterValues, setFilterValues] = useState<Record<string, Set<string>>>({});

  // Group by — per user
  const [groupBy, setGroupBy] = useState<string | null>(userView.groupBy ?? null);
  const [groupMenuOpen, setGroupMenuOpen] = useState(false);
  const groupMenuRef = useRef<HTMLDivElement>(null);

  // Popup của tiêu đề cột (lọc / menu "⋮") — mỗi lúc chỉ một popup; tự đóng khi bấm ra ngoài (sheet/sheet-header-cell).
  const [headerPopover, setHeaderPopover] = useState<{ col: string; kind: HeaderPopoverKind } | null>(null);

  // Sort
  // Sort — per user
  const parsedSort = JSON.parse(userView.sortConfig || "{}") as { field?: string; dir?: string };
  const [sortField, setSortField] = useState(parsedSort.field ?? "createdAt");
  const [sortDir, setSortDir] = useState(parsedSort.dir ?? "desc");

  // Column management
  const visibleKeys: string[] = JSON.parse(sheet.columns || "[]");
  const hiddenKeys: string[] = JSON.parse(sheet.hiddenColumns || "[]");
  const sheetColumnKeys = [...visibleKeys, ...hiddenKeys]; // all columns in this sheet
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const colMenuRef = useRef<HTMLDivElement>(null);
  const [manageColsOpen, setManageColsOpen] = useState(false);
  // Merge built-in + custom field columns
  const customFieldCols = customFields.map((cf) => ({
    key: `cf_${cf.id}`,
    label: cf.name,
    width: cf.type === "TEXT" || cf.type === "TEXTAREA" ? 150 : cf.type === "DATE" ? 100 : 90,
  }));
  const allColumnsWithCustom = [...ALL_COLUMNS(t, tSheetDealCells), ...customFieldCols];
  const activeCols = allColumnsWithCustom.filter((c) => visibleKeys.includes(c.key));

  // Column resize
  const [colWidths, setColWidths] = useState<Record<string, number>>(() => {
    const w: Record<string, number> = {};
    for (const c of allColumnsWithCustom) w[c.key] = c.width;
    return w;
  });
  const resizingRef = useRef<{ key: string; startX: number; startW: number } | null>(null);

  function handleResizeStart(e: React.MouseEvent, key: string) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = colWidths[key] ?? 100;
    // Min width = title text width (uppercase 11px semibold ~8px/char + tracking-wider ~1px/char) + cell padding
    const col = ALL_COLUMNS(t, tSheetDealCells).find((c) => c.key === key);
    const titleMinW = (col?.label.length ?? 3) * 9 + 20;
    resizingRef.current = { key, startX, startW };

    function onMove(ev: MouseEvent) {
      const diff = ev.clientX - startX;
      const newW = Math.max(titleMinW, startW + diff);
      setColWidths((prev) => ({ ...prev, [key]: newW }));
    }
    function onUp() {
      resizingRef.current = null;
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    }
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }

  // Sum-up row
  // Sum-up — per user
  const [showSumUp, setShowSumUp] = useState(userView.showSumUp);

  // Fullscreen
  const [fullPage, setFullPage] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Freeze columns
  const [frozenUpTo, setFrozenUpTo] = useState<string | null>(null);

  // Group by search
  const [groupSearch, setGroupSearch] = useState("");

  // Side panel
  const [panelItem, setPanelItem] = useState<Awaited<ReturnType<typeof getWorkItem>> | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelLoading, setPanelLoading] = useState(false);

  const openItemPanel = useCallback(async (id: string) => {
    setPanelLoading(true); setPanelOpen(true);
    try { setPanelItem(await getWorkItem(id)); }
    catch { setPanelOpen(false); }
    finally { setPanelLoading(false); }
  }, []);

  // Close dropdowns on click outside
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (sheetMenuOpen && sheetMenuRef.current && !sheetMenuRef.current.contains(e.target as Node)) setSheetMenuOpen(false);
      if (groupMenuOpen && groupMenuRef.current && !groupMenuRef.current.contains(e.target as Node)) setGroupMenuOpen(false);
      if (colMenuOpen && colMenuRef.current && !colMenuRef.current.contains(e.target as Node)) setColMenuOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [sheetMenuOpen, groupMenuOpen, colMenuOpen]);

  // JQL Apply (preview)
  async function handleApply() {
    setApplyLoading(true);
    try {
      const result = await previewJQL(spaceId, editJql);
      setPreviewItems(result as unknown as Item[]);
      setJqlValid(true);
      setJqlError(null);
    } catch (err) {
      setJqlValid(false);
      const msg = actionErrorMessage(err, t("invalidJQLQuery"));
      setJqlError(msg);
      toast.error(msg);
    } finally {
      setApplyLoading(false);
    }
  }

  // Save sheet changes
  async function handleSave() {
    setSaving(true);
    try {
      // Template: save name
      if (editName.trim() && editName !== sheet.name) {
        await updateSheet(sheet.id, { name: editName.trim() });
      }
      // Per-user: save JQL
      await updateUserView(sheet.id, { jql: editJql });
      toast.success(t("sheetSaved"));
      setEditing(false);
      setPreviewItems(null);
      router.refresh();
    } catch {
      toast.error(t("failedToSave"));
    } finally {
      setSaving(false);
    }
  }

  function handleCancelEdit() {
    setEditing(false);
    setEditJql(userView.jql);
    setEditName(sheet.name);
    setPreviewItems(null);
    setJqlValid(true);
  }

  // Inline cell edit
  async function handleEdit(workItemId: string, field: string, value: string) {
    setEditingCell(null);
    try {
      const data: Record<string, unknown> = {};
      if (field === "title") data.title = value;
      else if (field === "status") data.status = value;
      else if (field === "priority") data.priority = value;
      else if (field === "assigneeId") data.assigneeId = value || null;
      else if (field === "estimate") data.estimate = value ? parseFloat(value) : null;
      else if (field === "points") data.points = value ? parseInt(value) : 0;
      else if (field === "deadline") data.deadline = value || null;
      await updateWorkItem(workItemId, data);
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, t("khongLuuDuoc"))); }
  }

  // Cột deal: lưu patch thẳng (field đã whitelist ở updateWorkItem).
  async function handleDealEdit(workItemId: string, patch: Record<string, unknown>) {
    try {
      await updateWorkItem(workItemId, patch);
      router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, t("khongLuuDuoc"))); }
  }

  async function handleToggleColumn(key: string) {
    let newVisible: string[];
    let newHidden: string[];
    if (visibleKeys.includes(key)) {
      // Hide: move from visible to hidden
      newVisible = visibleKeys.filter((k) => k !== key);
      newHidden = [...hiddenKeys, key];
    } else {
      // Show: move from hidden to visible
      newVisible = [...visibleKeys, key];
      newHidden = hiddenKeys.filter((k) => k !== key);
    }
    try {
      await updateSheet(sheet.id, { columns: JSON.stringify(newVisible), hiddenColumns: JSON.stringify(newHidden) });
      router.refresh();
    } catch { toast.error(t("failed")); }
  }

  async function handleSortColumn(field: string) {
    let newField = field;
    let newDir = "desc";

    if (sortField === field) {
      if (sortDir === "desc") {
        // 1st click was desc → switch to asc
        newDir = "asc";
      } else {
        // 2nd click was asc → 3rd click clears sort
        newField = "createdAt";
        newDir = "desc";
      }
    }

    setSortField(newField);
    setSortDir(newDir);
    try {
      await updateUserView(sheet.id, { jql: `ORDER BY ${newField} ${newDir.toUpperCase()}` });
      router.refresh();
    } catch { toast.error(t("failed")); }
  }

  function handleFreezeUpTo(key: string) {
    setFrozenUpTo(frozenUpTo === key ? null : key);
    setHeaderPopover(null);
  }

  function handleHideColumn(key: string) {
    setHeaderPopover(null);
    if (LOCKED_COLUMNS.includes(key)) return;
    handleToggleColumn(key);
  }

  function handleAddColumn() {
    setHeaderPopover(null);
    setManageColsOpen(true);
  }

  async function handleRemoveColumn(key: string) {
    setHeaderPopover(null);
    if (LOCKED_COLUMNS.includes(key)) return;
    const newVisible = visibleKeys.filter((k) => k !== key);
    const newHidden = hiddenKeys.filter((k) => k !== key);
    try {
      await updateSheet(sheet.id, { columns: JSON.stringify(newVisible), hiddenColumns: JSON.stringify(newHidden) });
      router.refresh();
    } catch { toast.error(t("failed")); }
  }

  async function handleGroupBy(field: string | null) {
    setGroupBy(field);
    setGroupMenuOpen(false);
    try {
      await updateUserView(sheet.id, { groupBy: field });
      router.refresh();
    } catch { toast.error(t("failed")); }
  }

  async function handleRefresh() {
    router.refresh();
    toast.success(t("refreshed"));
  }

  function handleExportCSV() {
    const headers = activeCols.map((c) => c.label);
    const rows = displayItems.map((item) => activeCols.map((col) => {
      switch (col.key) {
        case "type": return item.workItemType?.name ?? "";
        case "key": return item.taskNumber ? `${spaceKey}-${item.taskNumber}` : "";
        case "summary": return item.title ?? "";
        case "dealValue": return item.dealValue != null ? String(item.dealValue) : "";
        case "stage": return item.stage?.name ?? "";
        case "customer": return item.customer?.name ?? "";
        case "probability": return item.probability != null ? `${item.probability}%` : "";
        case "description": return item.description ?? "";
        case "assignee": return item.assignee?.name ?? "";
        case "reporter": return item.reporter?.name ?? "";
        case "status": return item.status ?? "";
        case "priority": return item.priority ?? "";
        case "points": return String(item.points ?? "");
        case "estimate": return item.estimate ? `${item.estimate}h` : "";
        case "timeSpent": return item.timeSpent ? `${item.timeSpent}h` : "";
        case "timeRemaining": {
          const r = item.timeRemaining ?? (item.estimate ? Math.max(0, item.estimate - (item.timeSpent ?? 0)) : null);
          return r !== null ? `${r}h` : "";
        }
        case "deadline": return item.deadline ? new Date(item.deadline).toLocaleDateString("vi-VN") : "";
        case "epic": return item.parent?.title ?? "";
        case "sprint": return item.sprint?.name ?? "";
        case "updatedAt": return item.updatedAt ? new Date(item.updatedAt).toLocaleDateString("vi-VN") : "";
        case "createdAt": return item.createdAt ? new Date(item.createdAt).toLocaleDateString("vi-VN") : "";
        default: {
          if (col.key.startsWith("cf_")) {
            const cfId = col.key.slice(3);
            return item.customFieldValues?.find((v: { customField: { id: string }; value: string }) => v.customField.id === cfId)?.value ?? "";
          }
          return "";
        }
      }
    }));
    // toCsv: \u00F4 ch\u1EEF b\u1EAFt \u0111\u1EA7u b\u1EB1ng = + - @ \u0111\u01B0\u1EE3c th\u00EAm "'" \u2014 ch\u1EB7n ch\u00E8n c\u00F4ng th\u1EE9c Excel qua t\u00EAn vi\u1EC7c / kh\u00E1ch / tr\u01B0\u1EDDng tu\u1EF3 ch\u1EC9nh.
    const cells = [headers, ...rows].map((r) => r.map((c) => (typeof c === "number" || c == null ? c : String(c))));
    downloadCsv(`${sheet.name}.csv`, toCsv(cells));
    toast.success(t("exportedCSV"));
  }

  function handleFullPage() {
    if (!containerRef.current) return;
    if (!fullPage) {
      containerRef.current.requestFullscreen?.();
      setFullPage(true);
    } else {
      document.exitFullscreen?.();
      setFullPage(false);
    }
  }

  async function handleDelete() {
    if (sheet.isDefault) { toast.error(t("cannotDeleteDefaultSheet")); return; }
    if (!confirm(t("delete", { name: sheet.name }))) return;
    try { await deleteSheet(sheet.id); router.push(`/spaces/${spaceId}/sheets`); }
    catch { toast.error(t("failed")); }
  }

  async function handleCreateSheet() {
    if (!newSheetName.trim()) return;
    try {
      const newSheet = await createSheet({ name: newSheetName.trim(), spaceId });
      setNewSheetName(""); setCreatingSheet(false); setSheetMenuOpen(false);
      router.push(`/spaces/${spaceId}/sheets/${newSheet.id}`);
    } catch { toast.error(t("failed")); }
  }

  const rawItems = previewItems ?? items;

  // Get cell display value for filtering
  function getCellValue(item: Item, colKey: string): string {
    switch (colKey) {
      case "type": return item.workItemType?.name ?? "";
      case "key": return item.taskNumber ? `${spaceKey}-${item.taskNumber}` : "";
      case "summary": return item.title ?? "";
      case "dealValue": return item.dealValue != null ? String(item.dealValue) : "";
      case "stage": return item.stage?.name ?? "";
      case "customer": return item.customer?.name ?? "";
      case "assignee": return item.assignee?.name ?? UNASSIGNED_FILTER_VALUE;
      case "reporter": return item.reporter?.name ?? "";
      case "status": return item.status ?? "";
      case "priority": return item.priority ?? "";
      case "epic": return item.parent?.title ?? "";
      case "sprint": return item.sprint?.name ?? "";
      case "environment": return item.environment ?? "";
      case "severity": return item.severity ?? "";
      default: {
        if (colKey.startsWith("cf_")) {
          const cfId = colKey.slice(3);
          return item.customFieldValues?.find((v) => v.customField.id === cfId)?.value ?? "";
        }
        return "";
      }
    }
  }

  // Apply column filters
  const hasActiveFilters = Object.keys(filterValues).some((k) => filterValues[k].size > 0);
  const displayItems = hasActiveFilters
    ? rawItems.filter((item) =>
        Object.entries(filterValues).every(([colKey, allowed]) =>
          allowed.size === 0 || allowed.has(getCellValue(item, colKey))
        )
      )
    : rawItems;

  // Get unique values for a column (from raw items, not filtered)
  function getUniqueValues(colKey: string): string[] {
    const vals = new Set<string>();
    for (const item of rawItems) {
      const v = getCellValue(item, colKey);
      if (v) vals.add(v);
    }
    return [...vals].sort(naturalCompare);
  }

  // Lọc cột người (Assignee / Reporter): giá trị lọc là tên → tra avatar theo tên (thành viên + người trong dữ liệu).
  function getFilterLeading(colKey: string) {
    if (colKey !== "assignee" && colKey !== "reporter") return undefined;
    const avatarByName = new Map<string, string | null | undefined>(members.map((m) => [m.name, m.avatarUrl]));
    for (const item of rawItems) {
      const person = colKey === "assignee" ? item.assignee : item.reporter;
      if (person && !avatarByName.get(person.name)) avatarByName.set(person.name, person.avatarUrl);
    }
    return (name: string) => personFilterAvatar(name, avatarByName.get(name), colKey === "assignee" && name === UNASSIGNED_FILTER_VALUE);
  }

  // Nhãn hiển thị của giá trị lọc: giá trị lọc giữ mã (TODO, HIGH, chưa giao), chữ hiện ra theo ngôn ngữ người dùng.
  function getFilterLabel(colKey: string): ((value: string) => string) | undefined {
    switch (colKey) {
      case "assignee": return (v) => (v === UNASSIGNED_FILTER_VALUE ? t("unassigned") : v);
      case "status": return statusText;
      case "priority": return priorityText;
      default: return undefined;
    }
  }

  function toggleFilterValue(colKey: string, value: string) {
    setFilterValues((prev) => {
      const current = new Set(prev[colKey] ?? []);
      if (current.has(value)) current.delete(value);
      else current.add(value);
      return { ...prev, [colKey]: current };
    });
  }

  function clearColumnFilter(colKey: string) {
    setFilterValues((prev) => {
      const next = { ...prev };
      delete next[colKey];
      return next;
    });
  }

  function selectAllFilter(colKey: string) {
    const all = getUniqueValues(colKey);
    setFilterValues((prev) => ({ ...prev, [colKey]: new Set(all) }));
  }

  // Sum-up data
  const sumUpTotal = showSumUp ? displayItems.length : 0;

  function renderSumUpCell(colKey: string) {
    if (!showSumUp) return null;
    const total = displayItems.length;
    if (!total) return null;
    const dealSum = dealSumUp(displayItems, colKey);
    if (dealSum) return dealSum;

    switch (colKey) {
      case "summary":
        return <span className="font-semibold text-slate-700">{t("workItems", { total })}</span>;

      case "assignee": {
        const unique = new Set(displayItems.map((i) => i.assignee?.name).filter(Boolean));
        return <span className="font-medium text-slate-600">{unique.size}</span>;
      }

      case "status": {
        const counts: Record<string, number> = {};
        for (const item of displayItems) if (item.status) counts[item.status] = (counts[item.status] ?? 0) + 1;
        const statusOrder: readonly string[] = WORK_ITEM_STATUSES;
        return (
          <div className="flex flex-col gap-1 max-w-full overflow-hidden">
            {statusOrder.filter((k) => counts[k]).map((k) => {
              const v = counts[k];
              const pct = Math.round((v / total) * 100);
              return (
                <div key={k} className="flex items-center gap-1" title={`${v} ${statusText(k).toLowerCase()}`}>
                  <div className={`h-2 w-2 shrink-0 rounded-full ${statusDot(k)}`} />
                  <span className="text-[10px] text-slate-500 truncate">{pct}% {statusText(k)}</span>
                </div>
              );
            })}
          </div>
        );
      }

      case "priority": {
        const counts: Record<string, number> = {};
        for (const item of displayItems) counts[item.priority] = (counts[item.priority] ?? 0) + 1;
        const order = ["HIGH", "MEDIUM", "LOW"];
        return (
          <div className="flex flex-col gap-0.5">
            {order.filter((k) => counts[k]).map((k) => {
              const pi = PRIORITY_ICON[k];
              return (
                <div key={k} className="flex items-center gap-1">
                  <span className={`text-[12px] font-bold ${pi?.color ?? "text-slate-400"}`}>{pi?.icon}</span>
                  <span className="text-[10px] text-slate-500">{counts[k]}</span>
                </div>
              );
            })}
          </div>
        );
      }

      case "points":
        return <span className="font-semibold text-slate-700">{displayItems.reduce((s, i) => s + (i.points ?? 0), 0)}</span>;

      case "estimate": {
        const sum = displayItems.reduce((s, i) => s + (i.estimate ?? 0), 0);
        return sum ? <span className="font-semibold text-slate-700">{sum}h</span> : null;
      }

      case "timeSpent": {
        const sum = displayItems.reduce((s, i) => s + (i.timeSpent ?? 0), 0);
        return sum ? <span className="font-semibold text-blue-700">{sum}h</span> : null;
      }

      case "timeRemaining": {
        const sum = displayItems.reduce((s, i) => {
          const r = i.timeRemaining ?? (i.estimate ? Math.max(0, i.estimate - (i.timeSpent ?? 0)) : 0);
          return s + (r ?? 0);
        }, 0);
        return sum ? <span className="font-semibold text-amber-700">{sum}h</span> : null;
      }

      case "subtasks":
        return <span className="font-medium text-slate-600">{displayItems.reduce((s, i) => s + (i._count?.subtasks ?? 0), 0)}</span>;

      case "comments":
        return <span className="font-medium text-slate-600">{displayItems.reduce((s, i) => s + (i._count?.comments ?? 0), 0)}</span>;

      default: return null;
    }
  }

  // Groupable fields — columns in sheet + all fields
  const SHEET_GROUP_FIELDS = activeCols
    .filter((c) => ["type", "key", "status", "assignee", "priority", "epic", "sprint", "reporter", "environment", "severity"].includes(c.key))
    .map((c) => ({ key: c.key, label: c.label, icon: FIELD_ICONS[c.key] ?? "▣" }));
  const ALL_GROUP_FIELDS = ALL_COLUMNS(t, tSheetDealCells)
    .filter((c) => ["type", "key", "status", "assignee", "priority", "epic", "sprint", "reporter", "environment", "severity"].includes(c.key))
    .filter((c) => !SHEET_GROUP_FIELDS.some((s) => s.key === c.key))
    .map((c) => ({ key: c.key, label: c.label, icon: FIELD_ICONS[c.key] ?? "▣" }));

  // Group logic
  function getGroupValue(item: Item, field: string): string {
    switch (field) {
      case "status": return statusText(item.status);
      case "assignee": return item.assignee?.name ?? t("unassigned");
      case "priority": return priorityText(item.priority);
      case "epic": return item.parent?.title ?? t("nhomKhongEpic");
      case "type": return item.workItemType?.name ?? t("nhomKhongRoLoai");
      case "sprint": return item.sprint?.name ?? t("nhomKhongSprint");
      default: return "—";
    }
  }

  const groupedItems = groupBy
    ? displayItems.reduce((acc, item) => {
        const key = getGroupValue(item, groupBy);
        const group = acc.get(key) ?? [];
        group.push(item);
        acc.set(key, group);
        return acc;
      }, new Map<string, Item[]>())
    : null;

  // Frozen columns: compute which cols are frozen and their left offsets
  const frozenIdx = frozenUpTo ? activeCols.findIndex((c) => c.key === frozenUpTo) : -1;
  const frozenLeftOffsets: number[] = [];
  {
    let left = 40; // # column width
    for (let i = 0; i < activeCols.length; i++) {
      frozenLeftOffsets.push(left);
      left += colWidths[activeCols[i].key] ?? activeCols[i].width;
    }
  }

  function getFrozenStyle(colIdx: number): React.CSSProperties {
    if (colIdx > frozenIdx || frozenIdx < 0) return {};
    return { position: "sticky", left: frozenLeftOffsets[colIdx], zIndex: 10, backgroundColor: "inherit" };
  }

  const cell = "border border-slate-200 px-2.5 py-2 text-[12px] overflow-hidden whitespace-nowrap";
  const editableCell = `${cell} bg-white cursor-pointer hover:bg-blue-50/40 transition-colors`;
  const headerCell = "border border-slate-300 px-2.5 py-2 text-[11px] font-semibold uppercase tracking-wider";

  function renderCell(item: Item, colKey: string) {
    const editable = canOn("issue.edit", item);
    // Không sửa được việc này → ô hiển thị như ô chỉ đọc, bấm không mở ô sửa.
    const editCell = editable ? editableCell : cell;
    const startEdit = (k: string) => (editable ? () => setEditingCell(`${item.id}-${k}`) : undefined);
    const dealCell = renderDealCell(tSheetDealCells, item, colKey, { editingCell, setEditingCell, onEdit: handleDealEdit, options: dealOptions, cell, editableCell, readOnly: !editable });
    if (dealCell) return dealCell as React.ReactElement<{ className?: string; onClick?: () => void; children?: React.ReactNode }>;
    const pi = PRIORITY_ICON[item.priority];
    const key = item.taskNumber ? `${spaceKey}-${item.taskNumber}` : null;
    switch (colKey) {
      case "type": return <td key={colKey} className={`${cell} bg-slate-50 text-center`}><WorkItemTypeIcon type={item.workItemType} size={16} /></td>;
      case "key": return <td key={colKey} className={`${cell} bg-slate-50`}><button onClick={() => openItemPanel(item.id)} title={t("moSidePanel")} className="text-[11px] font-mono font-medium text-blue-600 hover:underline">{key}</button></td>;
      case "dealValue": return <td key={colKey} className={`${cell} text-right text-[12px] font-medium tabular-nums text-slate-700`}>{item.dealValue != null ? item.dealValue.toLocaleString("vi-VN") : <span className="text-slate-300">—</span>}</td>;
      case "stage": return <td key={colKey} className={`${cell} text-[12px]`}>{item.stage ? <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.stage.color }} /><span className="truncate">{item.stage.name}</span></span> : <span className="text-slate-300">—</span>}</td>;
      case "customer": return <td key={colKey} className={`${cell} text-[12px] text-slate-700`}><span className="block truncate">{item.customer?.name ?? <span className="text-slate-300">—</span>}</span></td>;
      case "probability": return <td key={colKey} className={`${cell} text-center text-[12px] text-slate-600`}>{item.probability != null ? `${item.probability}%` : <span className="text-slate-300">—</span>}</td>;
      case "summary": return (
        <td key={colKey} className={editCell} onClick={startEdit("summary")}>
          {editingCell === `${item.id}-summary` ? (
            <input autoFocus defaultValue={item.title}
              className="w-full h-6 rounded border border-blue-400 bg-white px-1.5 text-[12px] font-medium focus:outline-none focus:ring-1 focus:ring-blue-400"
              onBlur={(e) => { setEditingCell(null); if (e.target.value !== item.title) handleEdit(item.id, "title", e.target.value); }}
              onKeyDown={(e) => { if (e.key === "Enter") { (e.target as HTMLInputElement).blur(); } if (e.key === "Escape") setEditingCell(null); }} />
          ) : <span className="text-[12px] font-medium text-slate-800 truncate block">{item.title}</span>}
        </td>
      );
      case "description": return <td key={colKey} className={`${cell} bg-slate-50 text-[11px] text-slate-500 max-w-[200px] truncate`}>{item.description || <span className="text-slate-300">—</span>}</td>;
      case "assignee": return (
        <td key={colKey} className={`${editCell} relative ${editingCell === `${item.id}-assignee` ? "z-30 !overflow-visible" : ""}`} onClick={startEdit("assignee")}>
          {editingCell === `${item.id}-assignee` ? (
            <div className="absolute left-0 top-full z-40 mt-0.5 w-[200px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
              <button onClick={(e) => { e.stopPropagation(); handleEdit(item.id, "assigneeId", ""); }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-slate-400 hover:bg-slate-50">{t("unassigned")}</button>
              {members.map((m) => (
                <button key={m.id} onClick={(e) => { e.stopPropagation(); handleEdit(item.id, "assigneeId", m.id); }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-[12px] hover:bg-slate-50 ${item.assignee?.id === m.id ? "bg-blue-50 text-blue-700 font-medium" : "text-slate-700"}`}>
                  <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-500 text-[7px] font-bold text-white" />
                  {m.name}
                </button>
              ))}
            </div>
          ) : null}
          {/* Ô sửa được: bấm mở picker như cũ; chỉ xem → bấm người mở thẻ hồ sơ */}
          {item.assignee ? (
            <UserCardTrigger userId={editable ? null : item.assignee.id} name={item.assignee.name} className="group/user flex min-w-0 max-w-full items-center gap-1.5"><UserAvatar name={item.assignee.name} avatarUrl={item.assignee.avatarUrl} className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-blue-500 text-[7px] font-bold text-white" /><span className={`truncate text-[12px] ${editable ? "" : "group-hover/user:underline"}`}>{item.assignee.name}</span></UserCardTrigger>
          ) : <span className="text-slate-300">—</span>}
        </td>
      );
      case "reporter": return <td key={colKey} className={`${cell} bg-slate-50 text-[12px]`}>{item.reporter ? <UserCardTrigger userId={item.reporter.id} name={item.reporter.name} className="group/user flex min-w-0 max-w-full items-center gap-1.5"><UserAvatar name={item.reporter.name} avatarUrl={item.reporter.avatarUrl} className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-500 text-[7px] font-bold text-white" /><span className="truncate group-hover/user:underline">{item.reporter.name}</span></UserCardTrigger> : <span className="text-slate-300">—</span>}</td>;
      case "status": return (
        <td key={colKey} className={`${editCell} relative ${editingCell === `${item.id}-status` ? "z-30 !overflow-visible" : ""}`} onClick={startEdit("status")}>
          <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${WORK_ITEM_STATUS_BADGE[item.status] ?? ""}`}>{statusText(item.status)}</span>
          {editingCell === `${item.id}-status` && (
            <div className="absolute left-0 top-full z-40 mt-0.5 w-[140px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
              {SHEET_STATUSES.map((v) => ({ v, l: statusText(v) })).map((s) => (
                <button key={s.v} onClick={(e) => { e.stopPropagation(); handleEdit(item.id, "status", s.v); }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-[12px] hover:bg-slate-50 ${item.status === s.v ? "bg-blue-50 text-blue-700 font-medium" : "text-slate-700"}`}>
                  <span className={`inline-flex rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${WORK_ITEM_STATUS_BADGE[s.v] ?? ""}`}>{s.l}</span>
                </button>
              ))}
            </div>
          )}
        </td>
      );
      case "priority": return (
        <td key={colKey} className={`${editCell} text-center relative ${editingCell === `${item.id}-pri` ? "z-30 !overflow-visible" : ""}`} onClick={startEdit("pri")}>
          <span className={`text-[14px] font-bold ${pi?.color ?? "text-slate-300"}`}>{pi?.icon ?? "—"}</span>
          {editingCell === `${item.id}-pri` && (
            <div className="absolute left-0 top-full z-40 mt-0.5 w-[120px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
              {SHEET_PRIORITIES.map((v) => ({ v, icon: PRIORITY_ICON[v].icon, color: PRIORITY_ICON[v].color, l: priorityText(v) })).map((p) => (
                <button key={p.v} onClick={(e) => { e.stopPropagation(); handleEdit(item.id, "priority", p.v); }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-[12px] hover:bg-slate-50 ${item.priority === p.v ? "bg-blue-50 font-medium" : "text-slate-700"}`}>
                  <span className={`text-[14px] font-bold ${p.color}`}>{p.icon}</span>
                  {p.l}
                </button>
              ))}
            </div>
          )}
        </td>
      );
      case "points": return (
        <td key={colKey} className={editCell} onClick={startEdit("pts")}>
          {editingCell === `${item.id}-pts` ? (
            <input type="number" inputMode="decimal" autoFocus defaultValue={item.points}
              className="w-full h-6 rounded border border-blue-400 bg-white px-1.5 text-[12px] focus:outline-none focus:ring-1 focus:ring-blue-400"
              onBlur={(e) => handleEdit(item.id, "points", e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleEdit(item.id, "points", (e.target as HTMLInputElement).value); if (e.key === "Escape") setEditingCell(null); }} />
          ) : <span className="text-[12px]">{item.points || <span className="text-slate-300">—</span>}</span>}
        </td>
      );
      case "estimate": return (
        <td key={colKey} className={editCell} onClick={startEdit("est")}>
          {editingCell === `${item.id}-est` ? (
            <input type="number" inputMode="decimal" step="0.5" autoFocus defaultValue={item.estimate ?? ""}
              className="w-full h-6 rounded border border-blue-400 bg-white px-1.5 text-[12px] focus:outline-none focus:ring-1 focus:ring-blue-400"
              onBlur={(e) => handleEdit(item.id, "estimate", e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") handleEdit(item.id, "estimate", (e.target as HTMLInputElement).value); if (e.key === "Escape") setEditingCell(null); }} />
          ) : <span className="text-[12px]">{item.estimate ? `${item.estimate}h` : <span className="text-slate-300">—</span>}</span>}
        </td>
      );
      case "timeSpent": return (
        <td key={colKey} className={`${cell} bg-slate-50 text-[12px]`}>
          {item.timeSpent ? <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[11px] font-medium text-blue-700">{item.timeSpent}h</span> : <span className="text-slate-300">—</span>}
        </td>
      );
      case "timeRemaining": {
        const remaining = item.timeRemaining ?? (item.estimate ? Math.max(0, item.estimate - (item.timeSpent ?? 0)) : null);
        return (
          <td key={colKey} className={`${cell} bg-slate-50 text-[12px]`}>
            {remaining !== null ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">{remaining}h</span> : <span className="text-slate-300">—</span>}
          </td>
        );
      }
      case "deadline": return (
        <td key={colKey} className={editCell} onClick={startEdit("deadline")}>
          {editingCell === `${item.id}-deadline` ? (
            <input type="date" autoFocus defaultValue={item.deadline ? new Date(item.deadline).toISOString().split("T")[0] : ""}
              className="w-full h-6 rounded border border-blue-400 bg-white px-1.5 text-[11px] focus:outline-none focus:ring-1 focus:ring-blue-400"
              onBlur={(e) => handleEdit(item.id, "deadline", e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") setEditingCell(null); }} />
          ) : <span className="text-[11px]">{item.deadline ? new Date(item.deadline).toLocaleDateString("vi-VN") : <span className="text-slate-300">—</span>}</span>}
        </td>
      );
      case "epic": return <td key={colKey} className={`${cell} bg-slate-50`}>{item.parent ? <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-700 truncate">{item.parent.title}</span> : <span className="text-slate-300">—</span>}</td>;
      case "sprint": return <td key={colKey} className={`${cell} bg-slate-50 text-[11px]`}>{item.sprint?.name ?? <span className="text-slate-300">—</span>}</td>;
      case "environment": return <td key={colKey} className={`${cell} bg-slate-50 text-[11px]`}>{item.environment ?? <span className="text-slate-300">—</span>}</td>;
      case "severity": return <td key={colKey} className={`${cell} bg-slate-50 text-[11px]`}>{item.severity ?? <span className="text-slate-300">—</span>}</td>;
      case "subtasks": return <td key={colKey} className={`${cell} bg-slate-50 text-center text-[11px]`}>{item._count.subtasks || <span className="text-slate-300">—</span>}</td>;
      case "comments": return <td key={colKey} className={`${cell} bg-slate-50 text-center text-[11px]`}>{item._count.comments || <span className="text-slate-300">—</span>}</td>;
      case "updatedAt": return <td key={colKey} className={`${cell} bg-slate-50 text-[11px] text-slate-400`}>{formatDate(item.updatedAt)}</td>;
      case "createdAt": return <td key={colKey} className={`${cell} bg-slate-50 text-[11px] text-slate-400`}>{formatDate(item.createdAt)}</td>;
      default: {
        // Custom field columns (key starts with cf_)
        if (colKey.startsWith("cf_")) {
          const cfId = colKey.slice(3);
          const cfValue = item.customFieldValues?.find((v) => v.customField.id === cfId);
          return (
            <td key={colKey} className={`${cell} bg-slate-50 text-[12px] text-slate-600`}>
              {cfValue?.value ?? <span className="text-slate-300">—</span>}
            </td>
          );
        }
        return <td key={colKey} className={`${cell} bg-slate-50`}>—</td>;
      }
    }
  }

  function renderRow(item: Item, idx: number) {
    return (
      <tr key={item.id} className="group hover:bg-slate-50/60 transition-colors">
        <td className={`${cell} bg-slate-50 text-center text-[11px] text-slate-400 font-mono`}
          style={frozenIdx >= 0 ? { position: "sticky", left: 0, zIndex: 5, backgroundColor: "#f8fafc" } : {}}>{idx + 1}</td>
        {activeCols.map((col, colIdx) => {
          const td = renderCell(item, col.key);
          if (colIdx > frozenIdx || frozenIdx < 0) return td;
          // Clone td with frozen styles
          const frozenStyle = getFrozenStyle(colIdx);
          const isBorder = colIdx === frozenIdx;
          return (
            <td key={col.key} className={`${td?.props?.className ?? ""} ${isBorder ? "border-r-2 border-r-blue-300" : ""}`}
              style={{ ...frozenStyle, backgroundColor: "#fff" }}
              onClick={td?.props?.onClick}>
              {td?.props?.children}
            </td>
          );
        })}
      </tr>
    );
  }

  return (
    <div ref={containerRef} className={`space-y-0 ${fullPage ? "fixed inset-0 z-50 bg-white overflow-auto" : ""}`}>
      {/* ─── Header: 2 rows like Jira ───────────────────────── */}
      <div className="border-b border-slate-200">
        {/* Row 1: Sheets button (left) | action icons (right) */}
        <div className="flex items-center justify-between px-4 pt-2 pb-1">
          {/* Sheet switcher */}
          <div className="relative" ref={sheetMenuRef}>
            <button onClick={() => setSheetMenuOpen(!sheetMenuOpen)}
              className="flex items-center gap-1.5 rounded border border-slate-200 bg-white px-2.5 py-1 text-[13px] font-medium text-slate-700 hover:bg-slate-50">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><rect x="2" y="2" width="12" height="12" rx="1" /><path d="M2 6h12M6 2v12" /></svg>
              {t("sheets")}
            </button>
            {sheetMenuOpen && (
              <div className="absolute left-0 top-full z-30 mt-1 w-[260px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                {sheets.map((sh) => (
                  <Link key={sh.id} href={`/spaces/${spaceId}/sheets/${sh.id}`} onClick={() => setSheetMenuOpen(false)}
                    className={`flex items-center gap-2 px-3 py-2 text-[13px] ${sh.id === sheet.id ? "font-semibold text-blue-700 bg-blue-50" : "text-slate-700 hover:bg-slate-50"}`}>
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><rect x="2" y="2" width="12" height="12" rx="1" /><path d="M2 6h12M6 2v12" /></svg>
                    <span className="flex-1 truncate">{sh.name}</span>
                    {sh.isDefault && <span className="text-[9px] text-slate-400 uppercase">{t("default")}</span>}
                  </Link>
                ))}
                {creatingSheet ? (
                  <div className="border-t border-slate-100 px-3 py-2 space-y-2">
                    <input autoFocus placeholder={t("sheetName")} value={newSheetName} onChange={(e) => setNewSheetName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") handleCreateSheet(); if (e.key === "Escape") setCreatingSheet(false); }}
                      className="w-full h-7 rounded border border-slate-200 px-2 text-[12px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
                    <div className="flex gap-2">
                      <button onClick={handleCreateSheet} disabled={!newSheetName.trim()} className="rounded bg-blue-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-40">{t("create")}</button>
                      <button onClick={() => setCreatingSheet(false)} className="text-[11px] text-slate-500">{t("cancel")}</button>
                    </div>
                  </div>
                ) : canManageSheets && (
                  <button onClick={() => setCreatingSheet(true)}
                    className="flex w-full items-center gap-2 border-t border-slate-100 px-3 py-2 text-[13px] text-blue-600 hover:bg-slate-50">
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                    {t("createSheet")}
                  </button>
                )}
              </div>
            )}
          </div>

          {toolbarExtra && <div className="mr-auto ml-2 flex items-center gap-2">{toolbarExtra}</div>}

          {/* Row 1 right */}
          <div className="flex items-center gap-0.5">
            {editing ? (
              <>
                <button onClick={handleCancelEdit} className="rounded-md border border-slate-200 px-3 py-1 text-[12px] font-medium text-slate-600 hover:bg-slate-50">{t("cancel")}</button>
                <button onClick={handleSave} disabled={saving}
                  className="ml-1 rounded-md bg-blue-600 px-3 py-1 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                  {saving ? t("saving") : t("save")}
                </button>
              </>
            ) : (
              <>
                {canManageSheets && <TooltipIcon label={t("editSheet")} onClick={() => setEditing(true)} className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4L16.5 3.5z" /></svg>
                </TooltipIcon>}
                <TooltipIcon label={t("export")} onClick={handleExportCSV} className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" /></svg>
                </TooltipIcon>
                <TooltipIcon label={t("enterFullPage")} onClick={handleFullPage} className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>
                </TooltipIcon>
                {!sheet.isDefault && (
                  <TooltipIcon label={t("deleteSheet")} onClick={handleDelete} className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-500">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2" /></svg>
                  </TooltipIcon>
                )}
              </>
            )}
          </div>
        </div>

        {/* Row 2: Sheet name (left) | toolbar (right) */}
        <div className="flex items-center justify-between px-4 pb-2">
          {/* Sheet name */}
          <div className="flex items-center gap-2">
            {editing ? (
              <input autoFocus value={editName} onChange={(e) => setEditName(e.target.value)}
                className="text-[15px] font-bold text-slate-900 border-b-2 border-blue-500 bg-transparent focus:outline-none w-[200px]" />
            ) : (
              <h2 className="text-[15px] font-bold text-slate-900">{sheet.name}</h2>
            )}
          </div>

          {/* Toolbar icons (hidden in edit mode) */}
          {!editing && (
          <div className="flex items-center gap-0.5">
            {/* Refresh */}
            <TooltipIcon label={t("refreshTable")} onClick={handleRefresh} className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M1 4v6h6M23 20v-6h-6" /><path d="M20.49 9A9 9 0 005.64 5.64L1 10m22 4l-4.64 4.36A9 9 0 013.51 15" /></svg>
            </TooltipIcon>
            {/* Sum-up */}
            <TooltipIcon label={t("sumUp")} onClick={() => { const next = !showSumUp; setShowSumUp(next); updateUserView(sheet.id, { showSumUp: next }); }}
              className={`rounded p-1.5 ${showSumUp ? "bg-blue-50 text-blue-600" : "text-slate-400 hover:bg-slate-100 hover:text-slate-600"}`}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M18 4H6l5 7-5 7h12" /></svg>
            </TooltipIcon>

            <div className="h-4 w-px bg-slate-200 mx-0.5" />

            {/* Grouping dropdown */}
            <div className="relative" ref={groupMenuRef}>
              <TooltipIcon label={t("grouping")} onClick={() => { setGroupMenuOpen(!groupMenuOpen); setGroupSearch(""); }}
                className={`rounded p-1.5 ${groupBy ? "bg-blue-50 text-blue-600" : "text-slate-400 hover:bg-slate-100 hover:text-slate-600"}`}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M3 6h18M3 12h12M3 18h6" /></svg>
              </TooltipIcon>
              {groupMenuOpen && (
                <div className="absolute right-0 top-full z-30 mt-1 w-[250px] max-h-[400px] overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                  {/* Search */}
                  <div className="sticky top-0 bg-white px-3 py-2 border-b border-slate-100">
                    <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2 py-1.5">
                      <span className="text-[13px] text-slate-400">{t("groupBy")}</span>
                      <input autoFocus value={groupSearch} onChange={(e) => setGroupSearch(e.target.value)}
                        className="flex-1 bg-transparent text-[13px] focus:outline-none" />
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="text-slate-400 shrink-0"><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" /></svg>
                    </div>
                  </div>
                  {/* None */}
                  <button onClick={() => handleGroupBy(null)}
                    className={`flex w-full items-center gap-2 px-3 py-2 text-[13px] ${!groupBy ? "text-blue-600 bg-blue-50 font-medium" : "text-slate-700 hover:bg-slate-50"}`}>
                    {t("none")}
                  </button>
                  {/* Columns in sheet */}
                  {SHEET_GROUP_FIELDS.filter((f) => !groupSearch || f.label.toLowerCase().includes(groupSearch.toLowerCase())).length > 0 && (
                    <>
                      <div className="px-3 py-1.5 text-[10px] font-semibold text-slate-400 uppercase">{t("columnsInSheet")}</div>
                      {SHEET_GROUP_FIELDS.filter((f) => !groupSearch || f.label.toLowerCase().includes(groupSearch.toLowerCase())).map((f) => (
                        <button key={f.key} onClick={() => handleGroupBy(f.key)}
                          className={`flex w-full items-center gap-2 px-3 py-2 text-[13px] ${groupBy === f.key ? "text-blue-600 bg-blue-50 font-medium" : "text-slate-700 hover:bg-slate-50"}`}>
                          <span className="text-[11px] text-slate-400 w-4 text-center">{f.icon}</span>
                          {f.label}
                        </button>
                      ))}
                    </>
                  )}
                  {/* All fields and data */}
                  {ALL_GROUP_FIELDS.filter((f) => !groupSearch || f.label.toLowerCase().includes(groupSearch.toLowerCase())).length > 0 && (
                    <>
                      <div className="px-3 py-1.5 text-[10px] font-semibold text-slate-400 uppercase">{t("allFieldsAndData")}</div>
                      {ALL_GROUP_FIELDS.filter((f) => !groupSearch || f.label.toLowerCase().includes(groupSearch.toLowerCase())).map((f) => (
                        <button key={f.key} onClick={() => handleGroupBy(f.key)}
                          className={`flex w-full items-center gap-2 px-3 py-2 text-[13px] ${groupBy === f.key ? "text-blue-600 bg-blue-50 font-medium" : "text-slate-700 hover:bg-slate-50"}`}>
                          <span className="text-[11px] text-slate-400 w-4 text-center">{f.icon}</span>
                          {f.label}
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
            {/* Columns toggle dropdown */}
            <div className="relative" ref={colMenuRef}>
              <TooltipIcon label={t("columns")} onClick={() => setColMenuOpen(!colMenuOpen)}
                className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M9 3v18M15 3v18" /></svg>
              </TooltipIcon>
              {colMenuOpen && (
                <div className="absolute right-0 top-full z-30 mt-1 w-[180px] max-h-[300px] overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                  <div className="px-3 py-1.5 text-[10px] font-semibold text-slate-400 uppercase">{t("showHideColumns")}</div>
                  {allColumnsWithCustom.filter((c) => sheetColumnKeys.includes(c.key)).map((col) => (
                    <label key={col.key} className="flex items-center gap-2 px-3 py-1.5 text-[12px] text-slate-700 hover:bg-slate-50 cursor-pointer">
                      <input type="checkbox" checked={visibleKeys.includes(col.key)} onChange={() => handleToggleColumn(col.key)}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600" />
                      {col.label}
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
          )}
        </div>
      </div>

      {/* ─── JQL bar (only in edit mode) ──────────────────── */}
      {editing && (
        <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2">
          <span className="shrink-0 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-600">JQL</span>
          <JQLInput
            value={editJql}
            onChange={(v) => { setEditJql(v); setJqlValid(true); setJqlError(null); }}
            onApply={handleApply}
            fields={buildJQLFields(tJqlInput, { workItemTypes, members, epics, intakeLabel: (intake) => tIntake(`label.${intake}`) })}
            valid={jqlValid}
            error={jqlError}
          />
          <button className="rounded-full p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-600" title={t("jQLSyntaxHelp")} aria-label={t("jQLSyntaxHelp")}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="10" /><path d="M9.09 9a3 3 0 015.83 1c0 2-3 3-3 3M12 17h.01" /></svg>
          </button>
          <button onClick={handleApply} disabled={applyLoading}
            className="rounded-md bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            {applyLoading ? "..." : t("apply")}
          </button>
        </div>
      )}

      {/* ─── Data table ─────────────────────────────────────── */}
      <div className="overflow-x-auto overflow-y-visible">
        <table className="border-collapse w-full" style={{ tableLayout: "fixed" }}>
          <colgroup>
            <col style={{ width: 40 }} />
            {activeCols.map((col) => (
              <col key={col.key} style={{ width: colWidths[col.key] ?? col.width, minWidth: col.label.length * 9 + 20 }} />
            ))}
          </colgroup>
          <thead className="relative z-20">
            <tr className="bg-slate-100">
              <th className={`${headerCell} text-center text-slate-500 w-10`} style={frozenIdx >= 0 ? { position: "sticky", left: 0, zIndex: 10, backgroundColor: "inherit" } : {}}>#</th>
              {activeCols.map((col, colIdx) => {
                const frozen = getFrozenStyle(colIdx);
                const isLocked = LOCKED_COLUMNS.includes(col.key);
                return (
                  <SheetHeaderCell key={col.key} column={col} baseClassName={headerCell}
                    style={{ minWidth: col.label.length * 9 + 20, width: colWidths[col.key] ?? col.width, ...frozen, backgroundColor: frozen.position ? "#f1f5f9" : undefined }}
                    isFrozenBorder={colIdx === frozenIdx} isFrozenHere={frozenUpTo === col.key} isLocked={isLocked}
                    sortDir={sortField === col.key ? (sortDir === "asc" ? "asc" : "desc") : null}
                    filterSelected={filterValues[col.key]} getFilterValues={() => getUniqueValues(col.key)}
                    getFilterLeading={getFilterLeading(col.key)} getFilterLabel={getFilterLabel(col.key)}
                    openPopover={headerPopover?.col === col.key ? headerPopover.kind : null}
                    onOpenPopover={(kind) => setHeaderPopover(kind ? { col: col.key, kind } : null)}
                    actions={{
                      sort: () => handleSortColumn(col.key),
                      toggleFilterValue: (value) => toggleFilterValue(col.key, value),
                      selectAllFilter: () => selectAllFilter(col.key),
                      clearFilter: () => clearColumnFilter(col.key),
                      freeze: () => handleFreezeUpTo(col.key),
                      hide: () => handleHideColumn(col.key),
                      addColumn: handleAddColumn,
                      remove: () => handleRemoveColumn(col.key),
                      resizeStart: (e) => handleResizeStart(e, col.key),
                    }} />
                );
              })}
            </tr>
          </thead>
          <tbody>
            {/* Sum-up row — right below header like Jira */}
            {showSumUp && sumUpTotal > 0 && (
              <tr className="bg-slate-50/80 border-b-2 border-slate-200">
                <td className={`${cell} bg-slate-50/80 text-center`}>
                  <span className="text-[10px] font-bold text-slate-400">Σ</span>
                </td>
                {activeCols.map((col) => (
                  <td key={col.key} className={`${cell} bg-slate-50/80 text-[11px]`}>
                    {renderSumUpCell(col.key)}
                  </td>
                ))}
              </tr>
            )}
            {displayItems.length === 0 ? (
              <tr><td colSpan={activeCols.length + 1} className="py-12 text-center text-[13px] text-slate-400">{t("noItemsMatchThisQuery")}</td></tr>
            ) : groupedItems ? (
              [...groupedItems.entries()].map(([groupName, groupItems]) => (
                <GroupSection key={groupName} label={groupName} count={groupItems.length}>
                  {groupItems.map((item, i) => renderRow(item, i))}
                </GroupSection>
              ))
            ) : (
              displayItems.map((item, i) => renderRow(item, i))
            )}
          </tbody>
        </table>
      </div>

      {/* ─── Pagination footer ──────────────────────────────── */}
      {total > pageSize && (
        <div className="flex items-center justify-between border-t border-slate-200 px-4 py-2.5">
          <span className="text-[12px] text-slate-500">
            {t("hienThi", { pageRangeStart, pageRangeEnd, total })}
          </span>
          <div className="flex items-center gap-2">
            <span className="text-[12px] text-slate-400">
              {t("trang", { page, totalPages })}
            </span>
            {hasPrevPage ? (
              <Link href={pageHref(page - 1)}
                className="rounded border border-slate-200 bg-white px-3 py-1 text-[12px] font-medium text-slate-700 hover:bg-slate-50">
                {t("truoc")}
              </Link>
            ) : (
              <span className="cursor-not-allowed rounded border border-slate-100 bg-slate-50 px-3 py-1 text-[12px] font-medium text-slate-300">
                {t("truoc")}
              </span>
            )}
            {hasNextPage ? (
              <Link href={pageHref(page + 1)}
                className="rounded border border-slate-200 bg-white px-3 py-1 text-[12px] font-medium text-slate-700 hover:bg-slate-50">
                {t("sau")}
              </Link>
            ) : (
              <span className="cursor-not-allowed rounded border border-slate-100 bg-slate-50 px-3 py-1 text-[12px] font-medium text-slate-300">
                {t("sau")}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Side panel */}
      <SidePanel open={panelOpen} onClose={() => { setPanelOpen(false); setPanelItem(null); }} width="w-full sm:w-[45vw] sm:min-w-[480px]"
        title={panelItem ? (
          <ItemPanelBreadcrumb
            item={panelItem as unknown as Parameters<typeof ItemPanelBreadcrumb>[0]["item"]}
            epics={epics.map((e) => ({ id: e.id, title: e.title }))}
            spaceId={spaceId}
            spaceKey={spaceKey}
            onOpenItem={openItemPanel}
          />
        ) : ""}>
        {panelLoading ? (
          <div className="p-5 space-y-4"><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-32 animate-pulse rounded-lg bg-slate-100" /></div>
        ) : panelItem ? (
          <Suspense fallback={<div className="p-5 space-y-4"><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-32 animate-pulse rounded-lg bg-slate-100" /></div>}>
            <WorkItemDetailPanel item={panelItem as unknown as Parameters<typeof WorkItemDetailPanel>[0]["item"]} members={members} epics={epics.map((e) => ({ id: e.id, title: e.title }))} workItemTypes={workItemTypes} spaceId={spaceId} spaceKey={spaceKey} onOpenItem={openItemPanel}
              onDeleted={() => { setPanelOpen(false); setPanelItem(null); }} />
          </Suspense>
        ) : null}
      </SidePanel>

      {/* Manage columns modal */}
      {manageColsOpen && (
        <ManageColumnsModal
          visibleKeys={sheetColumnKeys}
          customFields={customFields}
          onClose={() => setManageColsOpen(false)}
          onSave={async (keys) => {
            setManageColsOpen(false);
            try {
              // New columns go to visible, removed columns gone from both
              const newVisible = keys.filter((k) => visibleKeys.includes(k) || !hiddenKeys.includes(k));
              const newHidden = keys.filter((k) => hiddenKeys.includes(k) && !visibleKeys.includes(k));
              await updateSheet(sheet.id, { columns: JSON.stringify(newVisible), hiddenColumns: JSON.stringify(newHidden) });
              router.refresh();
            } catch { toast.error(t("failed")); }
          }}
        />
      )}
    </div>
  );
}
