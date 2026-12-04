"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { Check, Columns3 } from "lucide-react";
import type { CustomerListMetric } from "@/actions/crm-customer-metrics";
import { CustomSelect } from "@/components/custom-select";
import { personOption } from "@/components/ui/person-option";
import { matchesCustomerPic, type PicPerson } from "@/lib/crm/customer-pic-filter";
import { MONEY_CELL, addDaysYmd, formatVnDate } from "@/components/sales/customer/customer-format";
import { formatMoneyPlain } from "@/lib/sales/money";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import type { LeadOptions } from "@/actions/crm-leads";
import { Popover } from "@/components/feedback/popover";
import { contactTypeLabel } from "@/lib/crm/customer-profile";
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
import {
  buildSheetColumns,
  customerViewStorageKey,
  parseCustomerView,
  splitTags,
  type CustomerView,
  type SheetLookups,
} from "@/lib/crm/customer-sheet-model";
import { CustomerSheet } from "@/components/crm/customer-sheet/customer-sheet";
import { CustomerViewSwitch } from "@/components/crm/customer-page-tabs";
import { sortNamesVi } from "@/lib/crm/customer-group-model";
import { openableLink } from "@/lib/crm/customer-links";
import { locationCellText } from "@/lib/crm/customer-map-model";

// Danh sách khách hàng "khách là trung tâm": chỉ số từng khách (deal mở + doanh thu dự kiến, tương tác gần nhất) + SĐT +
// lọc nhanh (có deal mở, lâu chưa tương tác) + lọc PIC / nguồn lead.
// Bộ lọc giữ trên URL (?f=…&sort=…) bằng replaceState — không gọi lại server.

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
  contactType?: string | null;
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
  /** EXC-2219 — ghim trên bản đồ (null = chưa đặt). */
  latitude?: number | null;
  longitude?: number | null;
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
  /** EXC-2194: khách vừa đổi Loại liên hệ sang tab kia — trang giữ dòng ở chỗ cũ tới khi chuyển tab / tải lại. */
  onTabMoved?: (customerIds: string[]) => void;
}

const ALL = "";
const NONE = "__none";

/** Lọc theo deal mở — chỉ khi người xem thấy cột Deal mở (khớp cột requiresSales). */
const SALES_FLAGS: readonly string[] = ["open"];
const SALES_SORTS: readonly string[] = [];

const FLAGS = [
  { key: "open", label: "Có deal mở" },
  { key: "stale_touch", label: "Chưa tương tác > 30 ngày" },
] as const;
type Flag = (typeof FLAGS)[number]["key"];

const SORTS = [
  { value: "new", label: "Mới tạo" },
  { value: "touch", label: "Tương tác gần nhất" },
] as const;
type Sort = (typeof SORTS)[number]["value"];

const STALE_DAYS = 30;
const EMPTY: CustomerListMetric = { openDeals: 0, expectedOpen: 0, lastInteractionAt: null };

/** Ngày lịch VN "YYYY-MM-DD" của 1 thời điểm ISO. */
const vnYmdOf = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3_600_000).toISOString().slice(0, 10);

function lastTouch(m: CustomerListMetric): string | null {
  return m.lastInteractionAt ? vnYmdOf(m.lastInteractionAt) : null;
}

/** ?f=open,stale_touch&sort=touch → bộ lọc hợp lệ (trang server truyền vào → SSR và client khớp nhau). */
export function parseCustomerListQuery(f: string | undefined, sortRaw: string | undefined): { flags: Flag[]; sort: Sort } {
  const flags = (f ?? "").split(",").filter((x): x is Flag => FLAGS.some((y) => y.key === x));
  return { flags, sort: SORTS.some((s) => s.value === sortRaw) ? (sortRaw as Sort) : "new" };
}

interface CustomerListTableProps {
  spaceId: string;
  customers: CustomerListItem[];
  metrics: Record<string, CustomerListMetric>;
  /** "YYYY-MM-DD" hôm nay giờ VN. */
  today: string;
  search: string;
  onOpen: (id: string) => void;
  /** `view` = kiểu xem chọn trên đường dẫn (EXC-2191: ?view=list|sheet) — có thì dùng thay kiểu đã nhớ trên trình duyệt. */
  initialQuery?: { f?: string; sort?: string; view?: string };
  /** Người xem thấy chỉ số deal — false: ẩn cột / lọc Deal mở (server đã không tính). */
  showSales?: boolean;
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
  /** Người xem dùng được Kanban (EXC-2191) → thêm nút "Kanban" cạnh Danh sách / Sheet. */
  canKanban?: boolean;
  /** Chữ hướng dẫn khi danh sách truyền vào rỗng (vd tab B2B chưa có ai — EXC-2178); có khách mà lọc không ra thì vẫn "Không có khách hàng nào khớp.". */
  emptyText?: string;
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
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = checked > 0 && checked < total;
  }, [checked, total]);
  return (
    <input ref={ref} type="checkbox" checked={total > 0 && checked === total} disabled={total === 0} onChange={onToggle}
      aria-label={checked === total && total > 0 ? "Bỏ chọn tất cả khách đang hiện" : "Chọn tất cả khách đang hiện"}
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

export function CustomerListTable({ spaceId, customers, metrics, today, search, onOpen, initialQuery, showSales = true, leadOptions, onVisibleChange, selection, customFields = NO_FIELDS, fieldValues = NO_VALUES, members, picPeople = NO_PEOPLE, meId = "", sheet, canKanban = false, emptyText }: CustomerListTableProps) {
  // Như Nguồn lead: chỉ giữ trong trang, không lưu lên đường dẫn (spec EXC-1987 G3).
  const [picFilter, setPicFilter] = useState(ALL);
  const [sourceFilter, setSourceFilter] = useState(ALL);
  const [flags, setFlags] = useState<Flag[]>(() =>
    parseCustomerListQuery(initialQuery?.f, initialQuery?.sort).flags.filter((f) => showSales || !SALES_FLAGS.includes(f)),
  );
  const [sort, setSort] = useState<Sort>(() => {
    const parsed = parseCustomerListQuery(initialQuery?.f, initialQuery?.sort).sort;
    return showSales || !SALES_SORTS.includes(parsed) ? parsed : "new";
  });
  const flagOptions = showSales ? FLAGS : FLAGS.filter((f) => !SALES_FLAGS.includes(f.key));
  const sortOptions = showSales ? SORTS : SORTS.filter((s) => !SALES_SORTS.includes(s.value));

  // Ẩn / hiện cột (EXC-1477): lựa chọn lưu trên trình duyệt theo space + người dùng — đọc sau mount để không lệch hydrate.
  // Cột Stage chỉ khi người xem dùng được Kanban (trang đã nạp danh sách stage — EXC-2191).
  const stages = sheet?.lookups.stages;
  const showKanban = !!stages && stages.length > 0;
  const columns = useMemo(() => availableCustomerColumns({ showSales, customFields, showKanban }), [showSales, customFields, showKanban]);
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
  // Danh sách / Sheet (EXC-2027): nhớ trên trình duyệt theo space + người dùng — đọc sau mount để không lệch hydrate.
  // EXC-2191: đường dẫn có ?view=list|sheet (vd bấm từ Kanban sang) thì theo đường dẫn.
  const viewKey = customerViewStorageKey(spaceId, meId);
  const urlView = initialQuery?.view === "list" || initialQuery?.view === "sheet" ? initialQuery.view : null;
  const [view, setView] = useState<CustomerView>(urlView ?? "list");
  useEffect(() => {
    if (urlView) return;
    try {
      setView(parseCustomerView(window.localStorage.getItem(viewKey)));
    } catch {
      /* chặn localStorage — dùng Danh sách */
    }
  }, [viewKey, urlView]);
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
  const noRowsText = customers.length === 0 && emptyText ? emptyText : "Không có khách hàng nào khớp.";

  useEffect(() => {
    const url = new URL(window.location.href);
    if (flags.length) url.searchParams.set("f", flags.join(","));
    else url.searchParams.delete("f");
    if (sort !== "new") url.searchParams.set("sort", sort);
    else url.searchParams.delete("sort");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [flags, sort]);

  const staleBefore = addDaysYmd(today, -STALE_DAYS);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = customers.filter((c) => {
      if (q && ![c.name, c.email, c.company, c.phone, c.code].some((v) => v?.toLowerCase().includes(q))) return false;
      if (!matchesCustomerPic(c, picFilter)) return false;
      if (sourceFilter && (sourceFilter === NONE ? c.leadSource : c.leadSource?.id !== sourceFilter)) return false;
      const m = metrics[c.id] ?? EMPTY;
      if (flags.includes("open") && m.openDeals <= 0) return false;
      const touch = lastTouch(m);
      if (flags.includes("stale_touch") && touch && touch >= staleBefore) return false;
      return true;
    });
    const metric = (c: CustomerListItem) => metrics[c.id] ?? EMPTY;
    const sorters: Record<Sort, (a: CustomerListItem, b: CustomerListItem) => number> = {
      new: (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      touch: (a, b) => (lastTouch(metric(b)) ?? "").localeCompare(lastTouch(metric(a)) ?? ""),
    };
    return [...list].sort(sorters[sort]);
  }, [customers, metrics, flags, sort, search, staleBefore, picFilter, sourceFilter]);

  // Sheet: dòng giữ nguyên chỗ sau khi sửa (vd đổi PIC khi đang lọc theo PIC) cho tới khi người dùng đổi lọc / tìm /
  // sắp xếp (spec mục 9). Khách mới thêm hiện ở đầu, khách đã xoá biến mất.
  const filterKey = JSON.stringify([search, picFilter, sourceFilter, flags, sort]);
  const [frozen, setFrozen] = useState<{ key: string; ids: string[] } | null>(null);
  if (sheetMode && (!frozen || frozen.key !== filterKey)) setFrozen({ key: filterKey, ids: rows.map((c) => c.id) });
  const sheetRows = useMemo(() => {
    if (!sheetMode || !frozen) return rows;
    const byId = new Map(customers.map((c) => [c.id, c]));
    const known = new Set(frozen.ids);
    const added = rows.filter((c) => !known.has(c.id));
    return [...added, ...frozen.ids.map((id) => byId.get(id)).filter((c): c is CustomerListItem => !!c)];
  }, [sheetMode, frozen, rows, customers]);
  const switchView = (next: CustomerView) => {
    setView(next);
    setFrozen(null);
    try {
      if (next === "sheet") window.localStorage.setItem(viewKey, "sheet");
      else window.localStorage.removeItem(viewKey);
    } catch {
      /* private mode — chỉ giữ trong phiên */
    }
    // Có Kanban (mở sẵn khi thiếu ?view) → ghi ?view để tải lại vẫn ở kiểu đang xem.
    if (canKanban || urlView) {
      const url = new URL(window.location.href);
      url.searchParams.set("view", next);
      window.history.replaceState(null, "", url);
    }
  };

  // Export theo đúng các dòng đang hiện (cả khi ở Sheet).
  const shownRows = sheetMode ? sheetRows : rows;
  useEffect(() => {
    onVisibleChange?.(shownRows.map((c) => c.id));
  }, [shownRows, onVisibleChange]);

  const sheetColumns = useMemo(() => buildSheetColumns(shownColumns, customFields), [shownColumns, customFields]);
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
        case "code":
          return c.code ?? "";
        case "contactType":
          return contactTypeLabel(c.contactType) ?? "";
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
    [metrics],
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

  const hasLeadFilters = !!leadOptions && leadOptions.sources.length > 0;
  const toggle = (f: Flag) => setFlags((prev) => (prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f]));
  const th = "px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc nhanh khách hàng">
        {flagOptions.map((f) => {
          const on = flags.includes(f.key);
          return (
            <button
              key={f.key}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(f.key)}
              className={`h-7 rounded-full border px-2.5 text-[12px] font-medium transition-colors ${
                on ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {f.label}
            </button>
          );
        })}
        {(picPeople.length > 0 || hasLeadFilters) && <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden />}
        {picPeople.length > 0 && (
          <CustomSelect variant="filter" label="PIC" allValue={ALL} value={picFilter} onChange={setPicFilter} emptyText="Không tìm thấy người"
            options={[{ value: ALL, label: "Tất cả" }, ...picPeople.map((p) => personOption(p))]} />
        )}
        {hasLeadFilters && (
          <>
            <CustomSelect variant="filter" label="Nguồn lead" allValue={ALL} value={sourceFilter} onChange={setSourceFilter}
              options={[{ value: ALL, label: "Tất cả" }, ...leadOptions.sources.map((s) => ({ value: s.id, label: s.name })), { value: NONE, label: "Chưa gán" }]} />
          </>
        )}
        {(flags.length > 0 || picFilter || sourceFilter) && (
          <button type="button" onClick={() => { setFlags([]); setPicFilter(ALL); setSourceFilter(ALL); }} className="h-7 rounded-md px-2 text-[12px] font-medium text-blue-600 hover:bg-blue-50">Xoá lọc</button>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {/* Danh sách | Sheet | Kanban (EXC-2027, EXC-2191). Dưới 768px ẩn nút Sheet, luôn hiện Danh sách (EXC-2027 mục 7). */}
          <div className={canKanban ? "mr-1" : "mr-1 hidden md:block"}>
            <CustomerViewSwitch active={sheetMode ? "sheet" : "list"} canKanban={canKanban} hasSheet={!!sheet} onListView={switchView} />
          </div>
          <CustomSelect variant="filter" label="Sắp xếp" allValue="new" value={sort} onChange={(v) => setSort(v as Sort)} options={sortOptions.map((s) => ({ value: s.value, label: s.label }))} />
          <button ref={colBtnRef} type="button" onClick={() => setColMenuOpen((v) => !v)} aria-expanded={colMenuOpen} aria-haspopup="dialog"
            className={`flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[12px] font-medium transition-colors ${
              columnsChanged ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}>
            <Columns3 size={13} aria-hidden /> Cột
            {columnsChanged && <span className="text-[11px] opacity-80">({shownColumns.length}/{columns.length})</span>}
          </button>
        </div>
      </div>
      <p className="text-[12px] text-slate-500" aria-live="polite">
        {shownRows.length} / {customers.length} khách
      </p>
      {sheetMode && sheet ? (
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
          onTabMoved={sheet.onTabMoved}
        />
      ) : (
      <div className="overflow-x-auto rounded-xl border border-slate-200/70 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        {/* Bảng rộng hơn khung (nhiều cột) → cuộn ngang. */}
        <table className="w-full text-[13px]" style={{ minWidth: Math.max(760, shownColumns.length * 130 + (selection ? 40 : 0)) }} aria-label="Danh sách khách hàng">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-left">
              {selection && (
                <th className="w-10 px-3 py-2.5">
                  <SelectAllBox total={selectableIds.length} checked={selectedCount} onToggle={toggleAll} />
                </th>
              )}
              {shownColumns.map((col) => (
                <th key={col.key} className={`${th} whitespace-nowrap ${col.numeric ? "text-right" : ""}`}>{col.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={cols} className="px-4 py-10 text-center text-[13px] text-slate-500">{noRowsText}</td>
              </tr>
            ) : (
              rows.map((c) => {
                const m = metrics[c.id] ?? EMPTY;
                const selectable = selection?.canSelect(c) ?? false;
                const checked = selectable && (selection?.selected.has(c.id) ?? false);
                const cell = (col: CustomerColumnDef): ReactNode => {
                  const fieldId = customFieldIdOfColumn(col.key);
                  if (fieldId) {
                    const field = fieldById.get(fieldId);
                    const raw = fieldValues[c.id]?.[fieldId];
                    const text = field ? formatCustomFieldCell(field.type, raw, memberName) : "";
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
                          {c.code && !shownKeys.has("code") && <span className="mr-1.5 font-mono text-[11px] text-slate-400">{c.code}</span>}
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
                          {m.expectedOpen > 0 && <span className="block text-[11px] text-blue-700">dự kiến {formatMoneyPlain(m.expectedOpen)}</span>}
                        </>
                      ) : DASH;
                    case "lastTouch":
                      return m.lastInteractionAt ? formatVnDate(m.lastInteractionAt) : <span className="text-slate-500">Chưa có</span>;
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
                    case "contactType":
                      return textCell(contactTypeLabel(c.contactType));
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
                    case "location":
                      return textCell(locationCellText(c), true);
                    default:
                      return DASH;
                  }
                };
                return (
                  <tr key={c.id} onClick={() => onOpen(c.id)} aria-selected={selection ? checked : undefined}
                    className={`cursor-pointer border-b border-slate-100 transition-colors last:border-0 ${checked ? "bg-blue-50/60 hover:bg-blue-50" : "hover:bg-slate-50"}`}>
                    {selection && (
                      // Bấm cả ô (không chỉ checkbox) để chọn — không mở panel khách.
                      <td className="w-10 px-3 py-2.5" onClick={(e) => { e.stopPropagation(); if (selectable) toggleRow(c.id); }}>
                        <input type="checkbox" checked={checked} disabled={!selectable} onChange={() => toggleRow(c.id)} onClick={(e) => e.stopPropagation()}
                          aria-label={`Chọn ${c.name}`} title={selectable ? undefined : "Không có quyền xoá khách này"}
                          className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-blue-600 disabled:cursor-not-allowed disabled:opacity-40" />
                      </td>
                    )}
                    {shownColumns.map((col) => (
                      <td key={col.key} className={`px-3 py-2.5 text-slate-700 ${
                        col.key === "name" ? "max-w-[260px]" : col.key === "source" ? "max-w-[200px]" : col.key === "tags" ? "" : "whitespace-nowrap"
                      } ${col.numeric ? MONEY_CELL : ""}`}>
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
      )}

      {colMenuOpen && (
        <Popover anchorRef={colBtnRef} onClose={closeColMenu} width={280} maxHeight={480} align="right">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
            <span className="text-[13px] font-semibold text-slate-900">Cột hiển thị</span>
            <button type="button" disabled={!columnsChanged} onClick={() => saveColPrefs({})}
              className="text-[12px] font-medium text-blue-600 hover:underline disabled:text-slate-300 disabled:no-underline">
              Về mặc định
            </button>
          </div>
          <div className="min-h-0 overflow-y-auto py-1">
            {([["info", "Thông tin khách"], ["custom", "Trường tuỳ chỉnh"]] as const).map(([group, title]) => {
              const list = columns.filter((col) => col.group === group);
              return (
                <div key={group} role="group" aria-label={title}>
                  <div className="px-4 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{title}</div>
                  {list.length === 0 && <p className="px-4 py-1.5 text-[12px] text-slate-400">Space chưa có trường tuỳ chỉnh cho khách.</p>}
                  {list.map((col) => {
                    const shown = shownKeys.has(col.key);
                    return (
                      <button key={col.key} type="button" role="menuitemcheckbox" aria-checked={shown} disabled={col.locked}
                        title={col.locked ? "Cột này luôn hiện" : undefined}
                        onClick={() => saveColPrefs(setCustomerColumnVisible(columns, colPrefs, col.key, !shown))}
                        className="flex w-full items-center gap-2.5 px-4 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-100 disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent">
                        <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${shown ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white"}`}>
                          {shown && <Check size={11} strokeWidth={3} />}
                        </span>
                        <span className="truncate">{col.label}</span>
                        {col.locked && <span className="ml-auto text-[11px] text-slate-400">Luôn hiện</span>}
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
