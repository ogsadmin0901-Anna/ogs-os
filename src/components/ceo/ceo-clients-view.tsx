import Link from "next/link";
import { useTranslations } from "next-intl";
import { MoneyText, SectionCard } from "@/components/os/os-ui";
import { cn } from "@/lib/utils";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { formatBizValue } from "@/lib/ceo/goal-business-model";
import { formatOneDecimal } from "@/lib/ceo/ceo-goal-cards-model";
import { fmtYmd } from "@/lib/ceo/ceo-ops-model";
import { NO_CLIENT_STATUS, type ClientOverview, type ClientRowKey } from "@/lib/ceo/ceo-clients-model";

// Tab "Client Overview" của CEO Overview (OGS-190, V6.3 CEO · 02 — Mockup V6.3): bảng Trạng thái · Số khách · Doanh thu + Tổng cộng, biểu đồ
// Tỷ trọng theo trạng thái (mỗi trạng thái 2 thanh: % số khách, % doanh thu), nút mở Clients. Bấm 1 trạng thái → danh sách khách đã lọc.
// Phần HIỂN THỊ thuần (không db) — trang /ceo nạp dữ liệu (loadClientOverview). Không có finance.view → cột Doanh thu không có số.

const money = (v: number, locale: BizLocale) => formatBizValue("VND", v, locale);
const pct = (ratio: number | null, locale: BizLocale) => (ratio === null ? "—" : `${formatOneDecimal(ratio * 100, locale)}%`);

function StatusLabel({ k, href, label }: { k: ClientRowKey; href: string | null; label: string }) {
  if (!href) return <span>{label}</span>;
  return (
    <Link href={href} className="font-medium hover:underline" data-client-status-link={k}>
      {label}
    </Link>
  );
}

function Bar({ ratio, label, tone, text }: { ratio: number | null; label: string; tone: "count" | "revenue"; text: string }) {
  const width = ratio === null ? 0 : Math.max(0, Math.min(1, ratio)) * 100;
  return (
    <div className="grid grid-cols-[88px_1fr_52px] items-center gap-2 text-[12px]">
      <span className="truncate text-os-muted">{label}</span>
      <div className="h-2.5 overflow-hidden rounded-full bg-os-soft" aria-hidden>
        <div className={cn("h-full rounded-full", tone === "count" ? "bg-os-accent" : "bg-os-ink/50")} style={{ width: `${width}%` }} />
      </div>
      <span className="text-right tabular-nums text-os-ink">{text}</span>
    </div>
  );
}

export function CeoClientsView({ data, locale, clientsHref }: { data: ClientOverview; locale: BizLocale; clientsHref: string }) {
  const t = useTranslations("components.ceo.clientsTab");
  const tStatus = useTranslations("common.clientStatus");
  const label = (k: ClientRowKey) => (k === NO_CLIENT_STATUS ? t("chuaCoTrangThai") : tStatus(k));
  const revenueCell = (v: number | null) => (v === null ? <span className="italic text-os-muted">{t("khongCoQuyenTien")}</span> : <MoneyText value={money(v, locale)} />);
  const period = t("kyDoanhThu", { from: fmtYmd(data.period.from), to: fmtYmd(data.period.to) });
  const openClients = (
    <Link href={clientsHref} className="inline-flex h-8 items-center rounded-md border border-os-line px-3 text-[12px] font-semibold text-os-ink hover:bg-os-soft">
      {t("moClients")}
    </Link>
  );

  return (
    <div className="grid grid-cols-1 gap-x-4 min-[1180px]:grid-cols-[3fr_2fr]">
      <SectionCard id="ceo-clients-table" title={t("bangTieuDe")} subtitle={period} action={openClients}>
        {data.total.count === 0 ? (
          <p className="py-6 text-center text-[13px] text-os-muted" data-screen-state="empty">
            {t("trong")}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[420px] border-collapse text-[13px]" data-client-total={data.total.count}>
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
                {data.rows.map((r) => (
                  <tr key={r.key} className="border-b border-os-line last:border-b-0 hover:bg-os-soft" data-client-status={r.key}>
                    <td className="px-3 py-2 text-os-ink">
                      <StatusLabel k={r.key} href={r.href} label={label(r.key)} />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-os-ink">{r.count.toLocaleString(locale === "vi" ? "vi-VN" : "en-US")}</td>
                    <td className="px-3 py-2 text-right text-os-ink">{revenueCell(r.revenue)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-os-line font-semibold text-os-ink">
                  <th scope="row" className="px-3 py-2 text-left">
                    {t("tongCong")}
                  </th>
                  <td className="px-3 py-2 text-right tabular-nums">{data.total.count.toLocaleString(locale === "vi" ? "vi-VN" : "en-US")}</td>
                  <td className="px-3 py-2 text-right">{revenueCell(data.total.revenue)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <p className="mt-3 text-[12px] text-os-muted">{t("ghiChuDoanhThu")}</p>
      </SectionCard>

      <SectionCard id="ceo-clients-chart" title={t("bieuDoTieuDe")} subtitle={t("bieuDoPhuDe")}>
        {data.total.count === 0 ? (
          <p className="py-6 text-center text-[13px] text-os-muted">{t("trong")}</p>
        ) : (
          <ul className="space-y-4" aria-label={t("bieuDoTieuDe")}>
            {data.rows.map((r) => (
              <li key={r.key} aria-label={t("bieuDoDongAria", { status: label(r.key), count: pct(r.countRatio, locale), revenue: pct(r.revenueRatio, locale) })}>
                <p className="mb-1.5 text-[13px] font-medium text-os-ink">
                  <StatusLabel k={r.key} href={r.href} label={label(r.key)} />
                </p>
                <div className="space-y-1">
                  <Bar ratio={r.countRatio} label={t("phanTramKhach")} tone="count" text={pct(r.countRatio, locale)} />
                  <Bar ratio={r.revenueRatio} label={t("phanTramDoanhThu")} tone="revenue" text={pct(r.revenueRatio, locale)} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
    </div>
  );
}
