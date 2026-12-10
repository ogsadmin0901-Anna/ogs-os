"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { availableIntakeActions, INTAKE_BADGE, INTAKE_DOT, INTAKE_TRANSITIONS, type IntakeAction, type IntakeDecision } from "@/lib/intake";
import type { IntakeItem } from "./types";
import { useTranslations } from "next-intl";

const TONE_CLASS: Record<IntakeAction["tone"], string> = {
  primary: "text-blue-700 hover:bg-blue-50 focus-visible:bg-blue-50",
  danger: "text-red-600 hover:bg-red-50 focus-visible:bg-red-50",
  neutral: "text-slate-700 hover:bg-slate-50 focus-visible:bg-slate-50",
};

/** Các quyết định người xem làm được trên 1 dòng (cùng luật server — availableIntakeActions). */
export function intakeActionsFor(item: IntakeItem, spaceType: string, canEdit: boolean): IntakeAction[] {
  return availableIntakeActions(
    {
      intake: item.intake,
      status: item.status,
      sprintId: item.sprintId,
      releaseId: item.releaseId,
      typeName: item.workItemType?.name,
      spaceType,
      startedSubtaskCount: item.subtasks.filter((sub) => sub.status !== "TODO").length,
    },
    canEdit,
  );
}

interface WorkItemIntakeMenuProps {
  item: IntakeItem;
  spaceType: string;
  canEdit: boolean;
  busy?: boolean;
  /** "APP-12" hoặc tiêu đề — cho nhãn đọc màn hình. */
  itemLabel: string;
  onPick: (decision: IntakeDecision) => void;
}

/**
 * Lozenge Discovery của dòng ("CẦN QUYẾT ĐỊNH" / "TIẾP THEO" / "ĐỂ SAU" / "LÀM NGAY" / "KHÔNG LÀM") — bấm mở menu
 * chuyển trạng thái dựng từ availableIntakeActions (mỗi mục có chấm màu của trạng thái đích). Không có quyền (hoặc không
 * có quyết định nào) → lozenge chỉ-đọc kèm tooltip.
 */
export function WorkItemIntakeMenu({ item, spaceType, canEdit, busy = false, itemLabel, onPick }: WorkItemIntakeMenuProps) {
  const tlIntakeHint = useTranslations("common.intake.hint");
  const tlIntake = useTranslations("common.intake");
  const tlIntakeLozenge = useTranslations("common.intake.lozenge");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const actions = intakeActionsFor(item, spaceType, canEdit);
  const lozengeClass = `inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wide ${INTAKE_BADGE[item.intake]}`;

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>("[data-menu-item]:not([aria-disabled='true'])")?.focus();
    function onPointerDown(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) close(false);
    }
    // Capture → Esc chỉ đóng menu, không đóng side panel.
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); return; }
      if (e.key === "Tab") { close(false); return; }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>("[data-menu-item]") ?? []);
      if (items.length === 0) return;
      e.preventDefault();
      const idx = items.indexOf(document.activeElement as HTMLElement);
      const next = e.key === "ArrowDown" ? (idx + 1) % items.length : (idx - 1 + items.length) % items.length;
      items[next].focus();
    }
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, close]);

  if (actions.length === 0) {
    return (
      <span className={lozengeClass} title={canEdit ? tlIntakeHint(item.intake) : tlIntake("INTAKE_NO_PERMISSION_HINT")}>
        {tlIntakeLozenge(item.intake)}
      </span>
    );
  }

  return (
    <div ref={rootRef} className="relative">
      <button ref={triggerRef} type="button" disabled={busy}
        aria-haspopup="menu" aria-expanded={open}
        aria-label={`${tlIntakeLozenge(item.intake)} — đổi quyết định cho ${itemLabel}`}
        title={tlIntakeHint(item.intake)}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        className={`${lozengeClass} cursor-pointer transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-wait disabled:opacity-60`}>
        {tlIntakeLozenge(item.intake)}
        <svg width="8" height="8" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden><path d="M4 6l4 4 4-4" /></svg>
      </button>
      {open && (
        <div ref={menuRef} role="menu" aria-label={`Quyết định cho ${itemLabel}`}
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 top-full z-30 mt-1 w-[232px] overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-[0_8px_24px_-6px_rgba(15,23,42,0.18)]">
          {actions.map((action) => (
            <button key={action.decision} type="button" role="menuitem" data-menu-item
              aria-disabled={!action.enabled}
              title={action.reason ?? undefined}
              onClick={() => { if (!action.enabled) return; close(false); onPick(action.decision); }}
              className={`flex w-full items-start gap-2 px-3 py-1.5 text-left text-[13px] outline-none transition-colors ${action.enabled ? `font-medium ${TONE_CLASS[action.tone]}` : "cursor-not-allowed text-slate-500"}`}>
              <span aria-hidden className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${INTAKE_DOT[INTAKE_TRANSITIONS[action.decision].to]}`} />
              <span className="flex min-w-0 flex-col">
                <span>{action.decision === "DECLINE" ? `${action.label}…` : action.label}</span>
                {action.reason && <span className="text-[11px] leading-snug text-slate-500">{action.reason}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
