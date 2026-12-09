import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, Plus, Target } from "lucide-react";
import type { Ymd } from "@/lib/calendar-time";
import type { AuthzSession } from "@/lib/permissions";
import { bizMessages, type BizLocale, type BizMessages } from "@/lib/ceo/goal-business-i18n";
import {
  formatPeriod,
  formatTargetLabel,
  formatUpdated,
  formatYmdShort,
  sourceLabel,
} from "@/lib/ceo/goal-business-model";
import { loadBusinessTab } from "@/lib/ceo/goal-business-server";
import type { BizDecisionView, BizGoalView } from "@/lib/ceo/goal-business-types";
import { KpiGrid, OS_ACTION_CLASS, OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { BizDiff, BizPct, BizResult, BizTarget } from "@/components/ceo/biz-values";
import { cn } from "@/lib/utils";

// Tab "Mục tiêu kinh doanh" của Tổng quan CEO (OGS-78, spec 03.2): 3 thẻ KPI + bảng mục tiêu + khối Việc cần quyết.
// Server component — trang đã qua cổng ceoPageAccess (ceo.view) trước khi render. Số tiền theo finance.view (loader đã ẩn).
// Trạng thái: trống (ScreenEmpty + nút Cập nhật mục tiêu), đang tải (CeoGoalsTabSkeleton trong Suspense), lỗi (ceo/error.tsx).

/** "Cập nhật mục tiêu" → form Goals (mở sẵn hộp tạo goal, bật cờ Mục tiêu kinh doanh). */
export const BIZ_UPDATE_HREF = "/goals?create=1&business=1";
const goalHref = (id: string) => `/goals/${id}`;

function UpdateButton({ t }: { t: BizMessages }) {
  return (
    <Link href={BIZ_UPDATE_HREF} className={OS_ACTION_CLASS}>
      <Plus size={13} aria-hidden />
      {t.update}
    </Link>
  );
}

export async function CeoGoalsTab({ session, today, locale }: { session: AuthzSession; today: Ymd; locale: BizLocale }) {
  const t = bizMessages(locale);
  const data = await loadBusinessTab(session, today);

  if (data.goals.length === 0) {
    return (
      <ScreenEmpty
        icon={<Target size={22} />}
        title={t.empty.title}
        hint={t.empty.hint}
        action={
          <Link href={BIZ_UPDATE_HREF} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#1E3A2B] px-4 text-[13px] font-semibold text-white hover:bg-[#2F5A3F]">
            <Plus size={14} aria-hidden />
            {t.update}
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-4">
      <KpiGrid>
        <RevenueCard goal={data.cards.revenue} t={t} locale={locale} />
        <NmvCard direct={data.cards.nmvDirect} pmax={data.cards.nmvPmax} t={t} locale={locale} />
        <CostCard goal={data.cards.cost} t={t} locale={locale} />
      </KpiGrid>

      <SectionCard title={t.table.title} subtitle={t.table.subtitle} action={<UpdateButton t={t} />}>
        <OsTable
          columns={goalColumns(t, locale)}
          rows={data.goals}
          rowKey={(g) => g.id}
          openHref={(g) => goalHref(g.id)}
          openLabel={t.table.open}
          mobileOpenLabel={t.table.mobileOpen}
        />
      </SectionCard>

      <SectionCard title={t.decisions.title} subtitle={t.decisions.subtitle}>
        {data.ownerless.length > 0 && (
          <ul className="mb-3 space-y-2" aria-label={t.decisions.warnNoOwner}>
            {data.ownerless.map((g) => (
              <li key={g.id}>
                <Link
                  href={goalHref(g.id)}
                  className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700 hover:bg-red-100"
                >
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden />
                  <span className="min-w-0">
                    <span className="font-semibold">{t.decisions.warnNoOwner}:</span> <span className="break-words">{g.title}</span>
                    <span className="block text-[11px] text-red-600/80">{t.decisions.warnHint}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <OsTable
          columns={decisionColumns(t)}
          rows={data.decisions}
          rowKey={(d) => d.id}
          openHref={(d) => `${goalHref(d.goal.id)}?tab=decisions`}
          openLabel={t.table.open}
          mobileOpenLabel={t.table.mobileOpen}
          empty={<p className="py-4 text-center text-[12px] text-slate-500">{t.decisions.empty}</p>}
        />
      </SectionCard>
    </div>
  );
}

// ---------- Bảng mục tiêu ----------

function goalColumns(t: BizMessages, locale: BizLocale): OsColumn<BizGoalView>[] {
  return [
    { key: "goal", header: t.table.goal, mobile: "title", className: "min-w-[180px]", cell: (g) => <span className="font-semibold text-[#1A2B20]">{g.title}</span> },
    { key: "period", header: t.table.period, className: "whitespace-nowrap", cell: (g) => formatPeriod(g.periodStart, g.periodEnd) },
    { key: "result", header: t.table.result, className: "whitespace-nowrap", cell: (g) => <BizResult goal={g} t={t} locale={locale} /> },
    { key: "target", header: t.table.target, className: "whitespace-nowrap", cell: (g) => <BizTarget goal={g} t={t} locale={locale} /> },
    { key: "diff", header: t.table.diff, className: "whitespace-nowrap", cell: (g) => <BizDiff goal={g} t={t} locale={locale} /> },
    { key: "pct", header: t.table.pct, className: "whitespace-nowrap", cell: (g) => <BizPct goal={g} t={t} locale={locale} /> },
    {
      key: "owner",
      header: t.table.owner,
      cell: (g) => (g.owner ? g.owner.name : <span className="font-medium text-red-600">{t.table.noOwner}</span>),
    },
    { key: "source", header: t.table.source, className: "min-w-[140px] text-[11px] text-slate-500", cell: (g) => sourceLabel(g.source, t) },
    {
      key: "updated",
      header: t.table.updated,
      className: "whitespace-nowrap text-[11px] text-slate-500",
      cell: (g) => formatUpdated(g.updatedAt, g.updatedIsComputed),
    },
  ];
}

// ---------- Việc cần quyết ----------

function decisionColumns(t: BizMessages): OsColumn<BizDecisionView>[] {
  return [
    { key: "decision", header: t.decisions.decision, mobile: "title", className: "min-w-[160px]", cell: (d) => <span className="font-semibold text-[#1A2B20]">{d.title}</span> },
    { key: "status", header: t.decisions.status, mobile: "status", cell: (d) => <StatusChip label={t.decisionStatus[d.status]} tone="yellow" /> },
    { key: "decider", header: t.decisions.decider, cell: (d) => d.decider?.name ?? t.decisions.none },
    {
      key: "due",
      header: t.decisions.due,
      className: "whitespace-nowrap",
      cell: (d) =>
        d.dueDate ? (
          <span className={cn("tabular-nums", d.overdue && "font-semibold text-red-600")}>
            {formatYmdShort(d.dueDate)}
            {d.overdue && ` · ${t.decisions.overdue}`}
          </span>
        ) : (
          t.decisions.none
        ),
    },
    { key: "reason", header: t.decisions.reason, className: "max-w-[280px]", cell: (d) => <span className="line-clamp-2 break-words">{d.reason || t.decisions.none}</span> },
    { key: "goal", header: t.decisions.goal, className: "max-w-[220px] text-slate-500", cell: (d) => <span className="line-clamp-2 break-words">{d.goal.title}</span> },
  ];
}

// ---------- 3 thẻ KPI ----------

function BizCard({ title, children, footer, href }: { title: string; children: ReactNode; footer?: ReactNode; href?: string }) {
  return (
    <section className="flex min-w-0 flex-col rounded-lg bg-[#E8F0EA] p-3">
      <div className="flex items-start justify-between gap-2">
        <h2 className="truncate text-[11px] font-medium text-slate-600">{title}</h2>
        {href && (
          <Link href={href} className="shrink-0 text-[10px] font-semibold text-[#1E3A2B] hover:underline">
            →
          </Link>
        )}
      </div>
      <div className="mt-1 flex-1">{children}</div>
      {footer && <div className="mt-2 space-y-0.5 border-t border-[#1E3A2B]/10 pt-1.5 text-[10px] text-slate-500">{footer}</div>}
    </section>
  );
}

function NotSet({ t }: { t: BizMessages }) {
  return <p className="text-[18px] font-semibold leading-tight text-slate-400">{t.cards.notSet}</p>;
}

function CardFooter({ goal, t }: { goal: BizGoalView; t: BizMessages }) {
  return (
    <>
      <div className="truncate">{goal.title}</div>
      <div>
        {t.cards.period}: {formatPeriod(goal.periodStart, goal.periodEnd)}
      </div>
      <div className="truncate">
        {t.cards.source}: {sourceLabel(goal.source, t)}
      </div>
    </>
  );
}

function RevenueCard({ goal, t, locale }: { goal: BizGoalView | null; t: BizMessages; locale: BizLocale }) {
  if (!goal) {
    return (
      <BizCard title={t.cards.revenue}>
        <NotSet t={t} />
      </BizCard>
    );
  }
  return (
    <BizCard title={t.cards.revenue} href={goalHref(goal.id)} footer={<CardFooter goal={goal} t={t} />}>
      <BizResult goal={goal} t={t} locale={locale} className="block text-[22px] leading-tight" />
      <dl className="mt-1 space-y-0.5 text-[11px] text-slate-600">
        <div className="flex flex-wrap gap-1">
          <dt>{t.cards.target}:</dt>
          <dd>
            <BizTarget goal={goal} t={t} locale={locale} />
          </dd>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <dt>{t.cards.pct}:</dt>
          <dd>
            <BizPct goal={goal} t={t} locale={locale} />
          </dd>
        </div>
      </dl>
    </BizCard>
  );
}

function NmvRow({ label, goal, t, locale }: { label: string; goal: BizGoalView | null; t: BizMessages; locale: BizLocale }) {
  return (
    <div className="rounded-md bg-white/70 px-2 py-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[12px] font-bold text-[#1A2B20]">{label}</span>
        {goal && (
          <Link href={goalHref(goal.id)} className="text-[10px] font-semibold text-[#1E3A2B] hover:underline">
            →
          </Link>
        )}
      </div>
      {goal ? (
        <dl className="mt-0.5 space-y-0.5 text-[11px] text-slate-600">
          <div className="flex flex-wrap gap-1">
            <dt>{t.cards.target}:</dt>
            <dd>
              <BizTarget goal={goal} t={t} locale={locale} />
            </dd>
          </div>
          <div className="flex flex-wrap gap-1">
            <dt>{t.cards.result}:</dt>
            <dd>
              <BizResult goal={goal} t={t} locale={locale} />
            </dd>
          </div>
        </dl>
      ) : (
        <p className="text-[11px] text-slate-400">{t.cards.notSet}</p>
      )}
    </div>
  );
}

function NmvCard({ direct, pmax, t, locale }: { direct: BizGoalView | null; pmax: BizGoalView | null; t: BizMessages; locale: BizLocale }) {
  return (
    <BizCard title={t.cards.nmv} footer={direct || pmax ? <div>{t.sourceNote.NMV}</div> : undefined}>
      <div className="space-y-1.5">
        <NmvRow label={t.cards.direct} goal={direct} t={t} locale={locale} />
        <NmvRow label={t.cards.pmax} goal={pmax} t={t} locale={locale} />
      </div>
    </BizCard>
  );
}

function CostCard({ goal, t, locale }: { goal: BizGoalView | null; t: BizMessages; locale: BizLocale }) {
  if (!goal) {
    return (
      <BizCard title={t.cards.cost}>
        <NotSet t={t} />
      </BizCard>
    );
  }
  const target =
    goal.moneyHidden || goal.target === null ? <BizTarget goal={goal} t={t} locale={locale} /> : formatTargetLabel(goal.direction, goal.unit, goal.target, locale);
  return (
    <BizCard title={t.cards.cost} href={goalHref(goal.id)} footer={<CardFooter goal={goal} t={t} />}>
      <p className="text-[22px] font-bold leading-tight tabular-nums text-[#1A2B20]">{target}</p>
      <dl className="mt-1 text-[11px] text-slate-600">
        <div className="flex flex-wrap gap-1">
          <dt>{t.cards.result}:</dt>
          <dd>
            <BizResult goal={goal} t={t} locale={locale} />
          </dd>
        </div>
      </dl>
    </BizCard>
  );
}

/** Đang tải tab (Suspense): khung 3 thẻ + bảng, không có số. */
export function CeoGoalsTabSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-4">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-[150px] animate-pulse rounded-lg bg-[#E8F0EA]" />
        ))}
      </div>
      <div className="h-64 animate-pulse rounded-[10px] bg-white" />
      <div className="h-40 animate-pulse rounded-[10px] bg-white" />
    </div>
  );
}
