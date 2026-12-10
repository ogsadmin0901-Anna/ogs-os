"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useTranslations } from "next-intl";

interface WorkItemIntakeAcceptDialogProps {
  /** "APP-12" hoặc "3 mục"; null = đóng. */
  target: string | null;
  /** Dự án của space. */
  projects: { id: string; name: string }[];
  busy: boolean;
  onConfirm: (projectId: string) => void;
  onCancel: () => void;
}

/**
 * Hộp "Làm ngay …": mục chưa gắn dự án phải chọn dự án (spec 2026-11-10 mục 4.4) — Agent lên plan của dự án sẽ viết spec, gắn vào Epic
 * và giao Dev. Portal ra body (docs: modal).
 */
export function WorkItemIntakeAcceptDialog({ target, projects, busy, onConfirm, onCancel }: WorkItemIntakeAcceptDialogProps) {
  const t = useTranslations("components.spaces.intake.workItemIntakeAcceptDialog");
  const open = target !== null;
  const [projectId, setProjectId] = useState("");
  const confirmRef = useRef<HTMLButtonElement>(null);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open, initialFocusRef: confirmRef });
  const titleId = useId();
  const labelId = useId();

  const [lastTarget, setLastTarget] = useState(target);
  if (lastTarget !== target) {
    setLastTarget(target);
    if (target !== null) setProjectId(projects.length === 1 ? projects[0].id : "");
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

  function submit(e: { preventDefault: () => void }) {
    e.preventDefault();
    if (!projectId || busy) return;
    onConfirm(projectId);
  }

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 px-4" onMouseDown={busy ? undefined : onCancel}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-2xl">
        <form onSubmit={submit}>
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <h2 id={titleId} className="text-[15px] font-semibold text-slate-900">{t("lamNgay", { target })}</h2>
            <button type="button" onClick={onCancel} disabled={busy} aria-label={t("dong")}
              className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
              <X size={16} strokeWidth={2} />
            </button>
          </div>

          <div className="space-y-3 px-5 py-4">
            <p className="text-[13px] text-slate-600">
              {t("chonDuAnChoMuc")}
            </p>
            <div className="space-y-1.5">
              <span id={labelId} className="text-[12px] font-medium text-slate-600">{t("duAnBatBuoc")}</span>
              <CustomSelect value={projectId} onChange={setProjectId} size="sm" aria-labelledby={labelId}
                placeholder={t("chonDuAn")} options={projects.map((p) => ({ value: p.id, label: p.name }))} />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">
            <button type="button" onClick={onCancel} disabled={busy}
              className="h-8 rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50">
              {t("huy")}
            </button>
            <button ref={confirmRef} type="submit" disabled={busy || !projectId}
              className="h-8 rounded-md bg-blue-600 px-3 text-[13px] font-semibold text-white hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50">
              {busy ? t("dangLuu") : t("lamNgay2")}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
