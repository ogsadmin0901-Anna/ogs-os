import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowUpRight, Clock, Lock } from "lucide-react";
import { ScreenEmpty } from "@/components/screen-state";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { DataTable, type DataColumn } from "@/components/os/data-table";

// Bộ component dùng chung theo Mockup V3 (OGS-71): banner, thanh tab, khối card, thẻ KPI, bảng + chip trạng thái, kanban, form,
// chân trang, "Sắp có". Kích thước / màu theo mô tả mockup của CEO (bình luận OGS-71); màu gom ở design token --os-* (globals.css —
// OGS-74). Không dùng hook → dùng được ở server lẫn client component, trừ OsTable (cột là hàm → client component; vỏ của DataTable).
// Màn nào đặt vào khung thì lấy từ đây, không tự vẽ lại.

/** Bảng màu OGS — theme tối giản (OGS-183). Giá trị là biến CSS khai ở src/app/globals.css (file token duy nhất). */
export const OS_COLORS = {
  /** Chữ đậm (tên cũ — trước là nền sidebar xanh đậm). */
  dark: "var(--os-dark)",
  /** Nền mục menu đang mở. */
  darkActive: "var(--os-dark-active)",
  /** Màu nhấn duy nhất — nút chính, gạch chân tab, thanh tiến độ. */
  accent: "var(--os-accent)",
  /** Nền trang. */
  page: "var(--os-page)",
  /** Nền đầu bảng, ô rê chuột. */
  soft: "var(--os-soft)",
  /** Nền ô tìm, cột kanban. */
  input: "var(--os-input)",
  /** Viền 1px. */
  line: "var(--os-line)",
  /** Chữ phụ. */
  muted: "var(--os-muted)",
  /** Chữ chính, số KPI. */
  ink: "var(--os-ink)",
} as const;

/** Nút chính nhỏ (góc phải card, "+ Thêm khách"…). Dùng cho <button> / <Link>. */
export const OS_ACTION_CLASS =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-lg bg-os-primary px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-os-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50 disabled:cursor-not-allowed disabled:opacity-60";

// ---------- Banner ----------

/**
 * Tiêu đề trang (theme tối giản — OGS-183): chữ đậm 600 trên nền trang, 32px (điện thoại 26px), không còn banner xanh đậm; dòng
 * "OGS OS / …" đã có ở breadcrumb nên không lặp. Thanh trên điện thoại chỉ còn logo / tên space nên tiêu đề hiện ở mọi cỡ màn.
 * Góc phải có thể có chip — chỉ từ 768px (điện thoại: chọn space nằm ở thanh trên). `eyebrow` giữ trong props cho chỗ gọi cũ, không hiện.
 */
export function PageBanner({ title, right, className }: { eyebrow?: string; title: string; right?: ReactNode; className?: string }) {
  return (
    <section data-os-banner className={cn("mb-[var(--os-block-gap)] flex min-h-10 items-center justify-between gap-3", className)}>
      <h1 className="min-w-0 truncate text-[length:var(--os-title-size-mobile)] font-semibold leading-tight text-os-ink md:text-[length:var(--os-title-size)]">{title}</h1>
      {right && <div className="hidden shrink-0 items-center gap-2 md:flex">{right}</div>}
    </section>
  );
}

/** Nhãn nhỏ viền mảnh cạnh tiêu đề trang (vd "Theo quyền"). */
export function BannerChip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-6 items-center rounded-md border border-os-line bg-os-surface px-2 text-[11px] font-medium text-os-muted">{children}</span>
  );
}

// ---------- Tab ----------

export interface OsTab {
  key: string;
  label: string;
  href: string;
  /** Số kèm tab ("Hôm nay · 2"). */
  count?: number;
  /** Chữ đỏ (vd Quá hạn). */
  danger?: boolean;
  /** Chip nhỏ cạnh tên ("Chỉ Finance thấy"). */
  chip?: string;
  /** Tab khoá (OGS-216 — Notion V6.3 mục 03c): vẫn hiện tên + biểu tượng khoá, không bấm mở được (máy chủ chặn lại khi mở thẳng link). */
  locked?: boolean;
}

/**
 * Thanh tab (theme tối giản — OGS-183): chữ thường 14px, cao 44px, cách nhau 28px, không nền / không dạng viên; tab đang chọn đậm 600
 * + gạch chân xanh 2px, kẻ 1px dưới cả thanh. Cuộn ngang trong thanh khi hẹp.
 */
export function OsTabs({ tabs, active, className, ariaLabel: ariaLabelProp }: { tabs: readonly OsTab[]; active: string; className?: string; ariaLabel?: string }) {
  const tr = useTranslations("components.os.osUi");
  const ariaLabel = ariaLabelProp ?? tr("tab");
  return (
    <ScrollTabsNav ariaLabel={ariaLabel} activeKey={active} className={cn("mb-[var(--os-block-gap)] border-b border-os-line", className)}>
      <ul className="flex h-[var(--os-tab-h)] min-w-max items-stretch gap-[var(--os-tab-gap)]">
        {tabs.map((t) => {
          const on = t.key === active;
          if (t.locked) {
            return (
              <li key={t.key} className="flex">
                <span
                  role="link"
                  aria-disabled="true"
                  title={tr("tabKhoa")}
                  data-tab-locked={t.key}
                  className="-mb-px flex cursor-not-allowed items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent text-[14px] font-medium text-os-muted opacity-70"
                >
                  <Lock size={13} aria-hidden className="shrink-0" />
                  {t.label}
                  <span className="sr-only">{` (${tr("tabKhoa")})`}</span>
                </span>
              </li>
            );
          }
          return (
            <li key={t.key} className="flex">
              <Link
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 text-[14px] transition-colors",
                  on ? "border-os-accent font-semibold text-os-ink" : "border-transparent font-medium text-os-muted hover:text-os-ink",
                  t.danger && !on && "text-os-danger",
                )}
              >
                <span className={cn(t.danger && "text-os-danger")}>
                  {t.label}
                  {t.count !== undefined && ` · ${t.count}`}
                </span>
                {t.chip && <span className="rounded-md border border-os-line px-1.5 py-0.5 text-[10px] font-medium text-os-muted">{t.chip}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </ScrollTabsNav>
  );
}

/**
 * Thanh tab gạch chân cho thanh tab tự dựng (nút role="tab", link…) — cùng dáng OsTabs (theme tối giản — OGS-183): khung kẻ 1px dưới,
 * tab chữ thường; tab đang chọn chữ đậm + gạch chân xanh 2px. Không dùng kiểu nút dạng viên / nền xám bọc tab.
 * OGS-227: gắn lên ScrollTabsNav (1 hàng, chỉ vuốt ngang, tab đang chọn tự vào giữa) — không tự dựng thẻ cuộn riêng.
 */
export const OS_TAB_BAR_CLASS = "os-tab-scroll os-no-scrollbar flex min-w-0 max-w-full items-stretch gap-[var(--os-tab-gap)] border-b border-os-line";

export function osTabClass(on: boolean): string {
  return cn(
    "-mb-px inline-flex min-h-[var(--os-tab-h)] shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 text-[14px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-os-accent/40",
    on ? "border-os-accent font-semibold text-os-ink" : "border-transparent font-medium text-os-muted hover:text-os-ink",
  );
}

// ---------- Card ----------

/** Khối nội dung (thẻ): nền trắng, viền 1px, bo 12px, không bóng; tiêu đề đậm, nút hành động góc phải. */
export function SectionCard({
  num,
  title,
  subtitle,
  action,
  danger,
  children,
  className,
  id,
}: {
  /** "01.1". */
  num?: string;
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  /** Tiêu đề đỏ (vd Nhóm Quá hạn). */
  danger?: boolean;
  children?: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section
      id={id}
      className={cn("mb-[var(--os-block-gap)] min-w-0 rounded-xl border border-os-line bg-os-surface p-5", className)}
    >
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {num && <p className="text-[10px] font-medium text-slate-500">{num}</p>}
          <h2 className={cn("text-[16px] font-semibold leading-snug", danger ? "text-os-danger" : "text-os-ink")}>{title}</h2>
          {subtitle && <p className="mt-0.5 text-[12px] text-slate-500">{subtitle}</p>}
        </div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </header>
      {children}
    </section>
  );
}

// ---------- Số / tiền ----------

/**
 * Tiền đủ chữ số (vd "17.000.000.000 ₫" — không viết tắt): số dạng tabular, ký hiệu ₫ nhỏ hơn và màu xám --os-unit (theme tối giản — OGS-183).
 * Nhận chuỗi đã định dạng (formatVnd / formatMoney); chuỗi không có "₫" hiện nguyên.
 */
export function MoneyText({ value, className, unitClassName }: { value: string; className?: string; unitClassName?: string }) {
  const i = value.lastIndexOf("₫");
  if (i < 0) return <span className={cn("tabular-nums", className)}>{value}</span>;
  return (
    <span className={cn("tabular-nums", className)}>
      {value.slice(0, i).trimEnd()}
      <span className={cn("ml-[0.25em] text-[0.6em] font-medium text-os-unit", unitClassName)}>₫</span>
      {value.slice(i + 1)}
    </span>
  );
}

// ---------- KPI ----------

/** Màu chấm trạng thái 8px (theme tối giản — OGS-183): đỏ chỉ cho mục gấp nhất, cam, xám; xanh = đạt / tốt. */
export type OsDotTone = "red" | "orange" | "gray" | "green";

const DOT_CLASS: Record<OsDotTone, string> = {
  red: "bg-os-danger",
  orange: "bg-os-warning",
  gray: "bg-os-neutral-status",
  green: "bg-os-accent",
};

/** Chấm trạng thái 8px. */
export function OsDot({ tone, className }: { tone: OsDotTone; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", DOT_CLASS[tone], className)} />;
}

/**
 * Thanh tiến độ của thẻ KPI (bản dựng thử CEO Overview): cao 6px, nền --os-line-soft, phần đã đạt màu nhấn; vạch mục tiêu 2×14px.
 * `ratio` / `target` là tỉ lệ 0–1 (ngoài khoảng thì kẹp lại).
 */
export function KpiProgress({ ratio, target, label }: { ratio: number; target?: number; label?: string }) {
  const pct = (v: number) => `${Math.round(Math.min(1, Math.max(0, v)) * 1000) / 10}%`;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(Math.min(1, Math.max(0, ratio)) * 100)}
      className="relative mt-3 h-1.5 rounded-full bg-os-line-soft"
    >
      <div className="h-full rounded-full bg-os-accent" style={{ width: pct(ratio) }} />
      {target !== undefined && (
        <span aria-hidden className="absolute top-1/2 h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-os-ink" style={{ left: pct(target) }} />
      )}
    </div>
  );
}

/**
 * Thẻ KPI (theme tối giản — OGS-183, số đo bản dựng thử CEO Overview): padding 20px; nhãn 13px; chấm + nhãn thay đổi (tuỳ chọn); số
 * 26px đậm 600 dạng tabular canh phải (tiền: ₫ 16px màu --os-unit); dòng ước tính / ghi chú; thanh tiến độ có vạch mục tiêu (tuỳ chọn).
 */
export function KpiCard({
  label,
  value,
  hint,
  danger,
  chip,
  change,
  progress,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  /** Số đỏ (vd Quá hạn). */
  danger?: boolean;
  /** Chip nhỏ góc phải ("Theo quyền"). */
  chip?: string;
  /** Chấm + nhãn thay đổi ("+12% so với tháng trước"). */
  change?: { label: string; tone: OsDotTone };
  /** Thanh tiến độ: tỉ lệ đã đạt + vạch mục tiêu (0–1). */
  progress?: { ratio: number; target?: number; label?: string };
}) {
  return (
    <div className="min-w-0 rounded-xl border border-os-line bg-os-surface p-5">
      <div className="flex items-start justify-between gap-2">
        <p className="truncate text-[13px] font-medium text-os-muted">{label}</p>
        {chip && <span className="shrink-0 rounded-md border border-os-line px-1.5 py-0.5 text-[11px] font-medium text-os-muted">{chip}</span>}
      </div>
      {change && (
        <p className="mt-1.5 flex min-w-0 items-center gap-1.5 text-[12px] text-os-muted">
          <OsDot tone={change.tone} />
          <span className="truncate">{change.label}</span>
        </p>
      )}
      {/* Số dạng tabular, canh phải (theme tối giản — OGS-183). */}
      <p className={cn("mt-2 text-right text-[26px] font-semibold leading-tight tabular-nums", danger ? "text-os-danger" : "text-os-ink")}>
        {typeof value === "string" ? <MoneyText value={value} unitClassName="text-[16px]" /> : value}
      </p>
      {hint && <p className="mt-1 text-[12px] text-os-muted">{hint}</p>}
      {progress && <KpiProgress {...progress} />}
    </div>
  );
}

/**
 * Hàng KPI: 4 thẻ (bản dựng thử CEO Overview — 2 cột khi màn dưới 1180px, 1 cột dưới 560px), 3 thẻ đều nhau (mặc định) hoặc 2 thẻ / hàng
 * cho thẻ tiền lớn. Các thẻ cách nhau 16px.
 */
export function KpiGrid({ cols = 3, children, className }: { cols?: 2 | 3 | 4 | 5; children: ReactNode; className?: string }) {
  const colClass =
    cols === 5
      ? "min-[560px]:grid-cols-2 min-[900px]:grid-cols-3 min-[1280px]:grid-cols-5"
      : cols === 4
        ? "min-[560px]:grid-cols-2 min-[1180px]:grid-cols-4"
        : cols === 3
          ? "sm:grid-cols-3"
          : "sm:grid-cols-2";
  return <div className={cn("grid grid-cols-1 gap-4", colClass, className)}>{children}</div>;
}

// ---------- Key insights ----------

export interface OsInsight {
  key: string;
  tone: OsDotTone;
  /** Việc cần làm. */
  title: string;
  /** 1 dòng giải thích (không lặp số của thẻ KPI). */
  detail?: string;
  href?: string;
}

/**
 * Danh sách Key insights (bản dựng thử CEO Overview): mỗi dòng padding 14px 20px, chấm 8px, tiêu đề 15px đậm 600, dòng giải thích 14px
 * màu --os-ink-soft; kẻ 1px --os-line-soft giữa các dòng. Không tô nền dòng.
 */
export function InsightList({
  items,
  className,
  ariaLabel,
  empty,
}: {
  items: readonly OsInsight[];
  className?: string;
  ariaLabel?: string;
  /** Trạng thái trống (không có dòng nào) — 1 dòng chữ xám trong cùng khung (OGS-188). */
  empty?: ReactNode;
}) {
  return (
    <ul aria-label={ariaLabel} className={cn("divide-y divide-os-line-soft overflow-hidden rounded-xl border border-os-line bg-os-surface", className)}>
      {items.length === 0 && empty && (
        <li data-screen-state="empty" className="px-5 py-3.5 text-[14px] leading-snug text-os-muted">
          {empty}
        </li>
      )}
      {items.map((it) => {
        const body = (
          <>
            <OsDot tone={it.tone} className="mt-[7px]" />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold leading-snug text-os-ink">{it.title}</span>
              {it.detail && <span className="mt-0.5 block text-[14px] leading-snug text-os-ink-soft">{it.detail}</span>}
            </span>
          </>
        );
        return (
          <li key={it.key}>
            {it.href ? (
              <Link href={it.href} className="flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-os-page">
                {body}
              </Link>
            ) : (
              <div className="flex items-start gap-3 px-5 py-3.5">{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// ---------- Chip trạng thái ----------

export type StatusTone = "green" | "gray" | "red" | "yellow" | "blue";

/** Nhãn trạng thái viền mảnh, nền trắng (theme tối giản — OGS-183: màu trạng thái không tô nền). */
const TONE_CLASS: Record<StatusTone, string> = {
  green: "border-os-accent/30 text-os-accent-ink",
  gray: "border-os-line text-os-muted",
  red: "border-red-200 text-os-danger",
  yellow: "border-amber-200 text-amber-700",
  blue: "border-sky-200 text-sky-700",
};

const TONE_BY_LABEL: Record<string, StatusTone> = {
  active: "green",
  "đang làm": "green",
  "đang chạy": "green",
  won: "green",
  xong: "green",
  "hoàn thành": "green",
  pitching: "gray",
  "cần làm": "gray",
  lead: "gray",
  "bị chặn": "red",
  "quá hạn": "red",
  lost: "red",
  cancel: "red",
  "chờ duyệt": "yellow",
  "đang chờ": "yellow",
};

/** Màu chip theo chữ trạng thái quen thuộc (Active / Đang làm xanh, Pitching / Cần làm xám, Bị chặn / Quá hạn đỏ, Chờ duyệt vàng). */
export function statusTone(label: string): StatusTone {
  return TONE_BY_LABEL[label.trim().toLowerCase()] ?? "gray";
}

export function StatusChip({ label, tone, className }: { label: string; tone?: StatusTone; className?: string }) {
  return (
    <span
      title={label}
      className={cn("inline-flex max-w-full items-center truncate rounded-md border bg-os-surface px-2 py-0.5 text-[11px] font-medium", TONE_CLASS[tone ?? statusTone(label)], className)}
    >
      {label}
    </span>
  );
}

// ---------- Bảng ----------

export interface OsColumn<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Nội dung riêng trên thẻ điện thoại. Thẻ có openHref được phủ link cả thẻ → cột có Link nên trả chữ thường ở đây. */
  mobileCell?: (row: T) => ReactNode;
  className?: string;
  /** Vai trò trên thẻ mobile: title = dòng đậm, status = chip góc phải, meta = dòng phụ (mặc định), hide = không hiện. */
  mobile?: "title" | "status" | "meta" | "hide";
  /** Có → bấm tiêu đề cột để sắp xếp (OGS-74). */
  sortValue?: DataColumn<T>["sortValue"];
}

/**
 * Bảng OS — vỏ của DataTable (OGS-74 / UX-05): máy tính header + cột đầu cố định khi cuộn, sắp xếp cột có sortValue, bấm dòng mở
 * openHref; điện thoại tự chuyển thành thẻ (tên đậm, dòng phụ, chip), bấm cả thẻ để mở. Không cuộn ngang trang. Cột là hàm → chỉ
 * dùng trong client component. `id` → thêm nút "Cột" (chọn cột hiển thị, nhớ trên máy) + ↑ ↓ Enter.
 */
export function OsTable<T>({
  columns,
  rows,
  rowKey,
  openHref,
  openLabel: openLabelProp,
  mobileOpenLabel: mobileOpenLabelProp,
  empty,
  id,
}: {
  columns: readonly OsColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  /** Link mở dòng (bấm dòng / mũi tên ↗ cuối dòng); không truyền → dòng không bấm được. */
  openHref?: (row: T) => string | null;
  openLabel?: string;
  /** Chữ đọc cho người dùng trình đọc màn hình trên thẻ điện thoại. */
  mobileOpenLabel?: string;
  /** Hiện khi không có dòng. */
  empty?: ReactNode;
  /** Khoá lưu cột hiển thị trên máy; có → nút "Cột" + phím ↑ ↓ Enter. */
  id?: string;
}) {
  const tr = useTranslations("components.os.osUi");
  const openLabel = openLabelProp ?? tr("mo2");
  const mobileOpenLabel = mobileOpenLabelProp ?? tr("moViec");
  if (rows.length === 0) return <>{empty ?? <p className="py-6 text-center text-[13px] text-slate-600">{tr("chuaCoDuLieu")}</p>}</>;
  const cols: DataColumn<T>[] = columns.map((c) => ({ ...c }));
  if (openHref) {
    // OGS-320: cột cuối chỉ là mũi tên ↗ xám nhỏ, không nền — hiện khi rê chuột / con trỏ bàn phím (↑ ↓) đứng ở dòng / Tab tới link.
    // Chữ "Mở …" chỉ còn cho trình đọc màn hình (bỏ mũi tên chữ ở cuối nhãn cũ kiểu "Mở →").
    const srLabel = openLabel.replace(/\s*[→↗]\s*$/u, "");
    cols.push({
      key: "__open",
      header: "",
      mobile: "hide",
      hideable: false,
      className: "w-9 whitespace-nowrap px-1 text-right",
      cell: (row) => {
        const href = openHref(row);
        return href ? (
          <Link
            href={href}
            aria-label={srLabel}
            title={srLabel}
            className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 opacity-0 transition-opacity hover:text-slate-700 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--os-accent)] group-hover:opacity-100 group-aria-selected:opacity-100 pointer-coarse:opacity-100"
          >
            <ArrowUpRight size={14} aria-hidden />
          </Link>
        ) : null;
      },
    });
  }
  return (
    <DataTable
      id={id ?? "os-table"}
      ariaLabel={tr("bangDuLieu")}
      columns={cols}
      rows={rows}
      rowKey={rowKey}
      rowHref={openHref}
      keyboard={!!id}
      columnPicker={!!id}
      minWidth="min-w-[640px]"
      openLabel={mobileOpenLabel}
      mobileMetaLabels
    />
  );
}

// ---------- Kanban ----------

export interface OsKanbanCard {
  id: string;
  title: string;
  sub?: ReactNode;
  href?: string;
}
export interface OsKanbanColumn {
  key: string;
  title: string;
  cards: readonly OsKanbanCard[];
}

/**
 * Kanban: cột chia đều trên máy tính, tiêu đề cột kèm số đếm, nền cột xám xanh, thẻ trắng bo 6px. Điện thoại (OGS-74): các cột nằm
 * ngang trong khung riêng, vuốt ngang để chuyển cột (bắt dính từng cột, cột rộng 85% màn) — trang không cuộn ngang.
 */
export function OsKanban({ columns }: { columns: readonly OsKanbanColumn[] }) {
  return (
    <div
      className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 scrollbar-thin sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 sm:pb-0 lg:[grid-template-columns:repeat(var(--os-kanban-cols),minmax(0,1fr))]"
      style={{ ["--os-kanban-cols" as string]: String(Math.max(columns.length, 1)) }}
    >
      {columns.map((col) => (
        <div key={col.key} className="w-[85%] min-w-0 shrink-0 snap-start rounded-xl bg-os-input p-2 sm:w-auto">
          <p className="mb-2 px-1 text-[11px] font-semibold text-os-ink">
            {col.title} <span className="font-semibold text-slate-500">{col.cards.length}</span>
          </p>
          <div className="space-y-2">
            {col.cards.map((card) => {
              const body = (
                <>
                  <p className="break-words text-[14px] font-semibold text-os-ink md:text-[12px]">{card.title}</p>
                  {card.sub && <p className="mt-0.5 text-[13px] text-slate-600 md:text-[11px]">{card.sub}</p>}
                </>
              );
              return card.href ? (
                <Link key={card.id} href={card.href} className="block rounded-lg border border-os-line bg-os-surface p-2 hover:border-os-accent/40">
                  {body}
                </Link>
              ) : (
                <div key={card.id} className="rounded-lg border border-os-line bg-os-surface p-2">
                  {body}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------- Form ----------

/** Lưới form: 4 cột desktop, 2 cột tablet, 1 cột mobile. */
export function FormGrid({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4", className)}>{children}</div>;
}

/** Ô form: nhãn 11px xám ở trên, ô nền xám xanh viền mảnh bo 6px cao 32px (dùng class OS_INPUT_CLASS cho <input>). */
export function FormField({ label, htmlFor, children, className }: { label: string; htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={htmlFor} className="mb-1 block text-[11px] font-medium text-slate-500">
        {label}
      </label>
      {children}
    </div>
  );
}

export const OS_INPUT_CLASS =
  "h-8 w-full rounded-lg border border-os-line bg-os-surface px-2.5 text-[12px] text-slate-800 placeholder:text-slate-400 focus:border-os-accent focus:outline-none focus:ring-2 focus:ring-os-accent/20";

// ---------- Chân trang / Sắp có ----------

export function PageFooter({ appName }: { appName: string }) {
  return <footer className="mt-6 pb-2 text-center text-[9px] text-slate-400">{appName}</footer>;
}

/** Màn chưa có tính năng (04, 05, 07, 08): trạng thái "Sắp có" (component trạng thái của UX-03). */
export function ComingSoon({ label }: { label: string }) {
  const tr = useTranslations("components.os.osUi");
  return (
    <ScreenEmpty
      icon={<Clock size={22} />}
      title={tr("sapCo")}
      hint={tr("manHinhDangDuocXay", { label })}
    />
  );
}
