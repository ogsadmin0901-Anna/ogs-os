"use client";

// Ô đang sửa của Sheet khách hàng (EXC-2027): ô chữ (gõ / F2), ô chọn (CustomSelect mở sẵn), ô chọn nhiều (Tag, trường
// chọn nhiều). Chỉ trả chữ / giá trị — đọc, kiểm quyền và lưu ở customer-sheet.tsx.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Check, Plus } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { isSubmitEnter } from "@/lib/submit-enter";
import { useTranslations } from "next-intl";

/** Cách kết thúc sửa ô: Enter / Tab (± Shift) đi tiếp, mũi tên khi đang gõ đè, bấm ra ngoài. */
export type EditorExit = "enter" | "shift-enter" | "tab" | "shift-tab" | "up" | "down" | "left" | "right" | "blur";

const ARROW_EXIT: Record<string, EditorExit> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
const isComposing = (e: KeyboardEvent) => e.nativeEvent.isComposing || e.keyCode === 229;

/**
 * Ô chữ: textarea phủ ô. "enter" = bắt đầu bằng gõ đè (mũi tên kết thúc sửa) · "edit" = F2 / nhấp đúp (mũi tên di chuyển
 * con trỏ). Alt+Enter xuống dòng (như Excel / Google Sheets).
 */
export function TextCellEditor({ initial, mode, long, label, onCommit, onCancel }: {
  initial: string;
  mode: "enter" | "edit";
  long?: boolean;
  label: string;
  onCommit: (raw: string, exit: EditorExit) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  // Đã lưu / huỷ bằng phím → bỏ qua blur theo sau (tránh lưu 2 lần).
  const doneRef = useRef(false);

  // useLayoutEffect: focus ngay trong lượt gõ phím đầu tiên → chữ / bộ gõ tiếng Việt rơi thẳng vào ô.
  useLayoutEffect(() => {
    const input = ref.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    const end = input.value.length;
    input.setSelectionRange(end, end);
  }, []);

  useLayoutEffect(() => {
    const input = ref.current;
    if (!input) return;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 180)}px`;
  }, [value]);

  function finish(exit: EditorExit) {
    if (doneRef.current) return;
    doneRef.current = true;
    onCommit(value, exit);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    e.stopPropagation();
    if (isComposing(e)) return;
    if (e.key === "Enter" && e.altKey) {
      e.preventDefault();
      const input = e.currentTarget;
      const { selectionStart: s, selectionEnd: t } = input;
      const next = `${value.slice(0, s)}\n${value.slice(t)}`;
      setValue(next);
      requestAnimationFrame(() => input.setSelectionRange(s + 1, s + 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (isSubmitEnter(e)) finish(e.shiftKey ? "shift-enter" : "enter");
    } else if (e.key === "Tab") {
      e.preventDefault();
      finish(e.shiftKey ? "shift-tab" : "tab");
    } else if (e.key === "Escape") {
      e.preventDefault();
      doneRef.current = true;
      onCancel();
    } else if (mode === "enter" && ARROW_EXIT[e.key] && !value.includes("\n")) {
      e.preventDefault();
      finish(ARROW_EXIT[e.key]);
    }
  }

  return (
    <textarea
      ref={ref}
      data-editor=""
      value={value}
      rows={1}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={onKeyDown}
      onBlur={() => finish("blur")}
      onPaste={(e) => e.stopPropagation()}
      onCopy={(e) => e.stopPropagation()}
      onCut={(e) => e.stopPropagation()}
      autoComplete="off"
      spellCheck={false}
      aria-label={label}
      style={long ? { minWidth: 280 } : undefined}
      className="absolute left-0 top-0 z-[5] block min-h-full w-full select-text resize-none overflow-hidden rounded-none border-0 bg-white px-2 py-[9px] text-[13px] leading-[18px] text-slate-900 shadow-[inset_0_0_0_2px_#2563eb,0_4px_12px_rgba(15,23,42,0.12)] outline-none"
    />
  );
}

/** Ô chọn 1 giá trị: mở danh sách ngay (có ô tìm). Chọn → lưu; Esc / bấm ra ngoài → huỷ. */
export function SelectCellEditor({ value, label, options, onPick, onCancel }: {
  value: string;
  label: string;
  options: { value: string; label: string; leading?: ReactNode }[];
  onPick: (value: string) => void;
  onCancel: () => void;
}) {
  const tr = useTranslations("components.crm.customerSheet.sheetEditors");
  const current = options.find((o) => o.value === value);
  return (
    <CustomSelect
      value={value}
      onChange={onPick}
      onDismiss={onCancel}
      options={options}
      defaultOpen
      alwaysSearchable
      menuMinWidth={240}
      emptyText={tr("khongCoLuaChonNay")}
      aria-label={label}
      triggerContent={<span className="block truncate">{current?.label ?? ""}</span>}
      triggerClassName="absolute inset-0 z-[5] flex items-center bg-white px-2 text-left text-[13px] text-slate-900 shadow-[inset_0_0_0_2px_#2563eb] outline-none"
    />
  );
}

const MENU_W = 260;

/**
 * Ô chọn nhiều (Tag, trường chọn nhiều, Product line): bảng nổi dưới ô, tick các giá trị; Tag được thêm giá trị mới.
 * "Xong" / bấm ra ngoài → lưu; Esc / "Huỷ" → bỏ. `labelOf` = chữ hiện của giá trị (Product line: id → tên).
 */
export function MultiCellEditor({ anchorRef, label, options, selected, allowNew, labelOf = (v) => v, onCommit, onCancel }: {
  anchorRef: RefObject<HTMLElement | null>;
  label: string;
  options: readonly string[];
  selected: readonly string[];
  allowNew: boolean;
  labelOf?: (value: string) => string;
  onCommit: (values: string[]) => void;
  onCancel: () => void;
}) {
  const tr = useTranslations("components.crm.customerSheet.sheetEditors");
  const [picked, setPicked] = useState<string[]>(() => [...selected]);
  const [search, setSearch] = useState("");
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const latest = useRef({ picked, onCommit });
  useEffect(() => {
    latest.current = { picked, onCommit };
  });

  useLayoutEffect(() => {
    const r = anchorRef.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - MENU_W - 8));
    const top = r.bottom + 300 > window.innerHeight ? Math.max(8, r.top - 300) : r.bottom + 2;
    setPos({ top, left });
    inputRef.current?.focus({ preventScroll: true });
  }, [anchorRef]);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (boxRef.current?.contains(e.target as Node)) return;
      latest.current.onCommit(latest.current.picked);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const all = useMemo(() => {
    const extra = picked.filter((p) => !options.some((o) => o.toLowerCase() === p.toLowerCase()));
    return [...options, ...extra];
  }, [options, picked]);
  const needle = search.trim().toLowerCase();
  const shown = needle ? all.filter((o) => labelOf(o).toLowerCase().includes(needle)) : all;
  const exact = all.some((o) => labelOf(o).toLowerCase() === needle);
  const has = (v: string) => picked.some((p) => p.toLowerCase() === v.toLowerCase());
  const toggle = (v: string) => setPicked((prev) => (prev.some((p) => p.toLowerCase() === v.toLowerCase()) ? prev.filter((p) => p.toLowerCase() !== v.toLowerCase()) : [...prev, v]));

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    e.stopPropagation();
    if (e.key === "Escape") {
      e.preventDefault();
      onCancel();
    } else if (isSubmitEnter(e)) {
      e.preventDefault();
      const text = search.trim();
      if (!text) onCommit(picked);
      else if (allowNew && !exact) {
        setPicked((prev) => [...prev, text]);
        setSearch("");
      } else if (shown[0]) {
        toggle(shown[0]);
        setSearch("");
      }
    }
  }

  return createPortal(
    <div ref={boxRef} data-editor="" role="dialog" aria-label={label}
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, width: MENU_W }}
      className="fixed z-[9999] flex max-h-[300px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_12px_40px_-8px_rgba(0,0,0,0.15)]">
      <div className="shrink-0 border-b border-slate-100 p-2">
        <input ref={inputRef} value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={onKeyDown}
          placeholder={allowNew ? tr("timHoacThemTag") : tr("tim")} aria-label={tr("timTrongDanhSach")}
          className="w-full rounded-md border-0 bg-slate-50 px-3 py-1.5 text-[13px] text-slate-700 outline-none placeholder:text-slate-500" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {allowNew && needle && !exact && (
          <button type="button" onClick={() => { setPicked((prev) => [...prev, search.trim()]); setSearch(""); }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-blue-700 hover:bg-slate-50">
            <Plus size={13} aria-hidden /> {tr("them", { search: search.trim() })}
          </button>
        )}
        {shown.length === 0 && !(allowNew && needle) && <p className="px-3 py-3 text-center text-[12px] text-slate-500">{tr("khongCoLuaChonNay")}</p>}
        {shown.map((o) => {
          const on = has(o);
          return (
            <button key={o} type="button" role="menuitemcheckbox" aria-checked={on} onClick={() => toggle(o)}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-50">
              <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white"}`}>
                {on && <Check size={11} strokeWidth={3} />}
              </span>
              <span className="truncate" title={labelOf(o)}>{labelOf(o)}</span>
            </button>
          );
        })}
      </div>
      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-slate-100 px-3 py-2">
        <button type="button" onClick={onCancel} className="h-7 rounded-md px-2.5 text-[12px] font-medium text-slate-600 hover:bg-slate-100">{tr("huy")}</button>
        <button type="button" onClick={() => onCommit(picked)} className="h-7 rounded-md bg-blue-600 px-3 text-[12px] font-semibold text-white hover:bg-blue-700">{tr("xong")}</button>
      </div>
    </div>,
    document.body,
  );
}
