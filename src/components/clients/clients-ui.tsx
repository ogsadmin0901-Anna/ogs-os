"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronsUpDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { MoneyText } from "@/components/os/os-ui";
import { useAppLocale } from "@/components/i18n/use-format";
import { formatVnd } from "@/lib/finance/finance-format";
import type { ClientTagTone } from "@/lib/crm/clients-screen-model";
import { cn } from "@/lib/utils";

// Bộ phần tử dùng chung của màn Khách hàng V6.3 (OGS-247, Mockup Phần 0): tag trạng thái, ô tiền, bảng có dòng bấm được (điện thoại: thẻ,
// mỗi ô có nhãn cột bên trái), thẻ trắng có tiêu đề + tag người điền.

const DOT: Record<Exclude<ClientTagTone, "plain">, string> = {
  orange: "bg-os-warning",
  red: "bg-os-danger",
  gray: "bg-os-neutral-status",
};

/**
 * Tag trạng thái (Phần 0): viên tròn viền mảnh, chữ màu chữ thường; màu chỉ ở chấm nhỏ trước chữ (cam / đỏ / xám). "plain" = nền xám nhạt,
 * không chấm. "faint" = nền rất nhạt (vd "Chưa đến kỳ").
 */
export function ClientTag({ tone = "plain", children, faint = false, className }: { tone?: ClientTagTone; children: ReactNode; faint?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border border-os-line px-2 py-0.5 text-[12px] font-medium leading-tight text-os-ink",
        tone === "plain" ? (faint ? "bg-os-surface text-os-muted" : "bg-os-page") : "bg-os-surface",
        className,
      )}
    >
      {tone !== "plain" && <span aria-hidden className={cn("inline-block size-1.5 shrink-0 rounded-full", DOT[tone])} />}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}

/** Tag xám đậm chữ cạnh tiêu đề thẻ ("Nhóm kinh doanh điền", "Tài chính điền sau"…). */
export function FillerTag({ children }: { children: ReactNode }) {
  return <span className="inline-flex items-center rounded-md bg-os-page px-2 py-0.5 text-[11px] font-semibold text-os-ink-soft">{children}</span>;
}

/** Tiền đủ chữ số + ₫ nhỏ xám (vd 120.000.000 ₫); 0 hiện "0 ₫" (không để trống). */
export function Money({ value, className }: { value: number; className?: string }) {
  const locale = useAppLocale();
  return <MoneyText value={`${formatVnd(Math.round(value), locale)} ₫`} className={className} />;
}

/** Thẻ trắng: tiêu đề (+ tag người điền), dòng mô tả xám, nội dung. */
export function ClientsCard({
  title,
  tag,
  description,
  action,
  children,
  className,
}: {
  title?: string;
  tag?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("min-w-0 rounded-xl border border-os-line bg-os-surface p-4 md:p-5", className)}>
      {(title || action) && (
        <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {title && (
              <h2 className="flex flex-wrap items-center gap-2 text-[16px] font-semibold leading-snug text-os-ink">
                {title}
                {tag}
              </h2>
            )}
            {description && <p className="mt-0.5 text-[13px] text-os-muted">{description}</p>}
          </div>
          {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export interface ClientsColumn<T> {
  key: string;
  header: string;
  /** Tiêu đề cột trên bảng máy tính thay cho `header` (vd nút sửa cột — OGS-271). Thẻ điện thoại vẫn dùng `header`. */
  headerNode?: ReactNode;
  cell: (row: T) => ReactNode;
  /** Cột số / tiền: căn phải. */
  numeric?: boolean;
  className?: string;
  /** OGS-299: bấm tiêu đề để sắp xếp (bảng phải có `sort` + `onSort`). */
  sortable?: boolean;
  /** OGS-299: tiêu đề bảng máy tính được xuống dòng dưới 1280px (cột số có tiêu đề dài, để bảng nhiều cột không tràn). */
  wrapHeader?: boolean;
}

/** Bấm vào các phần tử này trong 1 dòng thì không mở link dòng (nút, link, ô chọn). */
const INTERACTIVE = "a,button,input,label";

/** Cột đang sắp xếp của bảng (null = chưa bấm cột nào). */
export type ClientsSort = { key: string; dir: "asc" | "desc" } | null;

/**
 * Bảng của màn Khách hàng: máy tính là bảng (dòng bấm được thì hover nền xám, bấm cả dòng mở `rowHref`); màn hẹp (< 768px) chuyển thành thẻ,
 * mỗi ô 1 dòng "Nhãn cột · giá trị". `footer` = dòng Tổng cộng (cùng cột).
 * OGS-299 — `compact`: màn hẹp là BẢNG GỌN (vài cột chính, mỗi dòng 1 hàng thấp, tiêu đề dính khi cuộn): dòng có `rowHref` bấm mở như máy tính;
 * dòng không có link bấm để mở / đóng phần "xem đủ" (mọi cột của máy tính, dạng "Nhãn · giá trị") ngay dưới. `sort` + `onSort`: tiêu đề cột
 * `sortable` thành nút sắp xếp (mũi tên chỉ chiều). `stickyHeader`: tiêu đề máy tính dính khi cuộn (bỏ cuộn ngang — chỉ dùng cho bảng ít cột).
 */
export function ClientsTable<T>({
  columns,
  rows,
  rowKey,
  rowHref,
  rowLabel,
  footer,
  ariaLabel,
  minWidth = "min-w-[640px]",
  mobileList,
  compact,
  sort,
  onSort,
  stickyHeader = false,
  leading,
}: {
  columns: readonly ClientsColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  rowHref?: (row: T) => string | null;
  /** Chữ đọc cho trình đọc màn hình của link dòng (vd tên khách). */
  rowLabel?: (row: T) => string;
  footer?: { label: string; cells: Partial<Record<string, ReactNode>> };
  ariaLabel: string;
  minWidth?: string;
  /** Thay danh sách thẻ "Nhãn cột · giá trị" của màn hẹp (< 768px) bằng nội dung riêng (vd dòng gọn của Working link — OGS-285). */
  mobileList?: ReactNode;
  /** OGS-299: màn hẹp hiện bảng gọn với các cột này (thường 3 cột chính) thay cho thẻ. */
  compact?: { columns: readonly ClientsColumn<T>[] };
  sort?: ClientsSort;
  onSort?: (key: string) => void;
  stickyHeader?: boolean;
  /** OGS-322: ô đầu dòng KHÔNG nằm trong link dòng (vd ô chọn để xoá nhiều) — bảng máy tính + bảng gọn. */
  leading?: { header: ReactNode; cell: (row: T) => ReactNode };
}) {
  const router = useRouter();
  return (
    <>
      <div className={cn("hidden md:block", !stickyHeader && "overflow-x-auto")}>
        <table aria-label={ariaLabel} className={cn("w-full border-collapse text-[13px]", minWidth)}>
          <thead>
            <tr className="border-b border-os-line text-left text-[12px] font-medium text-os-muted">
              {leading && (
                <th scope="col" className={cn("w-8 px-3 py-2", stickyHeader && "sticky top-0 z-[1] bg-os-surface shadow-[inset_0_-1px_0_var(--os-line)]")}>
                  {leading.header}
                </th>
              )}
              {columns.map((c) => (
                <SortableTh
                  key={c.key}
                  column={c}
                  sort={sort}
                  onSort={onSort}
                  className={cn("px-3 py-2", c.className, stickyHeader && "sticky top-0 z-[1] bg-os-surface shadow-[inset_0_-1px_0_var(--os-line)]")}
                >
                  {c.headerNode ?? c.header}
                </SortableTh>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const href = rowHref?.(row) ?? null;
              return (
                <tr
                  key={rowKey(row)}
                  onClick={href ? (e) => !(e.target as HTMLElement).closest(INTERACTIVE) && router.push(href) : undefined}
                  className={cn("border-b border-os-line-soft align-top last:border-b-0", href && "cursor-pointer hover:bg-os-page")}
                >
                  {leading && <td className="w-8 px-3 py-2.5 align-top">{leading.cell(row)}</td>}
                  {columns.map((c, i) => (
                    <td key={c.key} className={cn("px-3 py-2.5 text-os-ink", c.numeric && "text-right tabular-nums", c.className)}>
                      {i === 0 && href ? (
                        <Link href={href} aria-label={rowLabel?.(row)} className="rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40">
                          {c.cell(row)}
                        </Link>
                      ) : (
                        c.cell(row)
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
          {footer && (
            <tfoot>
              <tr className="border-t border-os-line font-semibold text-os-ink">
                {leading && <td />}
                {columns.map((c, i) => (
                  <td key={c.key} className={cn("px-3 py-2.5", c.numeric && "text-right tabular-nums")}>
                    {i === 0 ? footer.label : (footer.cells[c.key] ?? null)}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {mobileList !== undefined ? (
        <div className="md:hidden">{mobileList}</div>
      ) : compact ? (
        <CompactTable
          columns={columns}
          compactColumns={compact.columns}
          rows={rows}
          rowKey={rowKey}
          rowHref={rowHref}
          rowLabel={rowLabel}
          ariaLabel={ariaLabel}
          sort={sort}
          onSort={onSort}
          leading={leading}
        />
      ) : (
        <ul aria-label={ariaLabel} className="space-y-2 md:hidden">
          {rows.map((row) => {
            const href = rowHref?.(row) ?? null;
            const body = <MobileCells columns={columns} cells={(c) => c.cell(row)} />;
            return (
              <li key={rowKey(row)}>
                {href ? (
                  <Link href={href} aria-label={rowLabel?.(row)} className="block rounded-lg border border-os-line bg-os-surface p-3 hover:bg-os-page">
                    {body}
                  </Link>
                ) : (
                  <div className="rounded-lg border border-os-line bg-os-surface p-3">{body}</div>
                )}
              </li>
            );
          })}
          {footer && (
            <li className="rounded-lg border border-os-line bg-os-page p-3 font-semibold">
              <p className="mb-1 text-[13px] text-os-ink">{footer.label}</p>
              <MobileCells columns={columns.slice(1).filter((c) => footer.cells[c.key] !== undefined)} cells={(c) => footer.cells[c.key]} />
            </li>
          )}
        </ul>
      )}
    </>
  );
}

/** Ô tiêu đề cột: cột `sortable` (và bảng có `onSort`) thành nút; `aria-sort` + mũi tên chỉ chiều đang xếp. */
function SortableTh<T>({
  column,
  sort,
  onSort,
  className,
  children,
}: {
  column: ClientsColumn<T>;
  sort?: ClientsSort;
  onSort?: (key: string) => void;
  className?: string;
  children: ReactNode;
}) {
  const t = useTranslations("components.clients.table");
  const active = sort?.key === column.key ? sort.dir : null;
  const canSort = !!column.sortable && !!onSort;
  return (
    <th
      scope="col"
      aria-sort={canSort ? (active === "asc" ? "ascending" : active === "desc" ? "descending" : "none") : undefined}
      className={cn("font-medium", column.numeric && "text-right", className)}
    >
      {canSort ? (
        <button
          type="button"
          onClick={() => onSort(column.key)}
          title={t("sapXepTheo", { name: column.header })}
          className={cn(
            "-mx-1 inline-flex max-w-full items-center gap-1 rounded px-1 font-medium hover:text-os-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40",
            active && "text-os-ink",
            column.numeric && "flex-row-reverse",
          )}
        >
          <span className={cn("min-w-0", column.wrapHeader ? "whitespace-normal leading-tight xl:truncate" : "truncate")}>{children}</span>
          {active === "asc" ? (
            <ArrowUp size={12} aria-hidden className="shrink-0" />
          ) : active === "desc" ? (
            <ArrowDown size={12} aria-hidden className="shrink-0" />
          ) : (
            <ChevronsUpDown size={12} aria-hidden className="shrink-0 opacity-40" />
          )}
        </button>
      ) : (
        children
      )}
    </th>
  );
}

/**
 * OGS-299 — bảng gọn của màn hẹp: chỉ các cột `compactColumns`, không cuộn ngang (ô đầu chiếm phần còn lại, nội dung dài tự cắt "…"), tiêu đề
 * dính ở đầu vùng cuộn. Dòng có link → bấm mở; dòng không có link → bấm mở / đóng "xem đủ" (mọi cột `columns`) ngay dưới dòng.
 */
function CompactTable<T>({
  columns,
  compactColumns,
  rows,
  rowKey,
  rowHref,
  rowLabel,
  ariaLabel,
  sort,
  onSort,
  leading,
}: {
  columns: readonly ClientsColumn<T>[];
  compactColumns: readonly ClientsColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  rowHref?: (row: T) => string | null;
  rowLabel?: (row: T) => string;
  ariaLabel: string;
  sort?: ClientsSort;
  onSort?: (key: string) => void;
  leading?: { header: ReactNode; cell: (row: T) => ReactNode };
}) {
  const t = useTranslations("components.clients.table");
  const router = useRouter();
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const expandable = rows.some((row) => !(rowHref?.(row) ?? null));
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  const span = compactColumns.length + (expandable ? 1 : 0) + (leading ? 1 : 0);
  return (
    <table aria-label={ariaLabel} data-clients-compact-table className="w-full border-collapse text-[13px] md:hidden">
      <thead>
        <tr className="text-left text-[12px] font-medium text-os-muted">
          {leading && (
            <th scope="col" className="sticky top-0 z-[1] h-9 w-8 bg-os-surface px-2 shadow-[inset_0_-1px_0_var(--os-line)]">
              {leading.header}
            </th>
          )}
          {compactColumns.map((c, i) => (
            <SortableTh
              key={c.key}
              column={c}
              sort={sort}
              onSort={onSort}
              className={cn(
                "sticky top-0 z-[1] h-9 whitespace-nowrap bg-os-surface px-2 shadow-[inset_0_-1px_0_var(--os-line)]",
                i === 0 && "w-full",
                c.className,
              )}
            >
              {c.header}
            </SortableTh>
          ))}
          {expandable && (
            <th scope="col" className="sticky top-0 z-[1] w-6 bg-os-surface shadow-[inset_0_-1px_0_var(--os-line)]">
              <span className="sr-only">{t("xemDu")}</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const key = rowKey(row);
          const href = rowHref?.(row) ?? null;
          const isOpen = !href && open.has(key);
          return (
            <Fragment key={key}>
              <tr
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest(INTERACTIVE)) return;
                  if (href) router.push(href);
                  else toggle(key);
                }}
                className={cn("cursor-pointer border-b border-os-line-soft hover:bg-os-page", isOpen && "border-b-0 bg-os-page")}
              >
                {leading && <td className="h-[52px] w-8 px-2 py-1.5 align-middle">{leading.cell(row)}</td>}
                {compactColumns.map((c, i) => (
                  <td
                    key={c.key}
                    className={cn(
                      "h-[52px] px-2 py-1.5 align-middle text-os-ink",
                      i === 0 ? "max-w-0" : "whitespace-nowrap",
                      c.numeric && "text-right tabular-nums",
                      c.className,
                    )}
                  >
                    {i === 0 ? (
                      href ? (
                        <Link href={href} aria-label={rowLabel?.(row)} className="block min-w-0 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40">
                          {c.cell(row)}
                        </Link>
                      ) : (
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => toggle(key)}
                          className="block w-full min-w-0 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
                        >
                          {c.cell(row)}
                          <span className="sr-only">{` — ${isOpen ? t("thuGon") : t("xemDu")}`}</span>
                        </button>
                      )
                    ) : (
                      c.cell(row)
                    )}
                  </td>
                ))}
                {expandable && (
                  <td className="w-6 pr-1 align-middle text-os-muted">
                    {!href && <ChevronDown size={14} aria-hidden className={cn("transition-transform", isOpen && "rotate-180")} />}
                  </td>
                )}
              </tr>
              {isOpen && (
                <tr className="border-b border-os-line-soft bg-os-page">
                  <td colSpan={span} className="px-2 pb-3 pt-1">
                    <MobileCells columns={columns} cells={(c) => c.cell(row)} />
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

function MobileCells<T>({ columns, cells }: { columns: readonly ClientsColumn<T>[]; cells: (c: ClientsColumn<T>) => ReactNode }) {
  return (
    <dl className="space-y-1 text-[13px]">
      {columns.map((c) => (
        <div key={c.key} className="flex items-start gap-3">
          <dt className="w-[38%] shrink-0 text-os-muted">{c.header}</dt>
          <dd className={cn("min-w-0 flex-1 break-words text-os-ink", c.numeric && "text-right tabular-nums")}>{cells(c)}</dd>
        </div>
      ))}
    </dl>
  );
}
