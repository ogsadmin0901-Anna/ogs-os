"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronRight, Link2, Plus, X } from "lucide-react";
import { setEpicGoal } from "@/actions/goal-epics";
import { EpicPickerMenu } from "@/components/spaces/epic-picker-menu";
import { GoalPlanSummary } from "@/components/spaces/timeline-goal-plan-summary";
import { CreateEpicInGoal } from "@/components/spaces/timeline-goal-create-epic";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import { actionErrorMessage } from "@/lib/action-error";
import type { GoalPlanAnalysis } from "@/lib/goal-plan";
import type { TimelineGoal } from "@/lib/goal-types";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Lọc Timeline theo 1 goal: khối tóm tắt kế hoạch (thu gọn được) trên lưới, trạng thái trống khi goal chưa có epic.

const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 focus-visible:ring-offset-1";
const BTN = cn(
  "inline-flex h-7 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-[12px] font-semibold text-slate-700 transition-colors hover:bg-slate-50",
  FOCUS_RING,
);

interface FocusPanelProps {
  /** Goal đang lọc — null khi lọc "Chưa gắn goal". */
  goal: TimelineGoal | null;
  analysis: GoalPlanAnalysis | null;
  /** Số epic chưa gắn goal của space (khi lọc "Chưa gắn goal"). */
  noGoalEpicCount: number;
  onFocusEpic: (epicId: string) => void;
  onClear: () => void;
}

/** Tóm tắt kế hoạch của goal đang lọc: thẻ đầy đủ, thu gọn được thành 1 dòng. "Chưa gắn goal" → 1 dòng ghi chú. */
export function TimelineGoalFocusPanel({ goal, analysis, noGoalEpicCount, onFocusEpic, onClear }: FocusPanelProps) {
  const tr = useTranslations("components.spaces.timelineGoalFocus");
  const [collapsed, setCollapsed] = useState(false);
  return (
    <section aria-label={tr("keHoachTheoGoal")} className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="text-[13px] font-semibold text-slate-800">{tr("keHoachTheoGoal")}</h2>
        <p className="min-w-0 text-[12px] text-slate-500">{tr("timelineChiHienEpicCua")}</p>
        <button type="button" onClick={onClear} className={cn(BTN, "ml-auto")}>
          <X size={13} strokeWidth={2.2} aria-hidden />
          {tr("boLocGoal")}
        </button>
      </div>
      {goal && analysis ? (
        <div className="flex items-start gap-1">
          <button
            type="button"
            aria-expanded={!collapsed}
            aria-label={collapsed ? tr("moKeHoachGoal", { title: goal.title }) : tr("thuGonKeHoachGoal", { title: goal.title })}
            title={collapsed ? tr("xemChiTietKeHoach") : tr("thuGon")}
            onClick={() => setCollapsed((v) => !v)}
            className={cn("mt-1.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700", FOCUS_RING)}
          >
            <ChevronRight size={15} strokeWidth={2.2} aria-hidden className={cn("transition-transform", !collapsed && "rotate-90")} />
          </button>
          <div className="min-w-0 flex-1">
            <GoalPlanSummary goal={goal} analysis={analysis} compact={collapsed} onFocusEpic={onFocusEpic} />
          </div>
        </div>
      ) : (
        <NoGoalRow count={noGoalEpicCount} />
      )}
    </section>
  );
}

function NoGoalRow({ count }: { count: number }) {
  const tr = useTranslations("components.spaces.timelineGoalFocus");
  return (
    <div className="flex items-center gap-2 rounded-md border border-dashed border-slate-300 bg-white px-3 py-2 text-[13px]">
      <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full border border-dashed border-slate-400" />
      <span className="font-semibold text-slate-800">{tr("chuaGanGoal")}</span>
      <span className="text-[12px] text-slate-500">{tr("epicChuaThuocGoalNao", { count })}</span>
    </div>
  );
}

interface EmptyRowProps {
  goal: TimelineGoal | null;
  /** Goal có epic nhưng bộ lọc (tìm kiếm / sản phẩm / epic) đang ẩn hết. */
  filtered: boolean;
  spaceId?: string;
  /** Epic chưa gắn goal của space — để "Gắn epic". */
  linkableEpics: { id: string; title: string }[];
}

/** Trạng thái trống của goal đang lọc: chưa có epic → "Gắn epic" / "Tạo epic trong goal"; bị lọc hết → ghi chú. */
export function TimelineGoalEmptyRow({ goal, filtered, spaceId, linkableEpics }: EmptyRowProps) {
  const tr = useTranslations("components.spaces.timelineGoalFocus");
  const [creating, setCreating] = useState(false);
  const message = filtered
    ? tr("khongCoEpicNaoKhop")
    : goal
      ? tr("goalNayChuaCoEpic")
      : tr("khongCoEpicNaoChua");
  const canAct = !filtered && goal && spaceId;
  return (
    <div className="border-b border-slate-100">
      <div className="sticky left-0 w-max max-w-[min(640px,calc(100vw-48px))] bg-white px-3 py-3 pl-8">
        <p className="text-[13px] text-slate-600">{message}</p>
        {canAct && (
          <>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <LinkEpicButton goal={goal} epics={linkableEpics} />
              <button type="button" onClick={() => setCreating((v) => !v)} aria-expanded={creating} className={BTN}>
                <Plus size={13} strokeWidth={2.2} aria-hidden />
                {tr("taoEpicTrongGoal")}
              </button>
            </div>
            {creating && (
              <CreateEpicInGoal
                goalId={goal.id}
                spaceId={spaceId}
                autoFocus
                className="mt-2 w-[min(420px,calc(100vw-64px))] rounded-lg border border-slate-200 bg-slate-50/70 px-3 pb-3 pt-2.5"
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** "Gắn epic" → chọn 1 epic chưa gắn goal của space → setEpicGoal → refresh. */
function LinkEpicButton({ goal, epics }: { goal: TimelineGoal; epics: { id: string; title: string }[] }) {
  const tr = useTranslations("components.spaces.timelineGoalFocus");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const { style } = useDropdownPosition(open, triggerRef, menuRef);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!triggerRef.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  async function link(epicId: string | null) {
    setOpen(false);
    if (!epicId || saving) return;
    setSaving(true);
    try {
      await setEpicGoal(epicId, goal.id);
      toast.success(tr("daGanEpicVaoGoal"));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("khongGanDuocEpicVao")));
    } finally {
      setSaving(false);
    }
  }

  const none = epics.length === 0;
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-disabled={none || saving || undefined}
        title={none ? tr("spaceKhongConEpicNao") : undefined}
        onClick={() => { if (!none && !saving) setOpen((v) => !v); }}
        className={cn(BTN, "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100", (none || saving) && "cursor-not-allowed opacity-60")}
      >
        <Link2 size={13} strokeWidth={2.2} aria-hidden />
        {saving ? tr("dangGan") : tr("ganEpic")}
      </button>
      {open && createPortal(
        <div ref={menuRef} style={{ ...style, width: "min(280px, calc(100vw - 16px))" }} className="flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
          <p className="px-3 pt-2 text-[12px] text-slate-500">{tr("epicChuaGanGoal")}</p>
          <EpicPickerMenu epics={epics} onPick={link} onClose={() => { setOpen(false); triggerRef.current?.focus(); }} />
        </div>,
        document.body,
      )}
    </>
  );
}
