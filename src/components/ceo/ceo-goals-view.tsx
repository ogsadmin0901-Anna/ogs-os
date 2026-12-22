import Link from "next/link";
import type { ReactNode } from "react";
import { bizMessages, fillTemplate, type BizLocale, type BizMessages } from "@/lib/ceo/goal-business-i18n";
import { formatBizValue } from "@/lib/ceo/goal-business-model";
import {
  badgeTone,
  formatOneDecimal,
  type GoalBadge,
  type GoalCardView,
  type GoalInsightView,
  type YearGoalsData,
} from "@/lib/ceo/ceo-goal-cards-model";
import { InsightList, KpiCard, KpiGrid, MoneyText, type OsInsight } from "@/components/os/os-ui";

// Tab "Mục tiêu kinh doanh" của Tổng quan CEO (OGS-188, V6.3 CEO · 01 — Mockup V6.3): hàng 4 thẻ năm 2027 (Doanh thu, Chi phí bán hàng,
// Chi phí nhân sự, Lợi nhuận) + dòng chú thích + khối "Insight nổi bật". Số lớn = mục tiêu 2027; nhãn + thanh tiến độ so ước tính 2026
// (nhập ở trang Goals) với mục tiêu. Luật: src/lib/ceo/ceo-goal-cards-model.ts. Bảng mục tiêu / Việc cần quyết của OGS-78 đã bỏ khỏi tab
// (dữ liệu Goals + Decision giữ nguyên). Phần HIỂN THỊ thuần (không hook, không db) — vỏ nạp dữ liệu: ceo-goals-tab.tsx.
// Số tiền theo finance.view (loader đã bỏ số).

const goalHref = (id: string) => `/goals/${id}`;

function badgeLabel(badge: GoalBadge, t: BizMessages, locale: BizLocale): string {
  switch (badge.kind) {
    case "achieved":
      return t.yearCards.achieved;
    case "missing":
      return t.yearCards.noEstimate;
    case "growth":
      return fillTemplate(t.yearCards.growth, { n: formatOneDecimal(badge.pct, locale) });
    case "reduce":
      return fillTemplate(t.yearCards.reduce, { n: formatOneDecimal(badge.points, locale) });
    case "raise":
      return fillTemplate(t.yearCards.raise, { n: formatOneDecimal(badge.points, locale) });
  }
}

const money = (v: number, locale: BizLocale) => formatBizValue("VND", v, locale);
const pct = (v: number, locale: BizLocale) => formatBizValue("PERCENT", v, locale);

function NoMoney({ t }: { t: BizMessages }) {
  return <span className="text-[13px] font-medium italic text-os-muted">{t.noMoney}</span>;
}

function YearCard({ card, year, t, locale }: { card: GoalCardView; year: number; t: BizMessages; locale: BizLocale }) {
  const label = t.yearCards[card.key];
  const prior = year - 1;
  if (!card.badge) {
    return <KpiCard label={label} value={<span className="text-[16px] font-medium text-os-muted">{t.yearCards.notSet}</span>} />;
  }
  const change = { label: badgeLabel(card.badge, t, locale), tone: badgeTone(card.badge) };
  const progress = card.progress ? { ...card.progress, label: fillTemplate(t.yearCards.progress, { year, prior }) } : undefined;

  if (card.key === "revenue") {
    const estimate = card.moneyHidden ? t.noMoney : card.estimate === null ? t.yearCards.estimateMissing : money(card.estimate, locale);
    const recorded = card.moneyHidden ? t.noMoney : card.recorded === null ? "—" : money(card.recorded, locale);
    return (
      <KpiCard
        label={label}
        change={change}
        value={
          card.moneyHidden || card.target === null ? (
            <NoMoney t={t} />
          ) : (
            // Số tiền đủ chữ số: nhỏ lại khi 4 thẻ / hàng trên màn vừa (1180–1439px) để không tràn thẻ.
            <MoneyText value={money(card.target, locale)} className="min-[1180px]:text-[20px] min-[1440px]:text-[26px]" />
          )
        }
        hint={
          <>
            <MoneyText className="block" value={fillTemplate(t.yearCards.estimate, { year: prior, value: estimate })} />
            <MoneyText className="block" value={fillTemplate(t.yearCards.recorded, { year, value: recorded })} />
          </>
        }
        progress={progress}
      />
    );
  }

  const target = card.target === null ? "—" : pct(card.target, locale);
  const estimate = card.estimate === null ? t.yearCards.estimateMissing : pct(card.estimate, locale);
  const scope = fillTemplate(card.direction === "LOWER_BETTER" ? t.yearCards.maxOf : t.yearCards.minOf, { target, year: prior, value: estimate });
  return (
    <KpiCard
      label={label}
      change={change}
      value={target}
      hint={
        <>
          <span className="block">{scope}</span>
          <span className="block">{fillTemplate(t.yearCards.actualNoFormula, { year })}</span>
        </>
      }
      progress={progress}
    />
  );
}

function insightOf(it: GoalInsightView, year: number, t: BizMessages, locale: BizLocale): OsInsight {
  const ti = t.insights;
  let title: string;
  let detail: string;
  if (it.key === "revenue") {
    title = fillTemplate(ti.revenueTitle, { year });
    detail = it.amount === null ? t.noMoney : fillTemplate(ti.revenueDetail, { year, amount: money(it.amount, locale) });
  } else {
    title = it.key === "sellingCost" ? ti.sellingCostTitle : it.key === "staffCost" ? ti.staffCostTitle : ti.profitTitle;
    const points = formatOneDecimal(it.points ?? 0, locale);
    if (it.amount === null) {
      detail = fillTemplate(ti.pointsNoMoney, { points, reason: it.moneyHidden ? t.noMoney : fillTemplate(ti.noRevenueTarget, { year }) });
    } else {
      detail = fillTemplate(it.key === "profit" ? ti.profitDetail : ti.costDetail, { points, year, amount: money(it.amount, locale) });
    }
  }
  return { key: it.key, tone: it.tone, title, detail, href: goalHref(it.goalId) };
}

function Block({ title, id, children }: { title: string; id: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="min-w-0">
      <h2 id={id} className="mb-3 text-[16px] font-semibold leading-snug text-os-ink">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** 4 thẻ năm + chú thích + Insight nổi bật từ dữ liệu đã tính (loadYearGoalCards). */
export function CeoGoalsView({ data, locale }: { data: YearGoalsData; locale: BizLocale }) {
  const t = bizMessages(locale);
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div role="group" aria-label={fillTemplate(t.yearCards.aria, { year: data.year })}>
          <KpiGrid cols={4}>
            {data.cards.map((card) => (
              <YearCard key={card.key} card={card} year={data.year} t={t} locale={locale} />
            ))}
          </KpiGrid>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="min-w-0 text-[12px] leading-snug text-os-muted">{t.yearCards.footnote}</p>
          <Link href="/goals" className="shrink-0 text-[12px] font-medium text-os-ink hover:underline">
            {t.yearCards.editLink}
          </Link>
        </div>
      </div>

      <Block title={t.insights.title} id="ceo-goal-insights">
        <InsightList
          ariaLabel={t.insights.title}
          items={data.insights.map((it) => insightOf(it, data.year, t, locale))}
          empty={t.insights.empty}
        />
      </Block>
    </div>
  );
}
