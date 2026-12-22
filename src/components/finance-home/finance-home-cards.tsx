import Link from "next/link";
import type { ReactNode } from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { ArrowLeftRight, CalendarClock, ListChecks, Minus, Plus, Repeat, TriangleAlert } from "lucide-react";
import { MoneyText, StatusChip, type StatusTone } from "@/components/os/os-ui";
import { HomeCardRetry } from "@/components/home/home-card-retry";
import { normalizeLocale, type AppLocale } from "@/i18n/locale";
import type { AuthSession } from "@/lib/require-auth";
import type { Ymd } from "@/lib/calendar-time";
import { formatVnd, formatYmd } from "@/lib/finance/finance-format";
import { formatPeriodKey } from "@/lib/hr-fin/hr-fin-model";
import { cn } from "@/lib/utils";
import {
  loadBankBalance,
  loadDueTasks,
  loadOpenTaskCount,
  loadPayableTotal,
  loadReceivableInvoicesOnce,
  loadRecurringRuns,
  withFinanceSection,
} from "@/lib/finance/finance-home";
import {
  FINANCE_HOME_ACTIONS,
  FINANCE_HOME_LINKS,
  pickAttentionInvoices,
  receivableTotal,
  type FinanceHomeActionKey,
  type FinanceHomeSection,
} from "@/lib/finance/finance-home-model";

// Trang chủ Finance (W34 — OGS-197). Server component: mỗi ô / thẻ tự tải phần của mình (trang bọc trong <Suspense> với khung xám riêng),
// phần lỗi chỉ phần đó báo lỗi + Thử lại. Trang đã kiểm vai (canOpenFinanceHomeFor) trước khi dựng phần nào. Cùng hàm đọc với
// GET /api/v1/finance-home. Tiền ghi đủ chữ số + ₫, canh phải. Chữ dài cắt "…" (truncate + min-w-0) để không tràn ở 390px.

const NS = "components.financeHome";
const LINK = "shrink-0 text-[13px] font-medium text-os-accent hover:underline";
const ROW = "flex min-w-0 items-center gap-3 rounded-lg px-2 py-2 -mx-2 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50";

const money = (n: number, locale: AppLocale) => `${formatVnd(n, locale)} ₫`;

function Bone({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-slate-200/70 motion-reduce:animate-none", className)} />;
}

// ---------- 3 nút nhanh ----------

const ACTION_ICON: Record<FinanceHomeActionKey, ReactNode> = {
  addIncome: <Plus size={15} aria-hidden />,
  addExpense: <Minus size={15} aria-hidden />,
  reconcile: <ArrowLeftRight size={15} aria-hidden />,
};

/** Hàng nút trên cùng: + Nhập Thu · + Nhập Chi · Đối soát ngân hàng (đường dẫn ở FINANCE_HOME_ACTIONS). */
export async function FinanceQuickActions() {
  const t = await getTranslations(NS);
  return (
    <nav aria-label={t("actions.label")} data-finance-home="actions" className="mb-[var(--os-block-gap)] flex flex-wrap gap-2">
      {FINANCE_HOME_ACTIONS.map((a, i) => (
        <Link
          key={a.key}
          href={a.href}
          data-action={a.key}
          className={cn(
            "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50",
            i === 0 ? "bg-os-accent text-white hover:bg-os-accent/90" : "border border-os-line bg-os-surface text-os-ink hover:bg-slate-50",
          )}
        >
          {ACTION_ICON[a.key]}
          {t(`actions.${a.key}`)}
        </Link>
      ))}
    </nav>
  );
}

// ---------- 4 ô số ----------

type StatKey = "receivable" | "payable" | "bank" | "openTasks";

/** Khung 1 ô: nhãn + số canh phải (tabular) + dòng ghi chú. */
function StatTile({ stat, label, children }: { stat: StatKey; label: string; children: ReactNode }) {
  return (
    <section data-finance-stat={stat} aria-label={label} className="min-w-0 rounded-xl border border-os-line bg-os-surface p-5">
      <h2 className="truncate text-[13px] font-medium text-os-muted">{label}</h2>
      {children}
    </section>
  );
}

function StatValue({ value }: { value: string }) {
  return (
    <p className="mt-2 text-right text-[26px] font-semibold leading-tight tabular-nums text-os-ink">
      <MoneyText value={value} unitClassName="text-[16px]" />
    </p>
  );
}

function StatHint({ children }: { children: ReactNode }) {
  return <div className="mt-1 text-[12px] text-os-muted">{children}</div>;
}

/** Đang tải 1 ô: nhãn thật + khung xám, không có số. */
export async function StatSkeleton({ stat }: { stat: StatKey }) {
  const t = await getTranslations(NS);
  return (
    <StatTile stat={stat} label={t(`stats.${stat}`)}>
      <div role="status" aria-busy="true" data-screen-state="loading" className="mt-2 space-y-2">
        <span className="sr-only">{t("dangTai")}</span>
        <Bone className="ml-auto h-7 w-36" />
        <Bone className="h-3 w-2/3" />
      </div>
    </StatTile>
  );
}

function statBody<T>(section: FinanceHomeSection<T>, render: (data: T) => ReactNode): ReactNode {
  return section.status === "ok" ? render(section.data) : <HomeCardRetry />;
}

export async function ReceivableStat({ asOf }: { asOf: Ymd }) {
  const t = await getTranslations(NS);
  const locale = normalizeLocale(await getLocale());
  const section = await withFinanceSection("receivable", async () => receivableTotal(await loadReceivableInvoicesOnce(asOf)));
  return (
    <StatTile stat="receivable" label={t("stats.receivable")}>
      {statBody(section, (amount) => (
        <>
          <StatValue value={money(amount, locale)} />
          <StatHint>{t("stats.receivableHint", { date: formatYmd(asOf, locale) })}</StatHint>
        </>
      ))}
    </StatTile>
  );
}

export async function PayableStat({ asOf }: { asOf: Ymd }) {
  const t = await getTranslations(NS);
  const locale = normalizeLocale(await getLocale());
  const section = await withFinanceSection("payable", () => loadPayableTotal(asOf));
  return (
    <StatTile stat="payable" label={t("stats.payable")}>
      {statBody(section, (amount) => (
        <>
          <StatValue value={money(amount, locale)} />
          <StatHint>{t("stats.payableHint", { date: formatYmd(asOf, locale) })}</StatHint>
        </>
      ))}
    </StatTile>
  );
}

export async function BankStat({ asOf }: { asOf: Ymd }) {
  const t = await getTranslations(NS);
  const locale = normalizeLocale(await getLocale());
  const section = await withFinanceSection("bank", () => loadBankBalance(asOf));
  return (
    <StatTile stat="bank" label={t("stats.bank")}>
      {statBody(section, (b) => (
        <>
          <StatValue value={money(b.total, locale)} />
          <StatHint>
            {!b.hasStatement ? (
              t("stats.chuaCoSaoKe")
            ) : (
              <ul className="space-y-0.5">
                {b.accounts.map((a) => (
                  <li key={a.account ?? ""} className="flex min-w-0 items-baseline justify-between gap-2">
                    <span className="truncate" title={a.account ?? undefined}>
                      {a.account ?? t("stats.chuaGhiTaiKhoan")}
                    </span>
                    <MoneyText value={money(a.balance, locale)} className="shrink-0 text-right text-os-ink" unitClassName="text-[10px]" />
                  </li>
                ))}
              </ul>
            )}
          </StatHint>
        </>
      ))}
    </StatTile>
  );
}

export async function OpenTasksStat({ session }: { session: AuthSession }) {
  const t = await getTranslations(NS);
  const locale = normalizeLocale(await getLocale());
  const section = await withFinanceSection("openTasks", () => loadOpenTaskCount(session));
  return (
    <StatTile stat="openTasks" label={t("stats.openTasks")}>
      {statBody(section, (count) => (
        <>
          <StatValue value={formatVnd(count, locale)} />
          <StatHint>{t("stats.openTasksHint")}</StatHint>
        </>
      ))}
    </StatTile>
  );
}

// ---------- 3 thẻ danh sách ----------

type CardKey = "dueTasks" | "attention" | "recurring";

const CARD_ICON: Record<CardKey, ReactNode> = {
  dueTasks: <ListChecks size={16} aria-hidden />,
  attention: <TriangleAlert size={16} aria-hidden />,
  recurring: <Repeat size={16} aria-hidden />,
};

/** Khung 1 thẻ: tiêu đề + link góc phải + nội dung. */
function ListCard({ card, title, action, children }: { card: CardKey; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section data-finance-card={card} aria-label={title} className="flex min-w-0 flex-col rounded-xl border border-os-line bg-os-surface p-5">
      <header className="mb-3 flex min-w-0 items-center justify-between gap-2">
        <h2 className="flex min-w-0 items-center gap-2 text-[16px] font-semibold leading-snug text-os-ink">
          <span className="shrink-0 text-os-muted">{CARD_ICON[card]}</span>
          <span className="truncate">{title}</span>
        </h2>
        {action}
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

/** Đang tải 1 thẻ: tiêu đề thật + khung xám các dòng. */
export async function CardSkeleton({ card }: { card: CardKey }) {
  const t = await getTranslations(NS);
  return (
    <ListCard card={card} title={t(`${card}.title`)}>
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
    </ListCard>
  );
}

const STATUS_TONE: Record<string, StatusTone> = { TODO: "gray", IN_PROGRESS: "green", IN_REVIEW: "yellow", BLOCKED: "red" };
const STATUS_KEYS = ["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED", "DONE", "CANCELLED"] as const;

export async function DueTasksCard({ session, today }: { session: AuthSession; today: Ymd }) {
  const [t, tStatus] = await Promise.all([getTranslations(NS), getTranslations("common.workStatusHrFin")]);
  const locale = normalizeLocale(await getLocale());
  const section = await withFinanceSection("dueTasks", () => loadDueTasks(session, today));
  return (
    <ListCard
      card="dueTasks"
      title={t("dueTasks.title")}
      action={
        <Link href={FINANCE_HOME_LINKS.tasks} className={LINK}>
          {t("xemTatCa")}
        </Link>
      }
    >
      {statBody(section, (rows) =>
        rows.length === 0 ? (
          <CardEmpty text={t("chuaCoDuLieu")} />
        ) : (
          <ul className="space-y-0.5">
            {rows.map((r) => {
              const status = (STATUS_KEYS as readonly string[]).includes(r.status) ? tStatus(r.status) : r.status;
              const body = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-os-ink" title={r.title}>
                      {r.title}
                    </span>
                    <span className="mt-0.5 flex min-w-0 items-center gap-2 text-[12px] text-os-muted">
                      {r.code && <span className="shrink-0 font-mono">{r.code}</span>}
                      <span className="flex min-w-0 items-center gap-1 truncate">
                        <CalendarClock size={12} aria-hidden className="shrink-0" />
                        {r.deadline === today ? t("dueTasks.homNay") : t("dueTasks.han", { date: formatYmd(r.deadline, locale) })}
                      </span>
                    </span>
                  </span>
                  <span className="max-w-[45%] shrink-0">
                    <StatusChip label={status} tone={STATUS_TONE[r.status] ?? "gray"} />
                  </span>
                </>
              );
              return (
                <li key={r.id} className="min-w-0">
                  {r.href ? (
                    <Link href={r.href} className={ROW}>
                      {body}
                    </Link>
                  ) : (
                    <div className={ROW}>{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        ),
      )}
    </ListCard>
  );
}

export async function AttentionInvoicesCard({ asOf, today }: { asOf: Ymd; today: Ymd }) {
  const t = await getTranslations(NS);
  const locale = normalizeLocale(await getLocale());
  const section = await withFinanceSection("attention", async () => pickAttentionInvoices(await loadReceivableInvoicesOnce(asOf), today));
  return (
    <ListCard
      card="attention"
      title={t("attention.title")}
      action={
        <Link href={FINANCE_HOME_LINKS.invoices} className={LINK}>
          {t("xemTatCa")}
        </Link>
      }
    >
      {statBody(section, (rows) =>
        rows.length === 0 ? (
          <CardEmpty text={t("chuaCoDuLieu")} />
        ) : (
          <ul className="space-y-0.5">
            {rows.map((r) => (
              <li key={r.id} className="min-w-0">
                <Link href={r.href} className={ROW}>
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-baseline gap-2">
                      <span className="shrink-0 font-mono text-[13px] font-medium text-os-ink">{r.code}</span>
                      {r.invoiceNo && <span className="truncate text-[12px] text-os-muted">{t("attention.soHd", { no: r.invoiceNo })}</span>}
                    </span>
                    <span className="mt-0.5 block truncate text-[13px] text-os-ink-soft" title={r.customerName ?? undefined}>
                      {r.customerName ?? t("attention.chuaGanKhach")}
                    </span>
                    <span className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5 text-[12px] text-os-muted">
                      <span className={cn("shrink-0", r.overdue && "font-medium text-os-danger")}>{t("attention.han", { date: formatYmd(r.dueDate, locale) })}</span>
                      <StatusChip label={r.overdue ? t("attention.quaHan") : t("attention.sapDenHan")} tone={r.overdue ? "red" : "yellow"} />
                      {r.partial && <StatusChip label={t("attention.thuMotPhan")} tone="blue" />}
                    </span>
                  </span>
                  <span className="max-w-[45%] shrink-0 text-right">
                    <span className="block text-[11px] text-os-muted">{t("attention.conThieu")}</span>
                    <MoneyText value={money(r.outstanding, locale)} className="block truncate text-[14px] font-semibold text-os-ink" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ),
      )}
    </ListCard>
  );
}

export async function RecurringCard({ session, today }: { session: AuthSession; today: Ymd }) {
  const t = await getTranslations(NS);
  const locale = normalizeLocale(await getLocale());
  const section = await withFinanceSection("recurring", () => loadRecurringRuns(session, today));
  return (
    <ListCard card="recurring" title={t("recurring.title")}>
      {statBody(section, (rows) =>
        rows.length === 0 ? (
          <CardEmpty text={t("chuaCoDuLieu")} />
        ) : (
          <ul className="space-y-0.5">
            {rows.map((r) => {
              const body = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium text-os-ink" title={r.name}>
                      {r.name}
                    </span>
                    <span className="mt-0.5 block truncate text-[12px] text-os-muted">{t("recurring.ky", { period: formatPeriodKey(r.periodKey) })}</span>
                  </span>
                  <span className={cn("shrink-0 text-right text-[13px] tabular-nums", r.dueDate < today ? "text-os-muted" : "font-medium text-os-ink")}>
                    {formatYmd(r.dueDate, locale)}
                  </span>
                </>
              );
              return (
                <li key={`${r.templateId}:${r.periodKey}`} className="min-w-0">
                  {r.href ? (
                    <Link href={r.href} className={ROW}>
                      {body}
                    </Link>
                  ) : (
                    <div className={ROW}>{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        ),
      )}
    </ListCard>
  );
}
