"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { DECLINE_NOTE_MIN, DECLINE_REASON_CHIPS, INTAKE_NOTE_MAX } from "@/lib/intake";
import { useTranslations } from "next-intl";

interface WorkItemIntakeDeclineDialogProps {
  /** "APP-12" hoặc "3 mục"; null = đóng. */
  target: string | null;
  busy: boolean;
  onConfirm: (note: string) => void;
  onCancel: () => void;
}

/** Ghép chip vào lý do đang gõ: ô trống → chip; đã có (chưa chứa chip) → nối "; chip". */
function withChip(note: string, chip: string): string {
  const current = note.trim();
  if (!current) return chip;
  return current.includes(chip) ? current : `${current}; ${chip}`.slice(0, INTAKE_NOTE_MAX);
}

/** Hộp "Không làm …?": lý do BẮT BUỘC (3–500 ký tự), chip gợi ý bấm để điền. Portal ra body (docs: modal). */
export function WorkItemIntakeDeclineDialog({ target, busy, onConfirm, onCancel }: WorkItemIntakeDeclineDialogProps) {
  const t = useTranslations("components.spaces.intake.workItemIntakeDeclineDialog");
  const open = target !== null;
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open, initialFocusRef: textareaRef });
  const titleId = useId();
  const noteId = useId();
  const hintId = useId();

  const [lastTarget, setLastTarget] = useState(target);
  if (lastTarget !== target) {
    setLastTarget(target);
    if (target !== null) { setNote(""); setTouched(false); }
  }

  useEffect(() => {
    if (!open) return;
    // Capture trên window → chạy trước Esc của side-panel / menu bên dưới.
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (!busy) onCancel();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, busy, onCancel]);

  if (!open || typeof document === "undefined") return null;

  const trimmed = note.trim();
  const error = trimmed.length < DECLINE_NOTE_MIN
    ? t("canNhapLyDoToi", { DECLINE_NOTE_MIN })
    : trimmed.length > INTAKE_NOTE_MAX ? t("lyDoToiDaKy", { INTAKE_NOTE_MAX }) : null;
  const showError = touched && error !== null;

  function submit(e: { preventDefault: () => void }) {
    e.preventDefault();
    setTouched(true);
    if (error || busy) return;
    onConfirm(trimmed);
  }

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 px-4" onMouseDown={busy ? undefined : onCancel}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-xl border border-slate-200 bg-white shadow-2xl">
        <form onSubmit={submit}>
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <h2 id={titleId} className="text-[15px] font-semibold text-slate-900">{t("khongLam", { target })}</h2>
            <button type="button" onClick={onCancel} disabled={busy} aria-label={t("dong")}
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
              <X size={16} strokeWidth={2} />
            </button>
          </div>

          <div className="space-y-3 px-5 py-4">
            <p className="text-[13px] text-slate-600">
              {t("mucSeChuyenSang")} <strong className="font-semibold">{t("khongLam2")}</strong> {t("vaGiuLaiKemLy")}
            </p>
            <div className="space-y-1.5">
              <label htmlFor={noteId} className="text-[12px] font-medium text-slate-600">{t("lyDoBatBuoc")}</label>
              <textarea ref={textareaRef} id={noteId} value={note} rows={3} maxLength={INTAKE_NOTE_MAX}
                onChange={(e) => setNote(e.target.value)} onBlur={() => setTouched(true)}
                aria-invalid={showError} aria-describedby={hintId}
                onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e); }}
                placeholder={t("viSaoKhongLamVi")}
                className={`w-full resize-y rounded-lg border px-3 py-2 text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${showError ? "border-red-300 focus:ring-red-200" : "border-slate-200 focus:border-blue-400 focus:ring-blue-100"}`} />
              <div id={hintId} className="flex items-center justify-between text-[12px]">
                <span className={showError ? "text-red-600" : "text-slate-500"}>{showError ? error : t("ctrlEnterDeXacNhan")}</span>
                <span className="tabular-nums text-slate-500">{trimmed.length}/{INTAKE_NOTE_MAX}</span>
              </div>
            </div>
            <div role="group" aria-label={t("lyDoGoiY")} className="flex flex-wrap gap-1.5">
              {DECLINE_REASON_CHIPS.map((chip) => {
                const picked = note.includes(chip);
                return (
                  <button key={chip} type="button" aria-pressed={picked}
                    onClick={() => { setNote((n) => withChip(n, chip)); textareaRef.current?.focus(); }}
                    className={`rounded-full border px-2.5 py-1 text-[12px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${picked
                      ? "border-slate-300 bg-slate-800 text-white"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-white hover:text-slate-800"}`}>
                    {chip}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">
            <button type="button" onClick={onCancel} disabled={busy}
              className="h-8 rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50">
              {t("huy")}
            </button>
            <button type="submit" disabled={busy || error !== null}
              className="h-8 rounded-md bg-red-600 px-3 text-[13px] font-semibold text-white hover:bg-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50">
              {busy ? t("dangLuu") : t("khongLam2")}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
