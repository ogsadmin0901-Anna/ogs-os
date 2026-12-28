"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { CUSTOM_SELECT_MENU_SELECTOR, CustomSelect } from "@/components/custom-select";
import type { MyWorkGroupBy, PlanFilters } from "@/lib/my-work-plan-model";
import { ASSIGNEE_KINDS, type AssigneeKind } from "@/lib/work-kind/work-kind-model";
import { GroupByToggle } from "./my-work-blocks";
import { PriorityToggles, WaitingToggle } from "./my-work-plan";

// OGS-315 — nút "Lọc" của màn Việc của tôi (máy tính): 1 nút có số mục đang khác mặc định (0 → không hiện số), bấm mở khung (popover) gồm
// Ưu tiên · Chờ người khác · Việc Dev/Agent (Ẩn · Chỉ Dev/Agent · Tất cả — thay bộ chuyển Người / Agent) · Nhóm theo + nút "Đặt lại".
// Chọn là lọc ngay. Esc / bấm ra ngoài → đóng. Luật đếm: src/lib/my-work-filter-model.ts. Cũng có: lựa chọn Việc Dev/Agent (dùng ở tấm Lọc
// điện thoại) và dòng "Đã xong (N)" gập sẵn cuối khối.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

const DEV_AGENT_LABEL_KEY: Record<AssigneeKind, string> = { people: "devAgentAn", agent: "devAgentChi", all: "devAgentTatCa" };

/** Tên lựa chọn Việc Dev/Agent (chip đang lọc của điện thoại). */
export function useDevAgentLabel(): (kind: AssigneeKind) => string {
  const t = useTranslations("components.myTasks.myWorkFilter");
  return (kind) => t(DEV_AGENT_LABEL_KEY[kind]);
}

/** Lựa chọn "Việc Dev/Agent" (radiogroup ←/→): Ẩn (= Người, mặc định) · Chỉ Dev/Agent (số việc) · Tất cả. `grid` = tấm Lọc điện thoại. */
export function DevAgentToggle({
  value,
  onChange,
  agentCount,
  variant = "segmented",
}: {
  value: AssigneeKind;
  onChange: (kind: AssigneeKind) => void;
  /** Số việc Dev/Agent trong dữ liệu đã tải (ghi cạnh "Chỉ Dev/Agent"). */
  agentCount?: number;
  variant?: "segmented" | "grid";
}) {
  const t = useTranslations("components.myTasks.myWorkFilter");
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const group = e.currentTarget;
    const index = ASSIGNEE_KINDS.indexOf(value);
    const next = ASSIGNEE_KINDS[(index + (e.key === "ArrowRight" ? 1 : -1) + ASSIGNEE_KINDS.length) % ASSIGNEE_KINDS.length];
    onChange(next);
    requestAnimationFrame(() => group.querySelector<HTMLButtonElement>(`[data-dev-agent="${next}"]`)?.focus());
  };
  const grid = variant === "grid";
  return (
    <div
      role="radiogroup"
      aria-label={t("devAgent")}
      onKeyDown={onKeyDown}
      data-dev-agent-toggle={value}
      className={grid ? "grid grid-cols-3 gap-1.5" : "inline-flex rounded-lg border border-slate-200 bg-white p-0.5"}
    >
      {ASSIGNEE_KINDS.map((option) => {
        const selected = option === value;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            data-dev-agent={option}
            onClick={() => !selected && onChange(option)}
            className={cn(
              "inline-flex items-center justify-center font-semibold transition-colors",
              FOCUS_RING,
              grid
                ? cn(
                    // Điện thoại 375px: mỗi ô ~1/3 chiều ngang — cho chữ xuống dòng thay vì cắt "Chỉ Dev/…" (UI/UX OGS-315).
                    "min-h-10 min-w-0 flex-wrap gap-x-1 rounded-lg border px-1.5 py-1 text-center text-[13px] leading-tight",
                    selected ? "border-os-primary bg-os-soft text-os-primary" : "border-os-line bg-os-surface text-os-ink hover:bg-os-page",
                  )
                : cn("h-8 gap-1 whitespace-nowrap rounded-md px-3 text-[12px]", selected ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"),
            )}
          >
            <span className={grid ? "min-w-0 break-words" : "min-w-0 truncate"}>{t(DEV_AGENT_LABEL_KEY[option])}</span>
            {option === "agent" && agentCount !== undefined && <span className="shrink-0 tabular-nums opacity-80">({agentCount})</span>}
          </button>
        );
      })}
    </div>
  );
}

/**
 * OGS-364 — "Việc Dev/Agent" dạng 1 ô chọn rộng hết cột (dải .filters của mockup, máy tính: mỗi ô lọc là 1 select). Cùng 3 lựa chọn và
 * cùng giá trị với DevAgentToggle; 3 nút chen trong cột ~170px bẻ chữ "Dev/Ag ent" (UI/UX OGS-364).
 */
export function DevAgentSelect({ value, onChange, agentCount }: { value: AssigneeKind; onChange: (kind: AssigneeKind) => void; agentCount?: number }) {
  const t = useTranslations("components.myTasks.myWorkFilter");
  const options = ASSIGNEE_KINDS.map((option) => ({
    value: option,
    label: option === "agent" && agentCount !== undefined ? `${t(DEV_AGENT_LABEL_KEY[option])} (${agentCount})` : t(DEV_AGENT_LABEL_KEY[option]),
  }));
  return (
    <div data-dev-agent-select={value}>
      <CustomSelect
        value={value}
        onChange={(v) => {
          const next = ASSIGNEE_KINDS.find((k) => k === v);
          if (next && next !== value) onChange(next);
        }}
        options={options}
        size="sm"
        aria-label={t("devAgent")}
        fullWidth
      />
    </div>
  );
}

export function PanelSection({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5 py-2.5 first:pt-0">
      <h3 className="text-[12px] font-medium text-slate-500">{label}</h3>
      {children}
    </section>
  );
}

export interface MyWorkFilterButtonProps {
  /** Số mục đang khác mặc định (countFilterPanel). */
  count: number;
  filters: PlanFilters;
  onFilters: (filters: PlanFilters) => void;
  /** Việc Dev/Agent — null = không hiện mục (người không có việc Dev/Agent). */
  kind: { value: AssigneeKind; onChange: (kind: AssigneeKind) => void; agentCount: number } | null;
  /** Nhóm theo — null = không hiện mục (phạm vi Của tôi / chế độ khác Ngày). */
  groupBy: { value: MyWorkGroupBy; onChange: (groupBy: MyWorkGroupBy) => void } | null;
  onReset: () => void;
  disabled?: boolean;
  /** OGS-318: mục thêm ở đầu khung (vd Không gian — trang Công việc V3 bỏ cột Không gian bên trái). */
  before?: ReactNode;
  /** OGS-318: chữ trên nút (mặc định "Lọc"). */
  label?: string;
}

/** Nút "Lọc (n)" + khung mở ra (máy tính). */
export function MyWorkFilterButton({ count, filters, onFilters, kind, groupBy, onReset, disabled = false, before, label }: MyWorkFilterButtonProps) {
  const t = useTranslations("components.myTasks.myWorkFilter");
  const tBlocks = useTranslations("components.myTasks.myWorkBlocks");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      // Menu của ô chọn trong khung (CustomSelect vẽ ra document.body) không tính là bấm ra ngoài.
      if (e.target instanceof Element && e.target.closest(CUSTOM_SELECT_MENU_SELECTOR)) return;
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const active = count > 0;
  return (
    <div className="relative" ref={rootRef} data-my-work-filter>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={label ? (active ? `${label} (${count})` : label) : active ? t("locDangBat", { count }) : t("loc")}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-semibold transition-colors disabled:opacity-60",
          FOCUS_RING,
          active ? "border-blue-400 bg-blue-50 text-blue-800" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
        )}
        data-my-work-filter-open
      >
        <SlidersHorizontal size={15} aria-hidden />
        {label ?? t("loc")}
        {active && (
          <span
            aria-hidden
            className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1.5 text-[11px] font-semibold tabular-nums text-white"
            data-my-work-filter-count
          >
            {count}
          </span>
        )}
      </button>
      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={t("boLoc")}
          className="absolute right-0 top-11 z-50 w-[320px] max-w-[calc(100vw-32px)] rounded-xl border border-slate-200 bg-white p-3 shadow-[0_12px_40px_-8px_rgba(0,0,0,0.15)]"
          data-my-work-filter-panel
        >
          <div className="divide-y divide-slate-100">
            {before}
            <PanelSection label={t("uuTien")}>
              <PriorityToggles filters={filters} onChange={onFilters} />
            </PanelSection>
            <PanelSection label={t("dangCho")}>
              <WaitingToggle filters={filters} onChange={onFilters} />
            </PanelSection>
            {kind && (
              <PanelSection label={t("devAgent")}>
                <DevAgentToggle value={kind.value} onChange={kind.onChange} agentCount={kind.agentCount} />
              </PanelSection>
            )}
            {groupBy && (
              <PanelSection label={tBlocks("nhomTheo")}>
                <GroupByToggle value={groupBy.value} onChange={groupBy.onChange} />
              </PanelSection>
            )}
          </div>
          <div className="mt-2 flex justify-end gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={onReset}
              disabled={!active}
              className={cn("inline-flex h-8 items-center rounded-lg border border-slate-200 bg-white px-3 text-[12px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50", FOCUS_RING)}
              data-my-work-filter-reset
            >
              {t("datLai")}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                buttonRef.current?.focus();
              }}
              className={cn("inline-flex h-8 items-center rounded-lg bg-blue-600 px-3 text-[12px] font-semibold text-white hover:bg-blue-700", FOCUS_RING)}
            >
              {t("xong")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Dòng "Đã xong (N)" cuối khối — gập sẵn, bấm để mở / gập danh sách việc đã xong của khối. N = 0 → không hiện. */
export function DoneFold({ count, children }: { count: number; children: ReactNode }) {
  const t = useTranslations("components.myTasks.myWorkFilter");
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  if (count === 0) return null;
  return (
    <div className="border-t border-slate-100" data-done-fold={open ? "open" : "closed"}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((v) => !v)}
        className={cn("flex min-h-9 w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] font-semibold text-slate-500 hover:bg-slate-50", FOCUS_RING)}
        data-done-fold-toggle
      >
        <ChevronDown size={14} aria-hidden className={cn("shrink-0 transition-transform", open ? "" : "-rotate-90")} />
        {t("daXong", { count })}
      </button>
      {open && (
        <div id={bodyId} className="border-t border-slate-100">
          {children}
        </div>
      )}
    </div>
  );
}
