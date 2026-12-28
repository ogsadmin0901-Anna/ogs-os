import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

// OGS-351 — thẻ của Hộp xử lý (mockup My Task Studio `.inbox-card`): nhãn loại ("Chờ duyệt" kiểu badge wait / "AI cần xử lý" kiểu badge
// ai) · tiêu đề đậm (bấm = mở việc / chi tiết) · dòng phụ (ai trình · cần gì · người liên quan) · bên phải nút Trả sửa + nút chính.
// Khung hẹp (danh sách < 560px: điện thoại, bảng nổi "Chờ tôi duyệt") → thẻ xếp dọc: nội dung trên, nút dưới, nút giãn đều (bấm một tay).
// Dùng container query — danh sách bọc thẻ phải có lớp `@container` (INBOX_LIST_CLASS).

export type InboxBadgeKind = "wait" | "ai";

const BADGE_TONE: Record<InboxBadgeKind, string> = {
  wait: "border-amber-200 bg-amber-50 text-amber-800",
  ai: "border-violet-200 bg-violet-50 text-violet-700",
};

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-primary/40";

/** Danh sách thẻ (ul): khung + vạch chia + `@container` cho thẻ tự xếp dọc khi hẹp. */
export const INBOX_LIST_CLASS = "@container divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white";

export function InboxBadge({ kind, children }: { kind: InboxBadgeKind; children: ReactNode }) {
  return (
    <span className={cn("inline-flex h-5 items-center rounded-full border px-2 text-[11px] font-semibold", BADGE_TONE[kind])} data-inbox-badge={kind}>
      {children}
    </span>
  );
}

export function InboxCard({
  badge,
  badgeLabel,
  code,
  title,
  href,
  openLabel,
  meta,
  actions,
  footer,
  data,
}: {
  badge: InboxBadgeKind;
  badgeLabel: string;
  code?: string | null;
  title: string;
  /** Có → tiêu đề là link mở việc / chi tiết. */
  href?: string | null;
  /** aria-label của link tiêu đề. */
  openLabel?: string;
  /** Dòng phụ — các mẩu ngăn bằng " · " (mảng rỗng → không có dòng). */
  meta: readonly ReactNode[];
  /** Nút (Trả sửa trước, nút chính cuối). */
  actions?: ReactNode;
  /** Dưới nội dung: câu lỗi, khối PR xung đột… */
  footer?: ReactNode;
  /** Thuộc tính data-* của thẻ (giữ móc cũ cho kiểm thử). */
  data?: Record<`data-${string}`, string | undefined>;
}) {
  const heading = (
    <>
      {code && <span className="mr-1.5 font-mono text-[12px] font-semibold text-slate-500">{code}</span>}
      {title}
    </>
  );
  const shownMeta = meta.filter((m) => m !== null && m !== undefined && m !== false && m !== "");
  return (
    <li className="flex flex-col gap-2.5 px-3.5 py-3 @min-[560px]:flex-row @min-[560px]:items-start @min-[560px]:justify-between @min-[560px]:gap-4" data-inbox-card={badge} {...data}>
      <div className="min-w-0 flex-1">
        <InboxBadge kind={badge}>{badgeLabel}</InboxBadge>
        <p className="mt-1.5 break-words text-[14px] font-semibold leading-snug text-slate-900">
          {href ? (
            <Link href={href} aria-label={openLabel} className={cn("rounded hover:text-os-primary hover:underline", FOCUS_RING)} data-approval-open>
              {heading}
            </Link>
          ) : (
            heading
          )}
        </p>
        {shownMeta.length > 0 && (
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-slate-500" data-inbox-meta>
            {shownMeta.map((m, i) => (
              <span key={i} className="inline-flex min-w-0 items-center gap-1.5">
                {i > 0 && <span aria-hidden className="text-slate-300">·</span>}
                {m}
              </span>
            ))}
          </p>
        )}
        {footer}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 *:flex-1 @min-[560px]:shrink-0 @min-[560px]:justify-end @min-[560px]:*:flex-none" data-inbox-actions>
          {actions}
        </div>
      )}
    </li>
  );
}
