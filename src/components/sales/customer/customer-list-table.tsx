"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { Check, Columns3 } from "lucide-react";
import type { CustomerListMetric } from "@/actions/crm-customer-metrics";
import { CustomSelect } from "@/components/custom-select";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import { personOption } from "@/components/ui/person-option";
import { matchesCustomerPic, type PicPerson } from "@/lib/crm/customer-pic-filter";
import { MONEY_CELL, formatVnDate } from "@/components/sales/customer/customer-format";
import { formatMoneyPlain } from "@/lib/sales/money";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import type { LeadOptions } from "@/actions/crm-leads";
import { Popover } from "@/components/feedback/popover";
import type { CustomerPageView } from "@/lib/crm/customer-profile";
import {
  CUSTOMER_SORTS,
  NONE,
  clearCustomerFilters,
  customerFilterCount,
  customerListCodec,
  hasCustomerFilter,
  selectCustomerPreset,
  syncFollowUpPreset,
  type CustomerListQuery,
  type CustomerSort,
} from "@/lib/crm/customer-list-query";
import { useUrlState } from "@/hooks/use-url-state";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import {
  availableCustomerColumns,
  customFieldIdOfColumn,
  customerColumnsChanged,
  customerColumnsStorageKey,
  formatCustomFieldCell,
  parseCustomerColumnPrefs,
  setCustomerColumnVisible,
  visibleCustomerColumns,
  type CustomerColumnDef,
  type CustomerColumnPrefs,
} from "@/lib/crm/customer-list-columns";
import type { CustomerCan } from "@/lib/crm/customer-permissions";
import { buildSheetColumns, splitTags, type SheetLookups } from "@/lib/crm/customer-sheet-model";
import { CustomerSheet } from "@/components/crm/customer-sheet/customer-sheet";
import { CustomerViewSwitch } from "@/components/crm/customer-page-tabs";
import { sortNamesVi } from "@/lib/crm/customer-group-model";
import { openableLink } from "@/lib/crm/customer-links";
import { useRowCursor } from "@/components/os/use-row-cursor";
import { FilterButton, FilterPanel } from "@/components/os/filter-panel";
import { profileStatusLabelKey } from "@/lib/crm/customer-catalog-model";
import { StatusChip, StatusDot } from "@/components/crm/status-chip";
import {
  CUSTOMER_PRESETS,
  DEAL_FILTER_OPTIONS,
  TOUCH_FILTER_OPTIONS,
  followUpStatusIds,
  matchesCustomerPreset,
  matchesCustomerSearch,
  matchesDealFilter,
  matchesRefFilters,
  matchesTouchFilter,
  presetSortsByOldestTouch,
  type DealFilter,
  type TouchFilter,
} from "@/lib/crm/customer-list-filter";
import { useTranslations } from "next-intl";
import { LIB_FORMAT_NS } from "@/components/i18n/lib-format";
import { useAppLocale } from "@/components/i18n/use-format";

// Danh sách khách hàng "khách là trung tâm": chỉ số từng khách (deal mở + doanh thu dự kiến, việc tới hạn, tương tác gần
// nhất). OGS-57: view sẵn (Tất cả / Active / Pitching–Dealing contract cần follow up / Thiếu PIC), tìm theo tên, mã KH, Mã
// cũ, công ty, email, SĐT; lọc PIC, Trạng thái hồ sơ, Ngành, Nguồn lead, Deal mở, Tương tác gần nhất. OGS-133: PIC / Trạng thái / Ngành /
// Nguồn lead chọn nhiều (ô tick, khớp bất kỳ giá trị); tab "Cần liên hệ lại" = ô Trạng thái tick sẵn Pitching + Dealing contract.
// View sẵn + bộ lọc + sắp xếp + kiểu xem giữ trên URL (?preset=…&f=…&sort=…&pic=…&src=…&st=…&ind=…&view=… —
// src/lib/crm/customer-list-query.ts) bằng useUrlState (replaceState, không gọi lại server, Back / copy link giữ đúng danh sách — OGS-63).

export interface CustomerListItem {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  tags: string | null;
  createdAt: Date | string;
  owner: { id: string; name: string } | null;
  code?: string | null;
  leadSource?: { id: string; name: string; color: string } | null;
  address?: string | null;
  notes?: string | null;
  country?: string | null;
  province?: string | null;
  startDate?: Date | string | null;
  referrer?: { id: string; name: string } | null;
  strengths?: string | null;
  weaknesses?: string | null;
  /** EXC-2191: Nhóm khách, Stage khách hàng (khách chưa xếp → stage đầu), Product line đã dùng. */
  customerGroupId?: string | null;
  customerStageId?: string | null;
  productLines?: { productId: string; product?: { name: string } | null }[];
  /** EXC-2195 — Link Facebook / Link Google Maps. */
  facebookUrl?: string | null;
  googleMapsUrl?: string | null;
  /** OGS-57 — Ngành, Trạng thái hồ sơ (id danh mục; tên lấy từ leadOptions). OGS-93: Mã cũ không còn hiện. */
  industryId?: string | null;
  profileStatusId?: string | null;
}

/** Trường tuỳ chỉnh của khách (định nghĩa) — 1 cột "cf:<id>" trong menu Cột. */
export interface CustomerListCustomField {
  id: string;
  name: string;
  type: string;
  /** Lựa chọn (JSON mảng chuỗi) của trường chọn — ô chọn trong Sheet. */
  options?: string | null;
}

/** Chế độ Sheet (EXC-2027): danh mục cho ô chọn, quyền sửa từng khách, tải lại sau khi lưu. */
export interface CustomerSheetConfig {
  lookups: SheetLookups;
  /** Người cho ô PIC (có avatar) — thành viên space, không bot / admin. */
  people: readonly { id: string; name: string; avatarUrl?: string | null }[];
  canOn: (customer: CustomerListItem) => CustomerCan;
  onSaved: () => void;
}

const SORTS = CUSTOMER_SORTS;
type Sort = CustomerSort;

const EMPTY: CustomerListMetric = { openDeals: 0, expectedOpen: 0, lastInteractionAt: null, dueTasks: 0 };

/** Ngày lịch VN "YYYY-MM-DD" của 1 thời điểm ISO. */
const vnYmdOf = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

function lastTouch(m: CustomerListMetric): string | null {
  return m.lastInteractionAt ? vnYmdOf(m.lastInteractionAt) : null;
}

interface CustomerListTableProps {
  spaceId: string;
  customers: CustomerListItem[];
  metrics: Record<string, CustomerListMetric>;
  /** "YYYY-MM-DD" hôm nay giờ VN. */
  today: string;
  search: string;
  onOpen: (id: string) => void;
  /** Người xem thấy chỉ số deal — false: ẩn cột / lọc Deal mở (server đã không tính). */
  showSales?: boolean;
  /** Nút Thêm khách cho màn "Chưa có dữ liệu" — chỉ truyền khi người xem có quyền tạo. */
  emptyAction?: ReactNode;
  /** Xoá ô tìm kiếm (nằm ở trang cha) khi bấm "Xoá bộ lọc". */
  onClearSearch?: () => void;
  /** Nguồn lead + nhóm khách cho bộ lọc / cột. */
  leadOptions?: LeadOptions;
  /** Báo id các khách đang hiện (Export Excel theo bộ lọc). */
  onVisibleChange?: (ids: string[]) => void;
  /** Có → cột checkbox chọn nhiều (xoá hàng loạt). Khách không chọn được (thiếu quyền xoá) → ô bị khoá. */
  selection?: CustomerSelection;
  /** Trường tuỳ chỉnh của khách + giá trị (customerId → fieldId → giá trị) — cột trong nhóm "Trường tuỳ chỉnh". */
  customFields?: CustomerListCustomField[];
  fieldValues?: Record<string, Record<string, string>>;
  /** Thành viên space — đổi id người (trường tuỳ chỉnh loại Người dùng) ra tên. */
  members?: readonly { id: string; name: string }[];
  /** Người trong ô lọc PIC (EXC-1987) — rỗng thì ẩn ô. */
  picPeople?: readonly PicPerson[];
  /** Người đang xem — khoá lưu lựa chọn cột trên trình duyệt (theo space + người dùng). */
  meId?: string;
  /** Có → nút "Danh sách | Sheet" trên máy tính + chế độ Sheet sửa trên ô (EXC-2027). */
  sheet?: CustomerSheetConfig;
  /** Khách đang mở trong panel chi tiết (tô dòng, ↑ ↓ đi tiếp từ đây — OGS-74). */
  activeId?: string | null;
}

const NO_FIELDS: CustomerListCustomField[] = [];
const NO_VALUES: Record<string, Record<string, string>> = {};
const NO_PEOPLE: readonly PicPerson[] = [];
const DASH = <span className="text-slate-400">—</span>;

/** Chữ thường hoặc "—" khi trống; chữ dài cắt bớt, rê chuột xem đủ. */
function textCell(value: string | null | undefined, wide = false): ReactNode {
  const v = value?.trim();
  if (!v) return DASH;
  return wide ? <span className="block max-w-[260px] truncate" title={v}>{v}</span> : v;
}
const dateOf = (v: Date | string | null | undefined) => (v ? formatVnDate(new Date(v).toISOString()) : "");

export interface CustomerSelection {
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  canSelect: (customer: CustomerListItem) => boolean;
}

/** Ô "chọn tất cả": tick khi mọi khách chọn được đang hiện đều đã chọn, gạch ngang khi chọn 1 phần. */
function SelectAllBox({ total, checked, onToggle }: { total: number; checked: number; onToggle: () => void }) {
  const tr = useTranslations("components.sales.customer.customerListTable");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = checked > 0 && checked < total;
  }, [checked, total]);
  return (
    <input ref={ref} type="checkbox" checked={total > 0 && checked === total} disabled={total === 0} onChange={onToggle}
      aria-label={checked === total && total > 0 ? tr("boChonTatCaKhach") : tr("chonTatCaKhachDang")}
      className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-blue-600 disabled:cursor-not-allowed" />
  );
}

/** Sheet chỉ trên máy tính (spec mục 7: dưới 768px luôn hiện Danh sách). */
const DESKTOP_QUERY = "(min-width: 768px)";
function subscribeDesktop(onChange: () => void) {
  const mq = window.matchMedia(DESKTOP_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}
const isDesktopNow = () => window.matchMedia(DESKTOP_QUERY).matches;
const isDesktopServer = () => false;

export function CustomerListTable({ spaceId, customers, metrics, today, search, onOpen, emptyAction, onClearSearch, showSales = true, leadOptions, onVisibleChange, selection, customFields = NO_FIELDS, fieldValues = NO_VALUES, members, picPeople = NO_PEOPLE, meId = "", sheet, activeId = null }: CustomerListTableProps) {
  const tlCustomerSort = useTranslations("common.customerSort");
  const tlCustomerPreset = useTranslations("common.customerPreset");
  const tlDealFilter = useTranslations("common.dealFilter");
  const tlTouchFilter = useTranslations("common.touchFilter");
  const tlProfileStatus = useTranslations("common.profileStatusName");
  const tlCustomerColumn = useTranslations("common.customerColumn");
  const tlLibFormat = useTranslations(LIB_FORMAT_NS);
  const locale = useAppLocale();
  const tr = useTranslations("components.sales.customer.customerListTable");
  // View sẵn, bộ lọc, sắp xếp, kiểu xem: trên URL (OGS-63 — Back / copy link giữ đúng danh sách; trước đây PIC / Nguồn lead chỉ giữ
  // trong trang theo EXC-1987 G3). Ô tìm kiếm không lên URL (có thể chứa tên / SĐT).
  const idsKey = (xs: readonly { id: string }[] | undefined) => (xs ?? []).map((x) => x.id).join(",");
  const picIdsKey = idsKey(picPeople);
  const sourceIdsKey = idsKey(leadOptions?.sources);
  const statusIdsKey = idsKey(leadOptions?.profileStatuses);
  const industryIdsKey = idsKey(leadOptions?.industries);
  // Trạng thái của tab "Cần liên hệ lại" (Pitching + Dealing contract theo danh mục space — OGS-133).
  const followUpKey = followUpStatusIds(leadOptions?.profileStatuses ?? []).join(",");
  const followUpIds = useMemo(() => (followUpKey ? followUpKey.split(",") : []), [followUpKey]);
  const codec = useMemo(
    () =>
      customerListCodec({
        showSales,
        picIds: new Set(picIdsKey.split(",")),
        sourceIds: new Set(sourceIdsKey.split(",")),
        statusIds: new Set(statusIdsKey.split(",")),
        industryIds: new Set(industryIdsKey.split(",")),
        followUpStatusIds: followUpIds,
      }),
    [showSales, picIdsKey, sourceIdsKey, statusIdsKey, industryIdsKey, followUpIds],
  );
  const [query, setQuery] = useUrlState<CustomerListQuery>(codec);
  const { preset, sort, view, pic: picFilter, source: sourceFilter, status: statusFilter, industry: industryFilter, deal: dealFilter, touch: touchFilter } = query;
  const setPreset = (next: CustomerListQuery["preset"]) => setQuery((q) => selectCustomerPreset(q, next, followUpIds));
  const setSort = (next: Sort) => setQuery((q) => ({ ...q, sort: next }));
  const setPicFilter = (pic: string[]) => setQuery((q) => ({ ...q, pic }));
  const setSourceFilter = (source: string[]) => setQuery((q) => ({ ...q, source }));
  // Ô Trạng thái quyết định tab "Cần liên hệ lại" có sáng không (OGS-133).
  const setStatusFilter = (status: string[]) => setQuery((q) => syncFollowUpPreset({ ...q, status }, followUpIds));
  const setIndustryFilter = (industry: string[]) => setQuery((q) => ({ ...q, industry }));
  const setDealFilter = (deal: DealFilter) => setQuery((q) => ({ ...q, deal }));
  const setTouchFilter = (touch: TouchFilter) => setQuery((q) => ({ ...q, touch }));
  const clearFilters = () => setQuery(clearCustomerFilters);
  const statusName = useMemo(() => {
    const map = new Map((leadOptions?.profileStatuses ?? []).map((x) => [x.id, x.name]));
    return (id: string) => map.get(id);
  }, [leadOptions]);
  // Chữ hiển thị của trạng thái hồ sơ theo ngôn ngữ (OGS-113): 7 trạng thái chuẩn lấy theo khoá dịch, tên space tự thêm giữ nguyên.
  // `statusName` (tên gốc) vẫn dùng để so view sẵn.
  const statusLabel = useCallback((name: string) => {
    const key = profileStatusLabelKey(name);
    return key ? tlProfileStatus(key) : name;
  }, [tlProfileStatus]);
  const statusLabelOf = useCallback((id: string | null | undefined) => {
    const name = id ? statusName(id) : undefined;
    return name ? statusLabel(name) : undefined;
  }, [statusName, statusLabel]);
  // Màu chip trạng thái (OGS-124): đọc từ danh mục, chưa chọn màu → slate.
  const statusColorOf = useMemo(() => {
    const map = new Map((leadOptions?.profileStatuses ?? []).map((x) => [x.id, x.color]));
    return (id: string | null | undefined) => (id ? map.get(id) ?? null : null);
  }, [leadOptions]);
  const industryName = useMemo(() => new Map((leadOptions?.industries ?? []).map((x) => [x.id, x.name])), [leadOptions]);

  // Ẩn / hiện cột (EXC-1477): lựa chọn lưu trên trình duyệt theo space + người dùng — đọc sau mount để không lệch hydrate.
  // Cột Stage chỉ khi người xem dùng được Stage khách hàng (trang đã nạp danh sách stage — EXC-2191).
  const stages = sheet?.lookups.stages;
  const showStage = !!stages && stages.length > 0;
  // Tên cột dựng sẵn theo ngôn ngữ giao diện (cột tuỳ chỉnh giữ tên người đặt).
  const columns = useMemo(
    () => availableCustomerColumns({ showSales, customFields, showStage }).map((col) => (col.group === "info" && tlCustomerColumn.has(col.key) ? { ...col, label: tlCustomerColumn(col.key) } : col)),
    [showSales, customFields, showStage, tlCustomerColumn],
  );
  const groupName = useMemo(() => new Map((leadOptions?.customerGroups ?? []).map((g) => [g.id, g.name])), [leadOptions]);
  const stageName = useMemo(() => new Map((stages ?? []).map((st) => [st.id, st.name])), [stages]);
  const storageKey = customerColumnsStorageKey(spaceId, meId);
  const [colPrefs, setColPrefs] = useState<CustomerColumnPrefs>({});
  useEffect(() => {
    try {
      setColPrefs(parseCustomerColumnPrefs(window.localStorage.getItem(storageKey)));
    } catch {
      /* chặn localStorage — dùng mặc định */
    }
  }, [storageKey]);
  const saveColPrefs = (next: CustomerColumnPrefs) => {
    setColPrefs(next);
    try {
      if (Object.keys(next).length) window.localStorage.setItem(storageKey, JSON.stringify(next));
      else window.localStorage.removeItem(storageKey);
    } catch {
      /* private mode — chỉ giữ trong phiên */
    }
  };
  // Danh sách / Sheet (EXC-2027). OGS-16: không nhớ lựa chọn cũ — thiếu ?view=sheet thì luôn mở Danh sách.
  const isDesktop = useSyncExternalStore(subscribeDesktop, isDesktopNow, isDesktopServer);
  const sheetMode = !!sheet && view === "sheet" && isDesktop;
  const shownColumns = useMemo(() => visibleCustomerColumns(columns, colPrefs), [columns, colPrefs]);
  const shownKeys = useMemo(() => new Set(shownColumns.map((c) => c.key)), [shownColumns]);
  const columnsChanged = customerColumnsChanged(columns, colPrefs);
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const colBtnRef = useRef<HTMLButtonElement>(null);
  const closeColMenu = useCallback(() => setColMenuOpen(false), []);
  const fieldById = useMemo(() => new Map(customFields.map((f) => [f.id, f])), [customFields]);
  const memberName = useMemo(() => {
    const map = new Map((members ?? []).map((m) => [m.id, m.name]));
    return (id: string) => map.get(id);
  }, [members]);
  const cols = shownColumns.length + (selection ? 1 : 0);
  const noRowsText = tr("khongCoKhachKhop");

  const rows = useMemo(() => {
    const list = customers.filter((c) => {
      if (!matchesCustomerPreset(c, preset, statusName)) return false;
      if (!matchesCustomerSearch(c, search)) return false;
      if (!matchesCustomerPic(c, picFilter)) return false;
      if (!matchesRefFilters(c.leadSource?.id, sourceFilter)) return false;
      if (!matchesRefFilters(c.profileStatusId, statusFilter)) return false;
      if (!matchesRefFilters(c.industryId, industryFilter)) return false;
      const m = metrics[c.id] ?? EMPTY;
      if (!matchesDealFilter(m.openDeals, dealFilter)) return false;
      if (!matchesTouchFilter(lastTouch(m), today, touchFilter)) return false;
      return true;
    });
    const metric = (c: CustomerListItem) => metrics[c.id] ?? EMPTY;
    const sorters: Record<Sort, (a: CustomerListItem, b: CustomerListItem) => number> = {
      new: (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      touch: (a, b) => (lastTouch(metric(b)) ?? "").localeCompare(lastTouch(metric(a)) ?? ""),
    };
    // View follow up: tương tác gần nhất cũ nhất lên trước (chưa tương tác lên đầu).
    const oldestTouchFirst = (a: CustomerListItem, b: CustomerListItem) => (lastTouch(metric(a)) ?? "").localeCompare(lastTouch(metric(b)) ?? "");
    return [...list].sort(presetSortsByOldestTouch(preset) ? oldestTouchFirst : sorters[sort]);
  }, [customers, metrics, sort, search, picFilter, sourceFilter, statusFilter, industryFilter, dealFilter, touchFilter, preset, statusName, today]);

  // Sheet: dòng giữ nguyên chỗ sau khi sửa (vd đổi PIC khi đang lọc theo PIC) cho tới khi người dùng đổi lọc / tìm /
  // sắp xếp (spec mục 9). Khách mới thêm hiện ở đầu, khách đã xoá biến mất.
  const filterKey = JSON.stringify([search, picFilter, sourceFilter, statusFilter, industryFilter, dealFilter, touchFilter, sort, preset]);
  const [frozen, setFrozen] = useState<{ key: string; ids: string[] } | null>(null);
  if (sheetMode && (!frozen || frozen.key !== filterKey)) setFrozen({ key: filterKey, ids: rows.map((c) => c.id) });
  const sheetRows = useMemo(() => {
    if (!sheetMode || !frozen) return rows;
    const byId = new Map(customers.map((c) => [c.id, c]));
    const known = new Set(frozen.ids);
    const added = rows.filter((c) => !known.has(c.id));
    return [...added, ...frozen.ids.map((id) => byId.get(id)).filter((c): c is CustomerListItem => !!c)];
  }, [sheetMode, frozen, rows, customers]);
  // Kiểu xem trên đường dẫn (tải lại vẫn ở Sheet); Danh sách là mặc định → bỏ ?view (useUrlState ghi).
  const switchView = (next: CustomerPageView) => {
    setQuery((q) => ({ ...q, view: next }));
    setFrozen(null);
  };

  // Export theo đúng các dòng đang hiện (cả khi ở Sheet).
  const shownRows = sheetMode ? sheetRows : rows;
  useEffect(() => {
    onVisibleChange?.(shownRows.map((c) => c.id));
  }, [shownRows, onVisibleChange]);

  const sheetColumns = useMemo(
    () => buildSheetColumns(shownColumns, customFields).map((c) => (c.key === "leadSource" ? { ...c, label: tlCustomerColumn("source") } : c)),
    [shownColumns, customFields, tlCustomerColumn],
  );
  const tagChoices = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of customers) for (const t of splitTags(c.tags)) if (!seen.has(t.toLowerCase())) seen.set(t.toLowerCase(), t);
    return [...seen.values()].sort((a, b) => a.localeCompare(b, "vi")).slice(0, 300);
  }, [customers]);
  const readonlyText = useCallback(
    (c: CustomerListItem, key: string): string => {
      const m = metrics[c.id] ?? EMPTY;
      switch (key) {
        case "openDeals":
          return m.openDeals > 0 ? String(m.openDeals) : "";
        case "lastTouch":
          return m.lastInteractionAt ? formatVnDate(m.lastInteractionAt) : "";
        case "dueTasks":
          return m.dueTasks > 0 ? String(m.dueTasks) : "";
        case "code":
          return c.code ?? "";
        case "industry":
          return c.industryId ? industryName.get(c.industryId) ?? "" : "";
        case "profileStatus":
          return statusLabelOf(c.profileStatusId) ?? "";
        case "startDate":
          return dateOf(c.startDate);
        case "referrer":
          return c.referrer?.name ?? "";
        case "createdAt":
          return dateOf(c.createdAt);
        default:
          return "";
      }
    },
    [metrics, industryName, statusLabelOf],
  );

  // Chọn nhiều: chỉ trong các khách đang hiện (đổi lọc / tìm → bỏ chọn khách bị ẩn, tránh xoá nhầm khách không thấy).
  const selectableIds = useMemo(() => (selection ? rows.filter((c) => selection.canSelect(c)).map((c) => c.id) : []), [rows, selection]);
  const selectedCount = selection ? selectableIds.filter((id) => selection.selected.has(id)).length : 0;
  useEffect(() => {
    if (!selection) return;
    const visible = new Set(selectableIds);
    if ([...selection.selected].some((id) => !visible.has(id))) {
      selection.onChange(new Set([...selection.selected].filter((id) => visible.has(id))));
    }
  }, [selectableIds, selection]);
  const toggleRow = (id: string) => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selection.onChange(next);
  };
  const toggleAll = () => selection?.onChange(selectedCount === selectableIds.length ? new Set() : new Set(selectableIds));

  // ↑ ↓ chọn dòng + Enter mở panel khách (máy tính — OGS-74).
  const bodyRef = useRef<HTMLTableSectionElement>(null);
  const activeIndex = useMemo(() => (activeId ? rows.findIndex((c) => c.id === activeId) : -1), [rows, activeId]);
  const [cursor, setCursor] = useRowCursor({
    enabled: !sheetMode,
    count: rows.length,
    bodyRef,
    activeIndex,
    onEnter: (i) => {
      const c = rows[i];
      if (c) onOpen(c.id);
    },
  });

  const hasLeadFilters = !!leadOptions && leadOptions.sources.length > 0;
  const statusOptions = leadOptions?.profileStatuses ?? [];
  const industryOptions = leadOptions?.industries ?? [];
  const th = "px-3 py-2.5 text-[12px] font-semibold text-slate-500";

  // 6 ô lọc (OGS-113): máy tính nằm 1 hàng; điện thoại gom vào nút "Bộ lọc (n)" → ngăn lọc. PIC / Trạng thái / Ngành / Nguồn lead chọn
  // nhiều (OGS-133 — nút "Nhãn: A +2", menu có Chọn tất cả / Bỏ chọn); Deal mở / Tương tác gần nhất vẫn chọn 1.
  const filterPanelId = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount = customerFilterCount(query);
  const filterControls = (
    <>
      {picPeople.length > 0 && (
        <MultiSelectFilter label="PIC" selectAll selected={picFilter} onChange={setPicFilter} searchPlaceholder={tr("timNguoi")}
          options={picPeople.map((p) => personOption(p))} />
      )}
      {statusOptions.length > 0 && (
        <MultiSelectFilter label={tr("trangThai")} selectAll selected={statusFilter} onChange={setStatusFilter}
          options={[...statusOptions.map((s) => ({ value: s.id, label: statusLabel(s.name), leading: <StatusDot color={s.color} /> })), { value: NONE, label: tr("chuaCo") }]} />
      )}
      {industryOptions.length > 0 && (
        <MultiSelectFilter label={tr("nganh")} selectAll selected={industryFilter} onChange={setIndustryFilter}
          options={[...industryOptions.map((s) => ({ value: s.id, label: s.name })), { value: NONE, label: tr("chuaCo") }]} />
      )}
      {hasLeadFilters && (
        <MultiSelectFilter label={tr("nguonLead")} selectAll selected={sourceFilter} onChange={setSourceFilter}
          options={[...leadOptions.sources.map((s) => ({ value: s.id, label: s.name })), { value: NONE, label: tr("chuaGan") }]} />
      )}
      {showSales && (
        <CustomSelect variant="filter" label={tr("dealDangMo")} allValue="" value={dealFilter} onChange={(v) => setDealFilter(v as DealFilter)}
          options={DEAL_FILTER_OPTIONS.map((o) => ({ value: o.value, label: tlDealFilter(o.value || "none") }))} />
      )}
      <CustomSelect variant="filter" label={tr("tuongTacGanNhat")} allValue="" value={touchFilter} onChange={(v) => setTouchFilter(v as TouchFilter)}
        options={TOUCH_FILTER_OPTIONS.map((o) => ({ value: o.value, label: tlTouchFilter(o.value || "none") }))} />
    </>
  );
  const sortControl = presetSortsByOldestTouch(preset) ? (
    <span className="block truncate text-[13px] text-slate-500">{tr("xepTuongTacCuNhat")}</span>
  ) : (
    <CustomSelect variant="filter" label={tr("sapXep")} allValue="new" value={sort} onChange={(v) => setSort(v as Sort)} options={SORTS.map((s) => ({ value: s.value, label: tlCustomerSort(s.value) }))} />
  );

  return (
    <div className="space-y-3">
      {/* View sẵn (OGS-57) — tab lọc nhanh 1 hàng, tràn thì cuộn ngang (OGS-113). */}
      <div
        className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label={tr("viewKhachHang")}
      >
        {CUSTOMER_PRESETS.map((o) => ({ ...o, label: tlCustomerPreset(o.value || "none") })).map((p) => {
          const on = preset === p.value;
          return (
            <button
              key={p.value}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setPreset(p.value)}
              className={`-mb-px flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-[14px] font-semibold transition-colors md:min-h-8 md:text-[13px] ${
                on ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* Điện thoại: "Bộ lọc (n)" + "Sắp xếp" cùng hàng; Bộ lọc mở ngăn ngay dưới chứa 6 ô lọc. Không có nút Cột / Sheet. */}
      <div className="flex items-center gap-2 md:hidden">
        <FilterButton open={filtersOpen} count={filterCount} onToggle={() => setFiltersOpen((v) => !v)} controls={filterPanelId} />
        <div className="ml-auto min-w-0">{sortControl}</div>
      </div>
      <div className="md:hidden">
        <FilterPanel id={filterPanelId} open={filtersOpen} count={filterCount} onClear={clearFilters} onClose={() => setFiltersOpen(false)} clearAtStart>
          {/* Nhãn ô lọc giãn hết chiều ngang → huy hiệu "+2" của ô chọn nhiều nằm sát mũi tên bên phải (OGS-133). Dưới sm: 2 ô một hàng,
              số ô lẻ thì ô cuối vẫn 1/2 (OGS-261); từ sm (bảng lọc còn hiện tới 767px) giữ 1 cột như cũ. */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-1 [&>button]:h-11 [&>button]:w-full [&>button]:min-w-0 [&>button]:max-w-none [&>button]:justify-between [&>button]:text-[14px] [&>button>span:first-child]:flex-1 [&>button>span:first-child]:text-left">
            {filterControls}
          </div>
        </FilterPanel>
      </div>

      {/* Máy tính: ô lọc cùng cỡ (cao 32px, cách 8px) trên 1 hàng, tràn thì cuộn ngang; Danh sách | Sheet, Sắp xếp, Cột căn phải. */}
      <div className="hidden items-center gap-2 md:flex">
        <div
          className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>button]:shrink-0"
          role="group"
          aria-label={tr("locKhachHang")}
        >
          {filterControls}
          {hasCustomerFilter(query) && (
            <button type="button" onClick={clearFilters} className="h-8 shrink-0 whitespace-nowrap rounded-md px-2 text-[13px] font-medium text-blue-600 hover:bg-blue-50">{tr("xoaLoc")}</button>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {/* Danh sách | Sheet (EXC-2027) — chỉ máy tính (EXC-2027 mục 7). */}
          <CustomerViewSwitch active={sheetMode ? "sheet" : "list"} hasSheet={!!sheet} onChange={switchView} />
          {sortControl}
          <button ref={colBtnRef} type="button" onClick={() => setColMenuOpen((v) => !v)} aria-expanded={colMenuOpen} aria-haspopup="dialog"
            className={`flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-[13px] font-medium transition-colors ${
              columnsChanged ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}>
            <Columns3 size={14} aria-hidden /> {tr("cot")}
            {columnsChanged && <span className="text-[12px] opacity-80">({shownColumns.length}/{columns.length})</span>}
          </button>
        </div>
      </div>
      <p className="text-[12px] text-slate-500" aria-live="polite">
        {tr("khach", { length: shownRows.length, length2: customers.length })}
      </p>
      {customers.length === 0 ? (
        <ScreenEmpty
          title={tr("chuaCoKhachHangNao")}
          hint={tr("themKhachDauTienHoac")}
          action={emptyAction}
        />
      ) : rows.length === 0 && !sheetMode ? (
        <ScreenNoResults
          hint={noRowsText}
          onClear={() => {
            // Bỏ cả view sẵn — view Active / follow up / Thiếu PIC có thể không còn khách nào dù không bật ô lọc.
            setQuery((q) => ({ ...clearCustomerFilters(q), preset: "all" }));
            onClearSearch?.();
          }}
        />
      ) : sheetMode && sheet ? (
        <CustomerSheet
          spaceId={spaceId}
          rows={sheetRows}
          columns={sheetColumns}
          fieldValues={fieldValues}
          lookups={sheet.lookups}
          people={sheet.people}
          tagChoices={tagChoices}
          canOn={sheet.canOn}
          readonlyText={readonlyText}
          emptyText={noRowsText}
          onOpen={onOpen}
          onSaved={sheet.onSaved}
        />
      ) : (
      <>
      <CustomerCards rows={rows} metrics={metrics} activeId={activeId} onOpen={onOpen} emptyText={noRowsText} statusLabel={statusLabelOf} statusColor={statusColorOf} />
      {/* Máy tính / tablet: bảng cuộn trong khung riêng — header + cột đầu (tên khách) cố định khi cuộn (OGS-74); trang không cuộn ngang. */}
      <div className="hidden max-h-[calc(100dvh-220px)] min-h-[160px] overflow-auto rounded-xl border border-slate-200/70 bg-white shadow-none scrollbar-thin md:block">
        <table className="w-full border-separate border-spacing-0 text-[13px]" style={{ minWidth: Math.max(760, shownColumns.length * 130 + (selection ? 40 : 0)) }} aria-label={tr("danhSachKhachHang")}>
          <thead>
            <tr className="text-left">
              {selection && (
                <th className="sticky left-0 top-0 z-30 w-10 border-b border-slate-200 bg-slate-50 px-3 py-2.5">
                  <SelectAllBox total={selectableIds.length} checked={selectedCount} onToggle={toggleAll} />
                </th>
              )}
              {shownColumns.map((col, i) => (
                <th
                  key={col.key}
                  className={`${th} sticky top-0 whitespace-nowrap border-b border-slate-200 bg-slate-50 ${col.numeric ? "text-right" : ""} ${
                    i === 0 ? `z-20 shadow-[1px_0_0_0_#e2e8f0] ${selection ? "left-10" : "left-0"}` : "z-10"
                  }`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={bodyRef}>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={cols} className="px-4 py-10 text-center text-[13px] text-slate-500">{noRowsText}</td>
              </tr>
            ) : (
              rows.map((c, rowIndex) => {
                const m = metrics[c.id] ?? EMPTY;
                const selectable = selection?.canSelect(c) ?? false;
                const checked = selectable && (selection?.selected.has(c.id) ?? false);
                const cell = (col: CustomerColumnDef): ReactNode => {
                  const fieldId = customFieldIdOfColumn(col.key);
                  if (fieldId) {
                    const field = fieldById.get(fieldId);
                    const raw = fieldValues[c.id]?.[fieldId];
                    const text = field ? formatCustomFieldCell(field.type, raw, memberName, tlLibFormat("yes")) : "";
                    if (!text) return DASH;
                    if (field?.type === "URL") {
                      const href = /^https?:\/\//i.test(text) ? text : `https://${text}`;
                      return <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="block max-w-[240px] truncate text-blue-600 hover:underline" title={text}>{text}</a>;
                    }
                    return <span className="block max-w-[240px] truncate" title={text}>{text}</span>;
                  }
                  switch (col.key) {
                    case "name": {
                      // Dòng phụ dưới tên: SĐT / công ty / email — chỉ những thông tin chưa có cột riêng đang hiện.
                      const sub = [!shownKeys.has("phone") && c.phone, !shownKeys.has("company") && c.company, !shownKeys.has("email") && c.email].filter(Boolean).join(" · ");
                      return (
                        <>
                          <Link href={`/spaces/${spaceId}/customers/${c.id}`} onClick={(e) => e.stopPropagation()}
                            className="block truncate font-semibold text-slate-800 hover:text-blue-700 hover:underline">
                            {c.name}
                          </Link>
                          {c.code && !shownKeys.has("code") && <span className="mr-1.5 font-mono text-[11px] text-slate-500">{c.code}</span>}
                          {sub && <span className="block truncate text-[12px] text-slate-500">{sub}</span>}
                        </>
                      );
                    }
                    case "phone":
                      return c.phone ? (
                        <a href={`tel:${c.phone.replace(/\s+/g, "")}`} onClick={(e) => e.stopPropagation()} className="text-slate-700 hover:text-blue-700 hover:underline">{c.phone}</a>
                      ) : DASH;
                    case "owner":
                      return c.owner ? (
                        <UserCardTrigger userId={c.owner.id} name={c.owner.name} className="hover:underline">
                          {c.owner.name}
                        </UserCardTrigger>
                      ) : DASH;
                    case "source":
                      return (
                        <>
                          {c.leadSource ? (
                            <span className="inline-flex items-center gap-1 text-[12px] text-slate-700">
                              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: c.leadSource.color }} aria-hidden />
                              {c.leadSource.name}
                            </span>
                          ) : <span className="text-[12px] text-slate-400">—</span>}
                        </>
                      );
                    case "openDeals":
                      return m.openDeals > 0 ? (
                        <>
                          <span className="font-medium text-slate-800">{m.openDeals}</span>
                          {m.expectedOpen > 0 && <span className="block text-[11px] text-blue-700">{tr("duKien", { value: formatMoneyPlain(m.expectedOpen, locale) })}</span>}
                        </>
                      ) : DASH;
                    case "lastTouch":
                      return m.lastInteractionAt ? formatVnDate(m.lastInteractionAt) : <span className="text-slate-500">{tr("chuaCo")}</span>;
                    case "dueTasks":
                      return m.dueTasks > 0 ? <span className="font-medium text-amber-700">{m.dueTasks}</span> : DASH;
                    case "industry":
                      return textCell(c.industryId ? industryName.get(c.industryId) : null);
                    case "profileStatus": {
                      const label = statusLabelOf(c.profileStatusId);
                      return label ? <StatusChip color={statusColorOf(c.profileStatusId)} size="sm" className="whitespace-nowrap">{label}</StatusChip> : DASH;
                    }
                    case "tags":
                      return c.tags && c.tags.split(",").some((t) => t.trim())
                        ? c.tags.split(",").filter((t) => t.trim()).map((t) => (
                            <span key={t.trim()} className="mr-1 inline-flex rounded-full bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600">{t.trim()}</span>
                          ))
                        : DASH;
                    case "code":
                      return c.code ? <span className="font-mono text-[12px]">{c.code}</span> : DASH;
                    case "email":
                      return textCell(c.email);
                    case "company":
                      return textCell(c.company, true);
                    case "address":
                      return textCell(c.address, true);
                    case "facebookUrl":
                    case "googleMapsUrl": {
                      const link = openableLink(c[col.key]);
                      return link
                        ? <a href={link} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="block max-w-[240px] truncate text-blue-600 hover:underline" title={link}>{link}</a>
                        : DASH;
                    }
                    case "country":
                      return textCell(c.country);
                    case "province":
                      return textCell(c.province);
                    case "startDate":
                      return textCell(dateOf(c.startDate));
                    case "referrer":
                      return textCell(c.referrer?.name);
                    case "strengths":
                      return textCell(c.strengths, true);
                    case "weaknesses":
                      return textCell(c.weaknesses, true);
                    case "notes":
                      return textCell(c.notes, true);
                    case "createdAt":
                      return textCell(dateOf(c.createdAt));
                    case "customerGroup":
                      return textCell(c.customerGroupId ? groupName.get(c.customerGroupId) : null);
                    case "stage":
                      return textCell(c.customerStageId ? stageName.get(c.customerStageId) : null);
                    case "productLines":
                      return textCell(sortNamesVi((c.productLines ?? []).map((p) => p.product?.name ?? "").filter(Boolean)).join(", "), true);
                    default:
                      return DASH;
                  }
                };
                const active = c.id === activeId;
                // Nền đặt ở từng ô (ô cố định khi cuộn ngang cần nền đặc).
                const bg = active ? "bg-os-soft" : rowIndex === cursor ? "bg-slate-100" : checked ? "bg-blue-50/60 group-hover:bg-blue-50" : "bg-white group-hover:bg-slate-50";
                return (
                  <tr key={c.id} data-row-index={rowIndex} onClick={() => { setCursor(rowIndex); onOpen(c.id); }} aria-selected={selection ? checked : undefined}
                    aria-current={active ? "true" : undefined}
                    className="group cursor-pointer">
                    {selection && (
                      // Bấm cả ô (không chỉ checkbox) để chọn — không mở panel khách.
                      <td className={`sticky left-0 z-[5] w-10 border-b border-slate-100 px-3 py-2.5 ${bg}`} onClick={(e) => { e.stopPropagation(); if (selectable) toggleRow(c.id); }}>
                        <input type="checkbox" checked={checked} disabled={!selectable} onChange={() => toggleRow(c.id)} onClick={(e) => e.stopPropagation()}
                          aria-label={tr("chon", { name: c.name })} title={selectable ? undefined : tr("khongCoQuyenXoaKhach")}
                          className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-blue-600 disabled:cursor-not-allowed disabled:opacity-40" />
                      </td>
                    )}
                    {shownColumns.map((col, i) => (
                      <td key={col.key} className={`border-b border-slate-100 px-3 py-2.5 text-slate-700 transition-colors ${bg} ${
                        col.key === "name" ? "max-w-[260px]" : col.key === "source" ? "max-w-[200px]" : col.key === "tags" ? "" : "whitespace-nowrap"
                      } ${col.numeric ? MONEY_CELL : ""} ${i === 0 ? `sticky z-[5] shadow-[1px_0_0_0_#f1f5f9] ${selection ? "left-10" : "left-0"} ${active ? "shadow-[inset_3px_0_0_0_var(--os-accent),1px_0_0_0_#f1f5f9]" : ""}` : ""}`}>
                        {cell(col)}
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      </>
      )}

      {colMenuOpen && (
        <Popover anchorRef={colBtnRef} onClose={closeColMenu} width={280} maxHeight={480} align="right">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
            <span className="text-[13px] font-semibold text-slate-900">{tr("cotHienThi")}</span>
            <button type="button" disabled={!columnsChanged} onClick={() => saveColPrefs({})}
              className="text-[12px] font-medium text-blue-600 hover:underline disabled:text-slate-300 disabled:no-underline">
              {tr("veMacDinh")}
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto py-1">
            {([["info", tr("nhomThongTinKhach")], ["custom", tr("nhomTruongTuyChinh")]] as const).map(([group, title]) => {
              const list = columns.filter((col) => col.group === group);
              return (
                <div key={group} role="group" aria-label={title}>
                  <div className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{title}</div>
                  {list.length === 0 && <p className="px-4 py-1.5 text-[12px] text-slate-400">{tr("spaceChuaCoTruongTuy")}</p>}
                  {list.map((col) => {
                    const shown = shownKeys.has(col.key);
                    return (
                      <button key={col.key} type="button" role="menuitemcheckbox" aria-checked={shown} disabled={col.locked}
                        title={col.locked ? tr("cotNayLuonHien") : undefined}
                        onClick={() => saveColPrefs(setCustomerColumnVisible(columns, colPrefs, col.key, !shown))}
                        className="flex w-full items-center gap-2.5 px-4 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-100 disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent">
                        <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${shown ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white"}`}>
                          {shown && <Check size={11} strokeWidth={3} />}
                        </span>
                        <span className="truncate">{col.label}</span>
                        {col.locked && <span className="ml-auto text-[11px] text-slate-400">{tr("luonHien")}</span>}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </Popover>
      )}
    </div>
  );
}

/**
 * Điện thoại (< 768px — OGS-74 / UX-05): mỗi khách 1 thẻ thay cho bảng — tên đậm, mã, SĐT · công ty, PIC, deal đang mở / việc tới
 * hạn, chip Trạng thái hồ sơ (OGS-113: trước là Giai đoạn khách hàng nên khách Pitching vẫn hiện "New"; chữ theo ngôn ngữ). Bấm cả thẻ
 * để mở panel khách (rộng hết màn, có nút Quay lại — bộ lọc giữ nguyên).
 */
function CustomerCards({
  rows,
  metrics,
  activeId,
  onOpen,
  emptyText,
  statusLabel,
  statusColor,
}: {
  rows: readonly CustomerListItem[];
  metrics: Record<string, CustomerListMetric>;
  activeId: string | null;
  onOpen: (id: string) => void;
  emptyText: string;
  /** Id trạng thái hồ sơ → chữ hiển thị (theo ngôn ngữ); không có → undefined. */
  statusLabel: (id: string | null | undefined) => string | undefined;
  /** Id trạng thái hồ sơ → màu chip (OGS-124); null = slate. */
  statusColor: (id: string | null | undefined) => string | null;
}) {
  const tr = useTranslations("components.sales.customer.customerListTable");
  if (rows.length === 0) return <p className="py-8 text-center text-[14px] text-slate-600 md:hidden">{emptyText}</p>;
  return (
    // Đáy danh sách chừa khoảng trống bằng chiều cao nút "+" nổi (OGS-124): cuộn hết thì chip của thẻ cuối không bị nút che.
    <ul className="space-y-2 pb-[calc(var(--os-fab-size)+var(--os-fab-gap))] md:hidden" aria-label={tr("danhSachKhachHang")}>
      {rows.map((c) => {
        const m = metrics[c.id] ?? EMPTY;
        const status = statusLabel(c.profileStatusId);
        const sub = [c.phone, c.company].filter(Boolean).join(" · ");
        const facts = [
          c.owner ? tr("picValue", { name: c.owner.name }) : null,
          m.openDeals > 0 ? tr("dealMo", { count: m.openDeals }) : null,
          m.dueTasks > 0 ? tr("viecToiHan", { count: m.dueTasks }) : null,
        ].filter(Boolean);
        return (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => onOpen(c.id)}
              className={`block w-full rounded-xl border bg-white p-3.5 text-left shadow-none transition-colors active:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--os-accent)] ${
                c.id === activeId ? "border-[var(--os-accent)]" : "border-[var(--os-line)]"
              }`}
            >
              <span className="flex items-start justify-between gap-2">
                <span className="min-w-0 break-words text-[15px] font-bold leading-snug text-[var(--os-ink)]">
                  {c.name}
                  {c.code && <span className="ml-1.5 font-mono text-[13px] font-semibold text-slate-600">{c.code}</span>}
                </span>
                {status && <StatusChip color={statusColor(c.profileStatusId)} className="max-w-[48%] shrink-0 text-right">{status}</StatusChip>}
              </span>
              {sub && <span className="mt-0.5 block truncate text-[14px] text-slate-600">{sub}</span>}
              {facts.length > 0 && <span className="mt-1 block text-[14px] text-slate-600">{facts.join(" · ")}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
