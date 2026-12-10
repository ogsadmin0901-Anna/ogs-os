"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Kế hoạch dự án dài (nhiều nhóm, nhiều việc):
// - mỗi epic có nút thu gọn / mở — trình duyệt nhớ epic đã thu gọn;
// - nhóm đang mở chỉ hiện ROW_LIMIT việc đầu + "Xem thêm N việc";
// - "Thu gọn tất cả / Mở tất cả" cho cả kế hoạch.

export const ROW_LIMIT = 5;

interface CollapseState {
  collapsed: ReadonlySet<string>;
  toggle: (id: string) => void;
  setAll: (ids: readonly string[], collapse: boolean) => void;
}

const CollapseContext = createContext<CollapseState | null>(null);

function readStored(key: string): string[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]");
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function writeStored(key: string, ids: readonly string[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(ids));
  } catch {
    // Chặn lưu (chế độ riêng tư…) → chỉ nhớ trong lần mở trang này.
  }
}

export function CollapseProvider({ storageKey, children }: { storageKey: string; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());

  // Đọc sau khi gắn vào trang (server không có localStorage → tránh lệch HTML lúc hydrate). Chỉ GHI khi người dùng bấm —
  // không ghi lúc mở trang (lần render đầu còn rỗng, ghi lúc đó là xoá mất nhóm đã thu gọn).
  useEffect(() => {
    setCollapsed(new Set(readStored(storageKey)));
  }, [storageKey]);

  const update = useCallback(
    (change: (next: Set<string>) => void) => {
      setCollapsed((prev) => {
        const next = new Set(prev);
        change(next);
        writeStored(storageKey, [...next]);
        return next;
      });
    },
    [storageKey],
  );

  const toggle = useCallback(
    (id: string) =>
      update((next) => {
        if (next.has(id)) next.delete(id);
        else next.add(id);
      }),
    [update],
  );

  const setAll = useCallback(
    (ids: readonly string[], collapse: boolean) =>
      update((next) => {
        for (const id of ids) {
          if (collapse) next.add(id);
          else next.delete(id);
        }
      }),
    [update],
  );

  const value = useMemo(() => ({ collapsed, toggle, setAll }), [collapsed, toggle, setAll]);
  return <CollapseContext.Provider value={value}>{children}</CollapseContext.Provider>;
}

function useCollapse(): CollapseState {
  const ctx = useContext(CollapseContext);
  if (!ctx) throw new Error("CollapseProvider is missing");
  return ctx;
}

const TEXT_BUTTON =
  "inline-flex items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 " +
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60";

/** "Thu gọn tất cả" khi còn nhóm đang mở, ngược lại "Mở tất cả". */
export function CollapseAllButton({ ids, className }: { ids: readonly string[]; className?: string }) {
  const t = useTranslations("components.projects.collapsible");
  const { collapsed, setAll } = useCollapse();
  if (ids.length < 2) return null;
  const allCollapsed = ids.every((id) => collapsed.has(id));
  const Icon = allCollapsed ? ChevronsUpDown : ChevronsDownUp;
  return (
    <button type="button" data-collapse-all onClick={() => setAll(ids, !allCollapsed)} className={cn(TEXT_BUTTON, "h-8", className)}>
      <Icon size={14} aria-hidden />
      {allCollapsed ? t("moTatCa") : t("thuGonTatCa")}
    </button>
  );
}

interface CollapsibleSectionProps {
  id: string;
  /** Tên nhóm cho trình đọc màn hình ("Thu gọn <label>"). */
  label: string;
  header: ReactNode;
  /** Mỗi phần tử là 1 <li>. */
  rows: ReactNode[];
  empty?: ReactNode;
  /** Dưới danh sách, chỉ hiện khi đang mở (vd ô thêm việc). */
  footer?: ReactNode;
  limit?: number;
  /** id của tiêu đề trong `header` (aria-labelledby của nhóm). */
  labelledBy?: string;
  className?: string;
  headerClassName?: string;
  listClassName?: string;
}

export function CollapsibleSection({
  id,
  label,
  header,
  rows,
  empty,
  footer,
  limit = ROW_LIMIT,
  labelledBy,
  className,
  headerClassName,
  listClassName,
}: CollapsibleSectionProps) {
  const t = useTranslations("components.projects.collapsible");
  const { collapsed, toggle } = useCollapse();
  const [showAll, setShowAll] = useState(false);
  const bodyId = useId();
  const isCollapsed = collapsed.has(id);
  const hidden = showAll ? 0 : Math.max(0, rows.length - limit);
  const visible = hidden > 0 ? rows.slice(0, limit) : rows;

  return (
    <section data-collapsible={id} data-collapsed={isCollapsed ? "" : undefined} aria-labelledby={labelledBy} className={className}>
      <div className={cn("flex items-start gap-1.5", headerClassName)}>
        <button
          type="button"
          data-collapse-toggle
          aria-expanded={!isCollapsed}
          aria-controls={bodyId}
          aria-label={isCollapsed ? t("mo", { label }) : t("thuGon", { label })}
          onClick={() => toggle(id)}
          className="-ml-1 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
        >
          <ChevronDown size={16} aria-hidden className={cn("transition-transform duration-150 motion-reduce:transition-none", isCollapsed && "-rotate-90")} />
        </button>
        <div className="min-w-0 flex-1">{header}</div>
      </div>
      {!isCollapsed && (
        <div id={bodyId}>
          {rows.length === 0 ? empty : <ul className={listClassName}>{visible}</ul>}
          {(hidden > 0 || (showAll && rows.length > limit)) && (
            <div className="border-t border-slate-100 px-4 py-1.5">
              <button
                type="button"
                data-show-more
                aria-expanded={showAll}
                onClick={() => setShowAll((v) => !v)}
                className={cn(TEXT_BUTTON, "-ml-2.5 h-7 text-blue-700 hover:text-blue-800")}
              >
                <ChevronDown size={14} aria-hidden className={cn(showAll && "rotate-180")} />
                {hidden > 0 ? t("xemThemViec", { hidden }) : t("chiHienViecDau", { limit })}
              </button>
            </div>
          )}
          {footer}
        </div>
      )}
    </section>
  );
}
