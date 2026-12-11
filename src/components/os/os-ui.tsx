import Link from "next/link";
import type { ReactNode } from "react";
import { Clock } from "lucide-react";
import { ScreenEmpty } from "@/components/screen-state";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { DataTable, type DataColumn } from "@/components/os/data-table";

// Bộ component dùng chung theo Mockup V3 (OGS-71): banner, thanh tab, khối card, thẻ KPI, bảng + chip trạng thái, kanban, form,
// chân trang, "Sắp có". Kích thước / màu theo mô tả mockup của CEO (bình luận OGS-71); màu gom ở design token --os-* (globals.css —
// OGS-74). Không dùng hook → dùng được ở server lẫn client component, trừ OsTable (cột là hàm → client component; vỏ của DataTable).
// Màn nào đặt vào khung thì lấy từ đây, không tự vẽ lại.

/** Bảng màu OGS (Mockup V3). */
export const OS_COLORS = {
  /** Nền sidebar, banner, nút chính. */
  dark: "#1E3A2B",
  /** Mục sidebar đang mở. */
  darkActive: "#2F5A3F",
  /** Xanh logo — gạch chân tab. */
  accent: "#377301",
  /** Nền vùng nội dung, kẻ dòng bảng. */
  page: "#EEF2EF",
  /** Nền KPI, header bảng. */
  soft: "#E8F0EA",
  /** Nền ô tìm, ô nhập, cột kanban. */
  input: "#F3F6F4",
  /** Đường kẻ header. */
  line: "#E5EAE6",
  /** Chữ phụ (breadcrumb). */
  muted: "#6B7A70",
  /** Số KPI. */
  ink: "#1A2B20",
} as const;

/** Nút chính nhỏ (góc phải card, "+ Thêm khách"…). Dùng cho <button> / <Link>. */
export const OS_ACTION_CLASS =
  "inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-md bg-[#1E3A2B] px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#2F5A3F] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#377301]/50 disabled:cursor-not-allowed disabled:opacity-60";

// ---------- Banner ----------

/**
 * Banner tiêu đề trang: nền xanh đậm, dòng nhỏ "OGS OS / …", tiêu đề lớn (không kèm số mục — OGS-88 / OGS-100), góc phải có thể có
 * chip. Chỉ hiện từ 768px: điện thoại đã có tiêu đề trên thanh trên (OGS-100 — không lặp tiêu đề).
 */
export function PageBanner({ eyebrow, title, right, className }: { eyebrow: string; title: string; right?: ReactNode; className?: string }) {
  return (
    <section
      data-os-banner
      className={cn("mb-4 hidden min-h-[72px] items-center justify-between gap-3 rounded-[10px] bg-[var(--os-dark)] px-4 py-3 md:flex md:px-5", className)}
    >
      <div className="min-w-0">
        <p className="truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-white/60">{eyebrow}</p>
        <h1 className="mt-0.5 truncate text-[18px] font-bold leading-tight text-white md:text-[22px]">{title}</h1>
      </div>
      {right && <div className="flex shrink-0 items-center gap-2">{right}</div>}
    </section>
  );
}

/** Chip nhỏ viền trắng mảnh trên banner (vd "Theo quyền"). */
export function BannerChip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex h-6 items-center rounded-full border border-white/40 px-2.5 text-[11px] font-medium text-white">{children}</span>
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
}

/** Thanh tab dưới banner: nền trắng bo 8px, cao 40px; tab đang chọn chữ đậm xanh, gạch chân 2px xanh logo. Cuộn ngang trong thanh khi hẹp. */
export function OsTabs({ tabs, active, className, ariaLabel: ariaLabelProp }: { tabs: readonly OsTab[]; active: string; className?: string; ariaLabel?: string }) {
  const tr = useTranslations("components.os.osUi");
  const ariaLabel = ariaLabelProp ?? tr("tab");
  return (
    <ScrollTabsNav ariaLabel={ariaLabel} activeKey={active} className={cn("mb-4 rounded-lg bg-white px-2", className)}>
      <ul className="flex h-11 min-w-max items-stretch gap-1 md:h-10">
        {tabs.map((t) => {
          const on = t.key === active;
          return (
            <li key={t.key} className="flex">
              <Link
                href={t.href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "flex items-center gap-1.5 border-b-2 px-2.5 text-[12px] transition-colors",
                  on ? "border-[#377301] font-semibold text-[#1E3A2B]" : "border-transparent text-slate-600 hover:text-slate-900",
                  t.danger && !on && "text-red-600",
                )}
              >
                <span className={cn(t.danger && "text-red-600")}>
                  {t.label}
                  {t.count !== undefined && ` · ${t.count}`}
                </span>
                {t.chip && <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700">{t.chip}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </ScrollTabsNav>
  );
}

// ---------- Card ----------

/** Khối nội dung: nền trắng bo 10px, viền trái 3px xanh đậm, số mục nhỏ + tiêu đề đậm, nút hành động góc phải. */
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
      className={cn("mb-4 min-w-0 rounded-[10px] border-l-[3px] border-[#1E3A2B] bg-white p-4 shadow-[0_1px_2px_rgba(16,40,24,0.06)]", className)}
    >
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {num && <p className="text-[10px] font-medium text-slate-500">{num}</p>}
          <h2 className={cn("text-[16px] font-bold leading-snug", danger ? "text-red-600" : "text-[#1A2B20]")}>{title}</h2>
          {subtitle && <p className="mt-0.5 text-[12px] text-slate-500">{subtitle}</p>}
        </div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </header>
      {children}
    </section>
  );
}

// ---------- KPI ----------

export function KpiCard({
  label,
  value,
  hint,
  danger,
  chip,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  /** Số đỏ (vd Quá hạn). */
  danger?: boolean;
  /** Chip nhỏ góc phải ("Theo quyền"). */
  chip?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg bg-[#E8F0EA] p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="truncate text-[11px] font-medium text-slate-600">{label}</p>
        {chip && <span className="shrink-0 rounded-full border border-[#1E3A2B]/20 px-1.5 py-0.5 text-[9px] font-semibold text-[#1E3A2B]">{chip}</span>}
      </div>
      <p className={cn("mt-1 text-[26px] font-bold leading-tight tabular-nums", danger ? "text-red-600" : "text-[#1A2B20]")}>{value}</p>
      {hint && <p className="mt-0.5 text-[10px] text-slate-500">{hint}</p>}
    </div>
  );
}

/** Hàng KPI: 3 thẻ đều nhau (mặc định) hoặc 2 thẻ / hàng cho thẻ tiền lớn. Mobile xếp 1 cột. */
export function KpiGrid({ cols = 3, children, className }: { cols?: 2 | 3; children: ReactNode; className?: string }) {
  return <div className={cn("grid grid-cols-1 gap-3", cols === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2", className)}>{children}</div>;
}

// ---------- Chip trạng thái ----------

export type StatusTone = "green" | "gray" | "red" | "yellow" | "blue";

const TONE_CLASS: Record<StatusTone, string> = {
  green: "bg-[#E1EEDF] text-[#1E3A2B]",
  gray: "bg-slate-100 text-slate-600",
  red: "bg-red-50 text-red-600",
  yellow: "bg-amber-50 text-amber-700",
  blue: "bg-sky-50 text-sky-700",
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

export function StatusChip({ label, tone }: { label: string; tone?: StatusTone }) {
  return (
    <span title={label} className={cn("inline-flex max-w-full items-center truncate rounded-full px-2 py-0.5 text-[11px] font-semibold", TONE_CLASS[tone ?? statusTone(label)])}>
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
  /** Link mở dòng (bấm dòng / nút "Mở →"); không truyền → dòng không bấm được. */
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
    cols.push({
      key: "__open",
      header: "",
      mobile: "hide",
      hideable: false,
      className: "w-16 text-right",
      cell: (row) => {
        const href = openHref(row);
        return href ? (
          <Link href={href} className="inline-flex h-7 items-center rounded bg-[#1E3A2B] px-2 text-[11px] font-semibold text-white hover:bg-[#2F5A3F]">
            {openLabel}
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
        <div key={col.key} className="w-[85%] min-w-0 shrink-0 snap-start rounded-lg bg-[#F3F6F4] p-2 sm:w-auto">
          <p className="mb-2 px-1 text-[11px] font-bold text-[#1A2B20]">
            {col.title} <span className="font-semibold text-slate-500">{col.cards.length}</span>
          </p>
          <div className="space-y-2">
            {col.cards.map((card) => {
              const body = (
                <>
                  <p className="break-words text-[14px] font-bold text-[#1A2B20] md:text-[12px]">{card.title}</p>
                  {card.sub && <p className="mt-0.5 text-[13px] text-slate-600 md:text-[11px]">{card.sub}</p>}
                </>
              );
              return card.href ? (
                <Link key={card.id} href={card.href} className="block rounded-md bg-white p-2 shadow-[0_1px_2px_rgba(16,40,24,0.06)] hover:ring-1 hover:ring-[#1E3A2B]/20">
                  {body}
                </Link>
              ) : (
                <div key={card.id} className="rounded-md bg-white p-2 shadow-[0_1px_2px_rgba(16,40,24,0.06)]">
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
  "h-8 w-full rounded-md border border-[#E5EAE6] bg-[#F3F6F4] px-2.5 text-[12px] text-slate-800 placeholder:text-slate-400 focus:border-[#377301] focus:outline-none focus:ring-2 focus:ring-[#377301]/20";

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
