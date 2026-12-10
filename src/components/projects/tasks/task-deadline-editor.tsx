"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import { FOCUS, INPUT } from "@/components/projects/project-ui";
import type { Ymd } from "@/lib/calendar-time";
import { formatYmd } from "@/lib/projects/format";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import type { AppLocale } from "@/i18n/locale";
import { useAppLocale } from "@/components/i18n/use-format";

// Hạn chót của 1 việc ngay trên dòng việc: bấm ngày (hoặc "Chưa có hạn") → ô chọn ngày nhỏ (portal ra body, bám theo nút, không
// tràn màn hình): chọn ngày → Lưu, hoặc Xoá hạn. Đổi ngay trên dòng (lạc quan), lưu lỗi → trả lại hạn cũ. Esc / Huỷ / bấm ra
// ngoài → đóng. Không có quyền sửa → chỉ hiện hạn.

const MIN_DATE = "2000-01-01";
const MAX_DATE = "2100-12-31";

const SMALL_BUTTON = cn(
  "inline-flex h-8 items-center justify-center rounded-md px-2.5 text-[12px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
  FOCUS,
);

interface TaskDeadlineEditorProps {
  taskTitle: string;
  deadline: Ymd | null;
  canEdit: boolean;
  /** Vẽ hạn (dòng tự tô màu quá hạn) — nhận hạn đang hiện (đã đổi lạc quan). */
  children: (deadline: Ymd | null) => ReactNode;
  /** Lưu; trả true khi lưu được. */
  onSave: (deadline: Ymd | null) => Promise<boolean>;
  className?: string;
}

function useDismiss(panelRef: RefObject<HTMLElement | null>, anchorRef: RefObject<HTMLElement | null>, close: (restoreFocus: boolean) => void) {
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target || panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      close(true);
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [panelRef, anchorRef, close]);
}

function DeadlinePopover({
  anchorRef,
  taskTitle,
  value,
  onPick,
  onClose,
}: {
  anchorRef: RefObject<HTMLButtonElement | null>;
  taskTitle: string;
  value: Ymd | null;
  onPick: (deadline: Ymd | null) => void;
  onClose: (restoreFocus: boolean) => void;
}) {
  const t = useTranslations("components.projects.tasks.taskDeadlineEditor");
  const panelRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(value ?? "");
  const { style } = useDropdownPosition(true, anchorRef, panelRef, { flipX: true });
  useDismiss(panelRef, anchorRef, onClose);
  useEffect(() => inputRef.current?.focus({ preventScroll: true }), []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (draft) onPick(draft);
  };
  return createPortal(
    <form
      ref={panelRef}
      role="dialog"
      aria-label={t("doiHan", { taskTitle })}
      data-deadline-editor
      style={style}
      onSubmit={submit}
      className="w-[248px] rounded-xl border border-slate-200 bg-white p-3 shadow-[0_16px_40px_-12px_rgba(15,23,42,0.35)]"
    >
      <label className="block text-[12px] font-medium text-slate-600">
        {t("hanChot")}
        <input
          ref={inputRef}
          type="date"
          min={MIN_DATE}
          max={MAX_DATE}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className={cn(INPUT, "mt-1 tabular-nums")}
        />
      </label>
      <div className="mt-3 flex items-center gap-1.5">
        {value && (
          <button type="button" onClick={() => onPick(null)} className={cn(SMALL_BUTTON, "-ml-1 text-rose-700 hover:bg-rose-50")}>
            {t("xoaHan")}
          </button>
        )}
        <button type="button" onClick={() => onClose(true)} className={cn(SMALL_BUTTON, "ml-auto text-slate-700 hover:bg-slate-100")}>
          {t("huy")}
        </button>
        <button
          type="submit"
          disabled={!draft || draft === value}
          className={cn(SMALL_BUTTON, "bg-blue-600 px-3 font-semibold text-white hover:bg-blue-700 active:bg-blue-800")}
        >
          {t("luu")}
        </button>
      </div>
    </form>,
    document.body,
  );
}

const describe = (t: Translate, deadline: Ymd | null, locale: AppLocale) =>
  deadline ? t("han", { value: formatYmd(deadline, true, locale) }) : t("chuaCoHan");

export function TaskDeadlineEditor({ taskTitle, deadline, canEdit, children, onSave, className }: TaskDeadlineEditorProps) {
  const t = useTranslations("components.projects.tasks.taskDeadlineEditor");
  const locale = useAppLocale();
  const [current, setCurrent] = useState<Ymd | null>(deadline);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  if (!canEdit) return <span className={cn("flex", className)}>{children(current)}</span>;

  const close = (restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus({ preventScroll: true });
  };
  const pick = async (next: Ymd | null) => {
    close(true);
    if (next === current) return;
    setCurrent(next);
    setBusy(true);
    const ok = await onSave(next);
    setBusy(false);
    if (!ok) setCurrent(deadline);
  };

  return (
    <span className={cn("flex", className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-busy={busy || undefined}
        aria-label={t("doiHanDang", { taskTitle, value: describe(t, current, locale) })}
        onClick={() => !busy && setOpen((o) => !o)}
        className={cn(
          "-mx-1 inline-flex h-7 max-w-full cursor-pointer items-center rounded-md px-1 transition-colors hover:bg-slate-100 aria-expanded:bg-slate-100",
          busy && "opacity-60",
          FOCUS,
        )}
      >
        {children(current)}
      </button>
      {open && <DeadlinePopover anchorRef={triggerRef} taskTitle={taskTitle} value={current} onPick={(d) => void pick(d)} onClose={close} />}
    </span>
  );
}
