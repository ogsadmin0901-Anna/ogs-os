import Link from "next/link";
import { cache, type ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { AlertTriangle, BarChart3, Briefcase, Gauge, TrendingUp, Wallet } from "lucide-react";
import { KpiCard, KpiGrid } from "@/components/os/os-ui";
import { PeopleHomeChart, type PeopleChartBar } from "@/components/people-home/people-home-chart";
import { PeopleJoinLeaveChart } from "@/components/people-home/people-studio-chart";
import { PeopleStudioFilterBar } from "@/components/people-home/people-studio-filters";
import { PeopleHomeRetry } from "@/components/people-home/people-home-retry";
import { normalizeLocale } from "@/i18n/locale";
import type { AuthSession } from "@/lib/require-auth";
import type { Ymd } from "@/lib/calendar-time";
import { formatPercent, formatVnd, formatYmd } from "@/lib/finance/finance-format";
import { cn } from "@/lib/utils";
import { loadPeopleStudio, withPeopleSection, type SearchParamsRecord } from "@/lib/hr/people-home";
import { canSeePeoplePayroll, loadPeoplePayroll } from "@/lib/hr/people-payroll";
import { monthOfYmd, STUDIO_ANCHOR, studioKpiHrefs, type PeopleStudio } from "@/lib/hr/people-studio-model";

// Tab Tổng quan People Studio (OGS-417) — server component, trang đã kiểm vai (canOpenPeopleHomeFor) trước khi dựng. Thanh lọc, 5 ô KPI,
// biểu đồ, cảnh báo dùng chung 1 lần đọc (cache theo lượt dựng trang). Khối Chi phí nhân sự đọc riêng và CHỈ vẽ khi người xem có quyền
// lương (canSeePeoplePayroll — kiểm ở máy chủ, không có quyền thì không đọc số FIN). Thiếu dữ liệu ghi "Chưa có dữ liệu", không hiện 0.

const NS = "components.peopleHome.studio";
const ROW =
  "flex min-w-0 items-center gap-3 rounded-lg px-2 py-2 -mx-2 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50";
const KPI_LINK =
  "block min-w-0 rounded-xl transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50";

interface StudioProps {
  session: AuthSession;
  params: SearchParamsRecord;
  today: Ymd;
}

/** 1 lần đọc / lượt dựng trang (thanh lọc, KPI, biểu đồ, cảnh báo, tháng của khối lương). */
const studioOf = cache((session: AuthSession, params: SearchParamsRecord, today: Ymd) =>
  withPeopleSection("studio", () => loadPeopleStudio(session, params, today)),
);

function Card({
  title,
  icon,
  hint,
  id,
  card,
  children,
}: {
  title: string;
  icon: ReactNode;
  hint?: string;
  id?: string;
  card: string;
  children: ReactNode;
}) {
  return (
    <section id={id} data-people-card={card} aria-label={title} className="flex min-w-0 scroll-mt-20 flex-col rounded-xl border border-os-line bg-os-surface p-5">
      <header className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <h2 className="flex min-w-0 items-center gap-2 text-[16px] font-semibold leading-snug text-os-ink">
          <span className="shrink-0 text-os-muted">{icon}</span>
          <span className="min-w-0">{title}</span>
        </h2>
        {hint && <span className="text-[12px] text-os-muted">{hint}</span>}
      </header>
      <div className="min-w-0 flex-1">{children}</div>
    </section>
  );
}

function NoData({ text }: { text: string }) {
  return (
    <p data-screen-state="empty" className="rounded-lg border border-dashed border-os-line px-3 py-6 text-center text-[13px] text-os-muted">
      {text}
    </p>
  );
}

function Bone({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-slate-200/70 motion-reduce:animate-none", className)} />;
}

// ---------- Cả phần (thanh lọc + KPI + biểu đồ + cảnh báo) ----------

export async function PeopleStudioSection(props: StudioProps) {
  const section = await studioOf(props.session, props.params, props.today);
  if (section.status === "error") return <PeopleHomeRetry />;
  const { studio, options } = section.data;
  return (
    <div data-people-studio className="min-w-0 space-y-[var(--os-block-gap)]">
      <PeopleStudioFilterBar
        value={studio.filters}
        months={options.months}
        departments={options.departments}
        currentMonth={monthOfYmd(props.today)}
      />
      <StudioKpis studio={studio} />
      <div className="grid min-w-0 gap-[var(--os-block-gap)] md:grid-cols-2">
        <DepartmentChart studio={studio} />
        <JobTitleChart studio={studio} />
        <JoinLeaveCard studio={studio} />
        <CapacityCard />
      </div>
      <StudioAlerts studio={studio} />
    </div>
  );
}

// ---------- 5 ô KPI ----------

function KpiLink({ href, children }: { href: string; children: ReactNode }) {
  return href.startsWith("#") ? (
    <a href={href} className={KPI_LINK}>
      {children}
    </a>
  ) : (
    <Link href={href} className={KPI_LINK}>
      {children}
    </Link>
  );
}

const Num = ({ value }: { value: number }) => <span className="tabular-nums">{value}</span>;

async function StudioKpis({ studio }: { studio: PeopleStudio }) {
  const t = await getTranslations(`${NS}.kpi`);
  const href = studioKpiHrefs(studio.filters);
  const k = studio.kpis;
  return (
    <div data-people-kpis>
      <KpiGrid cols={5}>
        <KpiLink href={href.headcount}>
          <KpiCard
            label={t("headcount")}
            value={
              <span className="tabular-nums">
                {k.headcount.actual}
                <span className="text-[15px] font-medium text-os-muted"> / —</span>
              </span>
            }
            hint={t("headcountHint")}
          />
        </KpiLink>
        <KpiLink href={href.active}>
          <KpiCard label={t("active")} value={<Num value={k.active} />} hint={t("activeHint")} />
        </KpiLink>
        <KpiLink href={href.contracts}>
          <KpiCard label={t("contracts")} value={<Num value={k.contractsExpiring} />} hint={t("contractsHint")} danger={k.contractsExpiring > 0} />
        </KpiLink>
        <KpiLink href={href.tasks}>
          <KpiCard label={t("tasks")} value={<Num value={k.hrTasksOpen} />} hint={t("tasksHint")} />
        </KpiLink>
        <KpiLink href={href.attendance}>
          <KpiCard
            label={t("attendance")}
            value={<Num value={k.attendancePending.total} />}
            hint={t("attendanceHint", { ot: k.attendancePending.ot, corrections: k.attendancePending.corrections })}
          />
        </KpiLink>
      </KpiGrid>
    </div>
  );
}

// ---------- Biểu đồ ----------

async function DepartmentChart({ studio }: { studio: PeopleStudio }) {
  const t = await getTranslations(NS);
  const tHome = await getTranslations("components.peopleHome");
  const bars: PeopleChartBar[] = studio.charts.byDepartment.map((d) => ({
    key: d.departmentId ?? "none",
    label: d.departmentId ? (d.name ?? "—") : tHome("byDepartment.noDepartment"),
    count: d.actual,
    muted: !d.departmentId,
  }));
  return (
    <Card card="studio-department" title={t("charts.department")} icon={<BarChart3 size={16} aria-hidden />}>
      {bars.length === 0 ? <NoData text={t("charts.empty")} /> : <PeopleHomeChart bars={bars} chart="department" />}
      <p className="mt-2 text-[12px] text-os-muted">{t("charts.departmentPlan")}</p>
    </Card>
  );
}

async function JobTitleChart({ studio }: { studio: PeopleStudio }) {
  const t = await getTranslations(NS);
  const bars: PeopleChartBar[] = studio.charts.byJobTitle.map((j) => ({
    key: j.jobTitleId ?? "none",
    label: j.jobTitleId ? (j.name ?? "—") : t("charts.noJobTitle"),
    count: j.count,
    muted: !j.jobTitleId,
  }));
  return (
    <Card card="studio-job-title" title={t("charts.jobTitle")} icon={<Briefcase size={16} aria-hidden />}>
      {bars.length === 0 ? <NoData text={t("charts.empty")} /> : <PeopleHomeChart bars={bars} chart="jobTitle" />}
    </Card>
  );
}

async function JoinLeaveCard({ studio }: { studio: PeopleStudio }) {
  const t = await getTranslations(NS);
  return (
    <Card card="studio-join-leave" title={t("charts.joinLeave")} hint={t("charts.joinLeaveHint")} icon={<TrendingUp size={16} aria-hidden />}>
      <PeopleJoinLeaveChart rows={studio.charts.joinLeave} />
      <p className="mt-2 text-[12px] text-os-muted">{t("charts.joinLeaveNote")}</p>
    </Card>
  );
}

async function CapacityCard() {
  const t = await getTranslations(NS);
  return (
    <Card card="studio-capacity" title={t("charts.capacity")} icon={<Gauge size={16} aria-hidden />}>
      <NoData text={t("charts.capacityEmpty")} />
    </Card>
  );
}

// ---------- Cảnh báo ----------

function AlertBlock({ title, count, id, children }: { title: string; count?: number; id?: string; children: ReactNode }) {
  return (
    <div id={id} data-people-alert={id ?? title} className="min-w-0 scroll-mt-20 rounded-lg border border-os-line p-3">
      <h3 className="mb-2 flex min-w-0 items-center justify-between gap-2 text-[14px] font-semibold text-os-ink">
        <span className="min-w-0">{title}</span>
        {count !== undefined && count > 0 && (
          <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[12px] font-semibold tabular-nums text-amber-700">{count}</span>
        )}
      </h3>
      {children}
    </div>
  );
}

const Muted = ({ children }: { children: ReactNode }) => <p className="text-[13px] text-os-muted">{children}</p>;

async function StudioAlerts({ studio }: { studio: PeopleStudio }) {
  const t = await getTranslations(`${NS}.alerts`);
  const tContract = await getTranslations("common.contractType");
  const locale = normalizeLocale(await getLocale());
  const a = studio.alerts;
  return (
    <Card card="studio-alerts" title={t("title")} icon={<AlertTriangle size={16} aria-hidden />}>
      <div className="grid min-w-0 gap-3 md:grid-cols-2 xl:grid-cols-3">
        <AlertBlock title={t("overload")}>
          <Muted>{t("overloadEmpty")}</Muted>
        </AlertBlock>
        <AlertBlock title={t("understaffed")} count={a.understaffed.emptyDepartments.length}>
          {a.understaffed.emptyDepartments.length === 0 ? (
            <Muted>{t("understaffedNone")}</Muted>
          ) : (
            <>
              <Muted>{t("understaffedNote")}</Muted>
              <ul className="mt-1.5 flex flex-wrap gap-1.5">
                {a.understaffed.emptyDepartments.map((d) => (
                  <li key={d.id} className="max-w-full truncate rounded-md bg-slate-100 px-2 py-0.5 text-[12px] text-os-ink" title={d.name}>
                    {d.name}
                  </li>
                ))}
              </ul>
            </>
          )}
        </AlertBlock>
        <AlertBlock title={t("contracts")} count={a.contractsExpiring.length} id={STUDIO_ANCHOR.contracts}>
          {a.contractsExpiring.length === 0 ? (
            <Muted>{t("contractsEmpty")}</Muted>
          ) : (
            <ul className="max-h-[280px] space-y-0.5 overflow-y-auto">
              {a.contractsExpiring.map((c) => (
                <li key={c.employeeId} className="min-w-0">
                  <Link href={c.href} className={ROW}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium text-os-ink" title={c.name}>
                        {c.name}
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] text-os-muted">
                        {t("contractEnd", { type: tContract(c.type), date: formatYmd(c.endDate, locale) })}
                      </span>
                    </span>
                    <span className="shrink-0 text-[12px] font-medium text-amber-700">
                      {c.inDays === 0 ? t("homNay") : t("conNgay", { days: c.inDays })}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </AlertBlock>
        <AlertBlock title={t("onboarding")}>
          <Muted>{t("onboardingEmpty")}</Muted>
        </AlertBlock>
        <AlertBlock title={t("offboarding")} count={a.offboarding.length}>
          {a.offboarding.length === 0 ? (
            <Muted>{t("offboardingEmpty")}</Muted>
          ) : (
            <ul className="max-h-[280px] space-y-0.5 overflow-y-auto">
              {a.offboarding.map((o) => (
                <li key={o.employeeId} className="min-w-0">
                  <Link href={o.href} className={ROW}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium text-os-ink" title={o.name}>
                        {o.name}
                      </span>
                      {o.resignedOn && (
                        <span className="mt-0.5 block truncate text-[12px] text-os-muted">{t("resignedOn", { date: formatYmd(o.resignedOn, locale) })}</span>
                      )}
                    </span>
                    <span className="shrink-0 text-[12px] font-medium tabular-nums text-os-muted">
                      {t("offboardingProgress", { done: o.done, total: o.total })}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </AlertBlock>
      </div>
    </Card>
  );
}

// ---------- Khối Chi phí nhân sự (chỉ người có quyền lương) ----------

export async function PeoplePayrollCard(props: StudioProps) {
  // Kiểm quyền ở máy chủ TRƯỚC khi đọc gì: không có quyền → không vẽ khối (không có khung, không có số).
  if (!(await canSeePeoplePayroll(props.session))) return null;
  const [t, tStudio] = await Promise.all([getTranslations(`${NS}.payroll`), getTranslations(NS)]);
  const locale = normalizeLocale(await getLocale());
  const studio = await studioOf(props.session, props.params, props.today);
  const month = studio.status === "ok" ? studio.data.studio.filters.month : monthOfYmd(props.today);
  const section = await withPeopleSection("payroll", async () => {
    const data = await loadPeoplePayroll(props.session, month);
    if (!data) throw new Error("payroll_forbidden");
    return data;
  });
  const [y, m] = month.split("-");
  const noData = <span className="text-[15px] font-medium text-os-muted">{tStudio("noData")}</span>;
  return (
    <Card card="studio-payroll" title={t("title")} hint={t("month", { month: m, year: y })} icon={<Wallet size={16} aria-hidden />}>
      {section.status === "error" ? (
        <PeopleHomeRetry />
      ) : (
        <>
          <KpiGrid cols={3}>
            <KpiCard label={t("staffCost")} value={section.data.staffCost === null ? noData : <span className="tabular-nums">{formatVnd(section.data.staffCost, locale)}</span>} />
            <KpiCard label={t("revenue")} value={section.data.revenue === null ? noData : <span className="tabular-nums">{formatVnd(section.data.revenue, locale)}</span>} />
            <KpiCard
              label={t("ratio")}
              value={section.data.ratioPct === null ? noData : <span className="tabular-nums">{formatPercent(section.data.ratioPct / 100, locale)}</span>}
            />
          </KpiGrid>
          <p className="mt-3 text-[12px] text-os-muted">{t("note")}</p>
        </>
      )}
    </Card>
  );
}

// ---------- Khung xương ----------

export async function PeopleStudioSkeleton() {
  const t = await getTranslations(NS);
  return (
    <div role="status" aria-busy="true" data-screen-state="loading" className="min-w-0 space-y-[var(--os-block-gap)]">
      <span className="sr-only">{(await getTranslations("components.peopleHome"))("dangTai")}</span>
      <div className="rounded-xl border border-os-line bg-os-surface p-3">
        <div className="flex flex-wrap gap-2">
          {[0, 1, 2].map((i) => (
            <Bone key={i} className="h-8 w-36" />
          ))}
        </div>
      </div>
      <KpiGrid cols={5}>
        {(["headcount", "active", "contracts", "tasks", "attendance"] as const).map((k) => (
          <div key={k} className="min-w-0 space-y-3 rounded-xl border border-os-line bg-os-surface p-5">
            <p className="truncate text-[13px] font-medium text-os-muted">{t(`kpi.${k}`)}</p>
            <Bone className="ml-auto h-7 w-16" />
            <Bone className="h-3 w-2/3" />
          </div>
        ))}
      </KpiGrid>
      <div className="grid min-w-0 gap-[var(--os-block-gap)] md:grid-cols-2">
        {[0, 1].map((i) => (
          <div key={i} className="space-y-3 rounded-xl border border-os-line bg-os-surface p-5">
            <Bone className="h-4 w-1/2" />
            <Bone className="h-32 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
