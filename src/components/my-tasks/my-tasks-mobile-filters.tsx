"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Plus, SlidersHorizontal, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { MobileSheet } from "@/components/mobile/mobile-ui";
import { cn } from "@/lib/utils";
import { MOBILE_STATUSES, type MobileChip, type MobileStatus } from "@/lib/my-work-mobile-model";
import { PlanSearch } from "./my-work-spaces";

// OGS-278 — đầu trang "Việc của tôi" trên điện thoại (≤ 900px): 1 hàng chip nhanh có số (mỗi lần 1 chip) · ô tìm + nút "Lọc" (số bộ lọc
// đang bật) · chip bộ lọc đang bật (× gỡ đúng bộ lọc đó) · tấm Lọc kéo lên (kiểu Company Hub OGS-273 / Danh mục việc OGS-277): Phạm vi ·
// Người / AI · Dự án · Ưu tiên + Không gian · Trạng thái — chọn là lọc ngay; nút Xoá lọc / Xong. Luật: src/lib/my-work-mobile-model.ts.

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40";
const BAR_BTN = cn(
  "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium hover:bg-os-page",
  FOCUS,
);

const CHIP_LABEL_KEY: Record<MobileChip, string> = {
  today: "chipHomNay",
  overdue: "chipTreHan",
  approvals: "chipChoDuyet",
  all: "chipTatCa",
  focus: "chipFocus",
  ai: "chipAi",
};

/** Hàng chip nhanh (cuộn ngang khi chật). `counts[chip]` null = đang tải. */
export function MobileChipBar({
  chips,
  value,
  counts,
  onChange,
}: {
  chips: readonly MobileChip[];
  value: MobileChip;
  counts: Readonly<Record<MobileChip, number | null>>;
  onChange: (chip: MobileChip) => void;
}) {
  const t = useTranslations("components.myTasks.myTasksMobile");
  // OGS-290: hàng chip tràn → bóng mờ ở lề phải báo còn chip phía sau (ẩn khi đã vuốt tới cuối / không tràn); cuối hàng chừa 1 khoảng
  // rộng hơn bóng mờ để chip cuối ("Tất cả") hiện trọn khi vuốt tới. Lịch > tab Việc dùng chung hàng chip này.
  const scrollRef = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (el) setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
  }, []);
  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure, chips, counts]);
  // OGS-310: chip đang chọn nằm ngoài khung (vd mở lại ở chip Tập trung — ngoài màn 375px) → cuộn ngang hàng chip cho thấy chip đó
  // (chỉ cuộn hàng chip, không cuộn trang).
  useEffect(() => {
    const el = scrollRef.current;
    const btn = el?.querySelector<HTMLElement>(`[data-my-tasks-chip="${value}"]`);
    if (!el || !btn) return;
    const left = btn.offsetLeft - el.offsetLeft;
    const right = left + btn.offsetWidth;
    const fade = 40;
    if (left < el.scrollLeft) el.scrollTo({ left: Math.max(0, left - 8) });
    else if (right > el.scrollLeft + el.clientWidth - fade) el.scrollTo({ left: right - el.clientWidth + fade });
  }, [value, chips]);
  return (
    <div className="relative">
    <div ref={scrollRef} onScroll={measure} role="group" aria-label={t("nhomChip")} className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" data-my-tasks-chips>
      {chips.map((chip) => {
        const on = chip === value;
        const count = counts[chip];
        const label = t(CHIP_LABEL_KEY[chip]);
        const alert = chip === "overdue" && !!count && !on;
        return (
          <button
            key={chip}
            type="button"
            aria-pressed={on}
            aria-label={count === null ? label : t("chipAria", { label, count })}
            onClick={() => onChange(chip)}
            data-my-tasks-chip={chip}
            className={cn(
              "inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border pl-3 pr-1.5 text-[13px] font-medium transition-colors",
              FOCUS,
              on ? "border-os-primary bg-os-primary text-white" : "border-os-line bg-os-surface text-os-ink hover:bg-os-page",
            )}
          >
            {label}
            <span
              aria-hidden
              className={cn(
                "inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[12px] font-semibold tabular-nums",
                on ? "bg-white/20 text-white" : alert ? "bg-red-50 text-red-600" : "bg-os-page text-os-muted",
              )}
            >
              {count ?? "…"}
            </span>
          </button>
        );
      })}
      <span aria-hidden className="w-10 shrink-0" data-my-tasks-chips-end />
    </div>
    <span
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-y-0 right-0 w-8 bg-linear-to-l from-os-page to-transparent transition-opacity",
        more ? "opacity-100" : "opacity-0",
      )}
      data-my-tasks-chips-fade={more ? "" : undefined}
    />
    </div>
  );
}

export interface MobileFilterChip {
  key: string;
  label: string;
  onRemove: () => void;
}

/** Ô tìm + nút Lọc + chip bộ lọc đang bật. */
export function MobileSearchBar({
  search,
  onSearch,
  chips,
  count,
  onOpenFilters,
  onCreate,
  hideSearch = false,
}: {
  search: string;
  onSearch: (value: string) => void;
  chips: readonly MobileFilterChip[];
  /** OGS-315: số trên nút Lọc (countMobileFilters). Thiếu = số chip đang lọc. */
  count?: number;
  onOpenFilters: () => void;
  /** OGS-313: nút + → form gọn Quick Add. */
  onCreate?: () => void;
  /** OGS-316: chế độ Workload không có ô tìm (chỉ còn nút Lọc + chip đang lọc). */
  hideSearch?: boolean;
}) {
  const t = useTranslations("components.myTasks.myTasksMobile");
  const active = count ?? chips.length;
  return (
    <div className="space-y-2">
      <div role="search" className="flex items-center gap-2">
        {hideSearch ? <div className="min-w-0 flex-1" /> : <PlanSearch value={search} onChange={onSearch} className="min-w-0 flex-1" />}
        <button
          type="button"
          onClick={onOpenFilters}
          aria-haspopup="dialog"
          className={cn(BAR_BTN, active > 0 ? "border-os-primary bg-os-soft text-os-primary" : "border-os-line bg-os-surface text-os-ink")}
          data-my-tasks-filter-open
        >
          <SlidersHorizontal size={15} aria-hidden />
          {t("loc")}
          {active > 0 && (
            <span
              className="inline-flex min-w-5 items-center justify-center rounded-full bg-os-primary px-1.5 text-[11px] font-semibold tabular-nums text-white"
              data-my-tasks-filter-count
            >
              {active}
            </span>
          )}
        </button>
        {onCreate && (
          <button
            type="button"
            onClick={onCreate}
            aria-haspopup="dialog"
            aria-label={t("taoViecNhanh")}
            title={t("taoViecNhanh")}
            className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-lg bg-os-primary text-white shadow-sm hover:opacity-90", FOCUS)}
            data-my-tasks-quick-add
          >
            <Plus size={18} aria-hidden />
          </button>
        )}
      </div>
      {chips.length > 0 && (
        <ul aria-label={t("dangLoc")} className="flex flex-wrap gap-1.5" data-my-tasks-active-filters>
          {chips.map((c) => (
            <li key={c.key} className="min-w-0 max-w-full">
              <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-os-line bg-os-surface py-0.5 pl-2.5 pr-0.5 text-[12px] text-os-ink">
                <span className="min-w-0 truncate">{c.label}</span>
                <button
                  type="button"
                  onClick={c.onRemove}
                  aria-label={t("boLocChip", { name: c.label })}
                  className={cn("inline-flex size-7 shrink-0 items-center justify-center rounded-full text-os-muted hover:bg-os-page hover:text-os-ink", FOCUS)}
                  data-my-tasks-filter-remove={c.key}
                >
                  <X size={13} aria-hidden />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 1 khối của tấm Lọc (nhãn nhỏ + nội dung) — màn khác dùng để thêm khối riêng (vd Lịch > Việc: Năm · Tháng, PIC). */
export function MobileFilterSection({ label, labelId, children }: { label: string; labelId?: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5 py-3 first:pt-1">
      <h3 id={labelId} className="text-[12px] font-medium text-os-muted">
        {label}
      </h3>
      {children}
    </section>
  );
}

/**
 * Tấm Lọc kéo lên. Các khối Phạm vi / Người – AI / Ưu tiên + Không gian do màn cha dựng (dùng lại control đang có). OGS-280: Lịch > Việc
 * dùng chung tấm này — khối riêng của màn cha đưa vào `children` (nằm ngay sau Phạm vi); Người – AI / Dự án / Ưu tiên + Không gian bỏ trống
 * thì không hiện.
 */
export function MobileFilterSheet({
  onClose,
  onClear,
  canClear,
  scope,
  children,
  kind,
  kindLabel,
  facets,
  projects,
  project = null,
  onProject,
  status,
  onStatus,
}: {
  onClose: () => void;
  onClear: () => void;
  canClear: boolean;
  /** Mine / Team / Công ty (null = tài khoản chỉ có "Của tôi"). */
  scope: ReactNode;
  /** Khối riêng của màn cha (MobileFilterSection), sau Phạm vi. */
  children?: ReactNode;
  /** Người / Agent AI / Tất cả (null / bỏ trống = không hiện bộ chuyển). */
  kind?: ReactNode;
  /** OGS-315: tên khối của `kind` (Việc của tôi: "Việc Dev/Agent"). Thiếu = "Người làm". */
  kindLabel?: string;
  /** Ưu tiên P0–P2 + Không gian (bỏ trống = không hiện). */
  facets?: ReactNode;
  /** Ô Dự án (bỏ trống = không hiện). */
  projects?: readonly { id: string; name: string }[];
  project?: string | null;
  onProject?: (project: string | null) => void;
  status: MobileStatus;
  onStatus: (status: MobileStatus) => void;
}) {
  const t = useTranslations("components.myTasks.myTasksMobile");
  const tFilter = useTranslations("components.myTasks.myWorkFilter");
  const projectId = useId();
  const statusId = useId();
  return (
    <MobileSheet title={t("boLoc")} onClose={onClose}>
      <div className="divide-y divide-os-line-soft" data-my-tasks-filter-sheet>
        {scope && <MobileFilterSection label={t("phamVi")}>{scope}</MobileFilterSection>}
        {children}
        {kind && <MobileFilterSection label={kindLabel ?? t("nguoiLam")}>{kind}</MobileFilterSection>}
        {projects && onProject && (
          <MobileFilterSection label={t("duAn")}>
            <CustomSelect
              id={projectId}
              size="md"
              value={project ?? ""}
              onChange={(v) => onProject(v || null)}
              options={[{ value: "", label: t("moiDuAn") }, ...projects.map((p) => ({ value: p.id, label: p.name }))]}
              aria-label={t("duAn")}
              fullWidth
            />
          </MobileFilterSection>
        )}
        {facets && <MobileFilterSection label={t("uuTienKhongGian")}>{facets}</MobileFilterSection>}
        <MobileFilterSection label={t("trangThai")} labelId={statusId}>
          <div role="radiogroup" aria-labelledby={statusId} className="grid grid-cols-2 gap-1.5" data-my-tasks-status>
            {MOBILE_STATUSES.map((s) => {
              const on = s === status;
              return (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => onStatus(s)}
                  data-value={s}
                  className={cn(
                    "inline-flex h-10 items-center justify-center rounded-lg border px-2 text-[13px] font-medium transition-colors",
                    FOCUS,
                    on ? "border-os-primary bg-os-soft text-os-primary" : "border-os-line bg-os-surface text-os-ink hover:bg-os-page",
                  )}
                >
                  {t(`status.${s}`)}
                </button>
              );
            })}
          </div>
        </MobileFilterSection>
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={onClear} disabled={!canClear} className={cn(BAR_BTN, "h-11 flex-1 justify-center border-os-line bg-os-surface text-os-ink disabled:opacity-50")} data-my-tasks-clear-filters>
          {tFilter("datLaiBoLoc")}
        </button>
        <button
          type="button"
          onClick={onClose}
          className={cn("inline-flex h-11 flex-1 items-center justify-center rounded-lg bg-os-primary px-3 text-[14px] font-semibold text-white hover:bg-os-primary-hover", FOCUS)}
        >
          {t("xong")}
        </button>
      </div>
    </MobileSheet>
  );
}
