import type { BizLocale, BizMessages } from "@/lib/ceo/goal-business-i18n";
import {
  formatBizDiff,
  formatBizValue,
  formatPct,
  formatTargetLabel,
  missingLabel,
} from "@/lib/ceo/goal-business-model";
import type { BizGoalView } from "@/lib/ceo/goal-business-types";
import { StatusChip } from "@/components/os/os-ui";
import { cn } from "@/lib/utils";

// Ô số của mục tiêu kinh doanh (OGS-78) — dùng chung tab CEO (server) và trang chi tiết goal (client). Không hook.
// Mục tiêu VND + người xem không có finance.view → "Không có quyền xem số tiền" (dữ liệu đã không có số từ máy chủ).
// Không có kết quả → "Chưa có…", không chênh lệch, % "—", không chip Đạt.

interface CellProps {
  goal: BizGoalView;
  t: BizMessages;
  locale: BizLocale;
  className?: string;
}

function NoMoney({ t, className }: { t: BizMessages; className?: string }) {
  return <span className={cn("text-[11px] italic text-slate-400", className)}>{t.noMoney}</span>;
}

export function BizResult({ goal, t, locale, className }: CellProps) {
  if (goal.moneyHidden) return <NoMoney t={t} className={className} />;
  if (goal.outcome.kind === "missing") return <span className={cn("text-slate-400", className)}>{missingLabel(goal.outcome, t)}</span>;
  return <span className={cn("font-semibold tabular-nums text-[#1A2B20]", className)}>{formatBizValue(goal.unit, goal.outcome.value, locale)}</span>;
}

export function BizTarget({ goal, t, locale, className }: CellProps) {
  if (goal.moneyHidden) return <NoMoney t={t} className={className} />;
  if (goal.target === null) return <span className={cn("text-slate-400", className)}>—</span>;
  return <span className={cn("tabular-nums", className)}>{formatTargetLabel(goal.direction, goal.unit, goal.target, locale)}</span>;
}

export function BizDiff({ goal, t, locale, className }: CellProps) {
  if (goal.moneyHidden) return <NoMoney t={t} className={className} />;
  if (!goal.attainment) return <span className={cn("text-slate-400", className)}>—</span>;
  return (
    <span className={cn("tabular-nums", goal.attainment.achieved ? "text-[#1E3A2B]" : "text-red-600", className)}>
      {formatBizDiff(goal.unit, goal.attainment.diff, locale)}
    </span>
  );
}

/** % đạt + chip Đạt / Chưa đạt (chỉ khi có kết quả và mức). */
export function BizPct({ goal, t, locale, className }: CellProps) {
  if (goal.moneyHidden || !goal.attainment) return <span className={cn("text-slate-400", className)}>—</span>;
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5", className)}>
      <span className="tabular-nums">{formatPct(goal.attainment.pct, locale)}</span>
      <StatusChip label={goal.attainment.achieved ? t.achieved : t.notAchieved} tone={goal.attainment.achieved ? "green" : "red"} />
    </span>
  );
}
