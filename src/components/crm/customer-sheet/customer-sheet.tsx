"use client";

// Sheet khách hàng (EXC-2027): sửa ngay trên ô như Google Sheet — chọn vùng, phím, chép / dán (cả từ Excel / Google Sheet),
// kéo góc điền xuống, Ctrl+Z hoàn tác 1 bước. Chỉ vẽ các dòng đang thấy (hàng nghìn khách vẫn cuộn mượt). Dòng, cột,
// bộ lọc do CustomerListTable đưa vào; luật ô ở src/lib/crm/customer-sheet-model.ts; lưu qua updateCustomerCells.
// EXC-2219: ô Vị trí không gõ / dán / kéo điền — bấm ô (hoặc nhấp đúp / F2 / gõ phím) mở hộp chọn vị trí của trang khách,
// lưu qua updateCustomerProfile (cùng quyền + lịch sử với thẻ "Vị trí (Maps)").
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";
import { Loader2, Lock, MapPin } from "lucide-react";
import { toast } from "sonner";
import { updateCustomerCells, type SheetCellResult } from "@/actions/crm-customer-sheet";
import { updateCustomerProfile } from "@/actions/crm-customer-profile";
import { LocationDialog } from "@/components/crm/location-dialog";
import type { CustomerListItem } from "@/components/sales/customer/customer-list-table";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { actionErrorMessage, isActionError } from "@/lib/action-error";
import type { CustomerCan } from "@/lib/crm/customer-permissions";
import { customerListTabOf, type LatLng } from "@/lib/crm/customer-profile";
import { LOCATION_EMPTY, customerPoint, locationCellText } from "@/lib/crm/customer-map-model";
import {
  cellLockReason,
  cellOptions,
  chunkCells,
  contactTypeMoveNotice,
  displayValue,
  editText,
  isPickerOnlyColumn,
  isRequiredColumn,
  parseCellText,
  productLineIds,
  productLineValue,
  sameValue,
  saveSummary,
  SHEET_RETRY,
  splitTags,
  stageSaveFailed,
  storedValue,
  type SheetColumn,
  type SheetLookups,
} from "@/lib/crm/customer-sheet-model";
import { parseTsvText, toTsvText } from "@/lib/sheet/sheet-clipboard";
import {
  clampSelection,
  fillCells,
  fillTargetRange,
  inRange,
  isMultiCell,
  moveSelection,
  placeMatrix,
  rangeMatrix,
  selectionRange,
  selectRange,
  singleSelection,
  stepActive,
  type CellPos,
  type CellRange,
  type MoveDir,
  type Selection,
} from "@/lib/sheet/sheet-selection";
import { MultiCellEditor, SelectCellEditor, TextCellEditor, type EditorExit } from "./sheet-editors";

export interface CustomerSheetProps {
  spaceId: string;
  /** Dòng đang hiện (đã lọc / tìm / sắp xếp) — đúng thứ tự trên màn. */
  rows: readonly CustomerListItem[];
  columns: readonly SheetColumn[];
  fieldValues: Readonly<Record<string, Record<string, string>>>;
  lookups: SheetLookups;
  /** Người cho ô PIC / trường Người dùng (có avatar). */
  people: readonly { id: string; name: string; avatarUrl?: string | null }[];
  /** Tag đang dùng trong space — gợi ý trong ô Tag. */
  tagChoices: readonly string[];
  canOn: (c: CustomerListItem) => CustomerCan;
  /** Chữ của cột chỉ xem (doanh thu, công nợ…). */
  readonlyText: (c: CustomerListItem, key: string) => string;
  /** Chữ khi không có dòng nào (mặc định "Không có khách hàng nào khớp."). */
  emptyText?: string;
  onOpen: (id: string) => void;
  /** Đã lưu xong ít nhất 1 ô → tải lại dữ liệu trang (panel khách thấy giá trị mới). */
  onSaved: () => void;
  /**
   * EXC-2194: khách vừa đổi Loại liên hệ sang tab kia (Khách hàng ↔ B2B) — gọi TRƯỚC onSaved để trang giữ dòng ở chỗ cũ
   * tới khi tải lại / chuyển tab (không nhảy dòng khi đang dán / kéo điền).
   */
  onTabMoved?: (customerIds: string[]) => void;
}

type CellState = { value: string | null; raw: string; status: "saving" | "saved" | "error"; error?: string };
type Editing = { r: number; c: number; kind: "text" | "select" | "multi"; initial: string; mode: "enter" | "edit" };
type Drag = { kind: "select" } | { kind: "fill"; source: CellRange; target: CellRange | null } | null;
/** 1 ô cần ghi: `text` (gõ / dán — đọc theo kiểu cột) hoặc `value` (đã là giá trị lưu: chọn trong danh sách, điền cùng cột, hoàn tác). */
type CellInput = { r: number; c: number; text: string; value?: undefined } | { r: number; c: number; value: string | null; text?: undefined };
interface Write { customer: CustomerListItem; col: SheetColumn; value: string | null; raw: string }
interface UndoStep { cells: { customer: CustomerListItem; col: SheetColumn; old: string | null }[]; errorKeys: string[] }

const ROW_H = 36;
const HEAD_H = 36;
const OVERSCAN = 10;
const ARROWS: Record<string, MoveDir> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
const EXIT_MOVE: Partial<Record<EditorExit, MoveDir>> = { up: "up", down: "down", left: "left", right: "right" };
const keyOf = (customerId: string, colKey: string) => `${customerId}|${colKey}`;
const TOAST_LOCK = "customer-sheet-lock";
/** Xoá trắng quá số ô này một lần (vd Ctrl+A rồi Delete) → hỏi lại, vì hoàn tác chỉ 1 bước. */
const CLEAR_CONFIRM_MIN = 50;
/** Chờ xem có phải nhấp đúp không trước khi mở panel khách từ ô Tên. */
const OPEN_DELAY_MS = 250;

function posFromEvent(target: EventTarget | null): CellPos | null {
  if (!(target instanceof Element)) return null;
  const cell = target.closest<HTMLElement>("td[data-r]");
  return cell ? { r: Number(cell.dataset.r), c: Number(cell.dataset.c) } : null;
}

const NO_MATCH_TEXT = "Không có khách hàng nào khớp.";

export function CustomerSheet(props: CustomerSheetProps) {
  const { spaceId, rows, columns, fieldValues, lookups, people, tagChoices, canOn, readonlyText, onOpen, onSaved, onTabMoved, emptyText = NO_MATCH_TEXT } = props;
  const gridRef = useRef<HTMLTableElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [rawSelection, setSelection] = useState<Selection | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [drag, setDrag] = useState<Drag>(null);
  const [cells, setCells] = useState<Record<string, CellState>>({});
  const [view, setView] = useState({ top: 0, height: 600 });
  const undoRef = useRef<UndoStep | null>(null);
  const [pendingClear, setPendingClear] = useState<{ items: CellInput[]; cells: number; customers: number } | null>(null);
  // Hộp chọn vị trí đang mở cho khách nào + vị trí vừa lưu (hiện ngay, tới khi trang tải lại có giá trị mới).
  const [locating, setLocating] = useState<CustomerListItem | null>(null);
  const [savedPoints, setSavedPoints] = useState<Record<string, LatLng | null>>({});
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (openTimer.current) clearTimeout(openTimer.current);
    },
    [],
  );
  const size = useMemo(() => ({ rows: rows.length, cols: columns.length }), [rows.length, columns.length]);
  // Lọc / ẩn cột làm ít dòng / cột đi → vùng chọn co lại cho nằm trong lưới.
  const selection = rawSelection && size.rows > 0 && size.cols > 0 ? clampSelection(rawSelection, size) : null;
  const colLeft = useMemo(() => {
    const out: number[] = [];
    let x = 0;
    for (const col of columns) {
      out.push(x);
      x += col.width;
    }
    return out;
  }, [columns]);
  const tableWidth = columns.reduce((sum, col) => sum + col.width, 0);

  // ---------- Giá trị ô ----------
  const effective = useCallback(
    (customer: CustomerListItem, col: SheetColumn): string | null => {
      const st = cells[keyOf(customer.id, col.key)];
      if (st && st.status !== "error") return st.value;
      return storedValue(customer, col.key, fieldValues);
    },
    [cells, fieldValues],
  );
  const pointOf = useCallback(
    (customer: CustomerListItem): LatLng | null =>
      customer.id in savedPoints ? savedPoints[customer.id] : customerPoint(customer),
    [savedPoints],
  );
  const textAt = useCallback(
    (r: number, c: number): string => {
      const row = rows[r];
      const col = columns[c];
      if (!row || !col) return "";
      if (col.kind === "location") {
        const p = pointOf(row);
        return locationCellText({ address: row.address, latitude: p?.lat ?? null, longitude: p?.lng ?? null });
      }
      const st = cells[keyOf(row.id, col.key)];
      if (st?.status === "error") return st.raw;
      if (col.kind === "readonly") return readonlyText(row, col.key);
      return displayValue(col, effective(row, col), lookups, row);
    },
    [rows, columns, cells, readonlyText, effective, lookups, pointOf],
  );

  // Trang đã tải lại có đúng vị trí vừa lưu → bỏ bản tạm.
  useEffect(() => {
    setSavedPoints((prev) => {
      const byId = new Map(rows.map((r) => [r.id, r]));
      let changed = false;
      const next: Record<string, LatLng | null> = {};
      for (const [id, p] of Object.entries(prev)) {
        const cur = byId.get(id);
        const stored = cur ? customerPoint(cur) : null;
        if (!cur || (stored?.lat ?? null) === (p?.lat ?? null) && (stored?.lng ?? null) === (p?.lng ?? null)) {
          changed = true;
          continue;
        }
        next[id] = p;
      }
      return changed ? next : prev;
    });
  }, [rows]);

  // Ô đã lưu mà dữ liệu trang đã có giá trị đó (sau khi tải lại) → bỏ bản tạm.
  useEffect(() => {
    setCells((prev) => {
      const byId = new Map(rows.map((r) => [r.id, r]));
      let changed = false;
      const next: Record<string, CellState> = {};
      for (const [key, st] of Object.entries(prev)) {
        const [id, colKey] = [key.slice(0, key.indexOf("|")), key.slice(key.indexOf("|") + 1)];
        const customer = byId.get(id);
        if (st.status === "saved" && customer && sameValue(storedValue(customer, colKey, fieldValues), st.value)) {
          changed = true;
          continue;
        }
        next[key] = st;
      }
      return changed ? next : prev;
    });
  }, [rows, fieldValues]);

  // ---------- Cuộn: chỉ vẽ dòng đang thấy ----------
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setView({ top: el.scrollTop, height: el.clientHeight }));
    };
    setView({ top: el.scrollTop, height: el.clientHeight });
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, []);
  const start = Math.max(0, Math.floor(view.top / ROW_H) - OVERSCAN);
  const end = Math.min(rows.length, Math.ceil((view.top + view.height) / ROW_H) + OVERSCAN);

  const scrollToCell = useCallback(
    (pos: CellPos) => {
      const el = scrollRef.current;
      if (!el) return;
      const top = HEAD_H + pos.r * ROW_H;
      if (top < el.scrollTop + HEAD_H) el.scrollTop = top - HEAD_H;
      else if (top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H - el.clientHeight;
      if (pos.c > 0) {
        const frozen = columns[0]?.width ?? 0;
        const left = colLeft[pos.c] ?? 0;
        const right = left + (columns[pos.c]?.width ?? 0);
        if (left < el.scrollLeft + frozen) el.scrollLeft = left - frozen;
        else if (right > el.scrollLeft + el.clientWidth) el.scrollLeft = right - el.clientWidth;
      }
    },
    [columns, colLeft],
  );

  const select = useCallback(
    (sel: Selection, scroll = false) => {
      setSelection(sel);
      if (scroll) scrollToCell(sel.active);
    },
    [scrollToCell],
  );

  // ---------- Lưu ----------
  const commit = useCallback(
    async (writes: Write[], opts: { summary: boolean; undoable: boolean; localErrorKeys?: string[]; doneLabel?: string }) => {
      const localErrors = opts.localErrorKeys ?? [];
      // Ghi bước hoàn tác ngay (Ctrl+Z trong lúc đang lưu vẫn trả đúng lần này); ô lỗi bổ sung khi có kết quả.
      const step: UndoStep = { cells: writes.map((w) => ({ customer: w.customer, col: w.col, old: effective(w.customer, w.col) })), errorKeys: [...localErrors] };
      if (opts.undoable) undoRef.current = step;
      if (writes.length > 0) {
        setCells((prev) => {
          const next = { ...prev };
          for (const w of writes) next[keyOf(w.customer.id, w.col.key)] = { value: w.value, raw: w.raw, status: "saving" };
          return next;
        });
      }
      let saved = 0;
      const failedKeys: string[] = [];
      let firstError = "";
      const oldOf = new Map(writes.map((w, i) => [w, step.cells[i].old]));
      const moved: { customerId: string; old: string | null; next: string | null }[] = [];
      for (const chunk of chunkCells(writes)) {
        let results: SheetCellResult[];
        try {
          ({ results } = await updateCustomerCells(spaceId, chunk.map((w) => ({ customerId: w.customer.id, column: w.col.key, value: w.value }))));
        } catch (err) {
          // Mất mạng / server từ chối cả lô → các ô của lô báo lỗi, giữ giá trị đã nhập (spec mục 9).
          const message = isActionError(err) ? actionErrorMessage(err, SHEET_RETRY) : SHEET_RETRY;
          // Ô Stage báo đúng câu của spec EXC-2191 mục 7 ("Chưa đổi được stage của <tên khách>, thử lại").
          results = chunk.map((w) => ({
            customerId: w.customer.id,
            column: w.col.key,
            ok: false,
            error: w.col.key === "stage" && message === SHEET_RETRY ? stageSaveFailed(w.customer.name) : message,
          }));
        }
        const byKey = new Map(results.map((r) => [keyOf(r.customerId, r.column), r]));
        for (const w of chunk) {
          const r = byKey.get(keyOf(w.customer.id, w.col.key));
          if (r?.ok) {
            saved++;
            const old = oldOf.get(w) ?? null;
            if (w.col.key === "contactType" && contactTypeMoveNotice(old, w.value)) moved.push({ customerId: w.customer.id, old, next: w.value });
          } else {
            failedKeys.push(keyOf(w.customer.id, w.col.key));
            firstError ||= r?.error ?? SHEET_RETRY;
          }
        }
        setCells((prev) => {
          const next = { ...prev };
          for (const w of chunk) {
            const key = keyOf(w.customer.id, w.col.key);
            const cur = next[key];
            // Người dùng đã sửa lại ô này trong lúc đang lưu → giữ lần sửa mới.
            if (!cur || cur.status !== "saving" || cur.raw !== w.raw || cur.value !== w.value) continue;
            const r = byKey.get(key);
            next[key] = r?.ok ? { value: w.value, raw: w.raw, status: "saved" } : { value: w.value, raw: w.raw, status: "error", error: r?.error ?? SHEET_RETRY };
          }
          return next;
        });
      }
      step.errorKeys.push(...failedKeys);
      const failed = failedKeys.length + localErrors.length;
      if (opts.doneLabel) {
        if (failed === 0) toast.success(`${opts.doneLabel} ${saved} ô`);
        else toast.warning(`${opts.doneLabel} ${saved} ô, ${failed} ô lỗi — xem ô tô đỏ`);
      } else if (opts.summary && saved + failed > 0) {
        if (failed === 0) toast.success(saveSummary(saved, failed));
        else toast.warning(saveSummary(saved, failed));
      } else if (!opts.summary && failedKeys.length > 0) {
        toast.error(firstError);
      }
      if (moved.length > 0) {
        onTabMoved?.(moved.map((m) => m.customerId));
        // Spec EXC-2194 AC3: "Đã chuyển sang tab B2B" / "Đã chuyển sang tab Khách hàng" — gộp theo tab đích khi đổi nhiều dòng.
        for (const tab of ["b2b", "customer"] as const) {
          const group = moved.filter((m) => customerListTabOf(m.next) === tab);
          const notice = group.length ? contactTypeMoveNotice(group[0].old, group[0].next, group.length) : null;
          if (notice) toast.success(notice);
        }
      }
      if (saved > 0) onSaved();
    },
    [effective, spaceId, onSaved, onTabMoved],
  );

  /** Kiểm quyền + đọc từng ô rồi lưu. `multi` = dán / kéo điền / xoá vùng (có câu tổng kết). */
  const apply = useCallback(
    (items: CellInput[], multi: boolean, extra?: { outside?: boolean }) => {
      const writes: Write[] = [];
      const localErrors: { key: string; raw: string; error: string; value: string | null }[] = [];
      const clearKeys: string[] = [];
      const warnings: string[] = [];
      let denied = 0;
      let lockMessage = "";
      for (const item of items) {
        const row = rows[item.r];
        const col = columns[item.c];
        if (!row || !col) continue;
        // Ô Vị trí chỉ đổi qua hộp chọn (EXC-2219) → dán / kéo điền / xoá vùng bỏ qua, như cột chỉ xem.
        if (isPickerOnlyColumn(col)) continue;
        const lock = cellLockReason(col, canOn(row));
        if (lock) {
          // Cột chỉ xem: bỏ qua, không tính lỗi (spec mục 9). Khách không được sửa: báo không có quyền.
          if (col.kind !== "readonly") {
            denied++;
            lockMessage ||= lock;
          }
          continue;
        }
        const key = keyOf(row.id, col.key);
        const current = effective(row, col);
        let value: string | null;
        let raw: string;
        if (item.value !== undefined) {
          value = item.value;
          raw = displayValue(col, value, lookups, row);
        } else {
          const parsed = parseCellText(col, item.text, lookups, current);
          raw = item.text;
          if (!parsed.ok) {
            localErrors.push({ key, raw: item.text, error: parsed.error, value: current });
            continue;
          }
          value = parsed.value;
          // Dán "A, B" mà B không có → lưu A, báo B (EXC-2191 AC5).
          if (parsed.warning) warnings.push(`${row.name}: ${parsed.warning}`);
        }
        if (sameValue(value, current)) {
          if (cells[key]?.status === "error") clearKeys.push(key);
          continue;
        }
        writes.push({ customer: row, col, value, raw });
      }
      if (localErrors.length > 0 || clearKeys.length > 0) {
        setCells((prev) => {
          const next = { ...prev };
          for (const k of clearKeys) delete next[k];
          for (const e of localErrors) next[e.key] = { value: e.value, raw: e.raw, status: "error", error: e.error };
          return next;
        });
      }
      if (!multi && localErrors.length > 0) toast.error(localErrors[0].error);
      if (warnings.length > 0) {
        toast.warning(warnings[0], {
          description: warnings.length > 1 ? `và ${warnings.length - 1} ô khác có tên bị bỏ qua` : undefined,
          duration: 8000,
        });
      }
      if (denied > 0) {
        if (multi) toast.info(`Bỏ qua ${denied} ô của khách bạn chưa có quyền sửa — nhờ Quản lý space`, { id: TOAST_LOCK });
        else toast.info(lockMessage, { id: TOAST_LOCK });
      }
      if (extra?.outside) toast.info("Bỏ qua phần vượt ra ngoài bảng");
      if (writes.length === 0 && localErrors.length === 0) {
        // Hoàn tác vẫn trả được ô đỏ trước đó nếu lần này không đổi gì.
        return;
      }
      void commit(writes, { summary: multi, undoable: true, localErrorKeys: localErrors.map((e) => e.key) });
    },
    [rows, columns, canOn, effective, lookups, cells, commit],
  );

  const undo = useCallback(() => {
    const step = undoRef.current;
    if (!step) {
      toast.info("Chưa có lần sửa nào để hoàn tác", { duration: 1500 });
      return;
    }
    undoRef.current = null;
    const errorKeys = new Set(step.errorKeys);
    if (errorKeys.size > 0) {
      setCells((prev) => {
        const next = { ...prev };
        for (const k of errorKeys) delete next[k];
        return next;
      });
    }
    const writes = step.cells
      .filter((c) => !errorKeys.has(keyOf(c.customer.id, c.col.key)))
      .map((c) => ({ customer: c.customer, col: c.col, value: c.old, raw: displayValue(c.col, c.old, lookups, c.customer) }));
    if (writes.length > 0) void commit(writes, { summary: true, undoable: false, doneLabel: "Đã hoàn tác" });
    else toast.success("Đã hoàn tác");
  }, [commit, lookups]);

  // ---------- Sửa ô ----------
  const lockAt = useCallback(
    (pos: CellPos): string | null => {
      const row = rows[pos.r];
      const col = columns[pos.c];
      return row && col ? cellLockReason(col, canOn(row)) : "—";
    },
    [rows, columns, canOn],
  );

  const startEdit = useCallback(
    (pos: CellPos, mode: "enter" | "edit", typed?: string) => {
      const row = rows[pos.r];
      const col = columns[pos.c];
      if (!row || !col) return false;
      const lock = cellLockReason(col, canOn(row));
      if (lock) {
        toast.info(lock, { id: TOAST_LOCK });
        return false;
      }
      scrollToCell(pos);
      if (isPickerOnlyColumn(col)) {
        // Không gõ chữ vào ô Vị trí (spec mục 7) — mở hộp chọn vị trí thay cho ô sửa.
        setLocating(row);
        return false;
      }
      const st = cells[keyOf(row.id, col.key)];
      const kind: Editing["kind"] = typed !== undefined || col.kind === "text" || col.kind === "readonly" || col.kind === "location" ? "text" : col.kind;
      const initial =
        typed !== undefined ? typed : st?.status === "error" ? st.raw : col.kind === "text" ? editText(col, effective(row, col)) : displayValue(col, effective(row, col), lookups, row);
      setEditing({ r: pos.r, c: pos.c, kind, initial, mode });
      return true;
    },
    [rows, columns, canOn, scrollToCell, cells, effective, lookups],
  );

  const finishEdit = useCallback(
    (exit: EditorExit) => {
      setEditing(null);
      if (exit !== "blur") gridRef.current?.focus({ preventScroll: true });
      const sel = selection;
      if (!sel) return;
      if (exit === "enter" || exit === "shift-enter") select(stepActive(sel, "enter", exit === "shift-enter", size), true);
      else if (exit === "tab" || exit === "shift-tab") select(stepActive(sel, "tab", exit === "shift-tab", size), true);
      else if (EXIT_MOVE[exit]) select(moveSelection(sel, EXIT_MOVE[exit]!, size, false), true);
    },
    [selection, select, size],
  );

  // Danh sách chọn trả focus về nút của nó ngay sau khi đóng (nút bị gỡ theo) → focus lại lưới ở khung hình sau để phím
  // mũi tên vẫn chạy.
  const refocusGrid = useCallback(() => {
    gridRef.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => gridRef.current?.focus({ preventScroll: true }));
  }, []);
  const cancelEdit = useCallback(() => {
    setEditing(null);
    refocusGrid();
  }, [refocusGrid]);

  // ---------- Vùng: xoá, dán, điền ----------
  const clearRange = useCallback(
    (range: CellRange) => {
      const items: CellInput[] = [];
      for (let r = range.r0; r <= range.r1; r++) {
        // Tên, Stage không được trống → bỏ qua khi xoá vùng.
        for (let c = range.c0; c <= range.c1; c++) {
          if (columns[c] && !isRequiredColumn(columns[c].key)) items.push({ r, c, value: null });
        }
      }
      // Chỉ đếm ô thật sự sẽ bị xoá (đang có giá trị, được sửa) để câu hỏi đúng với điều sắp xảy ra.
      const affected = items.filter((it) => {
        const row = rows[it.r];
        const col = columns[it.c];
        if (!row || !col || cellLockReason(col, canOn(row))) return false;
        const v = effective(row, col);
        return v !== null && v !== "";
      });
      if (affected.length > CLEAR_CONFIRM_MIN) {
        setPendingClear({ items, cells: affected.length, customers: new Set(affected.map((it) => it.r)).size });
        return;
      }
      apply(items, items.length > 1);
    },
    [rows, columns, canOn, effective, apply],
  );
  const confirmClear = useCallback(() => {
    const pending = pendingClear;
    setPendingClear(null);
    refocusGrid();
    if (pending) apply(pending.items, true);
  }, [pendingClear, apply, refocusGrid]);
  const cancelClear = useCallback(() => {
    setPendingClear(null);
    refocusGrid();
  }, [refocusGrid]);

  const paste = useCallback(
    (text: string) => {
      const sel = selection;
      if (!sel || size.rows === 0) return;
      const matrix = parseTsvText(text);
      if (matrix.length === 0) return;
      const range = selectionRange(sel);
      const startRange = isMultiCell(range) ? range : { r0: sel.active.r, r1: sel.active.r, c0: sel.active.c, c1: sel.active.c };
      const placed = placeMatrix(matrix, startRange, size);
      const mCols = Math.max(...matrix.map((row) => row.length));
      const outside = startRange.r0 + matrix.length > size.rows || startRange.c0 + mCols > size.cols;
      apply(placed.map((p) => ({ r: p.r, c: p.c, text: p.value })), placed.length > 1, { outside });
      if (placed.length > 0) {
        const r1 = Math.max(...placed.map((p) => p.r));
        const c1 = Math.max(...placed.map((p) => p.c));
        select(selectRange({ r0: startRange.r0, r1, c0: startRange.c0, c1 }));
      }
    },
    [selection, size, apply, select],
  );

  const applyFill = useCallback(
    (source: CellRange, target: CellRange) => {
      const items: CellInput[] = fillCells(source, target).map((cell) => {
        const row = rows[cell.fromR];
        const col = columns[cell.fromC];
        const st = row && col ? cells[keyOf(row.id, col.key)] : undefined;
        // Cùng cột → chép đúng giá trị (2 người trùng tên vẫn đúng người); khác cột / ô nguồn đang lỗi → chép chữ.
        if (cell.c === cell.fromC && row && col && col.kind !== "readonly" && st?.status !== "error") return { r: cell.r, c: cell.c, value: effective(row, col) };
        return { r: cell.r, c: cell.c, text: textAt(cell.fromR, cell.fromC) };
      });
      apply(items, true);
      select(selectRange(target));
    },
    [rows, columns, cells, effective, textAt, apply, select],
  );

  // Bản mới nhất cho listener gắn document (chép / dán / thả chuột).
  const latest = useRef({ selection, textAt, paste, clearRange, drag, applyFill });
  useEffect(() => {
    latest.current = { selection, textAt, paste, clearRange, drag, applyFill };
  });

  useEffect(() => {
    function onCopy(e: ClipboardEvent) {
      if (document.activeElement !== gridRef.current) return;
      const { selection: sel, textAt: get } = latest.current;
      if (!sel || !e.clipboardData) return;
      const range = selectionRange(sel);
      e.preventDefault();
      e.clipboardData.setData("text/plain", toTsvText(rangeMatrix(range, get)));
      const n = (range.r1 - range.r0 + 1) * (range.c1 - range.c0 + 1);
      if (e.type === "cut") latest.current.clearRange(range);
      else toast.success(`Đã chép ${n} ô`, { id: "customer-sheet-copy", duration: 1500 });
    }
    function onPaste(e: ClipboardEvent) {
      if (document.activeElement !== gridRef.current) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      e.preventDefault();
      latest.current.paste(text);
    }
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("paste", onPaste);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("paste", onPaste);
    };
  }, []);

  // Thả chuột ở đâu cũng kết thúc kéo.
  useEffect(() => {
    if (!drag) return;
    function onUp() {
      const d = latest.current.drag;
      setDrag(null);
      if (d?.kind === "fill" && d.target) latest.current.applyFill(d.source, d.target);
    }
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onUp);
    return () => {
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onUp);
    };
  }, [drag]);

  // ---------- Chuột ----------
  function onPointerDown(e: PointerEvent<HTMLTableElement>) {
    if (e.button !== 0 || size.rows === 0) return;
    const target = e.target as Element;
    if (target.closest("[data-fill-handle]") && selection) {
      e.preventDefault();
      setDrag({ kind: "fill", source: selectionRange(selection), target: null });
      return;
    }
    if (target.closest("button, a, input, textarea, [data-editor]")) return;
    const pos = posFromEvent(target);
    if (!pos) return;
    e.preventDefault();
    gridRef.current?.focus({ preventScroll: true });
    if (e.shiftKey && selection) select({ anchor: selection.anchor, focus: pos, active: selection.anchor });
    else select(singleSelection(pos));
    setDrag({ kind: "select" });
  }

  function onPointerOver(e: PointerEvent<HTMLTableElement>) {
    if (!drag || !selection) return;
    const pos = posFromEvent(e.target);
    if (!pos) return;
    if (drag.kind === "select") {
      if (selection.focus.r !== pos.r || selection.focus.c !== pos.c) select({ ...selection, focus: pos, active: selection.anchor });
    } else {
      setDrag({ ...drag, target: fillTargetRange(drag.source, pos) });
    }
  }

  // Nhấp tên khách mở panel (spec mục 7) nhưng đợi một chút: nhấp đúp là sửa tên, không mở panel.
  function openLater(e: ReactMouseEvent, pos: CellPos, customerId: string) {
    select(singleSelection(pos));
    if (openTimer.current) clearTimeout(openTimer.current);
    openTimer.current = null;
    if (e.detail > 1) return;
    openTimer.current = setTimeout(() => {
      openTimer.current = null;
      onOpen(customerId);
    }, OPEN_DELAY_MS);
  }

  /** Bấm ô Vị trí: chọn ô rồi mở hộp chọn (ô bị khoá thì báo lý do như ô khác). */
  function openLocation(pos: CellPos) {
    select(singleSelection(pos));
    startEdit(pos, "edit");
  }

  /** Lỗi → báo, ném lại để hộp chọn vẫn mở và ô giữ vị trí cũ (spec mục 7). */
  async function saveLocation(customer: CustomerListItem, value: LatLng | null) {
    try {
      await updateCustomerProfile(customer.id, { location: value });
    } catch (err) {
      toast.error(actionErrorMessage(err, "Chưa lưu được vị trí — thử lại"));
      throw err;
    }
    setSavedPoints((prev) => ({ ...prev, [customer.id]: value }));
    toast.success(value ? `Đã lưu vị trí của ${customer.name}` : `Đã xoá vị trí của ${customer.name}`);
    onSaved();
  }

  const closeLocation = useCallback(() => {
    setLocating(null);
    refocusGrid();
  }, [refocusGrid]);

  function onDoubleClick(e: ReactMouseEvent<HTMLTableElement>) {
    if (openTimer.current) {
      clearTimeout(openTimer.current);
      openTimer.current = null;
    }
    // Nhấp đúp trong ô đang sửa (chọn chữ) → để ô sửa tự xử lý.
    if ((e.target as Element).closest("[data-editor]")) return;
    const pos = posFromEvent(e.target);
    if (!pos) return;
    select(singleSelection(pos));
    startEdit(pos, "edit");
  }

  // ---------- Bàn phím ----------
  function onKeyDown(e: KeyboardEvent<HTMLTableElement>) {
    if (e.target !== e.currentTarget) return;
    if (editing || size.rows === 0) return;
    const sel = selection ?? singleSelection({ r: 0, c: 0 });
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key;
    const col = columns[sel.active.c];
    if (ARROWS[key] && e.altKey && key === "ArrowDown") {
      e.preventDefault();
      startEdit(sel.active, "edit");
    } else if (ARROWS[key]) {
      e.preventDefault();
      select(moveSelection(sel, ARROWS[key], size, e.shiftKey, mod), true);
    } else if (key === "Enter") {
      e.preventDefault();
      select(stepActive(sel, "enter", e.shiftKey, size), true);
    } else if (key === "Tab") {
      const next = stepActive(sel, "tab", e.shiftKey, size);
      // Ở mép lưới → để Tab rời lưới (không bẫy bàn phím).
      if (next.active.r === sel.active.r && next.active.c === sel.active.c) return;
      e.preventDefault();
      select(next, true);
    } else if (key === "F2") {
      e.preventDefault();
      startEdit(sel.active, "edit");
    } else if (key === "Delete" || key === "Backspace") {
      e.preventDefault();
      clearRange(selectionRange(sel));
    } else if (key === "Escape") {
      // Ô đỏ → trả giá trị cũ (spec mục 5); vùng nhiều ô → về 1 ô.
      const range = selectionRange(sel);
      const errorKeys: string[] = [];
      for (let r = range.r0; r <= range.r1; r++) {
        for (let c = range.c0; c <= range.c1; c++) {
          const k = rows[r] && columns[c] ? keyOf(rows[r].id, columns[c].key) : "";
          if (cells[k]?.status === "error") errorKeys.push(k);
        }
      }
      if (errorKeys.length > 0) {
        setCells((prev) => {
          const next = { ...prev };
          for (const k of errorKeys) delete next[k];
          return next;
        });
      } else if (isMultiCell(range)) select(singleSelection(sel.active));
    } else if (mod && (key === "z" || key === "Z") && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if (mod && (key === "a" || key === "A")) {
      e.preventDefault();
      select({ anchor: { r: 0, c: 0 }, focus: { r: size.rows - 1, c: size.cols - 1 }, active: { r: 0, c: 0 } });
    } else if (mod && (key === "d" || key === "D")) {
      // Ctrl+D: điền xuống từ dòng đầu vùng (như Excel / Google Sheet).
      e.preventDefault();
      const range = selectionRange(sel);
      if (range.r1 > range.r0) applyFill({ ...range, r1: range.r0 }, range);
    } else if (!mod && !e.altKey && (key.length === 1 || key === "Process" || e.keyCode === 229)) {
      if (lockAt(sel.active)) {
        e.preventDefault();
        toast.info(lockAt(sel.active)!, { id: TOAST_LOCK });
        return;
      }
      if (col?.key === "name") {
        // Ô Tên chỉ sửa khi nhấp đúp / F2 (spec mục 7) — tránh gõ nhầm đè tên khách.
        e.preventDefault();
        toast.info("Nhấp đúp hoặc bấm F2 để sửa tên khách", { id: TOAST_LOCK, duration: 2000 });
        return;
      }
      if (key.length === 1) {
        e.preventDefault();
        startEdit(sel.active, "enter", key);
      } else {
        // Bộ gõ tiếng Việt đang ghép chữ: mở ô sửa ngay trong lượt phím này để chữ rơi vào ô (không chặn phím).
        flushSync(() => {
          startEdit(sel.active, "enter", "");
        });
      }
    }
  }

  // ---------- Vẽ ----------
  const range = selection ? selectionRange(selection) : null;
  const preview = drag?.kind === "fill" ? drag.target : null;
  const visible = rows.slice(start, end);

  function editorFor(r: number, c: number, row: CustomerListItem, col: SheetColumn, td: RefObject<HTMLTableCellElement | null>) {
    if (!editing || editing.r !== r || editing.c !== c) return null;
    const label = `${col.label} — ${row.name}`;
    if (editing.kind === "text") {
      return (
        <TextCellEditor initial={editing.initial} mode={editing.mode} long={col.long} label={label}
          onCommit={(raw, exit) => {
            // F2 / nhấp đúp rồi thoát không đổi gì → không lưu; gõ đè → luôn đọc lại (trùng giá trị cũ thì tự bỏ qua).
            if (editing.mode === "enter" || raw !== editing.initial || cells[keyOf(row.id, col.key)]?.status === "error") apply([{ r, c, text: raw }], false);
            finishEdit(exit);
          }}
          onCancel={cancelEdit} />
      );
    }
    const current = effective(row, col);
    if (editing.kind === "select") {
      const isPerson = col.key === "owner" || col.field?.type === "USER";
      const avatarOf = new Map(people.map((p) => [p.id, p]));
      const options = cellOptions(col, lookups, current).map((o) => {
        if (!isPerson) return o;
        if (!o.value) return { ...o, leading: <EmptyOptionAvatar /> };
        const p = avatarOf.get(o.value);
        return p ? personOption(p, o.label) : o;
      });
      return (
        <SelectCellEditor value={current ?? ""} label={label} options={options}
          onPick={(value) => {
            apply([{ r, c, value: value || null }], false);
            cancelEdit();
          }}
          onCancel={cancelEdit} />
      );
    }
    if (col.key === "productLines") {
      // Product line (EXC-2191): tick theo id sản phẩm, hiện tên; lưu đúng bộ id (không đọc lại chữ — tên có dấu phẩy vẫn đúng).
      const options = cellOptions(col, lookups, current);
      const ids = productLineIds(current);
      const names = new Map(options.map((o) => [o.value, o.label]));
      for (const p of row.productLines ?? []) if (!names.has(p.productId) && p.product?.name) names.set(p.productId, p.product.name);
      return (
        <MultiCellEditor anchorRef={td} label={label} options={options.map((o) => o.value)} selected={ids} allowNew={false}
          labelOf={(id) => names.get(id) ?? id}
          onCommit={(values) => {
            apply([{ r, c, value: productLineValue(values) }], false);
            cancelEdit();
          }}
          onCancel={cancelEdit} />
      );
    }
    const isTags = col.key === "tags";
    const selected = isTags ? splitTags(current) : (current ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const options = isTags ? tagChoices : cellOptions(col, lookups, current).map((o) => o.value);
    return (
      <MultiCellEditor anchorRef={td} label={label} options={options} selected={selected} allowNew={isTags}
        onCommit={(values) => {
          apply([{ r, c, text: values.join(", ") }], false);
          cancelEdit();
        }}
        onCancel={cancelEdit} />
    );
  }

  return (
    <div className="space-y-1.5">
      <div ref={scrollRef} className="relative h-[calc(100dvh-300px)] min-h-[360px] overflow-auto overscroll-contain rounded-xl border border-slate-200/80 bg-white">
        <table
          ref={gridRef}
          role="grid"
          tabIndex={0}
          aria-label="Sheet khách hàng"
          aria-rowcount={rows.length + 1}
          aria-colcount={columns.length}
          aria-multiselectable
          onKeyDown={onKeyDown}
          onPointerDown={onPointerDown}
          onPointerOver={onPointerOver}
          onDoubleClick={onDoubleClick}
          style={{ width: tableWidth }}
          className="table-fixed select-none border-separate border-spacing-0 text-[13px] outline-none"
        >
          <colgroup>
            {columns.map((col) => <col key={col.key} style={{ width: col.width }} />)}
          </colgroup>
          <thead>
            <tr role="row" aria-rowindex={1}>
              {columns.map((col, c) => {
                const colSelected = range ? c >= range.c0 && c <= range.c1 : false;
                return (
                  <th key={col.key} role="columnheader" aria-colindex={c + 1} scope="col"
                    title={col.kind === "readonly" ? `${col.label} — chỉ xem` : col.label}
                    style={{ height: HEAD_H }}
                    className={`sticky top-0 truncate border-b border-r border-slate-200 px-2 text-left text-[11px] font-semibold uppercase tracking-wide ${
                      c === 0 ? "left-0 z-[4]" : "z-[3]"
                    } ${colSelected ? "bg-blue-50 text-blue-800" : "bg-slate-50 text-slate-500"} ${col.numeric ? "text-right" : ""}`}>
                    {/* Cột chỉ xem phân biệt bằng biểu tượng khoá, không làm chữ nhạt đi (đủ tương phản). */}
                    {col.kind === "readonly" && <Lock size={10} aria-hidden className="mr-1 inline-block -translate-y-px" />}
                    {col.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {start > 0 && <tr aria-hidden style={{ height: start * ROW_H }}><td colSpan={columns.length} /></tr>}
            {visible.map((row, i) => {
              const r = start + i;
              const can = canOn(row);
              return (
                <tr key={row.id} role="row" aria-rowindex={r + 2} style={{ height: ROW_H }}>
                  {columns.map((col, c) => (
                    <SheetCell key={col.key} r={r} c={c} col={col} text={textAt(r, c)}
                      state={cells[keyOf(row.id, col.key)]}
                      locked={cellLockReason(col, can) !== null}
                      inSel={range !== null && inRange(range, r, c)}
                      active={selection?.active.r === r && selection.active.c === c}
                      handle={!!range && !drag && !editing && r === range.r1 && c === range.c1}
                      inPreview={preview !== null && inRange(preview, r, c)}
                      editing={editing?.r === r && editing.c === c}
                      renderEditor={(td) => editorFor(r, c, row, col, td)}
                      onOpen={(e) => openLater(e, { r, c }, row.id)}
                      onLocate={() => openLocation({ r, c })} />
                  ))}
                </tr>
              );
            })}
            {end < rows.length && <tr aria-hidden style={{ height: (rows.length - end) * ROW_H }}><td colSpan={columns.length} /></tr>}
          </tbody>
        </table>
        {rows.length === 0 && <p className="px-4 py-10 text-center text-[13px] text-slate-500">{emptyText}</p>}
      </div>
      <p className="text-[11px] text-slate-500">
        Nhấp đúp hoặc F2 để sửa · Enter / Tab lưu, Esc huỷ · Ctrl+C / Ctrl+V chép, dán (cả từ Excel, Google Sheet) · kéo chấm xanh ở góc ô để điền xuống · Ctrl+Z hoàn tác lần vừa sửa
      </p>
      {locating && (
        <LocationDialog
          title={locating.name}
          initial={pointOf(locating)}
          defaultAddress={locating.address}
          onClose={closeLocation}
          onSave={(value) => saveLocation(locating, value)}
        />
      )}
      <ConfirmDialog
        open={pendingClear !== null}
        variant="danger"
        title={`Xoá trắng ${pendingClear?.cells ?? 0} ô?`}
        description={`Thông tin của ${pendingClear?.customers ?? 0} khách sẽ bị xoá. Ctrl+Z chỉ hoàn tác được lần sửa gần nhất.`}
        confirmLabel="Xoá trắng"
        cancelLabel="Huỷ"
        onConfirm={confirmClear}
        onCancel={cancelClear}
      />
    </div>
  );
}

function SheetCell({ r, c, col, text, state, locked, inSel, active, handle, inPreview, editing, renderEditor, onOpen, onLocate }: {
  r: number;
  c: number;
  col: SheetColumn;
  text: string;
  state: CellState | undefined;
  locked: boolean;
  inSel: boolean;
  active: boolean;
  handle: boolean;
  inPreview: boolean;
  editing: boolean;
  renderEditor: (td: RefObject<HTMLTableCellElement | null>) => ReactNode;
  onOpen: (e: ReactMouseEvent) => void;
  /** Ô Vị trí: bấm mở hộp chọn vị trí. */
  onLocate: () => void;
}) {
  const td = useRef<HTMLTableCellElement>(null);
  const error = state?.status === "error" ? state.error : undefined;
  const bg = inPreview ? "bg-sky-50" : inSel ? "bg-blue-50" : error ? "bg-red-50" : locked ? "bg-slate-50" : "bg-white";
  const ring = active ? "shadow-[inset_0_0_0_2px_#2563eb]" : error ? "shadow-[inset_0_0_0_1px_#ef4444]" : inPreview ? "shadow-[inset_0_0_0_1px_#93c5fd]" : "";
  return (
    <td
      ref={td}
      role="gridcell"
      aria-colindex={c + 1}
      aria-selected={inSel}
      aria-readonly={locked || undefined}
      aria-invalid={error ? true : undefined}
      data-r={r}
      data-c={c}
      title={error ?? (text.length > 24 ? text : undefined)}
      className={`relative border-b border-r border-slate-100 px-2 ${editing ? "" : "overflow-hidden"} ${bg} ${ring} ${
        c === 0 ? "sticky left-0 z-[2] border-r-slate-200" : ""
      } ${col.numeric ? "text-right tabular-nums" : ""} ${error ? "text-red-700" : "text-slate-700"}`}
    >
      {c === 0 ? (
        <button type="button" onClick={onOpen} className="block max-w-full truncate text-left font-semibold text-slate-800 hover:text-blue-700 hover:underline">
          {text || "—"}
        </button>
      ) : col.kind === "location" ? (
        locked ? (
          <span className={`block truncate ${text ? "" : "text-slate-500"}`}>{text || LOCATION_EMPTY}</span>
        ) : (
          <button type="button" onClick={onLocate} title={text ? `${text} — bấm để sửa trên bản đồ` : "Bấm để đặt vị trí trên bản đồ"}
            className={`flex w-full min-w-0 items-center gap-1 text-left hover:text-blue-700 ${text ? "" : "text-slate-500"}`}>
            <MapPin size={12} aria-hidden className="shrink-0 text-slate-500" />
            <span className="truncate">{text || LOCATION_EMPTY}</span>
          </button>
        )
      ) : (
        <span className={`block truncate ${state?.status === "saving" ? "pr-4" : ""}`}>{text.replace(/\n/g, " ")}</span>
      )}
      {state?.status === "saving" && (
        <Loader2 size={12} className="absolute right-1.5 top-1/2 -translate-y-1/2 animate-spin text-slate-500" aria-label="Đang lưu" />
      )}
      {handle && <span data-fill-handle="" aria-hidden className="absolute bottom-0 right-0 z-[3] h-[7px] w-[7px] cursor-crosshair border border-white bg-blue-600" />}
      {editing && renderEditor(td)}
    </td>
  );
}
