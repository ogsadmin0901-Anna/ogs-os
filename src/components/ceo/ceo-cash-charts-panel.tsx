import { useTranslations } from "next-intl";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { formatBizValue } from "@/lib/ceo/goal-business-model";
import { fmtYmd } from "@/lib/ceo/ceo-ops-model";
import { barRatio, hasAnyValue, type CashAgingPoint, type CashForecast, type CashMonthPoint } from "@/lib/ceo/ceo-cash-model";
import { CASH_MOCK, MockBar, MockBlockError, MockCard, MockEmpty, MockMissing, mockTable } from "@/components/ceo/ceo-cash-ui";
import { MoneyText } from "@/components/os/os-ui";
import { cn } from "@/lib/utils";
import type { AgingBucket } from "@/lib/finance/finance-formulas";

// 3 khối biểu đồ của tab Dòng tiền & Công nợ, dựng theo mockup Anna 28/12 (OGS-361 — thay 4 biểu đồ recharts của OGS-340):
//  - «Cashflow theo tháng»: cột đôi Đã thu (#3b795e) / Đã chi (#c8a96a) mỗi tháng, lưới ngang mờ, chú thích dưới; không có đường dòng tiền
//    thuần (đã lên banner). Vẽ bằng HTML/CSS (không trục số rút gọn — tiền đủ chữ số ở chú thích khi rê chuột và bảng ẩn cho trình đọc màn hình).
//  - «AR Aging»: 4 thanh ngang, chỉ phần phải thu (Chưa đến hạn · 1–30 · 31–60 · Trên 60 ngày), số đủ chữ số bên phải.
//  - «Ngân sách & dự báo»: 2 thanh Chi đã duyệt / Đã chi (cùng số 2 thẻ Ngân sách / Đã chi), bảng Dự thu / Dự chi 30 · 60 · 90 ngày.
// Số = đúng nguồn OGS-340 (ceo-cash-model.ts). Lỗi (null) → câu báo lỗi; trống → «Chưa có dữ liệu». Chỉ xem — phần máy chủ, không "use client".

type Tr = ReturnType<typeof useTranslations>;

const money = (v: number, locale: BizLocale) => formatBizValue("VND", v, locale);

/** Nhãn tháng dưới cột: kỳ ≤ 4 tháng → "12/2026"; dài hơn → "T12" (vừa 12 cột ở màn 390px). */
const monthTick = (m: string, many: boolean, t: Tr) => (many ? t("thangNgan", { month: Number(m.slice(5, 7)) }) : `${m.slice(5, 7)}/${m.slice(0, 4)}`);

// ---------- Cashflow theo tháng ----------

export function CashflowCard({ monthly, locale }: { monthly: CashMonthPoint[] | null; locale: BizLocale }) {
  const t = useTranslations("components.ceo.cash.charts");
  const tc = useTranslations("components.ceo.cash");
  let body;
  if (monthly === null) body = <MockBlockError text={tc("loiKhoi")} />;
  else if (!hasAnyValue(monthly.map((p) => ({ inflow: p.inflow, outflow: p.outflow })))) body = <MockEmpty text={tc("chuaCoDuLieu")} />;
  else {
    const max = Math.max(...monthly.map((p) => Math.max(p.inflow, p.outflow)), 0);
    const many = monthly.length > 4;
    body = (
      <>
        <div className="relative h-56" aria-hidden>
          {[0, 25, 50, 75, 100].map((y) => (
            <i key={y} className="absolute inset-x-0 border-t border-[#e7eee4]" style={{ bottom: `${y}%` }} />
          ))}
          <div className="relative flex h-full items-end gap-[clamp(3px,1.5%,14px)] px-1">
            {monthly.map((p) => (
              <div
                key={p.month}
                className="flex h-full min-w-0 flex-1 items-end justify-center gap-[2px]"
                title={t("cotTitle", { month: `${p.month.slice(5, 7)}/${p.month.slice(0, 4)}`, inflow: money(p.inflow, locale), outflow: money(p.outflow, locale) })}
                data-ceo-cash-month={p.month}
              >
                {(
                  [
                    [p.inflow, CASH_MOCK.green],
                    [p.outflow, CASH_MOCK.spent],
                  ] as const
                ).map(([v, color], i) => (
                  <i
                    key={i}
                    className="block w-full max-w-[18px] rounded-t-[4px]"
                    style={{ height: v > 0 ? `max(2px, ${barRatio(v, max) * 100}%)` : 0, background: color }}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="mt-1.5 flex gap-[clamp(3px,1.5%,14px)] px-1 text-[11px] text-[#667a70]" aria-hidden>
          {monthly.map((p) => (
            <span key={p.month} className="min-w-0 flex-1 truncate text-center tabular-nums">
              {monthTick(p.month, many, t)}
            </span>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[#667a70]" aria-hidden>
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: CASH_MOCK.green }} />
            {t("daThu")}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: CASH_MOCK.spent }} />
            {t("daChi")}
          </span>
        </div>
        {/* Số đủ chữ số cho trình đọc màn hình (biểu đồ chỉ là hình). */}
        <table className="sr-only">
          <caption>{t("dongTien.tieuDe")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("thang")}</th>
              <th scope="col">{t("daThu")}</th>
              <th scope="col">{t("daChi")}</th>
            </tr>
          </thead>
          <tbody>
            {monthly.map((p) => (
              <tr key={p.month}>
                <th scope="row">{`${p.month.slice(5, 7)}/${p.month.slice(0, 4)}`}</th>
                <td>{money(p.inflow, locale)}</td>
                <td>{money(p.outflow, locale)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
  }
  return (
    <MockCard id="ceo-cash-flow" title={t("dongTien.tieuDe")} sub={t("dongTien.phuDe")} attrs={{ "data-ceo-cash-flow": "" }}>
      {body}
    </MockCard>
  );
}

// ---------- AR Aging ----------

const AGING_COLOR: Record<AgingBucket, string> = {
  NOT_DUE: CASH_MOCK.green,
  OVERDUE_1_30: CASH_MOCK.spent,
  OVERDUE_31_60: CASH_MOCK.orange,
  OVERDUE_60_PLUS: CASH_MOCK.red,
  // OGS-405: khoản chưa có hạn thanh toán.
  NO_DUE_DATE: CASH_MOCK.muted,
};

export function AgingCard({ aging, asOf, locale }: { aging: CashAgingPoint[] | null; asOf: string | null; locale: BizLocale }) {
  const t = useTranslations("components.ceo.cash.charts");
  const tc = useTranslations("components.ceo.cash");
  const total = (aging ?? []).reduce((s, p) => s + p.receivable, 0);
  return (
    <MockCard id="ceo-cash-aging" title={t("tuoiNo.tieuDe")} sub={t("tuoiNo.phuDe")} attrs={{ "data-ceo-cash-aging": "" }}>
      {aging === null ? (
        <MockBlockError text={tc("loiKhoi")} />
      ) : (
        <>
          <ul className="space-y-4" aria-label={t("tuoiNo.tieuDe")}>
            {aging.map((p) => (
              <MockBar
                key={p.key}
                label={t(`tuoiNo.khoang.${p.key}`)}
                value={<MoneyText value={money(p.receivable, locale)} />}
                ratio={barRatio(p.receivable, total)}
                color={AGING_COLOR[p.key]}
                attrs={{ "data-aging": p.key }}
              />
            ))}
          </ul>
          <p className="mt-4 text-[12px] text-[#667a70]">
            {t("tuoiNo.tong")} <MoneyText value={money(total, locale)} className="font-semibold text-[#172b25]" />
            {asOf ? ` · ${t("tuoiNo.tinhToi", { date: fmtYmd(asOf) })}` : ""}
          </p>
        </>
      )}
    </MockCard>
  );
}

// ---------- Ngân sách & dự báo ----------

export function BudgetForecastCard({
  budget,
  spent,
  forecast,
  locale,
}: {
  /** = thẻ Ngân sách / Đã chi (null = kỳ không có ngân sách đã duyệt → «Chưa có dữ liệu»). */
  budget: number | null;
  spent: number | null;
  /** null = lỗi đọc AR & AP. */
  forecast: CashForecast | null;
  locale: BizLocale;
}) {
  const t = useTranslations("components.ceo.cash.charts");
  const tc = useTranslations("components.ceo.cash");
  const max = Math.max(budget ?? 0, spent ?? 0);
  const later = forecast?.later;
  const bars: { key: "budget" | "spent"; label: string; value: number | null; color: string }[] = [
    { key: "budget", label: t("nganSach.chiDaDuyet"), value: budget, color: CASH_MOCK.green },
    { key: "spent", label: t("nganSach.daChi"), value: spent, color: CASH_MOCK.spent },
  ];
  return (
    <MockCard id="ceo-cash-forecast" title={t("duBao.tieuDe")} sub={t("duBao.phuDe")} attrs={{ "data-ceo-cash-forecast": "" }}>
      <ul className="space-y-4" aria-label={t("nganSach.aria")}>
        {bars.map((b) => (
          <MockBar
            key={b.key}
            label={b.label}
            value={b.value === null ? <MockMissing>{tc("chuaCoDuLieu")}</MockMissing> : <MoneyText value={money(b.value, locale)} />}
            ratio={b.value === null ? 0 : barRatio(b.value, max)}
            color={b.color}
            attrs={{ "data-budget-bar": b.key }}
          />
        ))}
      </ul>
      <p className="mt-2 text-[12px] text-[#667a70]">{t("nganSach.ghiChu")}</p>
      <div className="mt-4">
        {forecast === null ? (
          <MockBlockError text={tc("loiKhoi")} />
        ) : (
          <div className="overflow-x-auto rounded-[10px] border border-[#e8eee6]">
            <table className={cn(mockTable.table, "min-w-[420px]")} data-ceo-cash-forecast-table>
              <thead>
                <tr>
                  <th scope="col" className={mockTable.th}>
                    {t("duBao.ky")}
                  </th>
                  <th scope="col" className={cn(mockTable.th, "text-right")}>
                    {t("duBao.duThu")}
                  </th>
                  <th scope="col" className={cn(mockTable.th, "text-right")}>
                    {t("duBao.duChi")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {forecast.points.map((p) => (
                  <tr key={p.key} className={mockTable.tr} data-forecast={p.key}>
                    <th scope="row" className={cn(mockTable.td, "text-left font-medium")}>
                      {t(`duBao.moc.${p.key}`)}
                    </th>
                    <td className={cn(mockTable.td, mockTable.num)}>
                      <MoneyText value={money(p.inflow, locale)} />
                    </td>
                    <td className={cn(mockTable.td, mockTable.num)}>
                      <MoneyText value={money(p.outflow, locale)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {later && later.count > 0 && (
          <p className="mt-2 text-[12px] text-[#667a70]">{t("duBao.sau90", { count: later.count, inflow: money(later.inflow, locale), outflow: money(later.outflow, locale) })}</p>
        )}
        <p className="mt-2 text-[12px] text-[#667a70]">{t("duBao.ghiChu")}</p>
      </div>
    </MockCard>
  );
}
