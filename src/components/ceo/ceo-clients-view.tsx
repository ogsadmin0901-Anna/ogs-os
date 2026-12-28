import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { KpiCard, MoneyText, SectionCard } from "@/components/os/os-ui";
import { cn } from "@/lib/utils";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { formatBizValue } from "@/lib/ceo/goal-business-model";
import { formatOneDecimal } from "@/lib/ceo/ceo-goal-cards-model";
import { fmtYmd } from "@/lib/ceo/ceo-ops-model";
import { NO_CLIENT_STATUS, type ClientPortfolio, type ClientRowKey, type ContributionSlice, type PipelinePoint } from "@/lib/ceo/ceo-clients-model";
import { CeoClientsTable } from "@/components/ceo/ceo-clients-table";

// Tab 4 «Danh mục khách hàng» (OGS-190 → OGS-341) — phần HIỂN THỊ (trang /ceo nạp dữ liệu qua ceo-clients-tab.tsx). Thứ tự spec mục 7:
// 4 thẻ KPI + Renewal / Churn «Chưa có dữ liệu» → biểu đồ (đóng góp doanh thu theo Khách / PIC / Tier, Pipeline theo bước) → bảng 5 trạng
// thái → bảng khách có lọc (ceo-clients-table.tsx). Tiền đủ chữ số, canh phải; biểu đồ là thanh ngang (không có trục rút gọn).
// Chỉ xem — không có nút tạo / sửa nào.

type Tr = ReturnType<typeof useTranslations>;

const money = (v: number, locale: BizLocale) => formatBizValue("VND", v, locale);
const pct = (ratio: number | null, locale: BizLocale) => (ratio === null ? "—" : `${formatOneDecimal(ratio * 100, locale)}%`);
const num = (n: number, locale: BizLocale) => n.toLocaleString(locale === "vi" ? "vi-VN" : "en-US");

function Muted({ children, big }: { children: ReactNode; big?: boolean }) {
  return <span className={cn("font-medium text-os-muted", big ? "text-[18px]" : "text-[12px] italic")}>{children}</span>;
}

/** Ô tiền: số đủ chữ số; không có quyền / không có số → chữ xám (không hiện 0). */
function moneyCell(v: number | null, p: ClientPortfolio, t: Tr, locale: BizLocale): ReactNode {
  if (p.money === "noPermission") return <Muted>{t("canQuyenTien")}</Muted>;
  if (v === null) return <Muted>{t("chuaCoDuLieu")}</Muted>;
  return <MoneyText value={money(v, locale)} />;
}

// ---------- KPI ----------

function Kpis({ p, locale, t }: { p: ClientPortfolio; locale: BizLocale; t: Tr }) {
  const k = p.kpis;
  const noData = <Muted big>{t("chuaCoDuLieu")}</Muted>;
  const pipelineValue = k.pipeline.value === null ? <Muted big>{t("canQuyenTien")}</Muted> : money(k.pipeline.value, locale);
  const top5 =
    p.money === "noPermission" ? (
      <Muted big>{t("canQuyenTien")}</Muted>
    ) : p.money === "error" ? (
      noData
    ) : (
      <span className="tabular-nums" data-ceo-clients-top5>
        {pct(k.top5Share, locale)}
      </span>
    );
  return (
    <section aria-label={t("kpi.aria")} className="space-y-2" data-ceo-clients-kpis>
      <div className="grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 min-[900px]:grid-cols-3 min-[1280px]:grid-cols-6">
        <KpiCard label={t("kpi.active")} value={<span className="tabular-nums">{num(k.active, locale)}</span>} hint={t("kpi.activeHint")} />
        <KpiCard label={t("kpi.khachMoi")} value={<span className="tabular-nums">{num(k.newClients, locale)}</span>} hint={t("kpi.khachMoiHint")} />
        <KpiCard label={t("kpi.pipeline")} value={pipelineValue} hint={t("kpi.pipelineHint", { count: num(k.pipeline.count, locale) })} />
        <KpiCard label={t("kpi.top5")} value={top5} hint={t("kpi.top5Hint")} />
        <KpiCard label={t("kpi.renewal")} value={noData} hint={t("kpi.chuaCoLuat")} />
        <KpiCard label={t("kpi.churn")} value={noData} hint={t("kpi.chuaCoLuat")} />
      </div>
    </section>
  );
}

// ---------- Biểu đồ ----------

function sliceLabel(s: ContributionSlice, t: Tr): string {
  if (s.kind === "other") return t("charts.khac");
  if (s.kind === "unassigned") return t("charts.chuaGanKhach");
  if (s.kind === "noPic") return t("charts.chuaCoPic");
  if (s.kind === "noTier") return t("charts.chuaCoTier");
  return s.label ?? "—";
}

function HBar({ ratio, tone = "accent" }: { ratio: number | null; tone?: "accent" | "muted" }) {
  const width = ratio === null ? 0 : Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <div className="h-2.5 overflow-hidden rounded-full bg-os-soft" aria-hidden>
      <div className={cn("h-full rounded-full", tone === "accent" ? "bg-os-accent" : "bg-os-ink/40")} style={{ width: `${width}%` }} />
    </div>
  );
}

function ContributionCard({ id, title, subtitle, slices, p, locale, t }: { id: string; title: string; subtitle: string; slices: ContributionSlice[]; p: ClientPortfolio; locale: BizLocale; t: Tr }) {
  let body: ReactNode;
  if (p.money === "noPermission") body = <p className="py-6 text-center text-[13px] text-os-muted">{t("canQuyenTien")}</p>;
  else if (p.money === "error") body = <p className="py-6 text-center text-[13px] text-os-muted">{t("chuaCoDuLieu")}</p>;
  else if (slices.length === 0)
    body = (
      <p className="py-6 text-center text-[13px] text-os-muted" data-screen-state="empty">
        {t("charts.trong")}
      </p>
    );
  else
    body = (
      <ul className="space-y-3" aria-label={title}>
        {slices.map((s) => {
          const label = sliceLabel(s, t);
          return (
            <li key={s.key} aria-label={t("charts.dongAria", { label, pct: pct(s.ratio, locale), amount: money(s.amount, locale) })} data-slice={s.kind}>
              <div className="mb-1 flex items-baseline justify-between gap-2 text-[12px]">
                <span className={cn("min-w-0 truncate", s.kind === "item" ? "font-medium text-os-ink" : "text-os-muted")}>{label}</span>
                <span className="shrink-0 tabular-nums text-os-muted">{pct(s.ratio, locale)}</span>
              </div>
              <HBar ratio={s.ratio} tone={s.kind === "item" ? "accent" : "muted"} />
              <p className="mt-0.5 text-right text-[12px] text-os-ink">
                <MoneyText value={money(s.amount, locale)} />
              </p>
            </li>
          );
        })}
      </ul>
    );
  return (
    <SectionCard id={id} title={title} subtitle={subtitle}>
      {body}
    </SectionCard>
  );
}

function PipelineCard({ points, locale, t }: { points: PipelinePoint[]; locale: BizLocale; t: Tr }) {
  const total = points.reduce((s, x) => s + x.count, 0);
  const withMoney = points.every((x) => x.value !== null);
  const max = Math.max(0, ...points.map((x) => (withMoney ? (x.value ?? 0) : x.count)));
  return (
    <SectionCard id="ceo-clients-pipeline" title={t("charts.pipelineTieuDe")} subtitle={t("charts.pipelinePhuDe")}>
      {total === 0 ? (
        <p className="py-6 text-center text-[13px] text-os-muted" data-screen-state="empty">
          {t("charts.pipelineTrong")}
        </p>
      ) : (
        <ul className="space-y-3" aria-label={t("charts.pipelineTieuDe")}>
          {points.map((x) => {
            const phase = t(`charts.phase.${x.phase}`);
            const amount = x.value === null ? t("canQuyenTien") : money(x.value, locale);
            const size = withMoney ? (x.value ?? 0) : x.count;
            return (
              <li key={x.phase} aria-label={t("charts.pipelineAria", { phase, count: num(x.count, locale), amount })} data-phase={x.phase}>
                <div className="mb-1 flex items-baseline justify-between gap-2 text-[12px]">
                  <span className="font-medium text-os-ink">{phase}</span>
                  <span className="tabular-nums text-os-muted">{t("charts.soDeal", { count: num(x.count, locale) })}</span>
                </div>
                <HBar ratio={max > 0 ? size / max : 0} tone={x.phase === "LOST" ? "muted" : "accent"} />
                <p className="mt-0.5 text-right text-[12px] text-os-ink">{x.value === null ? <Muted>{amount}</Muted> : <MoneyText value={amount} />}</p>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}

// ---------- Bảng 5 trạng thái ----------

function StatusLabel({ k, href, label }: { k: ClientRowKey; href: string | null; label: string }) {
  if (!href) return <span>{label}</span>;
  return (
    <Link href={href} className="font-medium hover:underline" data-client-status-link={k}>
      {label}
    </Link>
  );
}

function StatusTable({ p, locale, clientsHref, t }: { p: ClientPortfolio; locale: BizLocale; clientsHref: string; t: Tr }) {
  const tStatus = useTranslations("common.clientStatus");
  const label = (k: ClientRowKey) => (k === NO_CLIENT_STATUS ? t("chuaCoTrangThai") : tStatus(k));
  const openClients = (
    <Link href={clientsHref} className="inline-flex h-8 items-center rounded-md border border-os-line px-3 text-[12px] font-semibold text-os-ink hover:bg-os-soft">
      {t("moClients")}
    </Link>
  );
  const showUnassigned = p.money === "ok" && (p.unassignedRevenue ?? 0) !== 0;
  return (
    <SectionCard id="ceo-clients-table" title={t("bangTieuDe")} subtitle={t("kyLabel", { from: fmtYmd(p.period.from), to: fmtYmd(p.period.to) })} action={openClients}>
      {p.status.total.count === 0 && !showUnassigned ? (
        <p className="py-6 text-center text-[13px] text-os-muted" data-screen-state="empty">
          {t("trong")}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse text-[13px]" data-client-total={p.status.total.count}>
            <thead>
              <tr className="border-b border-os-line bg-os-soft text-left text-[12px] text-os-muted">
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("trangThai")}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {t("soKhach")}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {t("doanhThu")}
                </th>
              </tr>
            </thead>
            <tbody>
              {p.status.rows.map((r) => (
                <tr key={r.key} className="border-b border-os-line last:border-b-0 hover:bg-os-soft" data-client-status={r.key}>
                  <td className="px-3 py-2 text-os-ink">
                    <StatusLabel k={r.key} href={r.href} label={label(r.key)} />
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums text-os-ink">{num(r.count, locale)}</td>
                  <td className="px-3 py-2 text-right text-os-ink">{moneyCell(r.revenue, p, t, locale)}</td>
                </tr>
              ))}
              {showUnassigned && (
                <tr className="border-b border-os-line last:border-b-0" data-client-status="unassigned">
                  <td className="px-3 py-2 italic text-os-muted">{t("chuaGanKhach")}</td>
                  <td className="px-3 py-2 text-right text-os-muted">—</td>
                  <td className="px-3 py-2 text-right text-os-ink">{moneyCell(p.unassignedRevenue, p, t, locale)}</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-os-line font-semibold text-os-ink">
                <th scope="row" className="px-3 py-2 text-left">
                  {t("tongCong")}
                </th>
                <td className="px-3 py-2 text-right tabular-nums">{num(p.status.total.count, locale)}</td>
                <td className="px-3 py-2 text-right" data-client-total-revenue={p.totalRevenue ?? ""}>
                  {moneyCell(p.status.total.revenue, p, t, locale)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <p className="mt-3 text-[12px] text-os-muted">{t("ghiChuDoanhThu")}</p>
    </SectionCard>
  );
}

// ---------- Màn ----------

export function CeoClientsView({ data, locale, clientsHref }: { data: ClientPortfolio; locale: BizLocale; clientsHref: string }) {
  const t = useTranslations("components.ceo.clientsTab");
  const c = data.charts;
  return (
    <div className="space-y-5" data-ceo-clients>
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12px] text-os-muted">
        <span>{t("kyLabel", { from: fmtYmd(data.period.from), to: fmtYmd(data.period.to) })}</span>
        <span>{t("gomVat")}</span>
      </div>
      {data.period.empty && (
        <p role="note" className="rounded-xl border border-os-line bg-os-surface px-4 py-3 text-[13px] text-os-muted" data-screen-state="empty">
          {t("kyChuaToi")}
        </p>
      )}
      {data.money !== "ok" && (
        <p role="note" className="rounded-xl border border-os-line bg-os-surface px-4 py-3 text-[13px] text-os-muted" data-ceo-clients-money={data.money}>
          {data.money === "noPermission" ? t("ghiChuKhongQuyen") : t("ghiChuLoiTien")}
        </p>
      )}
      <Kpis p={data} locale={locale} t={t} />
      <div>
        <h2 className="mb-2 text-[16px] font-semibold text-os-ink">{t("charts.tieuDe")}</h2>
        <div className="grid grid-cols-1 gap-x-4 min-[900px]:grid-cols-2 min-[1280px]:grid-cols-4">
          <ContributionCard id="ceo-clients-by-client" title={t("charts.theoKhach")} subtitle={t("charts.phuDeTop")} slices={c.byClient} p={data} locale={locale} t={t} />
          <ContributionCard id="ceo-clients-by-pic" title={t("charts.theoPic")} subtitle={t("charts.phuDeTop")} slices={c.byPic} p={data} locale={locale} t={t} />
          <ContributionCard id="ceo-clients-by-tier" title={t("charts.theoTier")} subtitle={t("charts.phuDeTier")} slices={c.byTier} p={data} locale={locale} t={t} />
          <PipelineCard points={c.pipeline} locale={locale} t={t} />
        </div>
      </div>
      <StatusTable p={data} locale={locale} clientsHref={clientsHref} t={t} />
      <CeoClientsTable
        rows={data.table}
        money={data.money}
        unassignedRevenue={data.unassignedRevenue}
        totalRevenue={data.totalRevenue}
        contractsError={data.contractsError}
        locale={locale}
      />
    </div>
  );
}

/** Khung chờ khi đổi kỳ / mở tab: 6 thẻ + 4 biểu đồ + 2 bảng (không có số). */
export function CeoClientsSkeleton({ label }: { label: string }) {
  const box = "animate-pulse rounded-xl border border-os-line bg-os-soft";
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-5" data-screen-state="loading">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 min-[900px]:grid-cols-3 min-[1280px]:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className={cn(box, "h-28")} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 min-[900px]:grid-cols-2 min-[1280px]:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className={cn(box, "h-72")} />
        ))}
      </div>
      <div className={cn(box, "h-56")} />
      <div className={cn(box, "h-96")} />
    </div>
  );
}
