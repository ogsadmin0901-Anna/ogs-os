"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { GoalIcon, GoalScoreDots, GoalStatusLozenge, PersonAvatar } from "@/components/goals/goal-ui";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { fmtDateVN } from "@/lib/date-range";
import type {
  GoalPlanAnalysis,
  GoalPlanHealth,
  GoalPlanReason,
  GoalPlanReasonCode,
  GoalPlanReasonTone,
  PlanGoalInput,
} from "@/lib/goal-plan";
import { cn } from "@/lib/utils";

// Khối tóm tắt KẾ HOẠCH của goal đang chọn, đặt trên lưới Timeline (chế độ "xem theo goal").
// Đọc kết quả analyzeGoalPlan() — không tự tính lại. compact = thẻ đang thu gọn → 1 dòng.

const REASONS_COLLAPSED = 3;
const EPIC_CHIPS_COLLAPSED = 4;
const EPIC_TYPE = { id: "epic", name: "Epic", icon: "", color: "#8b5cf6" };
const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";

const HEALTH_META: Record<GoalPlanHealth, { label: string; hint: string; badge: string; dot: string }> = {
  ON_PLAN: {
    label: "Đúng kế hoạch",
    hint: "Kế hoạch nằm trong ngày mục tiêu, không có rủi ro đáng kể",
    badge: "border-emerald-200 bg-emerald-50 text-emerald-800",
    dot: "bg-emerald-500",
  },
  AT_RISK: {
    label: "Có rủi ro",
    hint: "Có epic/việc chưa lên lịch, việc quá hạn hoặc sắp hết thời gian",
    badge: "border-amber-200 bg-amber-50 text-amber-800",
    dot: "bg-amber-500",
  },
  OFF_PLAN: {
    label: "Lệch kế hoạch",
    hint: "Kế hoạch vượt ngày mục tiêu hoặc đã quá ngày mục tiêu mà chưa xong",
    badge: "border-red-200 bg-red-50 text-red-700",
    dot: "bg-red-500",
  },
  NO_PLAN: {
    label: "Chưa có kế hoạch",
    hint: "Chưa có epic, hoặc epic và việc chưa có ngày nào",
    badge: "border-slate-200 bg-slate-50 text-slate-600",
    dot: "bg-slate-400",
  },
};

const TONE_META: Record<GoalPlanReasonTone, { icon: typeof Info; color: string }> = {
  danger: { icon: CircleAlert, color: "text-red-600" },
  warning: { icon: TriangleAlert, color: "text-amber-600" },
  info: { icon: Info, color: "text-slate-500" },
};

export interface GoalPlanSummaryProps {
  goal: PlanGoalInput;
  analysis: GoalPlanAnalysis;
  /** Bấm chip epic (chưa có ngày / sau mục tiêu) → timeline cuộn tới / mở epic đó. */
  onFocusEpic?: (epicId: string) => void;
  /** Thẻ đang thu gọn → 1 dòng. */
  compact?: boolean;
}

export function GoalPlanSummary(props: GoalPlanSummaryProps) {
  return props.compact ? <CompactSummary {...props} /> : <FullSummary {...props} />;
}

/** Badge sức khoẻ kế hoạch (dùng lại được ở bộ lọc goal của timeline). */
export function GoalPlanHealthBadge({ health, className }: { health: GoalPlanHealth; className?: string }) {
  const meta = HEALTH_META[health];
  return (
    <span
      title={meta.hint}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-4",
        meta.badge,
        className,
      )}
    >
      <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
      {meta.label}
    </span>
  );
}

// ── Định dạng ──

/** "01/10 → 15/12/2026" khi cùng năm, đủ năm 2 đầu khi khác năm. */
function fmtPlanRange(start: Date | null, end: Date | null): string | null {
  const s = fmtDateVN(start);
  const e = fmtDateVN(end);
  if (!s || !e) return s ?? e;
  if (s === e) return e;
  return s.slice(6) === e.slice(6) ? `${s.slice(0, 5)} → ${e}` : `${s} → ${e}`;
}

function goalDatesText(goal: PlanGoalInput): string {
  const s = fmtDateVN(goal.startDate);
  const e = fmtDateVN(goal.endDate);
  if (s && e) return `${s} → ${e} (mục tiêu)`;
  if (e) return `Mục tiêu ${e}`;
  if (s) return `Từ ${s} · chưa có ngày mục tiêu`;
  return "Chưa đặt ngày";
}

function hasRemainingWork(a: GoalPlanAnalysis): boolean {
  return a.items > 0 ? a.itemsDone < a.items : a.epicsDone < a.epics;
}

function countdown(a: GoalPlanAnalysis): { text: string; late: boolean } | null {
  const d = a.daysToTarget;
  if (d == null) return null;
  if (d > 0) return { text: `còn ${d} ngày`, late: false };
  if (d === 0) return { text: "hôm nay là ngày mục tiêu", late: false };
  return { text: `đã quá ${-d} ngày`, late: hasRemainingWork(a) };
}

type ShownReason = Omit<GoalPlanReason, "code"> & { code?: GoalPlanReasonCode };

function reasonList(a: GoalPlanAnalysis): ShownReason[] {
  return a.reasonDetails ?? a.reasons.map((text) => ({ text, tone: "warning" as const }));
}

/** Bản gọn đã hiện "trễ N ngày" + số quá hạn / chưa lên lịch / chưa giao → lý do nổi bật = lý do KHÁC những thứ đó. */
const COMPACT_SHOWN: ReadonlySet<GoalPlanReasonCode> = new Set<GoalPlanReasonCode>([
  "OVERRUN",
  "OVERDUE",
  "ITEMS_UNSCHEDULED",
  "ITEMS_UNASSIGNED",
]);

const fmtHours = (h: number) => (Number.isInteger(h) ? String(h) : h.toFixed(1).replace(/\.0$/, ""));

// ── Bản đầy đủ ──

function FullSummary({ goal, analysis: a, onFocusEpic }: GoalPlanSummaryProps) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="@container rounded-lg border border-slate-200 bg-white">
      <SummaryHeader goal={goal} analysis={a} titleId={titleId} />
      {a.epics === 0 ? (
        <p className="border-t border-slate-100 px-4 py-3 text-[13px] text-slate-600">
          Chưa có epic nào gắn goal này. Gắn goal cho epic (trường <span className="font-medium text-slate-700">Goal</span> của
          epic) để thấy kế hoạch ở đây.
        </p>
      ) : (
        <>
          <MetricsGrid analysis={a} />
          <Findings analysis={a} onFocusEpic={onFocusEpic} />
        </>
      )}
    </section>
  );
}

function SummaryHeader({ goal, analysis: a, titleId }: { goal: PlanGoalInput; analysis: GoalPlanAnalysis; titleId: string }) {
  const left = countdown(a);
  return (
    <header className="flex items-start gap-2.5 px-4 pb-3 pt-3">
      <span className="mt-0.5"><GoalIcon size={16} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h2 id={titleId} className="min-w-0 text-[13px] font-semibold leading-5 text-slate-800">
            <Link href={`/goals/${goal.id}`} className={cn("rounded-sm transition-colors hover:text-blue-600 hover:underline", FOCUS_RING)}>
              {goal.title}
            </Link>
          </h2>
          <GoalStatusLozenge status={goal.status} score={goal.score} />
          <GoalScoreDots status={goal.status} score={goal.score} className="hidden @md:inline-flex" />
          {/* Hẹp: badge nằm cùng dòng lozenge (khỏi ép cột tiêu đề); rộng: badge dạt phải. */}
          <GoalPlanHealthBadge health={a.health} className="@2xl:hidden" />
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-[18px] text-slate-500">
          <UserCardTrigger userId={goal.owner?.id} name={goal.owner?.name} className="group/user inline-flex min-w-0 max-w-full items-center gap-1.5">
            <PersonAvatar person={goal.owner} size={18} />
            <span className={cn("truncate", goal.owner && "group-hover/user:underline")}>
              <span className="sr-only">PIC: </span>
              {goal.owner?.name ?? "Chưa gán PIC"}
            </span>
          </UserCardTrigger>
          {/* nowrap → không tách đôi khoảng ngày; dấu "·" chỉ hiện khi đủ rộng (hẹp thì mỗi mục 1 dòng, khỏi dấu mồ côi). */}
          <span className="whitespace-nowrap tabular-nums">
            <span aria-hidden className="hidden @lg:inline">· </span>
            {goalDatesText(goal)}
          </span>
          {left && (
            <span className={cn("whitespace-nowrap tabular-nums", left.late && "font-medium text-red-600")}>
              <span aria-hidden className="hidden font-normal text-slate-500 @lg:inline">· </span>
              {left.text}
            </span>
          )}
        </p>
      </div>
      <GoalPlanHealthBadge health={a.health} className="mt-0.5 hidden @2xl:inline-flex" />
    </header>
  );
}

// ── Chỉ số ──

function MetricsGrid({ analysis: a }: { analysis: GoalPlanAnalysis }) {
  const plan = fmtPlanRange(a.plannedStart, a.plannedEnd);
  const est = a.estimateHours;
  return (
    // gap-px trên nền slate-100 = đường kẻ mảnh giữa các ô; số ô luôn chẵn theo hàng (Việc chiếm 2 ô khi hẹp).
    <dl className="grid grid-cols-2 gap-px border-y border-slate-100 bg-slate-100 @xl:grid-cols-4 @5xl:grid-cols-[minmax(0,0.8fr)_minmax(0,1.7fr)_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,0.9fr)_minmax(0,0.9fr)]">
      <Metric label="Epic">
        <Ratio done={a.epicsDone} total={a.epics} />
      </Metric>
      <Metric label="Việc" className="order-first col-span-2 @xl:order-none @5xl:col-span-1">
        <ItemsProgress analysis={a} />
      </Metric>
      <Metric label="Kế hoạch">
        {plan ? (
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="tabular-nums">{plan}</span>
            {a.overrunDays != null && (
              <span className="rounded-[3px] bg-red-50 px-1 text-[12px] font-semibold text-red-700">trễ {a.overrunDays} ngày</span>
            )}
          </span>
        ) : (
          <Muted>Chưa có ngày</Muted>
        )}
      </Metric>
      <Metric label="Ước lượng">
        {est.total > 0 ? (
          <span className="tabular-nums">
            {fmtHours(est.done)}/{fmtHours(est.total)} <span className="font-normal text-slate-500">giờ</span>
          </span>
        ) : (
          <Muted>Chưa ước lượng</Muted>
        )}
      </Metric>
      <Metric label="Quá hạn">
        <Count value={a.itemsOverdue} tone="danger" unit="việc" />
      </Metric>
      <Metric label="Chưa lên lịch">
        <Count value={a.itemsUnscheduled} tone="warning" unit="việc" />
      </Metric>
      <Metric label="Chưa giao người">
        <Count value={a.itemsUnassigned} tone="info" unit="việc" />
      </Metric>
    </dl>
  );
}

function Metric({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div className={cn("min-w-0 bg-white px-4 py-2.5", className)}>
      <dt className="truncate text-[12px] font-medium text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-[13px] font-semibold leading-5 text-slate-800">{children}</dd>
    </div>
  );
}

function Muted({ children }: { children: ReactNode }) {
  return <span className="font-normal text-slate-500">{children}</span>;
}

function Ratio({ done, total }: { done: number; total: number }) {
  return (
    <span className="tabular-nums">
      {done}/{total} <span className="font-normal text-slate-500">xong</span>
    </span>
  );
}

const COUNT_TONE: Record<GoalPlanReasonTone, string> = {
  danger: "text-red-600",
  warning: "text-amber-700",
  info: "text-slate-800",
};

function Count({ value, tone, unit }: { value: number; tone: GoalPlanReasonTone; unit: string }) {
  if (value === 0) return <span className="tabular-nums text-slate-500">0</span>;
  return (
    <span className={cn("tabular-nums", COUNT_TONE[tone])}>
      {value} <span className="font-normal">{unit}</span>
    </span>
  );
}

/** Thanh xếp chồng: xong (xanh lá) · đang làm (xanh dương) · còn lại (xám). */
function ProgressBar({ analysis: a, className }: { analysis: GoalPlanAnalysis; className?: string }) {
  const total = Math.max(a.items, 1);
  const donePct = (a.itemsDone / total) * 100;
  const doingPct = (a.itemsInProgress / total) * 100;
  return (
    <span
      role="progressbar"
      aria-label="Tiến độ việc"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={a.progressPct ?? 0}
      aria-valuetext={`${a.itemsDone}/${a.items} việc xong, ${a.itemsInProgress} đang làm`}
      className={cn("flex h-1.5 overflow-hidden rounded-full bg-slate-200", className)}
    >
      <span className="h-full bg-emerald-500" style={{ width: `${donePct}%` }} />
      <span className="h-full bg-blue-500" style={{ width: `${doingPct}%` }} />
    </span>
  );
}

function ItemsProgress({ analysis: a }: { analysis: GoalPlanAnalysis }) {
  if (a.items === 0) return <Muted>Chưa có việc</Muted>;
  return (
    <span className="block">
      <span className="flex items-baseline justify-between gap-2">
        <Ratio done={a.itemsDone} total={a.items} />
        <span className="text-[12px] font-medium tabular-nums text-slate-500">
          {a.itemsInProgress > 0 && <span className="text-blue-700">{a.itemsInProgress} đang làm · </span>}
          {a.progressPct}%
        </span>
      </span>
      <ProgressBar analysis={a} className="mt-1.5" />
    </span>
  );
}

// ── Lý do + epic cần xử lý ──

function Findings({ analysis: a, onFocusEpic }: { analysis: GoalPlanAnalysis; onFocusEpic?: (id: string) => void }) {
  const reasons = reasonList(a);
  const hasEpicChips = a.epicsWithoutDates.length > 0 || a.epicsAfterTarget.length > 0;
  return (
    <div className={cn("grid gap-x-6 gap-y-3 px-4 py-3", hasEpicChips && "@4xl:grid-cols-2")}>
      <ReasonList reasons={reasons} />
      {hasEpicChips && (
        <div className="space-y-2.5">
          {a.epicsAfterTarget.length > 0 && (
            <EpicChipGroup
              label="Epic kết thúc sau ngày mục tiêu"
              epics={a.epicsAfterTarget.map((e) => ({ id: e.id, title: e.title, meta: fmtDateVN(e.endDate)?.slice(0, 5) }))}
              tone="danger"
              onFocusEpic={onFocusEpic}
            />
          )}
          {a.epicsWithoutDates.length > 0 && (
            <EpicChipGroup label="Epic chưa có ngày" epics={a.epicsWithoutDates} tone="warning" onFocusEpic={onFocusEpic} />
          )}
        </div>
      )}
    </div>
  );
}

function ReasonList({ reasons }: { reasons: ShownReason[] }) {
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  if (reasons.length === 0) {
    return (
      <p className="flex items-start gap-2 text-[13px] leading-5 text-emerald-800">
        <CircleCheck size={16} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden />
        Kế hoạch nằm trong ngày mục tiêu, không có việc quá hạn hay chưa lên lịch.
      </p>
    );
  }
  const shown = expanded ? reasons : reasons.slice(0, REASONS_COLLAPSED);
  const hidden = reasons.length - REASONS_COLLAPSED;
  return (
    <div>
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Cần chú ý</h3>
      <ul id={listId} className="mt-1.5 space-y-1">
        {shown.map((r) => {
          const { icon: Icon, color } = TONE_META[r.tone];
          return (
            <li key={r.text} className="flex items-start gap-2 text-[13px] leading-5 text-slate-700">
              <Icon size={15} className={cn("mt-0.5 shrink-0", color)} aria-hidden />
              <span className="min-w-0">{r.text}</span>
            </li>
          );
        })}
      </ul>
      {hidden > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded((v) => !v)}
          className={cn("mt-1 rounded-sm text-[12px] font-semibold text-blue-600 hover:text-blue-700 hover:underline", FOCUS_RING)}
        >
          {expanded ? "Thu gọn" : `Xem thêm ${hidden} lý do`}
        </button>
      )}
    </div>
  );
}

interface ChipEpic {
  id: string;
  title: string;
  meta?: string | null;
}

function EpicChipGroup({
  label,
  epics,
  tone,
  onFocusEpic,
}: {
  label: string;
  epics: readonly ChipEpic[];
  tone: "danger" | "warning";
  onFocusEpic?: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? epics : epics.slice(0, EPIC_CHIPS_COLLAPSED);
  const hidden = epics.length - EPIC_CHIPS_COLLAPSED;
  return (
    <div>
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        {label} <span className="tabular-nums">({epics.length})</span>
      </h3>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {shown.map((e) => (
          <li key={e.id} className="min-w-0 max-w-full">
            <EpicChip epic={e} tone={tone} onFocusEpic={onFocusEpic} />
          </li>
        ))}
        {hidden > 0 && (
          <li>
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className={cn(
                "inline-flex h-6 items-center rounded-full px-2 text-[12px] font-semibold text-blue-600 hover:bg-blue-50 hover:text-blue-700",
                FOCUS_RING,
              )}
            >
              {expanded ? "Thu gọn" : `+${hidden} epic`}
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

function EpicChip({ epic, tone, onFocusEpic }: { epic: ChipEpic; tone: "danger" | "warning"; onFocusEpic?: (id: string) => void }) {
  const body = (
    <>
      <WorkItemTypeIcon type={EPIC_TYPE} size={13} />
      <span className="min-w-0 truncate">{epic.title}</span>
      {epic.meta && (
        <span className={cn("shrink-0 tabular-nums", tone === "danger" ? "text-red-600" : "text-slate-500")}>· {epic.meta}</span>
      )}
    </>
  );
  const base = "inline-flex h-6 max-w-[260px] items-center gap-1.5 rounded-full border border-slate-200 bg-white pl-1.5 pr-2.5 text-[12px] text-slate-700";
  if (!onFocusEpic) return <span className={base}>{body}</span>;
  return (
    <button
      type="button"
      onClick={() => onFocusEpic(epic.id)}
      title={`Xem epic "${epic.title}" trên timeline`}
      className={cn(base, "transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700", FOCUS_RING)}
    >
      {body}
    </button>
  );
}

// ── Bản gọn (thẻ thu gọn) ──

function CompactSummary({ goal, analysis: a }: GoalPlanSummaryProps) {
  const titleId = useId();
  const plan = fmtPlanRange(a.plannedStart, a.plannedEnd);
  const extra = reasonList(a).find((r) => !r.code || !COMPACT_SHOWN.has(r.code));
  return (
    <section
      aria-labelledby={titleId}
      className="@container flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-md border border-slate-200 bg-white px-3 py-2"
    >
      {/* Hẹp: tên goal chiếm trọn dòng 1; rộng: mọi thứ trên 1 dòng. */}
      <div className="flex min-w-0 basis-full items-center gap-2 @3xl:max-w-[36%] @3xl:basis-auto">
        <GoalIcon size={15} />
        <h2 id={titleId} className="min-w-0 truncate text-[13px] font-semibold text-slate-800">
          <Link href={`/goals/${goal.id}`} className={cn("rounded-sm hover:text-blue-600 hover:underline", FOCUS_RING)}>
            {goal.title}
          </Link>
        </h2>
        <UserCardTrigger userId={goal.owner?.id} name={goal.owner?.name} className="shrink-0">
          <PersonAvatar person={goal.owner} size={18} />
        </UserCardTrigger>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <GoalStatusLozenge status={goal.status} score={goal.score} />
        <GoalPlanHealthBadge health={a.health} />
      </div>
      {/* basis 240px: không đủ chỗ cạnh badge thì cả cụm xuống dòng (khỏi tràn ngang ở 390px). */}
      <ul className="flex min-w-0 flex-1 basis-[240px] flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-slate-500">
        <li className="whitespace-nowrap tabular-nums">
          Epic <span className="font-semibold text-slate-800">{a.epicsDone}/{a.epics}</span>
        </li>
        <li className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums">
          Việc <span className="font-semibold text-slate-800">{a.itemsDone}/{a.items}</span>
          {a.items > 0 && <ProgressBar analysis={a} className="w-14" />}
        </li>
        <li className="whitespace-nowrap tabular-nums">
          {plan ? <>Kế hoạch <span className="text-slate-700">{plan}</span></> : "Chưa có ngày"}
        </li>
        {a.overrunDays != null && <li className="whitespace-nowrap font-semibold text-red-600">trễ {a.overrunDays} ngày</li>}
        {a.itemsOverdue > 0 && <li className="whitespace-nowrap font-medium text-red-600">{a.itemsOverdue} quá hạn</li>}
        {a.itemsUnscheduled > 0 && (
          <li className="whitespace-nowrap font-medium text-amber-700">{a.itemsUnscheduled} chưa lên lịch</li>
        )}
        {a.itemsUnassigned > 0 && <li className="whitespace-nowrap">{a.itemsUnassigned} chưa giao</li>}
        {extra && (
          <li className="min-w-0 max-w-full truncate @5xl:flex-1" title={a.reasons.join("\n")}>
            <span aria-hidden>· </span>
            {extra.text}
          </li>
        )}
      </ul>
    </section>
  );
}
