import Link from "next/link";
import { cache, type ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { BarChart3, CalendarClock, ClipboardList, FileSignature, Filter } from "lucide-react";
import { KpiCard, KpiGrid } from "@/components/os/os-ui";
import { PeopleHomeChart, type PeopleChartBar } from "@/components/people-home/people-home-chart";
import { PeopleHomeRetry } from "@/components/people-home/people-home-retry";
import { normalizeLocale } from "@/i18n/locale";
import type { AuthSession } from "@/lib/require-auth";
import type { Ymd } from "@/lib/calendar-time";
import { formatYmd } from "@/lib/finance/finance-format";
import { cn } from "@/lib/utils";
import { loadPeopleOverview, loadPeopleTasks, withPeopleSection } from "@/lib/hr/people-home";
import { RECRUIT_FUNNEL_STEPS, type PeopleOverview, type PeopleSection } from "@/lib/hr/people-home-model";

// Các phần của Trang chủ People (W35 — OGS-198). Server component: trang đã kiểm vai (canOpenPeopleHomeFor) trước khi dựng phần nào.
// 4 ô số, 2 biểu đồ, thẻ Sắp tới dùng chung 1 lần đọc (cache theo lượt dựng trang); thẻ Việc People đọc riêng. Mỗi phần có khung xương
// riêng (Suspense ở trang), lỗi phần nào chỉ phần đó báo + Thử lại, trống có câu riêng. Không có số tiền / lương.

const NS = "components.peopleHome";
const ROW =
  "flex min-w-0 items-center gap-3 rounded-lg px-2 py-2 -mx-2 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50";

type CardKey = "department" | "contract" | "funnel" | "upcoming" | "tasks";

const ICON: Record<CardKey, ReactNode> = {
  department: <BarChart3 size={16} aria-hidden />,
  contract: <FileSignature size={16} aria-hidden />,
  funnel: <Filter size={16} aria-hidden />,
  upcoming: <CalendarClock size={16} aria-hidden />,
  tasks: <ClipboardList size={16} aria-hidden />,
};

const TITLE_KEY: Record<CardKey, string> = {
  department: "byDepartment.title",
  contract: "byContract.title",
  funnel: "funnel.title",
  upcoming: "upcoming.title",
  tasks: "tasks.title",
};

/** 1 lần đọc số / lượt dựng trang (4 ô, 2 biểu đồ, Sắp tới dùng chung). */
const overviewOf = cache((session: AuthSession, today: Ymd, now: Date) =>
  withPeopleSection("overview", () => loadPeopleOverview(session, today, now)),
);

interface OverviewProps {
  session: AuthSession;
  today: Ymd;
  now: Date;
}

function Card({ card, title, hint, children }: { card: CardKey; title: string; hint?: string; children: ReactNode }) {
  return (
    <section data-people-card={card} aria-label={title} className="flex min-w-0 flex-col rounded-xl border border-os-line bg-os-surface p-5">
      <header className="mb-3 flex min-w-0 items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2 text-[16px] font-semibold leading-snug text-os-ink">
          <span className="shrink-0 text-os-muted">{ICON[card]}</span>
          <span className="truncate">{title}</span>
        </h2>
        {hint && <span className="shrink-0 text-[12px] text-os-muted">{hint}</span>}
      </header>
      <div className="min-w-0 flex-1">{children}</div>
    </section>
  );
}

function CardEmpty({ text }: { text: string }) {
  return (
    <p data-screen-state="empty" className="rounded-lg border border-dashed border-os-line px-3 py-6 text-center text-[13px] text-os-muted">
      {text}
    </p>
  );
}

function Bone({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-slate-200/70 motion-reduce:animate-none", className)} />;
}

function sectionBody<T>(section: PeopleSection<T>, render: (data: T) => ReactNode): ReactNode {
  return section.status === "ok" ? render(section.data) : <PeopleHomeRetry />;
}

// ---------- Hàng 1: 4 ô số ----------

function Num({ value }: { value: number }) {
  return <span className="tabular-nums">{value}</span>;
}

export async function PeopleKpiRow({ session, today, now }: OverviewProps) {
  const t = await getTranslations(NS);
  const section = await overviewOf(session, today, now);
  if (section.status === "error") return <PeopleHomeRetry />;
  const s = section.data.stats;
  return (
    <div data-people-kpis>
      <KpiGrid cols={4}>
        <KpiCard label={t("stats.active")} value={<Num value={s.activeCount} />} hint={t("stats.activeHint")} />
        <KpiCard label={t("stats.openPositions")} value={<span className="text-os-muted">—</span>} hint={t("noRecruitData")} />
        <KpiCard label={t("stats.resigned")} value={<Num value={s.resigned12m} />} hint={t("stats.resignedHint")} />
        <KpiCard label={t("stats.missing")} value={<Num value={s.missingProfiles} />} hint={t("stats.missingHint")} />
      </KpiGrid>
    </div>
  );
}

export async function PeopleKpiSkeleton() {
  const t = await getTranslations(NS);
  return (
    <div role="status" aria-busy="true" data-screen-state="loading">
      <span className="sr-only">{t("dangTai")}</span>
      <KpiGrid cols={4}>
        {(["active", "openPositions", "resigned", "missing"] as const).map((k) => (
          <div key={k} className="min-w-0 space-y-3 rounded-xl border border-os-line bg-os-surface p-5">
            <p className="truncate text-[13px] font-medium text-os-muted">{t(`stats.${k}`)}</p>
            <Bone className="ml-auto h-7 w-16" />
            <Bone className="h-3 w-2/3" />
          </div>
        ))}
      </KpiGrid>
    </div>
  );
}

// ---------- Hàng 2: 2 biểu đồ ----------

export async function PeopleChartCard({ chart, session, today, now }: OverviewProps & { chart: "department" | "contract" }) {
  const t = await getTranslations(NS);
  const tContract = await getTranslations("common.contractType");
  const section = await overviewOf(session, today, now);
  const card = chart;
  const title = t(TITLE_KEY[card]);
  const barsOf = (o: PeopleOverview): PeopleChartBar[] =>
    chart === "department"
      ? o.byDepartment.map((d) => ({
          key: d.departmentId ?? "none",
          label: d.departmentId ? (d.name ?? "—") : t("byDepartment.noDepartment"),
          count: d.count,
          muted: !d.departmentId,
        }))
      : o.byContractType.map((c) => ({
          key: c.type ?? "none",
          label: c.type ? tContract(c.type) : t("byContract.noContract"),
          count: c.count,
          muted: !c.type,
        }));
  return (
    <Card card={card} title={title}>
      {sectionBody(section, (o) => {
        const bars = barsOf(o);
        return bars.length === 0 ? (
          <CardEmpty text={t(chart === "department" ? "byDepartment.empty" : "byContract.empty")} />
        ) : (
          <PeopleHomeChart bars={bars} chart={chart} />
        );
      })}
    </Card>
  );
}

// ---------- Phễu tuyển dụng (chưa có dữ liệu — Q1) ----------

export async function PeopleFunnelCard() {
  const t = await getTranslations(NS);
  return (
    <Card card="funnel" title={t("funnel.title")}>
      <ol className="space-y-1.5" aria-describedby="people-funnel-empty">
        {RECRUIT_FUNNEL_STEPS.map((step, i) => (
          <li
            key={step}
            data-funnel-step={step}
            className="flex min-w-0 items-center gap-3 rounded-lg border border-os-line px-3 py-2"
            style={{ marginInline: `${i * 4}%` }}
          >
            <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[12px] font-semibold text-os-muted">
              {i + 1}
            </span>
            <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-os-ink">{t(`funnel.steps.${step}`)}</span>
            <span aria-hidden className="shrink-0 text-[13px] text-os-muted">
              —
            </span>
          </li>
        ))}
      </ol>
      <p id="people-funnel-empty" data-screen-state="empty" className="mt-3 text-center text-[13px] text-os-muted">
        {t("noRecruitData")}
      </p>
    </Card>
  );
}

// ---------- Sắp tới ----------

const pad = (n: number) => String(n).padStart(2, "0");

export async function PeopleUpcomingCard({ session, today, now }: OverviewProps) {
  const t = await getTranslations(NS);
  const section = await overviewOf(session, today, now);
  return (
    <Card card="upcoming" title={t("upcoming.title")} hint={t("upcoming.hint")}>
      {sectionBody(section, ({ upcoming }) =>
        upcoming.length === 0 ? (
          <CardEmpty text={t("upcoming.empty")} />
        ) : (
          <ul className="max-h-[360px] space-y-0.5 overflow-y-auto">
            {upcoming.map((u) => (
              <li key={`${u.employeeId}-${u.kind}-${u.month}-${u.day}`} className="min-w-0">
                <Link href={u.href} className={ROW}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-os-ink" title={u.name}>
                      {u.name}
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] text-os-muted">{t(`upcoming.kind.${u.kind}`)}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-[14px] font-semibold tabular-nums text-os-ink">{`${pad(u.day)}/${pad(u.month)}`}</span>
                    <span className="block text-[11px] text-os-muted">
                      {u.inDays === 0 ? t("upcoming.homNay") : t("upcoming.conNgay", { days: u.inDays })}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ),
      )}
    </Card>
  );
}

// ---------- Việc People ----------

export async function PeopleTasksCard({ session, today }: { session: AuthSession; today: Ymd }) {
  const t = await getTranslations(NS);
  const locale = normalizeLocale(await getLocale());
  const section = await withPeopleSection("tasks", () => loadPeopleTasks(session));
  return (
    <Card card="tasks" title={t("tasks.title")}>
      {sectionBody(section, (rows) =>
        rows.length === 0 ? (
          <CardEmpty text={t("tasks.empty")} />
        ) : (
          <ul className="space-y-0.5">
            {rows.map((r) => (
              <li key={r.id} className="min-w-0">
                <Link href={r.href} className={ROW}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-os-ink" title={r.title}>
                      {r.title}
                    </span>
                    <span className="mt-0.5 flex min-w-0 items-center gap-2 text-[12px] text-os-muted">
                      {r.code && <span className="shrink-0 font-mono">{r.code}</span>}
                      <span className={cn("truncate", r.deadline && r.deadline < today && "font-medium text-os-danger")}>
                        {r.deadline ? t("tasks.han", { date: formatYmd(r.deadline, locale) }) : t("tasks.chuaCoHan")}
                      </span>
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ),
      )}
    </Card>
  );
}

// ---------- Khung xương ----------

export async function PeopleCardSkeleton({ card }: { card: CardKey }) {
  const t = await getTranslations(NS);
  return (
    <Card card={card} title={t(TITLE_KEY[card])}>
      <div role="status" aria-busy="true" data-screen-state="loading" className="space-y-3">
        <span className="sr-only">{t("dangTai")}</span>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <Bone className="h-3.5 w-1/3" />
            <Bone className={cn("h-3.5", ["w-1/2", "w-1/3", "w-1/4", "w-1/5"][i])} />
          </div>
        ))}
      </div>
    </Card>
  );
}
