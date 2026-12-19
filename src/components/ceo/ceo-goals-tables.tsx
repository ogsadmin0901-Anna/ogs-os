"use client";

import type { BizLocale, BizMessages } from "@/lib/ceo/goal-business-i18n";
import { bizMessages } from "@/lib/ceo/goal-business-i18n";
import { formatPeriod, formatUpdated, formatYmdShort, sourceLabel } from "@/lib/ceo/goal-business-model";
import type { BizDecisionView, BizGoalView } from "@/lib/ceo/goal-business-types";
import { OsTable, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { BizDiff, BizPct, BizResult, BizTarget } from "@/components/ceo/biz-values";
import { cn } from "@/lib/utils";

// 2 bảng của tab "Mục tiêu kinh doanh" (OGS-78). Client component: cột của OsTable là hàm nên không truyền được từ server component
// (lỗi "Functions cannot be passed directly to Client Components" khi bảng có dòng — sửa ở OGS-182). Tab (server) chỉ truyền dữ liệu.

const goalHref = (id: string) => `/goals/${id}`;

function goalColumns(t: BizMessages, locale: BizLocale): OsColumn<BizGoalView>[] {
  return [
    { key: "goal", header: t.table.goal, mobile: "title", className: "min-w-[180px]", cell: (g) => <span className="font-semibold text-[#1A2B20]">{g.title}</span> },
    { key: "period", header: t.table.period, className: "whitespace-nowrap", cell: (g) => formatPeriod(g.periodStart, g.periodEnd) },
    {
      key: "result",
      header: t.table.result,
      className: "whitespace-nowrap",
      cell: (g) => (
        <>
          <BizResult goal={g} t={t} locale={locale} />
          {/* OGS-182: doanh thu chỉ gồm hóa đơn loại Doanh thu. */}
          {g.source === "FINANCE_REVENUE" && <span className="block text-[10px] text-slate-500">{t.cards.revenueNote}</span>}
        </>
      ),
    },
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

export function CeoGoalTable({ goals, locale }: { goals: BizGoalView[]; locale: BizLocale }) {
  const t = bizMessages(locale);
  return (
    <OsTable
      columns={goalColumns(t, locale)}
      rows={goals}
      rowKey={(g) => g.id}
      openHref={(g) => goalHref(g.id)}
      openLabel={t.table.open}
      mobileOpenLabel={t.table.mobileOpen}
    />
  );
}

export function CeoDecisionTable({ decisions, locale }: { decisions: BizDecisionView[]; locale: BizLocale }) {
  const t = bizMessages(locale);
  return (
    <OsTable
      columns={decisionColumns(t)}
      rows={decisions}
      rowKey={(d) => d.id}
      openHref={(d) => `${goalHref(d.goal.id)}?tab=decisions`}
      openLabel={t.table.open}
      mobileOpenLabel={t.table.mobileOpen}
      empty={<p className="py-4 text-center text-[12px] text-slate-500">{t.decisions.empty}</p>}
    />
  );
}
