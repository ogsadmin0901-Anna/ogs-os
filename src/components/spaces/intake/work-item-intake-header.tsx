"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { DISCOVERY_SECTIONS, type IntakeCounts } from "@/lib/intake";
import { WorkItemIntakeHelp } from "./work-item-intake-help";
import type { DiscoverySection } from "./types";
import { useTranslations } from "next-intl";

export interface IntakeSelectAll {
  /** Mục cho chọn (không phải "Đã vào Backlog") + có dòng + có quyền. */
  visible: boolean;
  checked: boolean;
  indeterminate: boolean;
  onToggle: () => void;
}

interface WorkItemIntakeHeaderProps {
  section: DiscoverySection;
  counts: IntakeCounts;
  /** Số dòng đang hiện của mỗi mục khi có bộ lọc (null = không lọc). */
  shown: Record<DiscoverySection, number> | null;
  panelId: string;
  onChange: (section: DiscoverySection) => void;
  selectAll: IntakeSelectAll;
  /** Câu ngắn bên phải (≥ lg). */
  hint: string;
  /** Nút bên phải cùng (vd "+ Đề xuất"). */
  action?: ReactNode;
}

/**
 * Đầu thẻ danh sách Discovery — 1 hàng: ô chọn tất cả (thẳng cột ô chọn của dòng) · 5 mục dạng segmented (cùng dáng
 * thanh tab của space) kèm số · nút ⓘ giải thích luồng · câu gợi ý của mục + nút hành động bên phải.
 */
export function WorkItemIntakeHeader({ section, counts, shown, panelId, onChange, selectAll, hint, action }: WorkItemIntakeHeaderProps) {
  return (
    <header className="flex items-center gap-1.5 rounded-t-xl border-b border-slate-200/70 bg-slate-50/70 px-2 py-2 sm:gap-2 sm:px-3">
      <span className="hidden w-4 shrink-0 items-center justify-center sm:flex">
        {selectAll.visible && <SelectAllBox {...selectAll} />}
      </span>
      <SectionTabs section={section} counts={counts} shown={shown} panelId={panelId} onChange={onChange} />
      <WorkItemIntakeHelp />
      <p className="ml-auto hidden min-w-0 truncate pl-3 text-[12px] text-slate-500 lg:block">{hint}</p>
      {/* Không co (dải mục co + cuộn ngang thay nó); < lg câu gợi ý ẩn → ml-auto đẩy nút sang phải. */}
      {action && <div className="ml-auto flex shrink-0 items-center pl-1 lg:ml-3 lg:pl-0">{action}</div>}
    </header>
  );
}

function SelectAllBox({ checked, indeterminate, onToggle }: IntakeSelectAll) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <input ref={ref} type="checkbox" checked={checked} onChange={onToggle} aria-label="Chọn tất cả mục đang hiện"
      className="h-4 w-4 cursor-pointer rounded border-slate-300 text-blue-600 focus:ring-blue-500 focus:ring-offset-0" />
  );
}

type SectionTabsProps = Pick<WorkItemIntakeHeaderProps, "section" | "counts" | "shown" | "panelId" | "onChange">;

/** 5 mục của tab (tablist; ← / → / Home / End chuyển mục). Màn hẹp: cuộn ngang trong chính nó, không đẩy trang. */
function SectionTabs({ section, counts, shown, panelId, onChange }: SectionTabsProps) {
  const tlIntakeSection = useTranslations("common.intake.section");
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Link sâu (?state=declined) trên màn hẹp: đưa mục đang chọn vào tầm nhìn của dải cuộn ngang.
  useEffect(() => {
    const el = refs.current[section];
    const strip = el?.parentElement;
    if (!el || !strip || strip.scrollWidth <= strip.clientWidth) return;
    strip.scrollTo({ left: el.offsetLeft - strip.offsetLeft - 8, behavior: "smooth" });
  }, [section]);

  function onKeyDown(e: React.KeyboardEvent) {
    const idx = DISCOVERY_SECTIONS.indexOf(section);
    const last = DISCOVERY_SECTIONS.length - 1;
    const next = e.key === "ArrowRight" ? (idx + 1) % DISCOVERY_SECTIONS.length
      : e.key === "ArrowLeft" ? (idx - 1 + DISCOVERY_SECTIONS.length) % DISCOVERY_SECTIONS.length
        : e.key === "Home" ? 0 : e.key === "End" ? last : null;
    if (next === null) return;
    e.preventDefault();
    const target = DISCOVERY_SECTIONS[next];
    onChange(target);
    refs.current[target]?.focus();
  }

  return (
    <div role="tablist" aria-label="Mục Discovery" onKeyDown={onKeyDown}
      className="flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-lg bg-slate-200/50 p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {DISCOVERY_SECTIONS.map((key) => {
        const active = key === section;
        const count = shown ? `${shown[key]}/${counts[key]}` : String(counts[key]);
        const badge = key === "proposed" && counts.proposed > 0
          ? "bg-violet-100 text-violet-700"
          : active ? "bg-slate-100 text-slate-700" : "bg-slate-200/80 text-slate-600";
        return (
          <button key={key} ref={(el) => { refs.current[key] = el; }} type="button" role="tab"
            id={`intake-tab-${key}`} aria-selected={active} aria-controls={panelId} tabIndex={active ? 0 : -1}
            onClick={() => onChange(key)}
            className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${active
              ? "bg-white text-blue-700 shadow-[0_1px_2px_rgba(15,23,42,0.08)]"
              : "text-slate-600 hover:bg-white/60 hover:text-slate-900"}`}>
            {tlIntakeSection(key)}
            <span className={`min-w-[18px] rounded-full px-1.5 text-center text-[10px] font-bold leading-4 tabular-nums ${badge}`}>
              {count}
            </span>
          </button>
        );
      })}
    </div>
  );
}
