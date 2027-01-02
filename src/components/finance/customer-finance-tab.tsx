import Link from "next/link";
import { KpiCard, KpiGrid, StatusChip } from "@/components/os/os-ui";
import { CARD } from "@/components/sales/customer/customer-styles";
import { TabEmpty } from "@/components/sales/customer/customer-tab-states";
import { type ContractKind, type LegRoute } from "@/lib/finance/finance-catalog";
import type { CustomerFinance, CustomerFinanceContract, CustomerFinanceInvoice } from "@/lib/finance/customer-finance";
import { PaymentChip, UnverifiedChip } from "@/components/finance/finance-ui";
import { useFinValueLabels } from "@/components/finance/fin-labels";
import { formatVnd, formatYmd } from "@/lib/finance/finance-format";
import { groupValueEm, kpiFallbackFontSize } from "@/lib/finance/kpi-fit-model";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Tab "Hợp đồng & Thanh toán" của hồ sơ khách (OGS-69 FIN-02) — CHỈ ĐỌC. Ô tổng đầu tab; mỗi hợp đồng kèm hóa đơn + chặng thu.
// Chip "Chưa xác minh": hợp đồng / hóa đơn chưa có link chứng từ; chặng chưa có chứng từ hoặc về OGS mà chưa nối giao dịch NH.
// Mã CON / INV có link sang /finance khi người xem có thêm quyền Xem Finance.
// OGS-170: người không có quyền money.collected.view nhận dữ liệu đã bỏ các khoá thu tiền ở máy chủ → không có ô / dòng Đã về OGS,
// Outstanding, trạng thái thanh toán, quá hạn, chặng thu (không hiện ô trống).

/**
 * OGS-441: số ô tổng nằm trọn 1 dòng — trong hộp thoại hẹp (3 ô / hàng) số hàng chục tỷ ở cỡ 26px tràn khỏi ô. Cỡ chữ co theo bề rộng
 * ô (tối đa 26px như KpiCard, sàn 14px), chung cho cả hàng (theo số dài nhất). Chỉ dùng ở tab này — KpiCard dùng chung giữ nguyên.
 */
function FitTotal({ value, em }: { value: string; em: number }) {
  return (
    <span className="block @container">
      <span className="block whitespace-nowrap tabular-nums" style={{ fontSize: kpiFallbackFontSize(em, "26px") }}>
        {value}
      </span>
    </span>
  );
}

function Code({ href, code, canOpen }: { href: string; code: string; canOpen: boolean }) {
  return canOpen ? (
    <Link href={href} className="font-semibold text-os-ink underline-offset-2 hover:underline">
      {code}
    </Link>
  ) : (
    <span className="font-semibold text-os-ink">{code}</span>
  );
}

function InvoiceBlock({ inv, canOpen }: { inv: CustomerFinanceInvoice; canOpen: boolean }) {
  const tlLegRoute = useTranslations("common.legRoute");
  const locale = useAppLocale();
  const t = useTranslations("components.finance.customerFinanceTab");
  return (
    <li className="rounded-md border border-os-line p-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
        <Code href={`/finance/invoices/${inv.id}`} code={inv.code} canOpen={canOpen} />
        <span className="text-slate-500">{t("ngayHan", { value: formatYmd(inv.issueDate, locale), value2: formatYmd(inv.dueDate, locale) })}</span>
        <span className="tabular-nums">{t("gomVAT", { value: formatVnd(inv.gross, locale) })}</span>
        {inv.received !== undefined && <span className="tabular-nums">{t("daVeOGS", { value: formatVnd(inv.received, locale) })}</span>}
        {inv.outstanding !== undefined && <span className="tabular-nums">{t("outstanding", { value: formatVnd(inv.outstanding, locale) })}</span>}
        {inv.paymentStatus !== undefined && <PaymentChip status={inv.paymentStatus} />}
        {inv.unverified && <UnverifiedChip />}
      </div>
      {inv.legs === undefined ? null : inv.legs.length > 0 ? (
        <ul className="mt-2 space-y-1 border-l-2 border-os-line pl-3">
          {inv.legs.map((leg) => (
            <li key={leg.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
              <span className="font-medium text-slate-700">{tlLegRoute(leg.route as LegRoute) ?? leg.route}</span>
              <span>{formatYmd(leg.date, locale)}</span>
              <span className="tabular-nums">{t("d", { value: formatVnd(leg.amount, locale) })}</span>
              <span>{leg.bankCode ? t("giaoDichNH", { bankCode: leg.bankCode }) : t("chuaNoiGiaoDichNH")}</span>
              {leg.unverified && <UnverifiedChip />}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 text-[11px] text-slate-400">{t("chuaCoChangThu")}</p>
      )}
    </li>
  );
}

function ContractBlock({ c, canOpen }: { c: CustomerFinanceContract; canOpen: boolean }) {
  const tlContractKind = useTranslations("common.contractKind");
  const vl = useFinValueLabels();
  const locale = useAppLocale();
  const t = useTranslations("components.finance.customerFinanceTab");
  return (
    <section className={`${CARD} p-4`} aria-label={t("hopDong", { code: c.code })}>
      <header className="flex flex-wrap items-center gap-2">
        <Code href={`/finance/contracts/${c.id}`} code={c.code} canOpen={canOpen} />
        <span className="min-w-0 text-[13px] font-semibold text-slate-800">{c.title}</span>
        <span className="text-[11px] text-slate-500">
          {c.kind === "ANNEX" ? t("phuLucCua", { value: c.parentCode ?? "—" }) : tlContractKind(c.kind as ContractKind)}
          {c.project ? ` · ${c.project.code ?? c.project.name}` : ""}
        </span>
        <StatusChip label={vl.contractStatus(c.status)} tone="blue" />
        {c.paymentStatus !== undefined && <PaymentChip status={c.paymentStatus} />}
        {c.unverified && <UnverifiedChip />}
      </header>
      <p className="mt-1 text-[12px] tabular-nums text-slate-600">
        {c.outstanding !== undefined
          ? t("giaTriGomVATD", { value: formatVnd(c.gross, locale), value2: formatVnd(c.outstanding, locale) })
          : t("giaTriGomVAT1", { value: formatVnd(c.gross, locale) })}
        {(c.daysOverdue ?? 0) > 0 && <span className="font-semibold text-red-600"> {t("quaHanNgay", { daysOverdue: c.daysOverdue ?? 0 })}</span>}
      </p>
      {c.invoices.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {c.invoices.map((inv) => (
            <InvoiceBlock key={inv.id} inv={inv} canOpen={canOpen} />
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-[12px] text-slate-400">{t("chuaCoHoaDon")}</p>
      )}
    </section>
  );
}

export function CustomerFinanceTab({ data }: { data: CustomerFinance }) {
  const locale = useAppLocale();
  const t = useTranslations("components.finance.customerFinanceTab");
  const gross = formatVnd(data.totals.gross, locale);
  const received = data.totals.received !== undefined ? formatVnd(data.totals.received, locale) : null;
  const outstanding = data.totals.outstanding !== undefined ? formatVnd(data.totals.outstanding, locale) : null;
  const em = groupValueEm([gross, received ?? "", outstanding ?? ""]);
  return (
    <div className="space-y-3" aria-label={t("hopDongThanhToan")}>
      <KpiGrid>
        <KpiCard label={t("giaTriGomVAT")} value={<FitTotal value={gross} em={em} />} hint={t("tongHopDongPhuLuc")} />
        {received !== null && <KpiCard label={t("daVeOGS2")} value={<FitTotal value={received} em={em} />} hint={t("changVeOGSDaNoi")} />}
        {outstanding !== null && (
          <KpiCard label={t("outstanding2")} value={<FitTotal value={outstanding} em={em} />} danger={(data.totals.outstanding ?? 0) > 0} hint={t("gomVATDaVeOGS")} />
        )}
      </KpiGrid>
      {data.contracts.length === 0 ? (
        <TabEmpty label={t("chuaCoHopDong")} hint={t("hopDongCuaCacDu")} />
      ) : (
        data.contracts.map((c) => <ContractBlock key={c.id} c={c} canOpen={data.canOpenFinance} />)
      )}
    </div>
  );
}
