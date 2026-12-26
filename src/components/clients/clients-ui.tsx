"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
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

/** Tag xám đậm chữ cạnh tiêu đề thẻ ("Nhóm kinh doanh điền", "Kế toán điền sau"…). */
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
}

/**
 * Bảng của màn Khách hàng: máy tính là bảng (dòng bấm được thì hover nền xám, bấm cả dòng mở `rowHref`); màn hẹp (< 768px) chuyển thành thẻ,
 * mỗi ô 1 dòng "Nhãn cột · giá trị". `footer` = dòng Tổng cộng (cùng cột).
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
}) {
  const router = useRouter();
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table aria-label={ariaLabel} className={cn("w-full border-collapse text-[13px]", minWidth)}>
          <thead>
            <tr className="border-b border-os-line text-left text-[12px] font-medium text-os-muted">
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cn("px-3 py-2 font-medium", c.numeric && "text-right", c.className)}>
                  {c.headerNode ?? c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const href = rowHref?.(row) ?? null;
              return (
                <tr
                  key={rowKey(row)}
                  onClick={href ? (e) => !(e.target as HTMLElement).closest("a,button") && router.push(href) : undefined}
                  className={cn("border-b border-os-line-soft align-top last:border-b-0", href && "cursor-pointer hover:bg-os-page")}
                >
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
