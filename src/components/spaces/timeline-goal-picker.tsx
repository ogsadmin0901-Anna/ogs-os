"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Flag, Goal as GoalGlyph, X } from "lucide-react";
import { GoalStatusLozenge, PersonAvatar } from "@/components/goals/goal-ui";
import { GoalPlanHealthBadge } from "@/components/spaces/timeline-goal-plan-summary";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import type { GoalPlanHealth } from "@/lib/goal-plan";
import type { TimelineGoal } from "@/lib/goal-types";
import { GOAL_RELEVANCE_KEYS, NO_GOAL_KEY, goalRelevanceGroup, rankGoalsByRelevance, shortDay } from "@/lib/timeline-goal-focus";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Bộ lọc Goal — điều khiển ĐẦU TIÊN của thanh lọc Timeline: tìm kiếm, chọn ĐÚNG 1 goal (hoặc "Chưa gắn goal").
// Chọn → timeline chỉ còn epic của goal + kế hoạch; menu đóng ngay. Nút × trên ô lọc → bỏ lọc.
// Menu portal ra body, vị trí qua useDropdownPosition (neo theo cả ô lọc).

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:ring-offset-1";
const MENU_WIDTH = "min(420px, calc(100vw - 16px))";
const NO_GOAL_LABEL = (tr: Translate) => (tr("chuaGanGoal"));

interface Option {
  key: string;
  goal: TimelineGoal | null;
  group: number;
}

interface TimelineGoalPickerProps {
  /** Goal có epic trong space (getSpaceTimelineGoals). */
  goals: readonly TimelineGoal[];
  /** goalId / NO_GOAL_KEY đang chọn (null = không lọc). */
  selected: string | null;
  onChange: (id: string | null) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Số epic của space theo goalId (+ NO_GOAL_KEY = epic chưa gắn goal). */
  epicCounts: ReadonlyMap<string, number>;
  /** Sức khoẻ kế hoạch theo goalId (tính khi mở menu) — có thì hiện badge. */
  health?: ReadonlyMap<string, GoalPlanHealth>;
  /** UTC-midnight ngày lịch VN. */
  today: Date;
}

function selectedLabel(tr: Translate, selected: string | null, goals: readonly TimelineGoal[]): string | null {
  if (selected === null) return null;
  if (selected === NO_GOAL_KEY) return NO_GOAL_LABEL(tr);
  return goals.find((g) => g.id === selected)?.title ?? null;
}

export function TimelineGoalPicker({ goals, selected, onChange, open, onOpenChange, epicCounts, health, today }: TimelineGoalPickerProps) {
  const tr = useTranslations("components.spaces.timelineGoalPicker");
  const baseId = useId();
  const listId = `${baseId}-list`;
  const anchorRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const { style } = useDropdownPosition(open, anchorRef, menuRef);

  const ranked = useMemo(() => rankGoalsByRelevance(goals, today), [goals, today]);
  const options = useMemo<Option[]>(() => {
    const q = query.trim().toLowerCase();
    const hit = (g: TimelineGoal) => !q || g.title.toLowerCase().includes(q) || (g.owner?.name.toLowerCase().includes(q) ?? false);
    const list: Option[] = ranked.filter(hit).map((g) => ({ key: g.id, goal: g, group: goalRelevanceGroup(g, today) }));
    if (!q || NO_GOAL_LABEL(tr).toLowerCase().includes(q)) list.push({ key: NO_GOAL_KEY, goal: null, group: GOAL_RELEVANCE_KEYS.length });
    return list;
  }, [query, ranked, tr, today]);

  // Mở: focus ô tìm (không kéo trang cuộn).
  useEffect(() => {
    if (!open) return;
    anchorRef.current?.scrollIntoView({ block: "nearest" });
    inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  // Bấm ra ngoài → đóng.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (anchorRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      onOpenChange(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open, onOpenChange]);

  // Giữ mục đang trỏ trong tầm nhìn khi đi bằng phím.
  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  // Mở: xoá ô tìm, trỏ vào mục đang chọn (không có → mục đầu; danh sách chưa lọc = ranked + "Chưa gắn goal").
  const toggleOpen = () => {
    if (!open) {
      setQuery("");
      setActive(Math.max(0, selected === NO_GOAL_KEY ? ranked.length : ranked.findIndex((g) => g.id === selected)));
    }
    onOpenChange(!open);
  };
  const close = () => {
    onOpenChange(false);
    triggerRef.current?.focus();
  };
  const choose = (key: string) => {
    onChange(key);
    close();
  };
  const clear = () => {
    onChange(null);
    close();
  };

  // Phím điều hướng nằm ở ô tìm (focus luôn ở đó); Esc ở bất kỳ đâu trong menu → đóng, trả focus.
  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (options.length === 0 ? 0 : (i + step + options.length) % options.length));
    } else if (e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const opt = options[Math.min(active, options.length - 1)];
      if (opt) choose(opt.key);
    }
  };
  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    close();
  };

  const label = selectedLabel(tr, selected, goals);
  const isActive = label !== null;

  return (
    <>
      <div
        ref={anchorRef}
        className={cn(
          "inline-flex h-8 min-w-0 max-w-[300px] items-stretch rounded-md border text-[13px] font-medium transition-colors",
          isActive
            ? "border-blue-300 bg-blue-50 text-blue-700"
            : open
              ? "border-slate-300 bg-slate-50 text-slate-700"
              : "border-slate-200 bg-white text-slate-700",
        )}
      >
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-label={label ? tr("goal", { label }) : tr("goal2")}
          title={label ?? undefined}
          onClick={toggleOpen}
          className={cn(
            "inline-flex min-w-0 items-center gap-1.5 rounded-[5px] pl-2.5 transition-colors",
            isActive ? "pr-1.5 hover:bg-blue-100" : "pr-2.5 hover:bg-slate-50",
            FOCUS_RING,
          )}
        >
          <GoalGlyph size={14} strokeWidth={2} aria-hidden className={cn("shrink-0", isActive ? "text-blue-600" : "text-slate-500")} />
          <span className="truncate">
            {tr("goal2")}{label && <span className="font-semibold">: {label}</span>}
          </span>
          <ChevronDown size={14} aria-hidden className={cn("shrink-0 transition-transform", open && "rotate-180", isActive ? "text-blue-500" : "text-slate-500")} />
        </button>
        {isActive && (
          <button
            type="button"
            onClick={clear}
            aria-label={tr("boChonGoal")}
            title={tr("boChonGoal")}
            className={cn(
              "flex w-7 shrink-0 items-center justify-center rounded-r-[5px] border-l border-blue-200 text-blue-600 transition-colors hover:bg-blue-100 hover:text-blue-800",
              FOCUS_RING,
            )}
          >
            <X size={14} strokeWidth={2.2} aria-hidden />
          </button>
        )}
      </div>

      {open && typeof document !== "undefined" && createPortal(
        <div
          ref={menuRef}
          style={{ ...style, width: MENU_WIDTH }}
          onKeyDown={onMenuKey}
          className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_12px_40px_-8px_rgba(0,0,0,0.18)]"
        >
          <div className="shrink-0 border-b border-slate-100 p-2">
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }}
              onKeyDown={onSearchKey}
              placeholder={tr("timGoalHoacPIC")}
              role="combobox"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={options[active] ? `${baseId}-opt-${active}` : undefined}
              aria-label={tr("timGoal")}
              className="h-8 w-full rounded-md border border-slate-200 bg-slate-50/60 px-2.5 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-500 focus:border-blue-500 focus:bg-white"
            />
          </div>
          <div id={listId} role="listbox" aria-label={tr("goal2")} className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
            {options.length === 0 && <p className="px-3 py-4 text-center text-[13px] text-slate-500">{tr("khongThayGoalNao")}</p>}
            {options.map((opt, i) => {
              const showHeading = i === 0 || options[i - 1].group !== opt.group;
              return (
                <div key={opt.key} role="presentation">
                  {showHeading && (
                    <p role="presentation" className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      {opt.group < GOAL_RELEVANCE_KEYS.length ? tr(`nhom.${GOAL_RELEVANCE_KEYS[opt.group]}`) : tr("khac")}
                    </p>
                  )}
                  <PickerOption
                    id={`${baseId}-opt-${i}`}
                    index={i}
                    option={opt}
                    selected={opt.key === selected}
                    active={i === active}
                    epicCount={epicCounts.get(opt.key) ?? 0}
                    health={health?.get(opt.key)}
                    onChoose={() => choose(opt.key)}
                    onHover={() => setActive(i)}
                  />
                </div>
              );
            })}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

interface PickerOptionProps {
  id: string;
  index: number;
  option: Option;
  selected: boolean;
  active: boolean;
  epicCount: number;
  health?: GoalPlanHealth;
  onChoose: () => void;
  onHover: () => void;
}

function PickerOption({ id, index, option, selected, active, epicCount, health, onChoose, onHover }: PickerOptionProps) {
  const tr = useTranslations("components.spaces.timelineGoalPicker");
  const { goal } = option;
  return (
    <button
      id={id}
      type="button"
      role="option"
      tabIndex={-1}
      data-index={index}
      aria-selected={selected}
      // Giữ focus ở ô tìm cho tới khi menu đóng (rồi trả về ô lọc).
      onMouseDown={(e) => e.preventDefault()}
      onClick={onChoose}
      onMouseEnter={onHover}
      className={cn(
        "flex w-full items-start gap-2.5 px-3 py-2 text-left transition-colors",
        selected ? (active ? "bg-blue-50" : "bg-blue-50/60") : active ? "bg-slate-50" : "hover:bg-slate-50",
      )}
    >
      {/* Ô tròn kiểu radio: chỉ 1 goal được chọn. */}
      <span
        aria-hidden
        className={cn(
          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors",
          selected ? "border-blue-600" : "border-slate-300 bg-white",
        )}
      >
        {selected && <span className="h-2 w-2 rounded-full bg-blue-600" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-[13px] font-medium leading-5", selected ? "text-blue-700" : "text-slate-800")}>
          {goal ? goal.title : NO_GOAL_LABEL(tr)}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] leading-4 text-slate-500">
          {goal ? (
            <>
              <GoalStatusLozenge status={goal.status} score={goal.score} />
              {health && <GoalPlanHealthBadge health={health} className="py-0 leading-4" />}
              <span className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums" title={tr("ngayMucTieu")}>
                <Flag size={11} strokeWidth={2.2} aria-hidden className="text-slate-500" />
                <span className="sr-only">{tr("mucTieu")} </span>
                {goal.endDate ? `${shortDay(goal.endDate)}/${new Date(goal.endDate).getUTCFullYear()}` : tr("chuaCo")}
              </span>
            </>
          ) : (
            <span>{tr("epicChuaGanGoalNao")}</span>
          )}
          <span className="whitespace-nowrap tabular-nums">{tr("epic", { epicCount })}</span>
        </span>
      </span>
      {goal && <PersonAvatar person={goal.owner} size={20} className="mt-0.5" />}
    </button>
  );
}
