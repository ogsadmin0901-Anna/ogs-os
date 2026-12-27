import Link from "next/link";
import type { ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { BookOpen, Building2, CalendarCheck, Megaphone, Target } from "lucide-react";
import { MoneyText, StatusChip, type StatusTone } from "@/components/os/os-ui";
import { HomeCardRetry } from "@/components/home/home-card-retry";
import { normalizeLocale } from "@/i18n/locale";
import type { AuthSession } from "@/lib/require-auth";
import { vnYmd, type Ymd } from "@/lib/calendar-time";
import { formatVnd, formatYmd } from "@/lib/finance/finance-format";
import { MY_WORK_HREF } from "@/lib/app-shell/app-nav-model";
import { V63_HREF } from "@/lib/app-shell/v63-nav-model";
import { cn } from "@/lib/utils";
import { formatSalesPct, salesTargetCan } from "@/lib/crm/brand-sales-target-model";
import {
  canViewContractValue,
  loadHomeBrandNmv,
  loadHomeCustomers,
  loadHomeNotices,
  loadHomeOnboarding,
  loadTodayTasks,
  withSection,
} from "@/lib/home/manager-staff-home";
import { showBrandNmvCard, type HomeSection } from "@/lib/home/manager-staff-home-model";

// 4 thẻ Trang chủ Manager / Staff (W02 — OGS-196). Server component: mỗi thẻ tự tải dữ liệu của mình (trang bọc từng thẻ trong
// <Suspense fallback={<HomeCardSkeleton/>}>) → mỗi thẻ có khung xương riêng, thẻ lỗi chỉ thẻ đó báo lỗi + Thử lại. Trang đã kiểm vai
// (canOpenHome) trước khi dựng thẻ nào. Chữ dài cắt "…" (truncate + min-w-0) để không tràn ở 390px.

const NS = "components.home";
const LINK = "shrink-0 text-[13px] font-medium text-os-accent hover:underline";
const ROW = "flex min-w-0 items-center gap-3 rounded-lg px-2 py-2 -mx-2 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50";

type CardKey = "tasks" | "customers" | "notices" | "onboarding" | "brandNmv";

const ICON: Record<CardKey, ReactNode> = {
  tasks: <CalendarCheck size={16} aria-hidden />,
  customers: <Building2 size={16} aria-hidden />,
  notices: <Megaphone size={16} aria-hidden />,
  onboarding: <BookOpen size={16} aria-hidden />,
  brandNmv: <Target size={16} aria-hidden />,
};

/** Khung 1 thẻ: tiêu đề + link góc phải + nội dung. */
function HomeCard({ card, title, action, children }: { card: CardKey; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section data-home-card={card} aria-label={title} className="flex min-w-0 flex-col rounded-xl border border-os-line bg-os-surface p-5">
      <header className="mb-3 flex min-w-0 items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2 text-[16px] font-semibold leading-snug text-os-ink">
          <span className="shrink-0 text-os-muted">{ICON[card]}</span>
          <span className="truncate">{title}</span>
        </h2>
        {action}
      </header>
      <div className="min-w-0 flex-1">{children}</div>
    </section>
  );
}

/** Trống riêng của 1 thẻ. */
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

/** Đang tải 1 thẻ: tiêu đề thật + khung xương các dòng, không có số. */
export async function HomeCardSkeleton({ card }: { card: CardKey }) {
  const t = await getTranslations(NS);
  return (
    <HomeCard card={card} title={t(`${card}.title`)}>
      <div role="status" aria-busy="true" data-screen-state="loading" className="space-y-3">
        <span className="sr-only">{t("dangTai")}</span>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="flex-1 space-y-1.5">
              <Bone className="h-3.5 w-2/3" />
              <Bone className="h-3 w-1/3" />
            </div>
            <Bone className="h-3.5 w-16" />
          </div>
        ))}
      </div>
    </HomeCard>
  );
}

/** Thẻ lỗi hoặc nội dung. */
function sectionBody<T>(section: HomeSection<T>, render: (data: T) => ReactNode): ReactNode {
  return section.status === "ok" ? render(section.data) : <HomeCardRetry />;
}

// ---------- Việc hôm nay ----------

const STATUS_TONE: Record<string, StatusTone> = { TODO: "gray", IN_PROGRESS: "green", IN_REVIEW: "yellow", BLOCKED: "red" };
const STATUS_KEYS = ["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED", "DONE", "CANCELLED"] as const;
const DAY_MS = 86_400_000;

export async function TodayTasksCard({ session, today, now }: { session: AuthSession; today: Ymd; now: Date }) {
  const t = await getTranslations(NS);
  const section = await withSection("tasks", () => loadTodayTasks(session, today, now));
  return (
    <HomeCard
      card="tasks"
      title={t("tasks.title")}
      action={
        <Link href={MY_WORK_HREF} className={LINK}>
          {t("xemTatCa")}
        </Link>
      }
    >
      {sectionBody(section, (rows) =>
        rows.length === 0 ? (
          <CardEmpty text={t("tasks.empty")} />
        ) : (
          <ul className="space-y-0.5">
            {rows.map((r) => {
              const late = Math.round((Date.parse(today) - Date.parse(r.deadline)) / DAY_MS);
              const status = (STATUS_KEYS as readonly string[]).includes(r.status) ? t(`status.${r.status}`) : r.status;
              return (
                <li key={r.href} className="min-w-0">
                  <Link href={r.href} className={ROW}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium text-os-ink" title={r.title}>
                        {r.title}
                      </span>
                      <span className="mt-0.5 flex min-w-0 items-center gap-2 text-[12px]">
                        {r.code && <span className="shrink-0 font-mono text-os-muted">{r.code}</span>}
                        <span className={cn("truncate", r.overdue ? "font-medium text-os-danger" : "text-os-muted")}>
                          {r.overdue ? t("tasks.quaHan", { days: late }) : t("tasks.homNay")}
                        </span>
                      </span>
                    </span>
                    <span className="max-w-[45%] shrink-0">
                      <StatusChip label={status} tone={STATUS_TONE[r.status] ?? "gray"} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ),
      )}
    </HomeCard>
  );
}

// ---------- Khách và dự án của tôi ----------

export async function MyCustomersCard({ session }: { session: AuthSession }) {
  const t = await getTranslations(NS);
  const locale = normalizeLocale(await getLocale());
  const section = await withSection("customers", async () => loadHomeCustomers(session, await canViewContractValue(session.user.id)));
  return (
    <HomeCard
      card="customers"
      title={t("customers.title")}
      action={
        <Link href={V63_HREF.clients} className={LINK}>
          {t("xemTatCa")}
        </Link>
      }
    >
      {sectionBody(section, (rows) =>
        rows.length === 0 ? (
          <CardEmpty text={t("customers.empty")} />
        ) : (
          <ul className="space-y-0.5">
            {rows.map((c) => (
              <li key={c.id} className="min-w-0">
                <Link href={c.href} className={ROW}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-os-ink" title={c.name}>
                      {c.name}
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] text-os-muted">{t("customers.soDuAn", { count: c.projectCount })}</span>
                  </span>
                  {c.contractValue !== null && (
                    <span className="max-w-[50%] shrink-0 text-right">
                      <span className="block text-[11px] text-os-muted">{t("customers.giaTriHd")}</span>
                      <MoneyText value={`${formatVnd(c.contractValue, locale)} ₫`} className="block truncate text-[14px] font-semibold text-os-ink" />
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        ),
      )}
    </HomeCard>
  );
}

// ---------- Thông báo công ty ----------

export async function CompanyNoticesCard({ userId }: { userId: string }) {
  const t = await getTranslations(NS);
  const locale = normalizeLocale(await getLocale());
  const section = await withSection("notices", () => loadHomeNotices(userId));
  const canOpenHub = section.status === "ok" && section.data.canOpenHub;
  return (
    <HomeCard
      card="notices"
      title={t("notices.title")}
      action={
        canOpenHub ? (
          <Link href="/company-hub" data-home-open-hub className={LINK}>
            {t("notices.moHub")}
          </Link>
        ) : undefined
      }
    >
      {sectionBody(section, ({ items }) =>
        items.length === 0 ? (
          <CardEmpty text={t("notices.empty")} />
        ) : (
          <ul className="space-y-0.5">
            {items.map((n) => (
              <li key={`${n.tab}-${n.id}`} className="min-w-0">
                <Link href={n.href} className={ROW}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-os-ink" title={n.title}>
                      {n.title}
                    </span>
                    <span className="mt-0.5 flex min-w-0 items-center gap-2 text-[12px] text-os-muted">
                      <span className="truncate">{t(`notices.tab.${n.tab}`)}</span>
                      <span aria-hidden>·</span>
                      <span className="shrink-0">{formatYmd(vnYmd(new Date(n.updatedAt)), locale)}</span>
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ),
      )}
    </HomeCard>
  );
}

// ---------- Bắt đầu với OS ----------

export async function OnboardingCard({ userId }: { userId: string }) {
  const t = await getTranslations(NS);
  const section = await withSection("onboarding", () => loadHomeOnboarding(userId));
  return (
    <HomeCard card="onboarding" title={t("onboarding.title")}>
      {sectionBody(section, (o) => {
        const rows =
          o.kind === "hub"
            ? o.items.map((i) => ({ key: i.id, href: i.href, title: i.title, hint: null as string | null }))
            : o.steps.map((s) => ({ key: s.key, href: s.href, title: t(`onboarding.steps.${s.key}.title`), hint: t(`onboarding.steps.${s.key}.hint`) }));
        return (
          <ol className="space-y-0.5">
            {rows.map((r, i) => (
              <li key={r.key} className="min-w-0">
                <Link href={r.href} className={ROW}>
                  <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-os-line text-[12px] font-semibold text-os-muted">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-os-ink" title={r.title}>
                      {r.title}
                    </span>
                    {r.hint && <span className="mt-0.5 block truncate text-[12px] text-os-muted">{r.hint}</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        );
      })}
    </HomeCard>
  );
}

// ---------- Mục tiêu NMV của Nhãn (OGS-213) ----------

/**
 * Mỗi Nhãn người xem được xem có mục tiêu NMV năm nay: mục tiêu / thực tế / % tháng này + % lũy kế (số khớp tab Mục tiêu GMV/NMV). Bấm 1
 * dòng mở tab đó của Nhãn. NMV là doanh thu của khách trên sàn — không ẩn theo quyền tiền OGS-170.
 * OGS-293: không có Nhãn nào và người xem không nhập được mục tiêu → ẩn cả thẻ.
 */
export async function BrandNmvCard({ session, now }: { session: AuthSession; now: Date }) {
  const t = await getTranslations(NS);
  const locale = normalizeLocale(await getLocale());
  const section = await withSection("brandNmv", () => loadHomeBrandNmv(session, now));
  if (!showBrandNmvCard(section, salesTargetCan(session.user.workScope).write)) return null;
  const num = (n: number | null) => (n === null ? "—" : formatVnd(n, locale));
  return (
    <HomeCard
      card="brandNmv"
      title={t("brandNmv.title")}
      action={
        <Link href={V63_HREF.clients} className={LINK}>
          {t("xemTatCa")}
        </Link>
      }
    >
      {sectionBody(section, (rows) =>
        rows.length === 0 ? (
          <CardEmpty text={t("brandNmv.empty")} />
        ) : (
          <ul className="space-y-0.5">
            {rows.map((b) => (
              <li key={b.brandId} className="min-w-0">
                <Link href={b.href} className={ROW}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-os-ink" title={b.brandName}>
                      {b.brandName}
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] text-os-muted">
                      {t("brandNmv.thangNay", { actual: num(b.actual), target: num(b.target) })}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-[14px] font-semibold tabular-nums text-os-ink">{formatSalesPct(b.monthPct, locale)}</span>
                    <span className="block text-[11px] tabular-nums text-os-muted">{t("brandNmv.luyKe", { pct: formatSalesPct(b.ytdPct, locale) })}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ),
      )}
    </HomeCard>
  );
}
