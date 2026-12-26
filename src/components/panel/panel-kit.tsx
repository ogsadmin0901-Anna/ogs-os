"use client";

import { useState, type ReactNode } from "react";
import type { SectionAccent } from "@/lib/section-accents";

/**
 * Primitive side-panel kiểu Jira — PHẲNG, neutral, KHÔNG card màu.
 * Dùng chung cho mọi side-panel (work item / epic / goal / bug / test case…) để đồng bộ.
 *
 * PanelSection: drop-in thay các `Section` cục bộ (chấp nhận cả `accent`/`action` cũ nhưng bỏ màu,
 * render header chevron gập/mở phẳng). FieldRow: hàng `nhãn trái → value phải` phẳng.
 */

/**
 * OGS-262 / OGS-279: nhãn hàng trường của panel việc — 1 cỡ, 1 màu cho mọi nhãn, mọi màn: 13px (thang "nhãn phụ"), xám. Điện thoại
 * (dưới md) rộng 120px (đủ "Người phụ trách" 1 dòng); máy tính rộng 110px. Giá trị trường: máy tính 13px, điện thoại 16px (cỡ tối
 * thiểu của ô nhập trên iPhone — work-item-detail-panel.tsx → LayoutFields).
 */
export const FIELD_LABEL_CLASS = "text-[13px] font-medium text-slate-500";
export const FIELD_LABEL_WIDTH_CLASS = "w-[120px] md:w-[110px]";

interface PanelSectionProps {
  title?: string;
  /** Giữ tương thích chữ ký Section cũ — KHÔNG dùng (panel phẳng không tô màu accent). */
  accent?: SectionAccent;
  action?: ReactNode;
  /** Nút / ô bấm được cạnh tiêu đề (nằm NGOÀI nút gập / mở — không lồng button trong button). */
  aside?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}

export function PanelSection({ title, action, aside, defaultOpen = true, children }: PanelSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  // Không tiêu đề → body phẳng, chỉ 1 đường kẻ mảnh phía trên.
  if (!title) {
    return <div className="border-t border-slate-200/70 py-2">{children}</div>;
  }

  return (
    <div className="border-t border-slate-200/70">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-1.5 px-1 py-2.5 text-left text-[14px] font-semibold text-slate-800 transition-colors hover:text-slate-900 md:text-[13px]"
        >
          <svg className={`shrink-0 text-slate-400 transition-transform duration-150 ${open ? "" : "-rotate-90"}`} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
          {title}
          {action && <span className="ml-auto text-[12px] font-normal text-slate-500">{action}</span>}
        </button>
        {aside && <div className="shrink-0">{aside}</div>}
      </div>
      {open && <div className="pb-2">{children}</div>}
    </div>
  );
}

interface FieldRowProps {
  label: string;
  children: ReactNode;
}

// Hàng field phẳng: nhãn trái cố định (xám) + control phải. Không viền/box.
export function FieldRow({ label, children }: FieldRowProps) {
  return (
    <div className="flex items-center gap-3 rounded-md px-1 py-1.5 transition-colors duration-150 hover:bg-slate-50 max-md:min-h-12 max-md:py-1">
      <span className={`w-[120px] shrink-0 md:w-28 ${FIELD_LABEL_CLASS}`}>{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
