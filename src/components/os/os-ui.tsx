import Link from "next/link";
import type { ReactNode } from "react";
import { Clock } from "lucide-react";
import { ScreenEmpty } from "@/components/screen-state";
import { cn } from "@/lib/utils";

// Bộ component dùng chung theo Mockup V3 (OGS-71): banner, thanh tab, khối card, thẻ KPI, bảng + chip trạng thái, kanban, form,
// chân trang, "Sắp có". Kích thước / màu theo mô tả mockup của CEO (bình luận OGS-71). Không dùng hook → dùng được ở server
// lẫn client component. Màn nào đặt vào khung thì lấy từ đây, không tự vẽ lại.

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

/** Banner tiêu đề trang: nền xanh đậm, dòng nhỏ "OGS OS / …", tiêu đề lớn, góc phải có thể có chip. */
export function PageBanner({ eyebrow, title, right, className }: { eyebrow: string; title: string; right?: ReactNode; className?: string }) {
  return (
    <section
      data-os-banner
      className={cn("mb-4 flex min-h-[72px] items-center justify-between gap-3 rounded-[10px] bg-[#1E3A2B] px-4 py-3 md:px-5", className)}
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
export function OsTabs({ tabs, active, className, ariaLabel = "Tab" }: { tabs: readonly OsTab[]; active: string; className?: string; ariaLabel?: string }) {
  return (
    <nav aria-label={ariaLabel} className={cn("mb-4 overflow-x-auto rounded-lg bg-white px-2 scrollbar-thin", className)}>
      <ul className="flex h-10 min-w-max items-stretch gap-1">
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
    </nav>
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
    <span className={cn("inline-flex max-w-full items-center truncate rounded-full px-2 py-0.5 text-[10px] font-semibold", TONE_CLASS[tone ?? statusTone(label)])}>
      {label}
    </span>
  );
}

// ---------- Bảng ----------

export interface OsColumn<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Vai trò trên thẻ mobile: title = dòng đậm, status = chip góc phải, meta = dòng phụ (mặc định), hide = không hiện. */
  mobile?: "title" | "status" | "meta" | "hide";
}

/**
 * Bảng desktop (header xanh nhạt, dòng 36px, kẻ dòng nhạt) — mobile tự chuyển thành danh sách thẻ: tên đậm, dòng phụ, chip,
 * nút "Mở việc →" rộng hết chiều ngang. Không cuộn ngang trang.
 */
export function OsTable<T>({
  columns,
  rows,
  rowKey,
  openHref,
  openLabel = "Mở →",
  mobileOpenLabel = "Mở việc →",
  empty,
}: {
  columns: readonly OsColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  /** Link nút "Mở →" của dòng; không truyền → không có cột nút. */
  openHref?: (row: T) => string | null;
  openLabel?: string;
  mobileOpenLabel?: string;
  /** Hiện khi không có dòng. */
  empty?: ReactNode;
}) {
  if (rows.length === 0) return <>{empty ?? <p className="py-6 text-center text-[12px] text-slate-500">Chưa có dữ liệu</p>}</>;
  const titleCol = columns.find((c) => c.mobile === "title") ?? columns[0];
  const statusCols = columns.filter((c) => c.mobile === "status");
  const metaCols = columns.filter((c) => c !== titleCol && !statusCols.includes(c) && c.mobile !== "hide");
  return (
    <>
      <div className="hidden overflow-x-auto rounded-md md:block">
        <table className="w-full border-collapse text-left text-[12px]">
          <thead>
            <tr className="bg-[#E8F0EA]">
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cn("h-8 px-3 text-[11px] font-bold text-[#1A2B20]", c.className)}>
                  {c.header}
                </th>
              ))}
              {openHref && <th scope="col" className="h-8 w-16 px-3"><span className="sr-only">Mở</span></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const href = openHref?.(row) ?? null;
              return (
                <tr key={rowKey(row)} className="h-9 border-b border-[#EEF2EF] bg-white last:border-b-0">
                  {columns.map((c) => (
                    <td key={c.key} className={cn("px-3 py-1.5 align-middle text-slate-700", c.className)}>
                      {c.cell(row)}
                    </td>
                  ))}
                  {openHref && (
                    <td className="px-3 py-1.5 text-right">
                      {href && (
                        <Link href={href} className="inline-flex h-6 items-center rounded bg-[#1E3A2B] px-2 text-[10px] font-semibold text-white hover:bg-[#2F5A3F]">
                          {openLabel}
                        </Link>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="space-y-2 md:hidden">
        {rows.map((row) => {
          const href = openHref?.(row) ?? null;
          return (
            <li key={rowKey(row)} className="rounded-lg border border-[#E5EAE6] bg-white p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 break-words text-[13px] font-bold text-[#1A2B20]">{titleCol.cell(row)}</div>
                {statusCols.map((c) => (
                  <div key={c.key} className="shrink-0">{c.cell(row)}</div>
                ))}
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
              {href && (
                <Link href={href} className="mt-2 flex h-9 w-full items-center justify-center rounded-md bg-[#1E3A2B] text-[12px] font-semibold text-white hover:bg-[#2F5A3F]">
                  {mobileOpenLabel}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </>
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

/** Kanban: cột chia đều (mobile xếp dọc), tiêu đề cột kèm số đếm, nền cột xám xanh, thẻ trắng bo 6px. */
export function OsKanban({ columns }: { columns: readonly OsKanbanColumn[] }) {
  return (
    <div
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:[grid-template-columns:repeat(var(--os-kanban-cols),minmax(0,1fr))]"
      style={{ ["--os-kanban-cols" as string]: String(Math.max(columns.length, 1)) }}
    >
      {columns.map((col) => (
        <div key={col.key} className="min-w-0 rounded-lg bg-[#F3F6F4] p-2">
          <p className="mb-2 px-1 text-[11px] font-bold text-[#1A2B20]">
            {col.title} <span className="font-semibold text-slate-500">{col.cards.length}</span>
          </p>
          <div className="space-y-2">
            {col.cards.map((card) => {
              const body = (
                <>
                  <p className="break-words text-[12px] font-bold text-[#1A2B20]">{card.title}</p>
                  {card.sub && <p className="mt-0.5 text-[10px] text-slate-500">{card.sub}</p>}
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
  return (
    <ScreenEmpty
      icon={<Clock size={22} />}
      title="Sắp có"
      hint={`Màn hình "${label}" đang được xây dựng. Chưa có dữ liệu để hiển thị.`}
    />
  );
}
