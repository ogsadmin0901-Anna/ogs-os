"use client";

import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { useTranslations } from "next-intl";
import { projectContractStatusCode } from "@/lib/projects/client-project-model";
import { cn } from "@/lib/utils";

// OGS-212 — phần dùng chung của 4 tab dự án khách: bảng tự đổi sang dạng thẻ ở màn hẹp (< 768px — màn 390px không cuộn ngang, chữ xuống
// dòng không tràn) + tên Status HĐ của dự án (có "Đã kết thúc").

export interface ClientColumn<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Bề rộng / canh lề cột trên máy tính. */
  className?: string;
  /** Vai trò trên thẻ điện thoại: title = dòng đậm, status = góc phải dòng đầu, meta = "Tên cột: giá trị" (mặc định). */
  mobile?: "title" | "status" | "meta";
}

export function ClientTable<T>({
  columns,
  rows,
  rowKey,
  ariaLabel,
  empty,
  onRowClick,
  rowClassName,
}: {
  columns: readonly ClientColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  ariaLabel: string;
  empty: string;
  /** Bấm dòng (không tính khi đã bấm vào link / nút trong dòng). */
  onRowClick?: (row: T) => void;
  rowClassName?: (row: T) => string | undefined;
}) {
  if (rows.length === 0) {
    return <p className="rounded-xl border border-dashed border-os-line px-4 py-6 text-center text-[13px] text-os-muted">{empty}</p>;
  }
  const click = (row: T) => (e: MouseEvent) => {
    if (!onRowClick || e.defaultPrevented || (e.target as HTMLElement).closest("a,button")) return;
    onRowClick(row);
  };
  const key = (row: T) => (e: KeyboardEvent) => {
    if (!onRowClick || e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
    e.preventDefault();
    onRowClick(row);
  };
  const title = columns.find((c) => c.mobile === "title");
  const status = columns.filter((c) => c.mobile === "status");
  const meta = columns.filter((c) => c !== title && !status.includes(c));
  return (
    <>
      <div className="hidden overflow-hidden rounded-xl border border-os-line bg-os-surface md:block">
        <table aria-label={ariaLabel} className="w-full table-fixed text-left text-[13px]">
          <thead className="border-b border-os-line bg-slate-50 text-[12px] font-semibold text-os-muted">
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cn("px-3 py-2.5", c.className)}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-os-line">
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={click(row)}
                onKeyDown={key(row)}
                tabIndex={onRowClick ? 0 : undefined}
                className={cn(onRowClick && "cursor-pointer hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none", rowClassName?.(row))}
              >
                {columns.map((c) => (
                  <td key={c.key} className={cn("break-words px-3 py-2.5 align-top text-os-ink", c.className)}>
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul aria-label={ariaLabel} className="space-y-2 md:hidden">
        {rows.map((row) => (
          <li
            key={rowKey(row)}
            onClick={click(row)}
            onKeyDown={key(row)}
            tabIndex={onRowClick ? 0 : undefined}
            className={cn(
              "min-w-0 rounded-xl border border-os-line bg-os-surface p-3 text-[13px]",
              onRowClick && "cursor-pointer active:bg-slate-50",
              rowClassName?.(row),
            )}
          >
            <div className="flex min-w-0 items-start justify-between gap-2">
              <div className="min-w-0 flex-1 break-words font-semibold text-os-ink">{title ? title.cell(row) : null}</div>
              {status.length > 0 && <div className="flex shrink-0 flex-col items-end gap-1">{status.map((c) => <span key={c.key}>{c.cell(row)}</span>)}</div>}
            </div>
            {meta.length > 0 && (
              <dl className="mt-1.5 space-y-1">
                {meta.map((c) => (
                  <div key={c.key} className="flex min-w-0 gap-2 text-[12px]">
                    <dt className="shrink-0 text-os-muted">{c.header}:</dt>
                    <dd className="min-w-0 flex-1 break-words text-os-ink">{c.cell(row)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Tên Status HĐ của dự án theo ngôn ngữ (9 chữ — có "Đã kết thúc"); giá trị lạ → hiện nguyên chữ, trống → "—". */
export function useProjectStatusLabel(): (status: string | null) => string {
  const t = useTranslations("common.finContractStatus");
  return (status) => {
    if (!status) return "—";
    const code = projectContractStatusCode(status);
    return code ? t(code) : status;
  };
}

/** Ghi chú nhỏ dưới bảng / đầu tab. */
export function ClientNote({ children }: { children: ReactNode }) {
  return <p className="text-[12px] text-os-muted">{children}</p>;
}
