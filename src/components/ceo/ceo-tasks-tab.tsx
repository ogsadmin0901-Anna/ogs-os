import Link from "next/link";
import { Suspense } from "react";
import { ExternalLink } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { Ymd } from "@/lib/calendar-time";
import type { AuthSession } from "@/lib/require-auth";
import { bizMessages, type BizLocale } from "@/lib/ceo/goal-business-i18n";
import {
  openInTasksHref,
  parseCeoTasksQuery,
  type CeoTasksData,
  type CeoTasksQuery,
  type CeoTasksTable,
  type CeoTasksTableView as TableData,
  type PersonPerformance,
} from "@/lib/ceo/ceo-tasks-model";
import { loadCeoTasksCustomers, loadCeoTasksData, type CeoCustomerOption } from "@/lib/ceo/ceo-tasks-server";
import { KpiCard, KpiGrid, OS_ACTION_CLASS, SectionCard } from "@/components/os/os-ui";
import { ScreenErrorRefresh, ScreenLoading } from "@/components/screen-state";
import { CeoBreadcrumb, CeoHeader } from "@/components/ceo/ceo-ui";
import { CeoTasksFilter } from "@/components/ceo/ceo-tasks-filter";
import { CeoTasksTableView } from "@/components/ceo/ceo-tasks-tables";

// Tab "Tasks Performance" của Tổng quan CEO (OGS-191, /ceo?tab=tasks). Toàn bộ nội dung tab nằm ở đây — trang /ceo chỉ gắn 1 nhánh
// render (gộp với khung 6 tab OGS-188 chỉ đụng vài dòng). Server component — trang đã qua cổng quyền "Xem Tổng quan CEO" trước.
// Trạng thái: Đang tải → khung xương (Suspense) · Không có việc → "Chưa có việc trong kỳ này" ở từng khối · Lỗi → thông báo + Thử lại.

type RawParams = Record<string, string | string[] | undefined>;

export function CeoTasksTab({ session, params, today, locale }: { session: AuthSession; params: RawParams; today: Ymd; locale: BizLocale }) {
  const biz = bizMessages(locale);
  const query = parseCeoTasksQuery(params, today);
  return (
    <div className="space-y-5 animate-fade-in">
      <CeoBreadcrumb items={[{ label: biz.header.title, href: "/ceo" }, { label: biz.tabs.tasks }]} />
      <CeoTasksHeader locale={locale} />
      <Suspense fallback={<div className="h-[62px] rounded-xl border border-os-line bg-os-surface" aria-hidden />}>
        <FilterLoader session={session} query={query} today={today} />
      </Suspense>
      <Suspense key={`${query.month}|${query.customer}`} fallback={<CeoTasksSkeleton />}>
        <CeoTasksBody session={session} query={query} />
      </Suspense>
    </div>
  );
}

async function CeoTasksHeader({ locale }: { locale: BizLocale }) {
  const t = await getTranslations("components.ceo.ceoTasks");
  return <CeoHeader subtitle={t("subtitle")} active="tasks" locale={locale} />;
}

async function FilterLoader({ session, query, today }: { session: AuthSession; query: CeoTasksQuery; today: Ymd }) {
  const customers = await loadCeoTasksCustomers(session).catch((err: unknown): CeoCustomerOption[] => {
    console.error("[ceo-tasks] tải danh sách khách thất bại", err);
    return [];
  });
  return <CeoTasksFilter query={query} today={today} customers={customers} />;
}

async function CeoTasksSkeleton() {
  const t = await getTranslations("components.ceo.ceoTasks");
  return (
    <div className="space-y-4">
      <ScreenLoading variant="cards" rows={4} label={t("dangTai")} />
      <ScreenLoading variant="table" rows={4} label={t("dangTai")} />
    </div>
  );
}

async function CeoTasksBody({ session, query }: { session: AuthSession; query: CeoTasksQuery }) {
  const t = await getTranslations("components.ceo.ceoTasks");
  let data: CeoTasksData;
  try {
    data = await loadCeoTasksData(session, query, new Date());
  } catch (err) {
    console.error("[ceo-tasks] tải số liệu thất bại", err);
    return <ScreenErrorRefresh title={t("error.title")} message={t("error.message")} />;
  }
  const { cards } = data;
  const pctOrNone = (pct: number | null, key: "pctHoanThanh" | "pctTreHan" | "pctDungHan") =>
    pct === null ? t("cards.chuaCo") : t(`cards.${key}`, { pct });

  return (
    <div className="space-y-4">
      <KpiGrid cols={4}>
        <KpiCard label={t("cards.tongSoViec")} value={cards.total} hint={t("cards.tongHint")} />
        <KpiCard label={t("cards.daHoanThanh")} value={cards.completed} hint={pctOrNone(cards.completedPct, "pctHoanThanh")} />
        <KpiCard label={t("cards.treHan")} value={cards.late} danger={cards.late > 0} hint={pctOrNone(cards.latePct, "pctTreHan")} />
        <KpiCard label={t("cards.dungHan")} value={cards.onTime} hint={pctOrNone(cards.onTimePct, "pctDungHan")} />
      </KpiGrid>

      <SectionCard title={t("people.title")} subtitle={t("people.subtitle")} className="mb-0">
        <PeopleChart people={data.people} t={t} />
      </SectionCard>

      <TableSection table="mine" title={t("tables.mine")} data={data.mine} t={t} />
      <TableSection table="team" title={t("tables.team")} data={data.team} t={t} />

      <SectionCard
        title={t("tables.agent")}
        subtitle={t("agentCards.subtitle")}
        className="mb-0"
        action={<OpenInTasks table="agent" label={t("tables.moTrongCongViec")} />}
      >
        <KpiGrid cols={4} className="mb-4">
          <KpiCard label={t("agentCards.dangLam")} value={data.agentCards.doing} />
          <KpiCard label={t("agentCards.choKiem")} value={data.agentCards.checking} />
          <KpiCard label={t("agentCards.choDuyetCode")} value={data.agentCards.codeReview} />
          <KpiCard label={t("agentCards.phatHanhTuanNay")} value={data.agentCards.releasedThisWeek} />
        </KpiGrid>
        <TableBody table="agent" data={data.agent} t={t} />
      </SectionCard>
    </div>
  );
}

type T = Awaited<ReturnType<typeof getTranslations<"components.ceo.ceoTasks">>>;

function OpenInTasks({ table, label }: { table: CeoTasksTable; label: string }) {
  return (
    <Link href={openInTasksHref(table)} className={OS_ACTION_CLASS}>
      <ExternalLink size={12} aria-hidden />
      {label}
    </Link>
  );
}

function TableBody({ table, data, t }: { table: CeoTasksTable; data: TableData; t: T }) {
  return (
    <>
      <CeoTasksTableView table={table} rows={data.rows} />
      {data.total > data.rows.length && (
        <p className="mt-2 text-[12px] text-os-muted">{t("tables.shown", { shown: data.rows.length, total: data.total })}</p>
      )}
    </>
  );
}

function TableSection({ table, title, data, t }: { table: CeoTasksTable; title: string; data: TableData; t: T }) {
  return (
    <SectionCard title={title} className="mb-0" action={<OpenInTasks table={table} label={t("tables.moTrongCongViec")} />}>
      <TableBody table={table} data={data} t={t} />
    </SectionCard>
  );
}

/** Mỗi người 2 thanh ngang (Đã hoàn thành, Trễ hạn) — độ dài theo người có nhiều việc nhất; màu token theme (OGS-183). */
function PeopleChart({ people, t }: { people: readonly PersonPerformance[]; t: T }) {
  if (people.length === 0) return <p className="py-6 text-center text-[13px] text-os-muted">{t("empty")}</p>;
  const max = Math.max(1, ...people.map((p) => p.total));
  const width = (n: number) => `${Math.max(n > 0 ? 2 : 0, (n / max) * 100)}%`;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-4 text-[12px] text-os-muted" aria-hidden>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-os-accent" />
          {t("people.legendDone")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-os-danger" />
          {t("people.legendLate")}
        </span>
      </div>
      <ul className="space-y-3">
        {people.map((p) => (
          <li key={p.userId} className="grid grid-cols-1 gap-1 sm:grid-cols-[180px_1fr] sm:items-center sm:gap-3">
            <div className="flex min-w-0 items-baseline justify-between gap-2 sm:block">
              <p className="truncate text-[13px] font-medium text-os-ink" title={p.name}>
                {p.name}
              </p>
              <p className="text-[11px] text-os-muted">{t("people.tong", { count: p.total })}</p>
            </div>
            <div className="space-y-1">
              <Bar label={t("people.legendDone")} name={p.name} count={p.completed} width={width(p.completed)} tone="bg-os-accent" t={t} />
              <Bar label={t("people.legendLate")} name={p.name} count={p.late} width={width(p.late)} tone="bg-os-danger" t={t} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Bar({ label, name, count, width, tone, t }: { label: string; name: string; count: number; width: string; tone: string; t: T }) {
  return (
    <div className="flex items-center gap-2" role="img" aria-label={t("people.barLabel", { name, label, count })}>
      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-os-soft">
        <div className={`h-full rounded-full ${tone}`} style={{ width }} />
      </div>
      <span className="w-8 shrink-0 text-right text-[12px] font-semibold tabular-nums text-os-ink">{count}</span>
    </div>
  );
}
