import Link from "next/link";
import { KpiCard, KpiGrid, StatusChip } from "@/components/os/os-ui";
import { CARD } from "@/components/sales/customer/customer-styles";
import { TabEmpty } from "@/components/sales/customer/customer-tab-states";
import { CONTRACT_KIND_LABEL, LEG_ROUTE_LABEL, type ContractKind, type LegRoute } from "@/lib/finance/finance-catalog";
import type { CustomerFinance, CustomerFinanceContract, CustomerFinanceInvoice } from "@/lib/finance/customer-finance";
import { PaymentChip, UnverifiedChip } from "@/components/finance/finance-ui";
import { formatVnd, formatYmd } from "@/lib/finance/finance-format";

// Tab "Hợp đồng & Thanh toán" của hồ sơ khách (OGS-69 FIN-02) — CHỈ ĐỌC. Ô tổng đầu tab; mỗi hợp đồng kèm hóa đơn + chặng thu.
// Chip "Chưa xác minh": hợp đồng / hóa đơn chưa có link chứng từ; chặng chưa có chứng từ hoặc về OGS mà chưa nối giao dịch NH.
// Mã CON / INV có link sang /finance khi người xem có thêm quyền Xem Finance.

function Code({ href, code, canOpen }: { href: string; code: string; canOpen: boolean }) {
  return canOpen ? (
    <Link href={href} className="font-semibold text-[#1E3A2B] underline-offset-2 hover:underline">
      {code}
    </Link>
  ) : (
    <span className="font-semibold text-[#1E3A2B]">{code}</span>
  );
}

function InvoiceBlock({ inv, canOpen }: { inv: CustomerFinanceInvoice; canOpen: boolean }) {
  return (
    <li className="rounded-md border border-[#E5EAE6] p-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
        <Code href={`/finance/invoices/${inv.id}`} code={inv.code} canOpen={canOpen} />
        <span className="text-slate-500">Ngày {formatYmd(inv.issueDate)} · Hạn {formatYmd(inv.dueDate)}</span>
        <span className="tabular-nums">Gồm VAT {formatVnd(inv.gross)}</span>
        <span className="tabular-nums">Đã về OGS {formatVnd(inv.received)}</span>
        <span className="tabular-nums">Outstanding {formatVnd(inv.outstanding)}</span>
        <PaymentChip status={inv.paymentStatus} />
        {inv.unverified && <UnverifiedChip />}
      </div>
      {inv.legs.length > 0 ? (
        <ul className="mt-2 space-y-1 border-l-2 border-[#E8F0EA] pl-3">
          {inv.legs.map((leg) => (
            <li key={leg.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
              <span className="font-medium text-slate-700">{LEG_ROUTE_LABEL[leg.route as LegRoute] ?? leg.route}</span>
              <span>{formatYmd(leg.date)}</span>
              <span className="tabular-nums">{formatVnd(leg.amount)} đ</span>
              <span>{leg.bankCode ? `Giao dịch NH ${leg.bankCode}` : "Chưa nối giao dịch NH"}</span>
              {leg.unverified && <UnverifiedChip />}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1.5 text-[11px] text-slate-400">Chưa có chặng thu</p>
      )}
    </li>
  );
}

function ContractBlock({ c, canOpen }: { c: CustomerFinanceContract; canOpen: boolean }) {
  return (
    <section className={`${CARD} p-4`} aria-label={`Hợp đồng ${c.code}`}>
      <header className="flex flex-wrap items-center gap-2">
        <Code href={`/finance/contracts/${c.id}`} code={c.code} canOpen={canOpen} />
        <span className="min-w-0 text-[13px] font-semibold text-slate-800">{c.title}</span>
        <span className="text-[11px] text-slate-500">
          {c.kind === "ANNEX" ? `Phụ lục của ${c.parentCode ?? "—"}` : CONTRACT_KIND_LABEL[c.kind as ContractKind]}
          {c.project ? ` · ${c.project.code ?? c.project.name}` : ""}
        </span>
        <StatusChip label={c.status} tone="blue" />
        <PaymentChip status={c.paymentStatus} />
        {c.unverified && <UnverifiedChip />}
      </header>
      <p className="mt-1 text-[12px] tabular-nums text-slate-600">
        Giá trị gồm VAT {formatVnd(c.gross)} đ · Outstanding {formatVnd(c.outstanding)} đ
        {c.daysOverdue > 0 && <span className="font-semibold text-red-600"> · Quá hạn {c.daysOverdue} ngày</span>}
      </p>
      {c.invoices.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {c.invoices.map((inv) => (
            <InvoiceBlock key={inv.id} inv={inv} canOpen={canOpen} />
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-[12px] text-slate-400">Chưa có hóa đơn</p>
      )}
    </section>
  );
}

export function CustomerFinanceTab({ data }: { data: CustomerFinance }) {
  return (
    <div className="space-y-3" aria-label="Hợp đồng & Thanh toán">
      <KpiGrid>
        <KpiCard label="Giá trị gồm VAT" value={formatVnd(data.totals.gross)} hint="Tổng hợp đồng & phụ lục" />
        <KpiCard label="Đã về OGS" value={formatVnd(data.totals.received)} hint="Chặng về OGS đã nối giao dịch NH" />
        <KpiCard label="Outstanding" value={formatVnd(data.totals.outstanding)} danger={data.totals.outstanding > 0} hint="Gồm VAT − Đã về OGS" />
      </KpiGrid>
      {data.contracts.length === 0 ? (
        <TabEmpty label="Chưa có hợp đồng" hint="Hợp đồng của các dự án gắn với khách này sẽ hiện ở đây." />
      ) : (
        data.contracts.map((c) => <ContractBlock key={c.id} c={c} canOpen={data.canOpenFinance} />)
      )}
    </div>
  );
}
