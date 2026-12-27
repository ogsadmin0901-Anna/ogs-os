"use client";

import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Copy,
  ExternalLink,
  FileText,
  Pencil,
  Globe,
  HardDrive,
  Lock,
  NotebookText,
  Plus,
  Presentation,
  RefreshCw,
  Search,
  Sheet,
  SlidersHorizontal,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { useMessages } from "next-intl";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";
import { OverflowMenu, type OverflowMenuItem } from "@/components/os/overflow-menu";
import { FormField, OS_ACTION_CLASS, OS_INPUT_CLASS, StatusChip, type StatusTone } from "@/components/os/os-ui";
import { MobileFilterCell } from "@/components/os/mobile-filter-grid";
import { M_BTN_PRIMARY, M_BTN_SECONDARY, MobileSheet } from "@/components/mobile/mobile-ui";
import { DmyDatePicker } from "@/components/ui/dmy-date-picker";
import { actionErrorMessage } from "@/lib/action-error";
import {
  formatHubDate,
  formatHubDateTime,
  appHubBranch,
  hubTranslator,
  type HubLocale,
  type HubTranslator,
} from "@/lib/company-hub/hub-i18n";
import {
  HUB_DEPARTMENTS,
  HUB_SHEET_CLEAR,
  HUB_TYPE_VALUES,
  checkHubLink,
  googleCopyUrl,
  hasHubFilters,
  hubChipLabelKey,
  hubDateError,
  hubFilterHref,
  hubLinkKind,
  hubSheetFilterCount,
  hubTabHref,
  hubTypeLabelKey,
  primaryLinkUrl,
  safeHref,
  visibleHubChips,
  type HubFilters,
  type HubGroupCounts,
  type HubLinkKind,
  type HubTab,
} from "@/lib/company-hub/hub-model";
import { SHARING_LEVELS, canAssignSharingLevel, type SharingLevelCode } from "@/lib/sharing-level";
import { SAFE_PAGE } from "@/lib/screen-state-model";
import { cn } from "@/lib/utils";

// Mảnh giao diện dùng chung của Company Hub (OGS-34, OGS-99): bộ dịch VI / EN (ngôn ngữ chung OGS-73), chip mức chia sẻ / cảnh báo link,
// icon theo loại link, nút Mở nguồn / Tạo bản sao / Mở xem, ô tìm (ghi ?q= → máy chủ lọc), danh sách bảng (desktop) / thẻ (mobile),
// hộp thoại, ô form, 4 trạng thái.

// ---------- Bộ dịch ----------

const HubI18nContext = createContext<{ locale: HubLocale; t: HubTranslator }>({ locale: "vi", t: hubTranslator("vi") });

/** Chữ mới OGS-207 (messages/*.json chung, nhánh components.companyHub) lấy từ next-intl — đã có sẵn ở trình duyệt. */
export function HubI18nProvider({ locale, children }: { locale: HubLocale; children: ReactNode }) {
  const messages = useMessages();
  const value = useMemo(() => ({ locale, t: hubTranslator(locale, appHubBranch(messages)) }), [locale, messages]);
  return <HubI18nContext.Provider value={value}>{children}</HubI18nContext.Provider>;
}

export function useHubT() {
  const ctx = useContext(HubI18nContext);
  return {
    ...ctx,
    date: (v: string | null | undefined) => formatHubDate(v, ctx.locale),
    dateTime: (v: string | null | undefined) => formatHubDateTime(v, ctx.locale),
  };
}

// ---------- Chip ----------

const SHARING_TONE: Record<SharingLevelCode, StatusTone> = { CORE_INTERNAL: "red", INTERNAL: "gray", SHAREABLE: "blue" };

export function SharingChip({ level, className }: { level: SharingLevelCode; className?: string }) {
  const { t } = useHubT();
  return <StatusChip label={t(`sharing.${level}`)} tone={SHARING_TONE[level]} className={className} />;
}

/** Cỡ nhỏ của chip trên thẻ gọn điện thoại (OGS-273): Nội bộ, Bài kiểm tra, trạng thái. */
export const MINI_CHIP = "px-1.5 py-0 text-[10px] leading-4";

/** "Link có thể hỏng" khi link không phải http(s) — chỉ còn ở dữ liệu cũ (chỉ kiểm định dạng, không gọi ra mạng). */
export function LinkWarning({ url }: { url: string | null | undefined }) {
  const { t } = useHubT();
  if (!url || checkHubLink(url) === "ok") return null;
  return (
    <span title={t("common.linkWarningHint")} className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
      <AlertTriangle size={11} aria-hidden /> {t("common.linkWarning")}
    </span>
  );
}

// ---------- Nút ----------

export const BTN_GHOST =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md border border-os-line bg-white px-2.5 text-[11px] font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60";
export const BTN_DANGER =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md border border-red-200 bg-white px-2.5 text-[11px] font-semibold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60";

const LINK_ICONS: Record<HubLinkKind, LucideIcon> = { drive: HardDrive, docs: FileText, sheets: Sheet, slides: Presentation, notion: NotebookText, web: Globe };

/** Icon theo loại link: Google Drive / Docs / Sheets / Slides, Notion, còn lại icon web. */
export function LinkKindIcon({ url, size = 12, className }: { url: string | null | undefined; size?: number; className?: string }) {
  const Icon = LINK_ICONS[hubLinkKind(url)];
  return <Icon size={size} aria-hidden className={className} />;
}

/** Link ra ngoài (tab mới). Link không phải http(s) → không có nút. */
export function ExternalButton({
  url,
  label,
  primary,
  icon = "open",
  title,
}: {
  url: string | null | undefined;
  label: string;
  primary?: boolean;
  icon?: "open" | "copy" | "kind";
  title?: string;
}) {
  const href = safeHref(url);
  if (!href) return null;
  const Icon = icon === "copy" ? Copy : ExternalLink;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={title} className={primary ? OS_ACTION_CLASS : BTN_GHOST}>
      {icon === "kind" ? <LinkKindIcon url={href} /> : <Icon size={12} aria-hidden />} {label}
    </a>
  );
}

/** "Mở nguồn": mở link đầu tiên ở tab mới, icon theo loại link. Dòng không có link (hoặc link cũ không phải http/https) → ẩn. */
export function OpenSourceButton({ links, primary }: { links: readonly { url: string }[]; primary?: boolean }) {
  const { t } = useHubT();
  const url = primaryLinkUrl(links);
  return <ExternalButton url={url} label={t("common.openSource")} primary={primary} icon="kind" title={t(`linkKind.${hubLinkKind(url)}`)} />;
}

/** Mẫu: link chính là Google Docs / Sheets / Slides → "Tạo bản sao" (link /copy, link gốc trong OS không đổi); link khác → không có nút. */
export function TemplateCopyButton({ url }: { url: string | null | undefined }) {
  const { t } = useHubT();
  const copy = googleCopyUrl(url);
  return copy ? <ExternalButton url={copy} label={t("common.makeCopy")} icon="copy" /> : null;
}

export function AddButton({ onClick }: { onClick: () => void }) {
  const { t } = useHubT();
  return (
    <button type="button" onClick={onClick} className={OS_ACTION_CLASS}>
      <Plus size={12} aria-hidden /> {t("common.add")}
    </button>
  );
}

/**
 * Nút "Mở" nhỏ của 1 dòng (OGS-252 — thay nút "Mở nguồn" xanh đậm): có link nguồn http(s) → mở link đầu tiên ở tab mới (icon theo loại
 * link); không có → mở trang chi tiết.
 */
export function OpenButton({ links, detailHref }: { links: readonly { url: string }[]; detailHref: string }) {
  const { t } = useHubT();
  const url = primaryLinkUrl(links);
  const href = safeHref(url);
  if (!href) {
    return (
      <Link href={detailHref} title={t("list.openDetailTitle")} className={BTN_GHOST}>
        <ExternalLink size={12} aria-hidden /> {t("list.open")}
      </Link>
    );
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={t("list.openSourceTitle", { kind: t(`linkKind.${hubLinkKind(url)}`) })} className={BTN_GHOST}>
      <LinkKindIcon url={href} /> {t("list.open")}
    </a>
  );
}

/**
 * Menu "⋯" của 1 dòng / trang chi tiết (OGS-252, kiểu OGS-251): `items` (thao tác riêng của tab) → Sửa → Xoá (chữ đỏ, cuối, có hỏi xác
 * nhận ở nơi gọi). Không truyền onEdit / onDelete (không có quyền) thì không có mục đó; menu không còn mục nào → ẩn luôn nút "⋯".
 */
export function HubRowMenu({
  name,
  items = [],
  onEdit,
  onDelete,
  compact,
}: {
  name: string;
  items?: readonly OverflowMenuItem[];
  onEdit?: () => void;
  onDelete?: () => void;
  /** Nút "⋯" nhỏ không viền (thẻ gọn điện thoại, OGS-273) — vùng bấm vẫn cao 40px. */
  compact?: boolean;
}) {
  const { t } = useHubT();
  return (
    <OverflowMenu
      label={t("common.actionsFor", { name })}
      triggerClassName={compact ? "h-10 w-9 border-transparent bg-transparent text-slate-500" : undefined}
      items={[
        ...items,
        { key: "edit", label: t("common.edit"), icon: <Pencil size={15} />, onSelect: onEdit, hidden: !onEdit },
        { key: "delete", label: t("common.delete"), icon: <Trash2 size={15} />, onSelect: onDelete, danger: true, hidden: !onDelete },
      ]}
    />
  );
}

// ---------- Thanh lọc chung 4 tab + chip nhóm (OGS-207) ----------

/** Ô lọc riêng của tab (Templates: Nhóm dịch vụ, Trạng thái) — máy tính là ô chọn trên thanh, điện thoại là 1 mục trong bảng Lọc. */
export interface HubExtraSelect {
  field: "service" | "status";
  label: string;
  options: readonly CustomSelectOption[];
}

/**
 * Thanh lọc chung. Máy tính (≥ md): ô tìm (?q=, gõ xong 300 ms) · Bộ phận · Loại tài liệu · (Templates: `extraSelects`) · Cập nhật Từ –
 * Đến · Xóa lọc · chip phụ (`extra`) + nút Thêm. Điện thoại (OGS-273): ô tìm + nút "Lọc · n" (Bộ phận, Loại tài liệu, ô riêng của tab,
 * ngày cập nhật Từ / Đến nằm trong bảng Lọc trượt từ đáy) và nút + nổi thay nút Thêm. Dưới cùng là hàng chip "Tất cả (N)" + nhóm của
 * tab. Mọi thay đổi ghi lên đường dẫn → máy chủ lọc + đếm lại (theo quyền).
 */
export function HubFilterBar({
  tab,
  filters,
  counts,
  placeholder,
  onAdd,
  extra,
  extraSelects = [],
  shown,
}: {
  tab: HubTab;
  filters: HubFilters;
  counts: HubGroupCounts;
  /** Số tài liệu đang hiện (= số trên chip đang chọn). */
  shown?: number;
  placeholder: string;
  /** Có quyền Thêm → nút Thêm (máy tính) / nút + nổi (điện thoại). */
  onAdd?: () => void;
  /** Chip phụ (vd số bản tin Chờ duyệt): máy tính cạnh nút Thêm, điện thoại cạnh dòng số tài liệu. */
  extra?: ReactNode;
  extraSelects?: readonly HubExtraSelect[];
}) {
  const { t } = useHubT();
  const router = useRouter();
  const [value, setValue] = useState(filters.q);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fromId = useId();
  const toId = useId();
  const errorId = useId();
  /** Từ khoá ô này vừa ghi lên URL — URL đổi vì lý do khác (Xóa lọc, Back) thì mới chép lại vào ô. */
  const pushed = useRef(filters.q);
  useEffect(() => {
    if (filters.q !== pushed.current) {
      pushed.current = filters.q;
      setValue(filters.q);
    }
  }, [filters.q]);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  const go = (patch: Partial<HubFilters>) => {
    if (timer.current) clearTimeout(timer.current);
    start(() => router.replace(hubFilterHref(tab, { ...filters, q: pushed.current, ...patch }), { scroll: false }));
  };
  const onSearch = (v: string) => {
    setValue(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      pushed.current = v.trim().replace(/\s+/g, " ");
      start(() => router.replace(hubFilterHref(tab, { ...filters, q: pushed.current }), { scroll: false }));
    }, 300);
  };
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    pushed.current = "";
    setValue("");
    start(() => router.replace(hubTabHref(tab), { scroll: false }));
  };
  const dateError = hubDateError(filters);
  const active = hasHubFilters(filters);
  const sheetCount = hubSheetFilterCount(filters);
  const departments = HUB_DEPARTMENTS.filter((d) => d !== "all").map((d) => ({ value: d, label: t(`department.${d}`) }));
  const types = HUB_TYPE_VALUES[tab].map((v) => ({ value: v, label: t(hubTypeLabelKey(tab, v)) }));
  const searchInput = (className: string, inputClass?: string) => (
    <label className={cn("relative", className)}>
      <span className="sr-only">{t("common.search")}</span>
      <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        maxLength={100}
        value={value}
        onChange={(e) => onSearch(e.target.value)}
        placeholder={placeholder}
        className={cn(OS_INPUT_CLASS, "pl-8 text-[16px] md:text-[12px]", inputClass)}
      />
    </label>
  );
  return (
    <div className={cn("mb-2 space-y-2", pending && "opacity-80")} aria-busy={pending || undefined}>
      {/* Điện thoại / máy tính bảng nhỏ (< md): 1 hàng ô tìm + nút Lọc. */}
      <div role="search" aria-label={t("filters.barAria")} className="flex items-center gap-2 md:hidden" data-hub-mobile-filter="">
        {searchInput("min-w-0 flex-1", "h-10")}
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          aria-haspopup="dialog"
          data-hub-filter-button=""
          className={cn(
            "inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50",
            sheetCount > 0 ? "border-os-primary bg-os-soft text-os-primary" : "border-os-line bg-white text-slate-700",
          )}
        >
          <SlidersHorizontal size={14} aria-hidden />
          {sheetCount > 0 ? t("filters.filterCount", { count: sheetCount }) : t("filters.filter")}
        </button>
      </div>
      {/* Máy tính (≥ md): thanh lọc đầy đủ như cũ. */}
      <div role="search" aria-label={t("filters.barAria")} className="hidden flex-wrap items-start gap-2 md:flex">
        {searchInput("min-w-[180px] flex-1 sm:max-w-[240px]")}
        <FilterSelect label={t("filters.department")} value={filters.dept ?? ""} onChange={(v) => go({ dept: (v || null) as HubFilters["dept"] })} options={departments} allLabel={t("department.all")} />
        {types.length > 0 && <FilterSelect label={t("filters.type")} value={filters.type ?? ""} onChange={(v) => go({ type: v || null })} options={types} />}
        {extraSelects.map((x) => (
          <FilterSelect key={x.field} label={x.label} value={filters[x.field] ?? ""} onChange={(v) => go({ [x.field]: v || null })} options={x.options} />
        ))}
        <div className="flex flex-col">
          <div className="flex flex-wrap items-center gap-1.5">
            <label htmlFor={fromId} className="text-[11px] font-semibold text-slate-600">
              {t("filters.from")}
            </label>
            <input
              id={fromId}
              type="date"
              value={filters.from ?? ""}
              max={filters.to ?? undefined}
              onChange={(e) => go({ from: e.target.value || null })}
              aria-invalid={dateError || undefined}
              aria-describedby={dateError ? errorId : undefined}
              className={cn(OS_INPUT_CLASS, "w-[132px] text-[16px] md:text-[12px]", dateError && "border-red-400")}
            />
            <label htmlFor={toId} className="text-[11px] font-semibold text-slate-600">
              {t("filters.to")}
            </label>
            <input
              id={toId}
              type="date"
              value={filters.to ?? ""}
              min={filters.from ?? undefined}
              onChange={(e) => go({ to: e.target.value || null })}
              aria-invalid={dateError || undefined}
              aria-describedby={dateError ? errorId : undefined}
              className={cn(OS_INPUT_CLASS, "w-[132px] text-[16px] md:text-[12px]", dateError && "border-red-400")}
            />
          </div>
          {dateError && (
            <p id={errorId} role="alert" className="mt-1 text-[11px] font-medium text-red-600">
              {t("filters.dateRangeInvalid")}
            </p>
          )}
        </div>
        <button type="button" onClick={clear} disabled={!active} data-hub-clear-filters className={cn(BTN_GHOST, "h-8")}>
          <X size={12} aria-hidden /> {t("filters.clear")}
        </button>
        {(extra || onAdd) && (
          <div className="ml-auto flex items-center gap-2">
            {extra}
            {onAdd && <AddButton onClick={onAdd} />}
          </div>
        )}
      </div>
      <HubGroupChips tab={tab} selected={filters.group} counts={counts} onSelect={(group) => go({ group })} />
      {(shown !== undefined || extra) && (
        <div className="flex min-h-4 flex-wrap items-center gap-2">
          {shown !== undefined && (
            <p className="text-[11px] text-slate-500 tabular-nums" aria-live="polite" data-hub-shown={shown}>
              {t("filters.resultCount", { count: shown })}
            </p>
          )}
          {extra && <div className="md:hidden">{extra}</div>}
        </div>
      )}
      {sheetOpen && (
        <MobileSheet title={t("filters.sheetTitle")} onClose={() => setSheetOpen(false)}>
          <div className="divide-y divide-os-line" data-hub-filter-sheet="">
            <SheetOptions label={t("filters.department")} value={filters.dept} allLabel={t("department.all")} options={departments} onChange={(v) => go({ dept: v as HubFilters["dept"] })} />
            {types.length > 0 && <SheetOptions label={t("filters.type")} value={filters.type} options={types} onChange={(v) => go({ type: v })} />}
            {extraSelects.map((x) => (
              <SheetOptions key={x.field} label={x.label} value={filters[x.field]} options={x.options} onChange={(v) => go({ [x.field]: v })} />
            ))}
            <fieldset className="py-3">
              <legend className="mb-2 text-[13px] font-semibold text-os-ink">{t("filters.updatedRange")}</legend>
              <div className="grid grid-cols-2 gap-2">
                <div className="min-w-0">
                  <label htmlFor={`${fromId}-m`} className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {t("filters.from")}
                  </label>
                  <DmyDatePicker id={`${fromId}-m`} value={filters.from ?? ""} onChange={(v) => go({ from: v || null })} placeholder={t("filters.datePlaceholder")} clearLabel={t("filters.clearDate")} />
                </div>
                <div className="min-w-0">
                  <label htmlFor={`${toId}-m`} className="mb-1 block text-[11px] font-semibold text-slate-600">
                    {t("filters.to")}
                  </label>
                  <DmyDatePicker id={`${toId}-m`} value={filters.to ?? ""} onChange={(v) => go({ to: v || null })} placeholder={t("filters.datePlaceholder")} clearLabel={t("filters.clearDate")} />
                </div>
              </div>
              {dateError && (
                <p role="alert" className="mt-1 text-[11px] font-medium text-red-600">
                  {t("filters.dateRangeInvalid")}
                </p>
              )}
            </fieldset>
          </div>
          <div className="mt-2 flex gap-2 border-t border-os-line pt-3">
            <button type="button" onClick={() => go(HUB_SHEET_CLEAR)} disabled={sheetCount === 0} data-hub-clear-filters className={cn(M_BTN_SECONDARY, "flex-1")}>
              {t("filters.clear")}
            </button>
            <button type="button" onClick={() => setSheetOpen(false)} className={cn(M_BTN_PRIMARY, "flex-1")}>
              {t("filters.done")}
            </button>
          </div>
        </MobileSheet>
      )}
      {onAdd && <AddFab onClick={onAdd} />}
    </div>
  );
}

/** 1 ô lọc trong bảng Lọc điện thoại: các lựa chọn là nút tròn, chọn 1 (bấm "Tất cả" hoặc bấm lại lựa chọn đang chọn để bỏ). */
function SheetOptions({
  label,
  value,
  options,
  allLabel,
  onChange,
}: {
  label: string;
  value: string | null;
  options: readonly CustomSelectOption[];
  allLabel?: string;
  onChange: (v: string | null) => void;
}) {
  const { t } = useHubT();
  return (
    <fieldset className="py-3">
      <legend className="mb-2 text-[13px] font-semibold text-os-ink">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" aria-pressed={!value} onClick={() => onChange(null)} className={cn(chipClass(!value), "h-9")}>
          {allLabel ?? t("common.all")}
        </button>
        {options.map((o) => {
          const on = value === o.value;
          return (
            <button key={o.value} type="button" aria-pressed={on} onClick={() => onChange(on ? null : o.value)} className={cn(chipClass(on), "h-9 max-w-full truncate")}>
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * Nút + nổi "Thêm tài liệu" của điện thoại (< md, OGS-273). Nút Tạo nhanh chung của app đã nằm ở góc phải dưới (56px, ngay trên thanh
 * đáy) → nút này đứng ngay trên nó, nhỏ hơn (48px), nền trắng chữ màu chủ đạo để không lẫn.
 */
function AddFab({ onClick }: { onClick: () => void }) {
  const { t } = useHubT();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={t("list.addDocument")}
      title={t("list.addDocument")}
      data-hub-add-fab=""
      className="no-print fixed bottom-[calc(var(--os-tabbar-h)+env(safe-area-inset-bottom)+84px)] right-5 z-40 inline-flex size-12 items-center justify-center rounded-full border border-os-primary bg-white text-os-primary shadow-[var(--os-shadow-pop)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50 active:bg-os-soft md:hidden"
    >
      <Plus size={22} aria-hidden />
    </button>
  );
}

const CHIP_BASE =
  "inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50";
const chipClass = (on: boolean) =>
  cn(CHIP_BASE, on ? "border-os-primary bg-os-primary text-white" : "border-os-line bg-white text-slate-700 hover:bg-slate-50");

/**
 * Hàng chip nhóm: "Tất cả (N)" đứng đầu (mặc định, luôn có); bấm chip đang chọn (hoặc "Tất cả") để bỏ. Chip 0 tài liệu vẫn hiện — trừ
 * Market Update: chip theo Chuyên mục, chỉ chuyên mục đang có bản tin (OGS-252, visibleHubChips). 1 hàng, chỉ vuốt ngang (OGS-227).
 */
export function HubGroupChips({ tab, selected, counts, onSelect }: { tab: HubTab; selected: string | null; counts: HubGroupCounts; onSelect: (group: string | null) => void }) {
  const { t } = useHubT();
  return (
    <ScrollTabsNav as="div" role="group" ariaLabel={t("filters.groupsAria")} activeKey={selected ?? "all"} className="flex gap-1.5 pb-0.5" data-hub-chips={tab}>
      <button type="button" aria-pressed={!selected} onClick={() => onSelect(null)} data-hub-chip="all" className={chipClass(!selected)}>
        {t("filters.allChip", { count: counts.total })}
      </button>
      {visibleHubChips(tab, counts, selected).map((g) => {
        const on = selected === g.key;
        return (
          <button key={g.key} type="button" aria-pressed={on} onClick={() => onSelect(on ? null : g.key)} data-hub-chip={g.key} className={chipClass(on)}>
            {t("filters.chip", { label: t(hubChipLabelKey(tab, g.key)), count: g.count })}
          </button>
        );
      })}
    </ScrollTabsNav>
  );
}

export function FilterSelect({
  label,
  value,
  onChange,
  options,
  allLabel,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly CustomSelectOption[];
  /** Chữ của lựa chọn "không lọc" (mặc định "Tất cả"). */
  allLabel?: string;
}) {
  const { t } = useHubT();
  // Ô 1/2 hàng trên điện thoại (OGS-261); từ sm khung bọc biến mất.
  return (
    <MobileFilterCell>
      <CustomSelect
        variant="filter"
        label={label}
        allValue=""
        value={value}
        onChange={onChange}
        options={[{ value: "", label: allLabel ?? t("common.all") }, ...options]}
        aria-label={label}
        emptyText={t("common.noOptions")}
      />
    </MobileFilterCell>
  );
}

// ---------- Danh sách: bảng desktop / thẻ mobile ----------

export interface HubColumn<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  /** title = dòng đậm trên thẻ mobile; status = góc phải thẻ; hide = không hiện trên thẻ. */
  mobile?: "title" | "status" | "meta" | "hide";
}

export function HubList<T>({
  columns,
  rows,
  rowKey,
  actions,
  rowMenu,
  onRowClick,
  sticky,
  empty,
  compactCard,
  compactOrder,
  fabSpace,
}: {
  columns: readonly HubColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  actions?: (row: T) => ReactNode;
  /** Menu "⋯" của dòng (OGS-100): cột cuối trên máy tính, góc phải thẻ trên điện thoại. */
  rowMenu?: (row: T) => ReactNode;
  /** Bấm vào dòng (không phải nút / link trong dòng). */
  onRowClick?: (row: T) => void;
  /**
   * Bảng chính của 1 tab (OGS-252): khung có viền, cuộn dọc trong khung, hàng tiêu đề cột dính ở trên khi cuộn. Không bật (bảng phụ,
   * vd danh sách phiên bản) → như cũ.
   */
  sticky?: boolean;
  /** Bảng không có dòng nào → 1 dòng chữ này (vd "Chưa có tài liệu"). */
  empty?: ReactNode;
  /**
   * Thẻ gọn trên điện thoại (OGS-273, mặc định tắt — chỉ 4 tab Company Hub bật): mỗi dòng 1 thẻ 1 dòng (icon loại link · tên · chip nhỏ ·
   * "⋯"), bấm thẻ = Mở. Bật thì trên điện thoại bỏ qua cột phụ, `actions` và `onRowClick`; máy tính không đổi.
   */
  compactCard?: (row: T) => HubCompactCard;
  /** Thứ tự riêng của thẻ gọn điện thoại (vd Market: Chờ duyệt lên đầu); bảng máy tính giữ thứ tự `rows`. */
  compactOrder?: (rows: readonly T[]) => readonly T[];
  /** Trang có nút + nổi (điện thoại) → chừa chỗ cuối danh sách thẻ để nút không che thẻ cuối. */
  fabSpace?: boolean;
}) {
  const { t } = useHubT();
  const titleCol = columns.find((c) => c.mobile === "title") ?? columns[0];
  const statusCols = columns.filter((c) => c.mobile === "status");
  const metaCols = columns.filter((c) => c !== titleCol && !statusCols.includes(c) && c.mobile !== "hide");
  const click = (row: T) => (e: React.MouseEvent) => {
    if (!onRowClick || (e.target as HTMLElement).closest("a,button,input,label")) return;
    onRowClick(row);
  };
  const hasActions = !!(actions || rowMenu);
  const th = cn("h-8 px-3 text-[11px] font-bold text-os-ink", sticky && "sticky top-0 z-[1] bg-os-soft shadow-[inset_0_-1px_0_var(--os-line)]");
  return (
    <>
      <div
        className={cn(
          "hidden md:block",
          sticky ? "max-h-[calc(100dvh-15rem)] overflow-auto rounded-lg border border-os-line bg-white" : "overflow-x-auto rounded-md",
        )}
        data-hub-table={sticky ? "" : undefined}
      >
        <table className="w-full border-collapse text-left text-[12px]">
          <thead>
            <tr className="bg-os-soft">
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cn(th, c.className)}>
                  {c.header}
                </th>
              ))}
              {hasActions && (
                <th scope="col" className={cn(th, "text-right", rowMenu && !actions && "w-12")}>
                  <span className="sr-only">{t("common.actions")}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && empty && (
              <tr data-hub-empty-row="">
                <td colSpan={columns.length + (hasActions ? 1 : 0)} className="h-10 px-3 text-center text-[12px] text-slate-500">
                  {empty}
                </td>
              </tr>
            )}
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? click(row) : undefined}
                className={cn("h-9 border-b border-os-line bg-white last:border-b-0", onRowClick && "cursor-pointer hover:bg-os-input")}
              >
                {columns.map((c) => (
                  <td key={c.key} className={cn("px-3 py-1 align-middle text-slate-700", c.className)}>
                    {c.cell(row)}
                  </td>
                ))}
                {hasActions && (
                  <td className="whitespace-nowrap px-3 py-1 text-right align-middle">
                    <div className="flex items-center justify-end gap-1.5">
                      {actions?.(row)}
                      {rowMenu?.(row)}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && empty && (
        <p data-hub-empty-row="" className="rounded-lg border border-os-line bg-white px-3 py-3 text-center text-[12px] text-slate-500 md:hidden">
          {empty}
        </p>
      )}
      {compactCard ? (
        <ul className={cn("space-y-1.5 md:hidden", fabSpace && "pb-16")} data-hub-compact="">
          {(compactOrder ? compactOrder(rows) : rows).map((row) => (
            <HubCompactItem key={rowKey(row)} card={compactCard(row)} />
          ))}
        </ul>
      ) : (
        <ul className="space-y-2 md:hidden">
          {rows.map((row) => (
            <li key={rowKey(row)} onClick={onRowClick ? click(row) : undefined} className={cn("rounded-lg border border-os-line bg-white p-3", onRowClick && "cursor-pointer")}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 break-words text-[13px] font-bold text-os-ink">{titleCol.cell(row)}</div>
                {statusCols.map((c) => (
                  <div key={c.key} className="shrink-0">
                    {c.cell(row)}
                  </div>
                ))}
                {rowMenu && <div className="-mr-1 -mt-1 shrink-0">{rowMenu(row)}</div>}
              </div>
              {metaCols.length > 0 && (
                <div className="mt-1 space-y-0.5 text-[12px] text-slate-500">
                  {metaCols.map((c) => (
                    <div key={c.key} className="flex min-w-0 gap-1">
                      <span className="shrink-0 text-slate-400">{c.header}:</span>
                      <span className="min-w-0 break-words">{c.cell(row)}</span>
                    </div>
                  ))}
                </div>
              )}
              {actions && <div className="mt-2 flex flex-wrap gap-1.5 [&>*]:h-9 [&>*]:flex-1 [&>*]:text-[12px]">{actions(row)}</div>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Nội dung 1 thẻ gọn (OGS-273). */
export interface HubCompactCard {
  name: string;
  /** Số thứ tự (Gói onboarding) — có thì hiện số thay icon loại link. */
  step?: number;
  /** Link nguồn đầu tiên: http(s) → bấm thẻ mở link ở tab mới; không có / không hợp lệ → bấm thẻ vào `detailHref`. */
  url: string | null;
  detailHref: string;
  /** Chip nhỏ bên phải tên, cùng hàng (MINI_CHIP): Nội bộ; Templates thêm trạng thái; Market chỉ Chờ duyệt / Đã duyệt. */
  chips?: ReactNode;
  /** Menu "⋯" (nằm trên lớp link của thẻ — bấm không mở thẻ). */
  menu?: ReactNode;
}

/**
 * Thẻ gọn 1 dòng (cao 44px): icon loại link (không có link → icon tài liệu) · tên (1 dòng, dư cắt "…") + icon "Link có thể hỏng" · chip
 * nhỏ cùng hàng · "⋯". Cả thẻ là 1 link (lớp phủ ::after của tên) → bấm chỗ nào trên thẻ cũng Mở, trừ nút "⋯" (z-[1], nằm trên lớp phủ).
 */
export function HubCompactItem({ card }: { card: HubCompactCard }) {
  const { t } = useHubT();
  const href = safeHref(card.url);
  const broken = !!card.url && checkHubLink(card.url) !== "ok";
  const Icon = href ? LINK_ICONS[hubLinkKind(href)] : FileText;
  const nameClass =
    "min-w-0 truncate text-[13px] font-semibold leading-snug text-os-ink outline-none after:absolute after:inset-0 after:rounded-lg after:content-['']";
  return (
    <li
      data-hub-card=""
      className="relative flex min-h-11 items-center gap-2.5 rounded-lg border border-os-line bg-white py-1 pl-2.5 pr-0.5 transition-colors focus-within:ring-2 focus-within:ring-os-accent/50 active:bg-os-input"
    >
      {card.step !== undefined ? (
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-os-primary text-[11px] font-bold text-white" aria-label={t("training.step", { n: card.step })}>
          {card.step}
        </span>
      ) : (
        <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-md bg-os-soft text-os-primary">
          <Icon size={15} />
        </span>
      )}
      <div className="flex min-w-0 flex-1 items-center gap-1">
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" title={t("list.openSourceTitle", { kind: t(`linkKind.${hubLinkKind(href)}`) })} className={nameClass}>
            {card.name}
          </a>
        ) : (
          <Link href={card.detailHref} title={t("list.openDetailTitle")} className={nameClass}>
            {card.name}
          </Link>
        )}
        {broken && (
          <span title={t("common.linkWarningHint")} data-hub-link-warning="" className="shrink-0 text-amber-600">
            <AlertTriangle size={13} aria-hidden />
            <span className="sr-only">{t("common.linkWarning")}</span>
          </span>
        )}
      </div>
      {card.chips && <div className="flex max-w-[45%] shrink-0 items-center gap-1 overflow-hidden">{card.chips}</div>}
      {card.menu && <div className="relative z-[1] shrink-0">{card.menu}</div>}
    </li>
  );
}

/** Hộp "Xem chi tiết" từ menu "⋯" của thẻ gọn (OGS-273): các thông tin phụ không còn trên thẻ (Nhóm, Người cập nhật, Ngày sửa…). */
export function HubFactsDialog({
  title,
  facts,
  detailHref,
  onClose,
}: {
  title: string;
  facts: readonly { key: string; label: string; value: ReactNode }[];
  detailHref: string;
  onClose: () => void;
}) {
  const { t } = useHubT();
  return (
    <HubModal
      open
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={BTN_GHOST}>
            {t("common.close")}
          </button>
          <Link href={detailHref} className={OS_ACTION_CLASS}>
            {t("list.openDetailTitle")}
          </Link>
        </>
      }
    >
      <dl className="space-y-2 text-[13px]" data-hub-facts="">
        {facts.map((f) => (
          <div key={f.key} className="flex min-w-0 gap-3">
            <dt className="w-[120px] shrink-0 text-slate-500">{f.label}</dt>
            <dd className="min-w-0 flex-1 break-words text-os-ink">{f.value}</dd>
          </div>
        ))}
      </dl>
    </HubModal>
  );
}

// ---------- Trạng thái màn hình (chữ theo ngôn ngữ) ----------

const FRAME = "rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center sm:px-10";
const STATE_BTN =
  "inline-flex h-8 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] font-medium text-blue-700 transition-colors hover:bg-blue-50 disabled:opacity-60";

function StateIcon({ tone, children }: { tone: "blue" | "slate" | "red" | "amber"; children: ReactNode }) {
  const tones = { blue: "bg-blue-50 text-blue-600", slate: "bg-slate-100 text-slate-500", red: "bg-rose-50 text-rose-600", amber: "bg-amber-50 text-amber-700" } as const;
  return (
    <span aria-hidden className={cn("mx-auto flex h-11 w-11 items-center justify-center rounded-xl", tones[tone])}>
      {children}
    </span>
  );
}

/**
 * Chữ của bảng rỗng (OGS-252 — 1 dòng trong bảng thay khung trống lớn): chưa lọc → "Chưa có tài liệu"; đang lọc → "Không có tài liệu khớp
 * bộ lọc" + nút Xóa lọc (về mặc định, xoá cả từ khoá).
 */
export function HubEmptyRow({ tab, filters }: { tab: HubTab; filters: HubFilters }) {
  const { t } = useHubT();
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!hasHubFilters(filters)) return <span data-screen-state="empty">{t("list.empty")}</span>;
  return (
    <span data-screen-state="no-results" className="inline-flex flex-wrap items-center justify-center gap-2">
      {t("filters.noMatch")}
      <button
        type="button"
        data-screen-clear-filters
        disabled={pending}
        onClick={() => start(() => router.replace(hubTabHref(tab), { scroll: false }))}
        className="font-semibold text-blue-700 hover:underline disabled:opacity-60"
      >
        {t("filters.clear")}
      </button>
    </span>
  );
}

export function HubError() {
  const { t } = useHubT();
  const router = useRouter();
  const [retrying, start] = useTransition();
  return (
    <section role="alert" data-screen-state="error" className={cn(FRAME, "border-solid border-rose-200")}>
      <StateIcon tone="red">
        <AlertTriangle size={20} />
      </StateIcon>
      <h2 className="mt-3 text-[15px] font-semibold text-slate-900">{t("states.errorTitle")}</h2>
      <p className="mx-auto mt-1.5 max-w-[480px] text-[13px] leading-relaxed text-slate-600">{t("states.errorMessage")}</p>
      <div className="mt-4 flex justify-center">
        <button
          type="button"
          data-screen-retry
          onClick={() => start(() => router.refresh())}
          disabled={retrying}
          className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 text-[13px] font-medium text-white hover:bg-blue-700 disabled:opacity-60"
        >
          <RefreshCw size={14} aria-hidden className={cn(retrying && "animate-spin motion-reduce:animate-none")} />
          {retrying ? t("states.retrying") : t("states.retry")}
        </button>
      </div>
    </section>
  );
}

export function HubForbidden() {
  const { t } = useHubT();
  return (
    <section role="status" data-screen-state="forbidden" className={cn(FRAME, "border-solid border-slate-200")}>
      <StateIcon tone="amber">
        <Lock size={20} />
      </StateIcon>
      <h2 className="mt-3 text-[15px] font-semibold text-slate-900">{t("states.forbiddenTitle")}</h2>
      <p className="mx-auto mt-1.5 max-w-[480px] text-[13px] leading-relaxed text-slate-600">{t("states.forbiddenMessage")}</p>
      <div className="mt-4 flex justify-center">
        <Link href={SAFE_PAGE.href} data-screen-safe-link className={STATE_BTN}>
          {t("states.safeLink")}
        </Link>
      </div>
    </section>
  );
}

// ---------- Hộp thoại ----------

export function HubModal({ open, title, onClose, busy, children, footer }: { open: boolean; title: string; onClose: () => void; busy?: boolean; children: ReactNode; footer: ReactNode }) {
  const { t } = useHubT();
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open });
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, busy, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[92dvh] w-full max-w-[760px] flex-col rounded-t-xl border border-slate-200 bg-white shadow-2xl sm:rounded-xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h3 id={titleId} className="text-[15px] font-semibold text-slate-900">
            {title}
          </h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label={t("common.close")} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40">
            <X className="size-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</div>
      </div>
    </div>,
    document.body,
  );
}

/** `uploading`: còn file đang tải lên → khoá nút Lưu (lưu lúc này sẽ thiếu file). */
export function ModalFooter({ busy, onClose, onSave, uploading }: { busy: boolean; onClose: () => void; onSave: () => void; uploading?: boolean }) {
  const { t } = useHubT();
  return (
    <>
      <button type="button" onClick={onClose} disabled={busy} className={BTN_GHOST}>
        {t("common.cancel")}
      </button>
      <button type="button" onClick={onSave} disabled={busy || uploading} className={OS_ACTION_CLASS}>
        {busy ? t("common.saving") : t("common.save")}
      </button>
    </>
  );
}

// ---------- Ô form ----------

const INPUT = cn(OS_INPUT_CLASS, "text-[16px] md:text-[12px]");

export function TextField({
  label,
  value,
  onChange,
  type = "text",
  className,
  list,
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: "text" | "date" | "url" | "number";
  className?: string;
  list?: string;
  required?: boolean;
}) {
  const id = useId();
  return (
    <FormField label={required ? `${label} *` : label} htmlFor={id} className={className}>
      <input id={id} type={type} value={value} list={list} onChange={(e) => onChange(e.target.value)} className={INPUT} />
    </FormField>
  );
}

export function TextAreaField({ label, value, onChange, rows = 3, className, hint }: { label: string; value: string; onChange: (v: string) => void; rows?: number; className?: string; hint?: string }) {
  const id = useId();
  return (
    <FormField label={label} htmlFor={id} className={className}>
      <textarea id={id} rows={rows} value={value} onChange={(e) => onChange(e.target.value)} className={cn(INPUT, "h-auto py-1.5")} />
      {hint && <p className="mt-1 text-[11px] text-slate-500">{hint}</p>}
    </FormField>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  options,
  className,
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly CustomSelectOption[];
  className?: string;
  required?: boolean;
}) {
  const { t } = useHubT();
  const id = useId();
  return (
    <FormField label={required ? `${label} *` : label} htmlFor={id} className={className}>
      <CustomSelect id={id} size="sm" value={value} onChange={onChange} options={[...options]} placeholder={t("common.selectPlaceholder")} emptyText={t("common.noOptions")} />
    </FormField>
  );
}

/** Ô chọn mức chia sẻ — không có quyền cốt lõi thì không có lựa chọn "Nội bộ cốt lõi". */
export function SharingField({ value, onChange, canViewCore, className }: { value: SharingLevelCode; onChange: (v: SharingLevelCode) => void; canViewCore: boolean; className?: string }) {
  const { t } = useHubT();
  const options = SHARING_LEVELS.filter((l) => canAssignSharingLevel({ canViewCore }, l)).map((l) => ({ value: l, label: t(`sharing.${l}`) }));
  return (
    <div className={className}>
      <SelectField label={t("sharing.label")} value={value} onChange={(v) => onChange(v as SharingLevelCode)} options={options} required />
      <p className="mt-1 text-[11px] text-slate-500">{t("sharing.hint")}</p>
    </div>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">{children}</p>;
}

// ---------- Chạy action ----------

/** Chạy action ghi: lỗi → toast (câu của máy chủ), xong → làm mới dữ liệu trang. */
export function useHubAction() {
  const { t } = useHubT();
  const router = useRouter();
  const [refreshing, start] = useTransition();
  const [running, setRunning] = useState(false);
  async function run<R>(fn: () => Promise<R>, ok?: (r: R) => HubToast | null): Promise<R | null> {
    setRunning(true);
    try {
      const result = await fn();
      const msg = ok?.(result);
      if (msg?.warn) toast.warning(msg.text);
      else if (msg) toast.success(msg.text);
      start(() => router.refresh());
      return result;
    } catch (err) {
      toast.error(actionErrorMessage(err, t("common.saveFailed")));
      return null;
    } finally {
      setRunning(false);
    }
  }
  return { run, busy: refreshing || running };
}

export interface HubToast {
  text: string;
  warn?: boolean;
}

/** Câu báo sau khi lưu. */
export function savedMessage(t: HubTranslator, r: { id: string } | null): HubToast | null {
  return r ? { text: t("common.saved") } : null;
}
