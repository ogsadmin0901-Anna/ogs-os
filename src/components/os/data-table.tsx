"use client";

// Bảng dữ liệu dùng chung cho 2 bố cục (OGS-74 / UX-05).
// Máy tính / tablet (≥ 768px): bảng đầy đủ — bấm tiêu đề để sắp xếp, header + cột đầu cố định khi cuộn (bảng cuộn trong khung riêng,
// trang không cuộn ngang), chọn cột hiển thị (nhớ trên máy), ↑ ↓ chọn dòng + Enter mở (không bắt phím khi đang gõ), dòng đang mở
// trong panel chi tiết được tô. Chọn nhiều dòng chỉ khi màn truyền `selection` (màn đã có thao tác hàng loạt — theo quyền).
// Điện thoại (< 768px): danh sách thẻ — tên đậm, dòng phụ, chip trạng thái; bấm cả thẻ để mở; vuốt trái / phải cho thao tác nhanh.

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, Columns3 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRowCursor } from "@/components/os/use-row-cursor";
import {
  nextSort,
  parseHiddenColumns,
  sortRows,
  tableColumnsKey,
  type SortDir,
  type SortValue,
} from "@/lib/app-shell/shell-ux-model";
import { cn } from "@/lib/utils";

export interface DataColumn<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Có → bấm tiêu đề để sắp xếp theo giá trị này. */
  sortValue?: (row: T) => SortValue;
  /** Class của ô (td + th): độ rộng, canh lề… */
  className?: string;
  /** Độ rộng cột cố định (bảng table-fixed), vd "w-[150px]". */
  width?: string;
  /** Vai trò trên thẻ điện thoại: title = dòng đậm, status = chip góc phải, meta = dòng phụ (mặc định), hide = không hiện. */
  mobile?: "title" | "status" | "meta" | "hide";
  /** Nội dung riêng trên thẻ điện thoại (không có nút / link lồng — cả thẻ đã là 1 nút). */
  mobileCell?: (row: T) => ReactNode;
  /** Cho ẩn trong "Cột" (mặc định: được, trừ cột đầu). */
  hideable?: boolean;
  defaultHidden?: boolean;
}

export interface SwipeAction<T> {
  label: string;
  onAction: (row: T) => void;
  tone?: "dark" | "accent";
}

export interface DataTableSelection {
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  canSelect?: (key: string) => boolean;
}

interface Props<T> {
  /** Khoá lưu cột hiển thị trên máy (localStorage). */
  id: string;
  ariaLabel: string;
  columns: readonly DataColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  /** Bấm dòng / thẻ / Enter. */
  onOpen?: (row: T) => void;
  /** Hoặc: link mở dòng (bấm / Enter chuyển trang). */
  rowHref?: (row: T) => string | null;
  /** Dòng đang mở trong panel (tô nền). */
  activeKey?: string | null;
  /** Bật ↑ ↓ Enter (chỉ 1 bảng / trang). */
  keyboard?: boolean;
  /** Hiện nút "Cột" chọn cột hiển thị. */
  columnPicker?: boolean;
  selection?: DataTableSelection;
  /** Bề rộng tối thiểu của bảng (cuộn ngang trong khung), vd "min-w-[880px]". */
  minWidth?: string;
  /** Thanh công cụ bên trái nút "Cột" (số dòng…). */
  toolbar?: ReactNode;
  /** Vuốt thẻ điện thoại: sang trái / sang phải. */
  swipeLeft?: SwipeAction<T>;
  swipeRight?: SwipeAction<T>;
  /** Chữ nút trên thẻ cho người đọc màn hình. */
  openLabel?: string;
  /** Dòng có thêm data-* (test / e2e). */
  rowData?: (row: T) => Record<string, string | undefined>;
  /** Thẻ điện thoại: dòng phụ có nhãn cột ("Số tiền: …"), mỗi ý 1 dòng. */
  mobileMetaLabels?: boolean;
}

// Cột hiển thị lưu ở localStorage — báo các bảng đang mở khi đổi (cùng tab: tự báo; tab khác: sự kiện storage).
const columnListeners = new Set<() => void>();
function subscribeColumns(cb: () => void) {
  columnListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    columnListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

function useHiddenColumns(tableId: string, hideable: readonly string[], defaultHidden: readonly string[]) {
  const key = tableColumnsKey(tableId);
  const raw = useSyncExternalStore(
    subscribeColumns,
    () => {
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    () => null,
  );
  const hidden = parseHiddenColumns(raw, hideable, defaultHidden);
  const setHidden = useCallback(
    (next: string[]) => {
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Chặn lưu → bỏ qua.
      }
      columnListeners.forEach((l) => l());
    },
    [key],
  );
  return [hidden, setHidden] as const;
}

export function DataTable<T>({
  id,
  ariaLabel,
  columns,
  rows,
  rowKey,
  onOpen,
  rowHref,
  activeKey = null,
  keyboard = false,
  columnPicker = false,
  selection,
  minWidth = "min-w-[720px]",
  toolbar,
  swipeLeft,
  swipeRight,
  openLabel: openLabelProp,
  rowData,
  mobileMetaLabels = false,
}: Props<T>) {
  const t = useTranslations("components.os.dataTable");
  const openLabel = openLabelProp ?? t("mo");
  const router = useRouter();
  const baseId = useId();
  const [sort, setSort] = useState<{ key: string; dir: SortDir } | null>(null);
  const bodyRef = useRef<HTMLTableSectionElement>(null);

  const hideableKeys = useMemo(() => columns.filter((c, i) => (c.hideable ?? i > 0)).map((c) => c.key), [columns]);
  const defaultHidden = useMemo(() => columns.filter((c) => c.defaultHidden).map((c) => c.key), [columns]);
  const [hidden, setHidden] = useHiddenColumns(id, hideableKeys, defaultHidden);
  const shown = useMemo(() => columns.filter((c) => !hidden.includes(c.key)), [columns, hidden]);

  const sorted = useMemo(() => {
    const col = sort && columns.find((c) => c.key === sort.key);
    return col?.sortValue && sort ? sortRows(rows, col.sortValue, sort.dir) : [...rows];
  }, [rows, columns, sort]);

  const open = useCallback(
    (row: T) => {
      if (onOpen) onOpen(row);
      else {
        const href = rowHref?.(row);
        if (href) router.push(href);
      }
    },
    [onOpen, rowHref, router],
  );

  // ↑ ↓ Enter (máy tính); dòng đang mở trong panel → con trỏ đứng ở đó.
  const activeIndex = useMemo(() => (activeKey === null ? -1 : sorted.findIndex((r) => rowKey(r) === activeKey)), [sorted, rowKey, activeKey]);
  const [cursor, setCursor] = useRowCursor({
    enabled: keyboard,
    count: sorted.length,
    bodyRef,
    activeIndex,
    onEnter: (i) => {
      const row = sorted[i];
      if (row) open(row);
    },
  });

  const selectableKeys = useMemo(
    () => (selection ? sorted.map(rowKey).filter((k) => selection.canSelect?.(k) ?? true) : []),
    [sorted, rowKey, selection],
  );
  const selectedCount = selection ? selectableKeys.filter((k) => selection.selected.has(k)).length : 0;
  const toggleAll = () => selection?.onChange(selectedCount === selectableKeys.length ? new Set() : new Set(selectableKeys));
  const toggleOne = (k: string) => {
    if (!selection) return;
    const next = new Set(selection.selected);
    if (next.has(k)) next.delete(k);
    else next.add(k);
    selection.onChange(next);
  };

  // Thẻ điện thoại dùng đủ cột (chọn cột chỉ áp cho bảng máy tính).
  const titleCol = columns.find((c) => c.mobile === "title") ?? columns[0];
  const statusCols = columns.filter((c) => c.mobile === "status");
  const metaCols = columns.filter((c) => c !== titleCol && !statusCols.includes(c) && c.mobile !== "hide");

  return (
    <div className="min-w-0">
      {(toolbar || columnPicker) && (
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">{toolbar}</div>
          {columnPicker && hideableKeys.length > 0 && (
            <ColumnPicker columns={columns} hideable={hideableKeys} hidden={hidden} onChange={setHidden} />
          )}
        </div>
      )}

      {/* Máy tính / tablet */}
      <div className="hidden max-h-[calc(100dvh-220px)] min-h-[160px] overflow-auto rounded-xl border border-slate-200/70 bg-white shadow-[0_1px_3px_0_rgba(15,23,42,0.04)] scrollbar-thin md:block">
        <table aria-label={ariaLabel} aria-rowcount={sorted.length} className={cn("w-full border-separate border-spacing-0 text-[13px]", minWidth)}>
          <thead>
            <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-slate-600">
              {selection && (
                <th scope="col" className="sticky left-0 top-0 z-30 w-10 border-b border-slate-200 bg-slate-50 px-3 py-2">
                  <SelectBox
                    label={t("chonTatCaDong")}
                    checked={selectableKeys.length > 0 && selectedCount === selectableKeys.length}
                    indeterminate={selectedCount > 0 && selectedCount < selectableKeys.length}
                    disabled={selectableKeys.length === 0}
                    onChange={toggleAll}
                  />
                </th>
              )}
              {shown.map((c, i) => {
                const dir = sort?.key === c.key ? sort.dir : null;
                const first = i === 0;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : undefined}
                    className={cn(
                      "sticky top-0 border-b border-slate-200 bg-slate-50 px-3 py-2 whitespace-nowrap",
                      first ? cn("z-20", selection ? "left-10" : "left-0", "shadow-[1px_0_0_0_#e2e8f0]") : "z-10",
                      c.width,
                      c.className,
                    )}
                  >
                    {c.sortValue ? (
                      <button
                        type="button"
                        onClick={() => setSort((s) => nextSort(s, c.key))}
                        className="-mx-1 inline-flex items-center gap-1 rounded px-1 py-0.5 uppercase tracking-wider hover:bg-slate-200/60 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--os-accent)]"
                        title={dir === "asc" ? t("dangXepTang") : dir === "desc" ? t("dangXepGiam") : t("bamDeSapXep")}
                      >
                        {c.header}
                        {dir === "asc" ? <ArrowUp size={12} aria-hidden /> : dir === "desc" ? <ArrowDown size={12} aria-hidden /> : <ArrowUpDown size={12} className="opacity-40" aria-hidden />}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody ref={bodyRef}>
            {sorted.map((row, index) => {
              const k = rowKey(row);
              const active = k === activeKey;
              const focused = index === cursor;
              const checked = !!selection?.selected.has(k);
              const bg = active ? "bg-[#E8F0EA]" : focused ? "bg-slate-100" : checked ? "bg-blue-50/60" : "bg-white group-hover:bg-slate-50";
              return (
                <tr
                  key={k}
                  data-row-index={index}
                  aria-selected={active || focused || undefined}
                  {...rowData?.(row)}
                  onClick={(e) => {
                    setCursor(index);
                    if (!(e.target as Element).closest("button, a, input, label, [role=button]")) open(row);
                  }}
                  className={cn("group align-top", (onOpen || rowHref) && "cursor-pointer")}
                >
                  {selection && (
                    <td className={cn("sticky left-0 z-[5] w-10 border-b border-slate-100 px-3 py-2.5", bg)}>
                      <SelectBox
                        label={t("chonDong")}
                        checked={checked}
                        disabled={selection.canSelect ? !selection.canSelect(k) : false}
                        onChange={() => toggleOne(k)}
                      />
                    </td>
                  )}
                  {shown.map((c, i) => (
                    <td
                      key={c.key}
                      className={cn(
                        "border-b border-slate-100 px-3 py-2.5 text-slate-700 transition-colors",
                        i === 0 && cn("sticky z-[5] shadow-[1px_0_0_0_#f1f5f9]", selection ? "left-10" : "left-0", active && "shadow-[inset_3px_0_0_0_var(--os-accent),1px_0_0_0_#f1f5f9]"),
                        bg,
                        c.className,
                      )}
                    >
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Điện thoại: thẻ */}
      <ul className="space-y-2 md:hidden" aria-label={ariaLabel}>
        {sorted.map((row, i) => {
          const k = rowKey(row);
          const href = !onOpen ? rowHref?.(row) ?? null : null;
          const body = (titleId: string) => (
            <>
              <div className="flex items-start justify-between gap-2">
                <div id={titleId} className="min-w-0 break-words text-[15px] font-bold leading-snug text-[var(--os-ink)]">{(titleCol.mobileCell ?? titleCol.cell)(row)}</div>
                {statusCols.length > 0 && (
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {statusCols.map((c) => (
                      <div key={c.key}>{(c.mobileCell ?? c.cell)(row)}</div>
                    ))}
                  </div>
                )}
              </div>
              {metaCols.length > 0 && (
                <div className={cn("mt-1 text-[14px] text-slate-600", mobileMetaLabels ? "space-y-0.5" : "flex flex-wrap items-center gap-x-3 gap-y-0.5")}>
                  {metaCols.map((c) => {
                    const content = (c.mobileCell ?? c.cell)(row);
                    if (content === null || content === undefined || content === false || content === "") return null;
                    return mobileMetaLabels ? (
                      <span key={c.key} className="flex min-w-0 gap-1">
                        <span className="shrink-0 text-slate-500">{c.header}:</span>
                        <span className="min-w-0 break-words">{content}</span>
                      </span>
                    ) : (
                      <span key={c.key} className="min-w-0 max-w-full truncate">
                        {content}
                      </span>
                    );
                  })}
                </div>
              )}
            </>
          );
          const cardCls = cn(
            "block w-full rounded-xl border bg-white p-3.5 text-left shadow-[0_1px_2px_rgba(16,40,24,0.06)]",
            k === activeKey ? "border-[var(--os-accent)]" : "border-[var(--os-line)]",
          );
          const clickable = !!onOpen || href !== null;
          // Thẻ bấm được: lớp link / nút phủ cả thẻ nằm DƯỚI nội dung (không bọc nội dung) → cột có Link / button bên trong không
          // thành <a> lồng <a> (lỗi hydrate). Nội dung bỏ nhận chạm, trừ link / nút con.
          const titleId = `${baseId}-t${i}`;
          const labelId = `${baseId}-o${i}`;
          const overlayCls =
            "absolute inset-0 rounded-xl transition-colors active:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--os-accent)]";
          const card = !clickable ? (
            <div className={cardCls}>{body(titleId)}</div>
          ) : (
            <div className={cn(cardCls, "relative")}>
              {href ? (
                <Link href={href} aria-labelledby={`${labelId} ${titleId}`} className={overlayCls}>
                  <span id={labelId} className="sr-only">
                    {openLabel}
                  </span>
                </Link>
              ) : (
                <button type="button" onClick={() => open(row)} aria-labelledby={`${labelId} ${titleId}`} className={overlayCls}>
                  <span id={labelId} className="sr-only">
                    {openLabel}
                  </span>
                </button>
              )}
              <div className="pointer-events-none relative [&_a]:pointer-events-auto [&_button]:pointer-events-auto">{body(titleId)}</div>
            </div>
          );
          return (
            <li key={k} {...rowData?.(row)}>
              {swipeLeft || swipeRight ? (
                <SwipeCard row={row} left={swipeLeft} right={swipeRight}>
                  {card}
                </SwipeCard>
              ) : (
                card
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function SelectBox({ label, checked, indeterminate = false, disabled = false, onChange }: { label: string; checked: boolean; indeterminate?: boolean; disabled?: boolean; onChange: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <input
      ref={ref}
      type="checkbox"
      aria-label={label}
      checked={checked}
      disabled={disabled}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      className="h-4 w-4 cursor-pointer rounded border-slate-300 accent-[var(--os-dark)] disabled:cursor-not-allowed disabled:opacity-40"
    />
  );
}

/** Nút "Cột": chọn cột hiển thị (nhớ trên máy). */
function ColumnPicker<T>({ columns, hideable, hidden, onChange }: { columns: readonly DataColumn<T>[]; hideable: readonly string[]; hidden: readonly string[]; onChange: (next: string[]) => void }) {
  const t = useTranslations("components.os.dataTable");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const changed = hidden.length > 0;
  return (
    <div ref={ref} className="relative hidden md:block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        className={cn("os-btn os-btn-secondary os-btn-sm", changed && "border-blue-300 bg-blue-50 text-blue-800")}
      >
        <Columns3 size={14} aria-hidden />
        {t("cot")}
        {changed && (
          <span className="text-[12px] opacity-80">
            ({columns.length - hidden.length}/{columns.length})
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-[calc(100%+6px)] z-40 w-56 rounded-lg border border-slate-200 bg-white py-1 shadow-[var(--os-shadow-pop)]">
          <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t("cotHienThi")}</p>
          {columns.map((c) => {
            const can = hideable.includes(c.key);
            const on = !hidden.includes(c.key);
            return (
              <label key={c.key} className={cn("flex min-h-9 items-center gap-2 px-3 text-[13px]", can ? "cursor-pointer hover:bg-slate-50" : "text-slate-400")}>
                <input
                  type="checkbox"
                  checked={on}
                  disabled={!can}
                  onChange={() => onChange(on ? [...hidden, c.key] : hidden.filter((k) => k !== c.key))}
                  className="h-4 w-4 accent-[var(--os-dark)]"
                />
                <span className="min-w-0 flex-1 truncate">{c.header}</span>
                {!can && <Check size={12} aria-hidden />}
              </label>
            );
          })}
          {changed && (
            <button type="button" onClick={() => onChange([])} className="mt-1 w-full border-t border-slate-100 px-3 py-2 text-left text-[13px] font-medium text-blue-700 hover:bg-slate-50">
              {t("hienLaiTatCaCot")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Thẻ vuốt được (điện thoại): vuốt ngang quá 80px rồi thả → chạy thao tác của hướng đó. Vuốt dọc vẫn cuộn trang bình thường
 * (touch-action: pan-y). Chữ thao tác hiện ở nền phía sau khi vuốt. Có nút tương đương bằng cách bấm thẻ (không bắt buộc vuốt).
 */
function SwipeCard<T>({ row, left, right, children }: { row: T; left?: SwipeAction<T>; right?: SwipeAction<T>; children: ReactNode }) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; locked: "x" | "y" | null } | null>(null);
  const moved = useRef(false);
  const LIMIT = 80;

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse") return;
    start.current = { x: e.clientX, y: e.clientY, locked: null };
    moved.current = false;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = start.current;
    if (!s) return;
    const ddx = e.clientX - s.x;
    const ddy = e.clientY - s.y;
    if (!s.locked) {
      if (Math.abs(ddx) < 8 && Math.abs(ddy) < 8) return;
      s.locked = Math.abs(ddx) > Math.abs(ddy) ? "x" : "y";
    }
    if (s.locked !== "x") return;
    moved.current = true;
    const allowed = ddx < 0 ? (left ? ddx : 0) : right ? ddx : 0;
    setDx(Math.max(-120, Math.min(120, allowed)));
  };
  const onPointerEnd = () => {
    const s = start.current;
    start.current = null;
    if (!s || s.locked !== "x") return;
    if (dx <= -LIMIT && left) left.onAction(row);
    else if (dx >= LIMIT && right) right.onAction(row);
    setDx(0);
  };

  const action = dx < 0 ? left : dx > 0 ? right : undefined;
  return (
    <div className="relative overflow-hidden rounded-xl">
      {action && (
        <div
          aria-hidden
          className={cn(
            "absolute inset-0 flex items-center px-4 text-[14px] font-semibold text-white",
            dx < 0 ? "justify-end" : "justify-start",
            action.tone === "accent" ? "bg-[var(--os-accent)]" : "bg-[var(--os-dark)]",
          )}
        >
          {action.label}
        </div>
      )}
      <div
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={(e) => {
          // Vừa vuốt → không tính là bấm thẻ.
          if (moved.current) {
            e.preventDefault();
            e.stopPropagation();
            moved.current = false;
          }
        }}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, touchAction: "pan-y" }}
        className={cn("relative", dx === 0 && "transition-transform duration-200")}
      >
        {children}
      </div>
    </div>
  );
}
