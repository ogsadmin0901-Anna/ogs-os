import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { MoneyText } from "@/components/os/os-ui";
import { KeepTogether } from "@/components/os/keep-together";
import { KpiFitGroup } from "@/components/os/kpi-fit-group";
import { kpiFitFontSize } from "@/lib/kpi-fit-model";
import { cn } from "@/lib/utils";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { formatBizValue } from "@/lib/ceo/goal-business-model";
import { formatOneDecimal } from "@/lib/ceo/ceo-goal-cards-model";
import { NO_CLIENT_STATUS, type ClientPortfolio, type ClientRowKey, type DealPhase, type PipelinePoint } from "@/lib/ceo/ceo-clients-model";
import { CeoClientsTable } from "@/components/ceo/ceo-clients-table";
import { CeoContributionCard } from "@/components/ceo/ceo-clients-parts";
import { BarRow, MOCK_COLORS } from "@/components/ceo/ceo-clients-bars";

// Tab 4 «Danh mục khách hàng» (OGS-190 → OGS-341) — phần HIỂN THỊ (trang /ceo nạp dữ liệu qua ceo-clients-tab.tsx). Dựng theo mockup Anna
// 28/12 (Bộ nhớ OS: "Mockup CEO Command Center · Tab 4"): [phần đầu chung CeoTabHero ở page.tsx — OGS-380, vẽ ngay ngoài Suspense, Kỳ chỉ
// 1 lần] → banner Portfolio health → 4 thẻ KPI (+ Renewal / Churn «Chưa có dữ liệu» theo spec) → 2 thẻ thanh ngang (Doanh thu theo khách / PIC / Tier · Pipeline) → bảng 5 trạng thái (spec
// giữ) → bảng «Client portfolio» có tìm + lọc. Tiền đủ chữ số, canh phải; tab không có biểu đồ svg. Chỉ xem — không có nút tạo / sửa nào; riêng
// CEO V6.3 có nút ⋯ Xoá trên dòng khách (OGS-444 — xoá hẳn kèm dữ liệu phụ).

type Tr = ReturnType<typeof useTranslations>;

const money = (v: number, locale: BizLocale) => formatBizValue("VND", v, locale);
const pct = (ratio: number | null, locale: BizLocale) => (ratio === null ? "—" : `${formatOneDecimal(ratio * 100, locale)}%`);
const num = (n: number, locale: BizLocale) => n.toLocaleString(locale === "vi" ? "vi-VN" : "en-US");

/** Tập trung Top 5 trên ngưỡng này → số màu cảnh báo (như mockup). */
const TOP5_WARNING = 0.5;

const eyebrow = "text-[11px] font-semibold uppercase tracking-[0.14em]";
const card = "min-w-0 rounded-xl border border-os-line bg-os-surface p-5";

function Muted({ children, big }: { children: ReactNode; big?: boolean }) {
  return <span className={cn("font-medium text-os-muted", big ? "text-[16px]" : "text-[12px] italic")}>{children}</span>;
}

/** Ô tiền: số đủ chữ số; không có quyền / không có số → chữ xám (không hiện 0). */
function moneyCell(v: number | null, p: ClientPortfolio, t: Tr, locale: BizLocale): ReactNode {
  if (p.money === "noPermission") return <Muted>{t("canQuyenTien")}</Muted>;
  if (v === null) return <Muted>{t("chuaCoDuLieu")}</Muted>;
  return <MoneyText value={money(v, locale)} />;
}

function Progress({ ratio }: { ratio: number }) {
  return (
    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#e9efe9]" aria-hidden>
      <b className="block h-full rounded-full" style={{ width: `${Math.max(0, Math.min(1, ratio)) * 100}%`, background: MOCK_COLORS.main }} />
    </div>
  );
}

// ---------- Banner ----------

function Banner({ p, locale, t }: { p: ClientPortfolio; locale: BizLocale; t: Tr }) {
  const risky = p.table.filter((r) => r.risks.length > 0).length;
  const headline =
    p.money === "noPermission"
      ? t("banner.soKhach", { count: num(p.status.total.count, locale) })
      : p.money === "error"
        ? t("banner.chuaCoDoanhThu")
        : p.kpis.top5Share === null
          ? t("banner.kyChuaCoDoanhThu")
          : t("banner.top5", { pct: pct(p.kpis.top5Share, locale) });
  return (
    <section
      className="relative flex items-center justify-between gap-6 overflow-hidden rounded-2xl bg-gradient-to-br from-[#1f4a37] via-[#2c6149] to-[#3b795e] px-6 py-5 text-white"
      data-ceo-clients-banner
    >
      <div className="min-w-0">
        <div className={cn(eyebrow, "text-white/70")}>{t("banner.eyebrow")}</div>
        <h2 className="mt-1 text-[22px] font-semibold leading-tight" data-ceo-clients-top5-banner>
          {headline}
        </h2>
        <p className="mt-1.5 max-w-2xl text-[13px] text-white/80">
          {t("banner.moTa")} {t("banner.soRisk", { count: num(risky, locale) })}
          {p.riskUnchecked.length > 0 && <> {t("banner.chuaXet", { list: p.riskUnchecked.map((k) => t(`banner.chuaXetMuc.${k}`)).join(", ") })}</>}
        </p>
      </div>
      {/* Hình tín hiệu trang trí của mockup (radar quét + chữ OGS). */}
      <div className="relative hidden h-24 w-24 shrink-0 items-center justify-center rounded-full border border-white/25 sm:flex" aria-hidden>
        <div className="absolute inset-0 animate-[spin_6s_linear_infinite] rounded-full bg-[conic-gradient(from_0deg,rgba(255,255,255,0.28),transparent_35%)] motion-reduce:animate-none" />
        <i className="absolute inset-3 rounded-full border border-white/20" />
        <i className="absolute inset-7 rounded-full border border-white/15" />
        <strong className="relative text-[13px] font-bold tracking-[0.12em]">OGS</strong>
      </div>
    </section>
  );
}

// ---------- KPI ----------

/** OGS-442: cỡ số thiết kế 24px; số dài thì khung 4 thẻ (KpiFitGroup) co chữ cả nhóm cho vừa 1 dòng. */
const KPI_VALUE_FONT = { fontSize: kpiFitFontSize("24px") };

/** `fit` = ô là con số (đo + không xuống dòng); chuỗi tự tính là số, chữ xám «Chưa có dữ liệu» thì không. */
function Kpi({
  label,
  value,
  small,
  progress,
  warning,
  fit = typeof value === "string",
  attrs,
}: {
  label: string;
  value: ReactNode;
  small: ReactNode;
  progress?: number;
  warning?: boolean;
  fit?: boolean;
  attrs?: Record<string, string>;
}) {
  return (
    <div className={card} {...attrs}>
      <div className="text-[12px] font-medium text-os-muted">{label}</div>
      <div
        className={cn("mt-2 text-[24px] font-semibold leading-tight tabular-nums", fit && "whitespace-nowrap", warning ? "text-[#b7791f]" : "text-os-ink")}
        style={fit ? KPI_VALUE_FONT : undefined}
        data-kpi-fit={fit ? "" : undefined}
      >
        {value}
      </div>
      <small className="mt-1 block text-[12px] text-os-muted">
        <KeepTogether>{small}</KeepTogether>
      </small>
      {progress !== undefined && <Progress ratio={progress} />}
    </div>
  );
}

function Kpis({ p, locale, t }: { p: ClientPortfolio; locale: BizLocale; t: Tr }) {
  const k = p.kpis;
  const total = p.status.total.count;
  const lead = p.charts.pipeline.find((x) => x.phase === "LEAD")?.count ?? 0;
  const qualified = p.charts.pipeline.find((x) => x.phase === "QUALIFIED")?.count ?? 0;
  const pipelineValue = k.pipeline.value === null ? <Muted big>{t("canQuyenTien")}</Muted> : <MoneyText value={money(k.pipeline.value, locale)} unitClassName="text-[0.625em]" />;
  const top5 =
    p.money === "noPermission" ? (
      <Muted big>{t("canQuyenTien")}</Muted>
    ) : p.money === "error" ? (
      <Muted big>{t("chuaCoDuLieu")}</Muted>
    ) : (
      <span data-ceo-clients-top5>{pct(k.top5Share, locale)}</span>
    );
  const noData = <Muted big>{t("chuaCoDuLieu")}</Muted>;
  return (
    <section aria-label={t("kpi.aria")} className="space-y-3" data-ceo-clients-kpis>
      <KpiFitGroup className="grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 min-[1180px]:grid-cols-4">
        <Kpi
          label={t("kpi.active")}
          value={t("kpi.activeValue", { active: num(k.active, locale), total: num(total, locale) })}
          small={t("kpi.activeHint")}
          progress={total > 0 ? k.active / total : 0}
        />
        <Kpi label={t("kpi.khachMoi")} value={num(k.newClients, locale)} small={t("kpi.khachMoiHint")} />
        <Kpi
          label={t("kpi.pipeline")}
          value={pipelineValue}
          fit={k.pipeline.value !== null}
          small={t("kpi.pipelineHint", { count: num(k.pipeline.count, locale), lead: num(lead, locale), qualified: num(qualified, locale) })}
        />
        <Kpi
          label={t("kpi.top5")}
          value={top5}
          small={t("kpi.top5Hint")}
          progress={p.money === "ok" && k.top5Share !== null ? k.top5Share : undefined}
          warning={p.money === "ok" && k.top5Share !== null && k.top5Share > TOP5_WARNING}
          fit={p.money === "ok"}
        />
      </KpiFitGroup>
      <div className="grid grid-cols-1 gap-4 min-[560px]:grid-cols-2" data-ceo-clients-kpi-nodata>
        {(["renewal", "churn"] as const).map((key) => (
          <div key={key} className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-os-line bg-os-surface px-5 py-3">
            <div className="min-w-0">
              <div className="text-[12px] font-medium text-os-muted">{t(`kpi.${key}`)}</div>
              <small className="block text-[11px] text-os-muted">{t("kpi.chuaCoLuat")}</small>
            </div>
            {noData}
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------- Pipeline ----------

const PHASE_COLOR: Record<DealPhase, string> = { LEAD: MOCK_COLORS.light, QUALIFIED: MOCK_COLORS.main, WON: MOCK_COLORS.sage, LOST: MOCK_COLORS.gray };

function PipelineCard({ points, locale, t }: { points: PipelinePoint[]; locale: BizLocale; t: Tr }) {
  const total = points.reduce((s, x) => s + x.count, 0);
  return (
    <section id="ceo-clients-pipeline" className={card}>
      <h3 className="text-[15px] font-semibold text-os-ink">{t("charts.pipelineTieuDe")}</h3>
      <p className="mb-4 mt-0.5 text-[12px] text-os-muted">{t("charts.pipelinePhuDe")}</p>
      {total === 0 ? (
        <p className="py-6 text-center text-[13px] text-os-muted" data-screen-state="empty">
          {t("charts.pipelineTrong")}
        </p>
      ) : (
        <ul className="space-y-3.5" aria-label={t("charts.pipelineTieuDe")}>
          {points.map((x) => {
            const phase = t(`charts.phase.${x.phase}`);
            const amount = x.value === null ? t("canQuyenTien") : money(x.value, locale);
            return (
              <BarRow
                key={x.phase}
                label={phase}
                value={
                  <>
                    {num(x.count, locale)}
                    {x.value !== null && (
                      <span className="font-normal text-os-muted">
                        {" · "}
                        <MoneyText value={amount} />
                      </span>
                    )}
                  </>
                }
                ratio={x.count / total}
                color={PHASE_COLOR[x.phase]}
                muted={x.phase === "LOST"}
                ariaLabel={t("charts.pipelineAria", { phase, count: num(x.count, locale), amount })}
                attrs={{ "data-phase": x.phase }}
              />
            );
          })}
        </ul>
      )}
      <p className="mt-4 text-[12px] text-os-muted">{t("charts.pipelineNguon")}</p>
    </section>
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
  const showUnassigned = p.money === "ok" && (p.unassignedRevenue ?? 0) !== 0;
  const th = "px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide";
  return (
    <section id="ceo-clients-table" className={card}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-os-ink">{t("bangTieuDe")}</h3>
          <p className="mt-0.5 text-[12px] text-os-muted">{t("ghiChuDoanhThu")}</p>
        </div>
        <Link href={clientsHref} className="inline-flex h-8 shrink-0 items-center rounded-lg border border-os-line px-3 text-[12px] font-semibold text-os-ink hover:bg-os-soft">
          {t("moClients")}
        </Link>
      </div>
      {p.status.total.count === 0 && !showUnassigned ? (
        <p className="py-6 text-center text-[13px] text-os-muted" data-screen-state="empty">
          {t("trong")}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse text-[13px]" data-client-total={p.status.total.count}>
            <thead>
              <tr className="border-b border-os-line text-left text-os-muted">
                <th scope="col" className={th}>
                  {t("trangThai")}
                </th>
                <th scope="col" className={cn(th, "text-right")}>
                  {t("soKhach")}
                </th>
                <th scope="col" className={cn(th, "text-right")}>
                  {t("doanhThu")}
                </th>
              </tr>
            </thead>
            <tbody>
              {p.status.rows.map((r) => (
                <tr key={r.key} className="border-b border-os-line last:border-b-0 hover:bg-os-soft" data-client-status={r.key}>
                  <td className="px-3 py-2.5 text-os-ink">
                    <StatusLabel k={r.key} href={r.href} label={label(r.key)} />
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-os-ink">{num(r.count, locale)}</td>
                  <td className="px-3 py-2.5 text-right text-os-ink">{moneyCell(r.revenue, p, t, locale)}</td>
                </tr>
              ))}
              {showUnassigned && (
                <tr className="border-b border-os-line last:border-b-0" data-client-status="unassigned">
                  <td className="px-3 py-2.5 italic text-os-muted">{t("chuaGanKhach")}</td>
                  <td className="px-3 py-2.5 text-right text-os-muted">—</td>
                  <td className="px-3 py-2.5 text-right text-os-ink">{moneyCell(p.unassignedRevenue, p, t, locale)}</td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-os-line font-semibold text-os-ink">
                <th scope="row" className="px-3 py-2.5 text-left">
                  {t("tongCong")}
                </th>
                <td className="px-3 py-2.5 text-right tabular-nums">{num(p.status.total.count, locale)}</td>
                <td className="px-3 py-2.5 text-right" data-client-total-revenue={p.totalRevenue ?? ""}>
                  {moneyCell(p.status.total.revenue, p, t, locale)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}

// ---------- Màn ----------

export function CeoClientsView({
  data,
  locale,
  clientsHref,
  canDelete = false,
}: {
  data: ClientPortfolio;
  locale: BizLocale;
  clientsHref: string;
  /** OGS-444: CEO V6.3 xoá được khách → dòng khách có nút ⋯ Xoá (xoá hẳn kèm dữ liệu phụ). */
  canDelete?: boolean;
}) {
  const t = useTranslations("components.ceo.clientsTab");
  const c = data.charts;
  return (
    <div className="space-y-5" data-ceo-clients>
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
      <Banner p={data} locale={locale} t={t} />
      <Kpis p={data} locale={locale} t={t} />
      <div className="grid grid-cols-1 gap-4 min-[900px]:grid-cols-2">
        <CeoContributionCard byClient={c.byClient} byPic={c.byPic} byTier={c.byTier} money={data.money} locale={locale} />
        <PipelineCard points={c.pipeline} locale={locale} t={t} />
      </div>
      <StatusTable p={data} locale={locale} clientsHref={clientsHref} t={t} />
      <CeoClientsTable
        rows={data.table}
        money={data.money}
        unassignedRevenue={data.unassignedRevenue}
        totalRevenue={data.totalRevenue}
        contractsError={data.contractsError}
        riskUnchecked={data.riskUnchecked}
        locale={locale}
        canDelete={canDelete}
      />
    </div>
  );
}

/** Khung chờ khi đổi kỳ / mở tab: banner + 4 thẻ + 2 thẻ thanh ngang + 2 bảng (không có số) — phần đầu đã vẽ ngoài Suspense. */
export function CeoClientsSkeleton({ label }: { label: string }) {
  const box = "animate-pulse rounded-xl border border-os-line bg-os-soft";
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-5" data-screen-state="loading">
      <span className="sr-only">{label}</span>
      <div className={cn(box, "h-28 rounded-2xl")} />
      <div className="grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 min-[1180px]:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className={cn(box, "h-32")} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 min-[900px]:grid-cols-2">
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} className={cn(box, "h-72")} />
        ))}
      </div>
      <div className={cn(box, "h-56")} />
      <div className={cn(box, "h-96")} />
    </div>
  );
}
