"use client";

// OGS-402 — khối giao diện dùng chung FIN Studio V4 (tab Doanh thu & Hóa đơn; các tab V4 khác dùng lại được):
//  - FinDrawer: ngăn kéo bên phải (điện thoại: phủ cả màn), createPortal ra document.body, Esc / bấm nền để đóng, giữ focus trong ngăn.
//  - V4Table: bảng cuộn ngang, cột đầu dính bên trái (iPhone 390px vẫn đọc được tên khách khi cuộn), cột tiền căn phải đủ chữ số,
//    bấm dòng → mở (drawer / trang chi tiết); bàn phím: Tab tới dòng + Enter.
//    OGS-445: cột có `sortValue` → bấm tiêu đề để sắp xếp (tăng → giảm → thứ tự gốc), dùng chung nextSort / sortRows của bảng OS
//    (chữ theo tiếng Việt, ô trống luôn cuối); không nhớ khi tải lại trang. Bảng có thứ tự mang nghĩa (P&L, số dư tháng…) không khai.
//  - V4KpiCards: thẻ số liệu 2 cột (điện thoại) / 4 cột (máy tính); số luôn trọn 1 dòng (OGS-441).

import { useEffect, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, ArrowUpDown, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { nextSort, sortRows, type SortDir, type SortValue } from "@/lib/app-shell/shell-ux-model";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { cn } from "@/lib/utils";
import { groupValueEm } from "@/lib/kpi-fit-model";
import { KPI_FIT_GRID_CLASS, kpiValueFontSize, useKpiFit } from "@/components/os/use-kpi-fit";

// ---------- Drawer ----------

export function FinDrawer({
  title,
  eyebrow,
  chips,
  closeLabel,
  onClose,
  footer,
  children,
}: {
  title: string;
  eyebrow?: string;
  chips?: ReactNode;
  closeLabel: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });
  useEffect(() => {
    const handler = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} aria-hidden />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="relative flex h-full w-full max-w-[640px] flex-col bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            {eyebrow && <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{eyebrow}</p>}
            <h2 id={titleId} className="break-words text-[16px] font-bold text-os-ink">
              {title}
            </h2>
            {chips && <div className="mt-1 flex flex-wrap gap-1">{chips}</div>}
          </div>
          <button type="button" onClick={onClose} aria-label={closeLabel} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600">
            <X className="size-4" aria-hidden />
          </button>
        </header>
        <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 px-4 py-3 sm:px-5">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

export function DrawerBlock({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="border-t border-slate-100 pt-4 first:border-t-0 first:pt-0">
      <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {children}
      {note && <p className="mt-2 text-[11px] leading-relaxed text-slate-500">{note}</p>}
    </section>
  );
}

/** Danh sách nhãn : giá trị 2 cột (điện thoại 1 cột). Giá trị trống → "—". */
export function DrawerFields({ items }: { items: readonly { label: string; value: ReactNode; num?: boolean }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
      {items.map((it) => (
        <div key={it.label} className="min-w-0">
          <dt className="text-[11px] text-slate-500">{it.label}</dt>
          <dd className={cn("break-words text-[13px] text-slate-800", it.num && "tabular-nums")}>{it.value === null || it.value === undefined || it.value === "" ? "—" : it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

// ---------- Bảng ----------

export interface V4Column<T> {
  key: string;
  header: string;
  /** Cột số tiền: căn phải, chữ số đều. */
  num?: boolean;
  cell: (row: T) => ReactNode;
  className?: string;
  /** OGS-445: có → bấm tiêu đề để sắp xếp theo giá trị này (số / ngày / chữ; trạng thái → số thứ tự, việc gấp nhỏ nhất). */
  sortValue?: (row: T) => SortValue;
}

/** Cột đầu luôn dính bên trái khi cuộn ngang. */
export function V4Table<T>({
  columns,
  rows,
  rowKey,
  onOpen,
  openLabel,
  ariaLabel,
  minWidth = "min-w-[720px]",
}: {
  columns: readonly V4Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  onOpen?: (row: T) => void;
  /** Chữ đọc của dòng bấm được (trình đọc màn hình). */
  openLabel?: (row: T) => string;
  ariaLabel: string;
  minWidth?: string;
}) {
  const t = useTranslations("components.os.dataTable");
  const [sort, setSort] = useState<{ key: string; dir: SortDir } | null>(null);
  const sorted = useMemo(() => {
    const col = sort && columns.find((c) => c.key === sort.key);
    return col?.sortValue && sort ? sortRows(rows, col.sortValue, sort.dir) : rows;
  }, [rows, columns, sort]);
  const onKey = (e: KeyboardEvent<HTMLTableRowElement>, row: T) => {
    if (!onOpen || e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onOpen(row);
    }
  };
  return (
    <div className="-mx-1 overflow-x-auto overscroll-x-contain px-1 [-webkit-overflow-scrolling:touch]" data-v4-table>
      <table aria-label={ariaLabel} className={cn("w-full border-separate border-spacing-0 text-[12px]", minWidth)}>
        <thead>
          <tr>
            {columns.map((c, i) => {
              const dir = sort?.key === c.key ? sort.dir : null;
              return (
                <th
                  key={c.key}
                  scope="col"
                  aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}
                  className={cn(
                    "whitespace-nowrap border-b border-os-line bg-slate-50 px-2.5 py-2 text-left text-[11px] font-semibold text-slate-600",
                    c.num && "text-right",
                    i === 0 && "sticky left-0 z-[2] border-r",
                  )}
                >
                  {c.sortValue ? (
                    <button
                      type="button"
                      onClick={() => setSort((s) => nextSort(s, c.key))}
                      title={dir === "asc" ? t("dangXepTang") : dir === "desc" ? t("dangXepGiam") : t("bamDeSapXep")}
                      className={cn(
                        "-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 font-semibold hover:bg-slate-200/60 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40",
                        c.num && "flex-row-reverse",
                        dir && "text-slate-900",
                      )}
                    >
                      <span>{c.header}</span>
                      {dir === "asc" ? (
                        <ArrowUp className="size-3 shrink-0" aria-hidden />
                      ) : dir === "desc" ? (
                        <ArrowDown className="size-3 shrink-0" aria-hidden />
                      ) : (
                        <ArrowUpDown className="size-3 shrink-0 opacity-40" aria-hidden />
                      )}
                    </button>
                  ) : (
                    c.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr
              key={rowKey(row)}
              tabIndex={onOpen ? 0 : undefined}
              aria-label={onOpen && openLabel ? openLabel(row) : undefined}
              onClick={onOpen ? () => onOpen(row) : undefined}
              onKeyDown={onOpen ? (e) => onKey(e, row) : undefined}
              className={cn("group", onOpen && "cursor-pointer focus-visible:outline-none")}
            >
              {columns.map((c, i) => (
                <td
                  key={c.key}
                  className={cn(
                    "border-b border-os-line bg-white px-2.5 py-2 align-top text-slate-800 group-hover:bg-slate-50 group-focus-visible:bg-sky-50",
                    c.num ? "whitespace-nowrap text-right tabular-nums" : "whitespace-nowrap",
                    i === 0 && "sticky left-0 z-[1] max-w-[180px] border-r sm:max-w-[240px]",
                    c.className,
                  )}
                >
                  {c.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------- Thẻ KPI ----------

/**
 * `note`: giá trị là câu chữ (vd "Chưa có số dư đầu kỳ từ FO" — OGS-404), không phải con số → chữ nhỏ hơn, màu cảnh báo, được xuống dòng.
 * OGS-441: số luôn nằm trọn 1 dòng, đủ chữ số — cỡ chữ số chung cả nhóm, co theo bề rộng thẻ (17px điện thoại / 20px máy tính, sàn 14px);
 * phải dưới 14px mới vừa thì chia hàng đều hơn (7 → 4 → 2 → 1 cột) — xem use-kpi-fit.ts.
 */
export function V4KpiCards({
  items,
  ariaLabel,
  cols = 4,
}: {
  items: readonly { label: string; value: string; hint: string; note?: boolean }[];
  ariaLabel: string;
  /** OGS-405: 7 thẻ tuổi nợ (Tab 6) — 2 cột điện thoại, 4 cột máy tính, 7 cột màn rộng. */
  cols?: 3 | 4 | 7;
}) {
  const nums = items.filter((it) => !it.note).map((it) => it.value);
  const fit = useKpiFit(nums.join("\u0001"));
  const fontSize = kpiValueFontSize(groupValueEm(nums));
  return (
    <div
      ref={fit.ref}
      role="group"
      aria-label={ariaLabel}
      style={fit.style}
      className={cn(
        "mb-3 gap-2 [--kpi-cols:2] [--kpi-max:17px] sm:[--kpi-max:20px]",
        KPI_FIT_GRID_CLASS,
        cols === 7 ? "sm:[--kpi-cols:4] 2xl:[--kpi-cols:7]" : cols === 3 ? "sm:[--kpi-cols:3]" : "lg:[--kpi-cols:4]",
      )}
    >
      {items.map((it) => (
        <article key={it.label} data-kpi-card className="@container min-w-0 rounded-xl border border-os-line bg-os-surface px-3 py-2.5">
          <p className="text-[11px] font-medium text-slate-500">{it.label}</p>
          {it.note ? (
            <p className="mt-1 text-[13px] font-semibold leading-snug text-amber-700">{it.value}</p>
          ) : (
            <p className="mt-0.5 whitespace-nowrap font-bold tabular-nums text-os-ink" style={{ fontSize }}>
              <span data-kpi-num>{it.value}</span>
            </p>
          )}
          <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{it.hint}</p>
        </article>
      ))}
    </div>
  );
}

/** Ô tìm trong đầu khung bảng. */
export function V4Search({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      className="h-8 w-full rounded-lg border border-os-line bg-os-surface px-2.5 text-[12px] text-slate-800 placeholder:text-slate-400 focus:border-os-accent focus:outline-none focus:ring-2 focus:ring-os-accent/20 sm:w-[260px]"
    />
  );
}

/** Khung bảng: tiêu đề + số dòng + ô tìm, rồi nội dung. */
export function V4Panel({ title, subtitle, search, children }: { title: string; subtitle?: string; search?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-os-line bg-white p-3 sm:p-4">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold text-os-ink">{title}</h2>
          {subtitle && <p className="text-[11px] text-slate-500">{subtitle}</p>}
        </div>
        {search}
      </div>
      {children}
    </section>
  );
}
