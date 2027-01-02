import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { MoneyText } from "@/components/os/os-ui";
import { MockCard, MockMissing, MockStat, mockButton, mockTable } from "@/components/ceo/ceo-cash-ui";
import { KpiFitGroup } from "@/components/os/kpi-fit-group";
import { cn } from "@/lib/utils";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { formatBizValue } from "@/lib/ceo/goal-business-model";
import { formatOneDecimal } from "@/lib/ceo/ceo-goal-cards-model";
import { CONTRACT_STATUS_CODE, isOneOf, ACCEPTED_CONTRACT_STATUSES } from "@/lib/finance/finance-catalog";
import { OPS_CARDS, fmtYmd, opsHref, sumAmount, type OpsCard, type OpsQuery, type OpsRows, type OpsSummary } from "@/lib/ceo/ceo-ops-model";

// Tab "Dòng tiền & Công nợ" của CEO Command Center (trước là "Điều hành" — OGS-190, V6.3 CEO · 02): 5 thẻ tiền (TRƯỚC VAT — nhãn ghi rõ)
// theo kỳ chung (OGS-340) + Trạng thái HĐ, dòng số hợp đồng khớp bộ lọc + ghi chú công nợ, danh sách gốc của thẻ đang mở (dòng Tổng = số
// trên thẻ). OGS-337: khối Chờ CEO duyệt chuyển thành hộp dùng chung (OGS-380: đã bỏ hẳn). OGS-340: bỏ khối "Còn phải thu & quá
// hạn" riêng (Quá hạn gồm VAT nằm ở 6 KPI). OGS-361: nằm ở phần dưới của tab (giữ của OS), chỉ đổi kiểu cho cùng kiểu thẻ mockup. Phần HIỂN
// THỊ thuần (không db) — trang /ceo nạp dữ liệu, chỉ gọi khi người xem có finance.view.

export interface OpsMoney {
  summary: OpsSummary;
  /** Danh sách của thẻ đang mở (?card=); null = chưa mở thẻ nào. */
  list: OpsRows | null;
}

export interface OpsViewData {
  q: OpsQuery;
  money: OpsMoney;
}

type Tr = ReturnType<typeof useTranslations>;

const money = (v: number, locale: BizLocale) => formatBizValue("VND", v, locale);
const pct = (ratio: number | null, locale: BizLocale) => (ratio === null ? "—" : `${formatOneDecimal(ratio * 100, locale)}%`);
const ymd = (d: string | null) => (d ? fmtYmd(d) : "—");

function Missing({ text }: { text: string }) {
  return <MockMissing big>{text}</MockMissing>;
}

function CardLink({ q, card, active, children }: { q: OpsQuery; card: OpsCard; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={opsHref({ ...q, card: active ? null : card })}
      scroll={false}
      aria-current={active ? "true" : undefined}
      data-ops-card={card}
      className={cn(
        "block min-w-0 rounded-[14px] outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-[#3b795e]",
        active ? "ring-2 ring-[#3b795e]" : "hover:ring-1 hover:ring-[#b9c9b9]",
      )}
    >
      {children}
    </Link>
  );
}

/** Thẻ tính trước VAT (chip "Trước VAT"); Ngân sách / Đã chi là hạn mức / yêu cầu chi nhập tay. */
const EX_VAT_CARDS: ReadonlySet<OpsCard> = new Set<OpsCard>(["value", "collected", "receivable"]);

function OpsCards({ q, m, locale, t }: { q: OpsQuery; m: OpsMoney; locale: BizLocale; t: Tr }) {
  const s = m.summary;
  const notAvailable = t("chuaCo");
  const cards: Record<OpsCard, { value: string | ReactNode; hint: ReactNode }> = {
    value: { value: money(s.value, locale), hint: t("hint.value") },
    collected: { value: money(s.collected, locale), hint: t("hint.collected", { pct: pct(s.collectedRatio, locale) }) },
    receivable: { value: money(s.receivable, locale), hint: t("hint.receivable") },
    budget: { value: s.budget === null ? <Missing text={notAvailable} /> : money(s.budget, locale), hint: s.budget === null ? t("hint.budgetMissing") : t("hint.budget") },
    spent: { value: s.spent === null ? <Missing text={notAvailable} /> : money(s.spent, locale), hint: t("hint.spent", { pct: pct(s.spentRatio, locale) }) },
  };
  return (
    <section className="space-y-2" aria-labelledby="ceo-ops-cards-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="ceo-ops-cards-title" className="text-[17px] font-semibold tracking-[-0.3px] text-[#172b25]">
          {t("cardsTitle")}
        </h2>
        <span className="text-[12px] text-[#667a70]">{t("cardsVatNote")}</span>
      </div>
      <KpiFitGroup role="group" aria-label={t("cardsAria")} className="grid grid-cols-2 gap-3 min-[1180px]:grid-cols-5">
        {OPS_CARDS.map((card) => (
          <CardLink key={card} q={q} card={card} active={q.card === card}>
            <MockStat label={t(`cards.${card}`)} value={cards[card].value} small={cards[card].hint} chip={EX_VAT_CARDS.has(card) ? t("truocVat") : undefined} />
          </CardLink>
        ))}
      </KpiFitGroup>
      <p className="text-[12px] text-[#667a70]" data-ops-contract-count>
        {t("soHopDong", { contracts: s.contractCount, annexes: s.annexCount })}
      </p>
      <p className="text-[12px] text-[#667a70]" data-ops-debt-note>
        {t("debtNote")}
      </p>
    </section>
  );
}

// ---------- Danh sách gốc của thẻ ----------

interface Col<T> {
  header: string;
  cell: (row: T) => ReactNode;
  num?: boolean;
}

function RowsTable<T extends { id: string; amount: number; href: string | null }>({
  rows,
  cols,
  totalLabel,
  locale,
  empty,
  amountHeader,
}: {
  rows: readonly T[];
  cols: readonly Col<T>[];
  totalLabel: string;
  locale: BizLocale;
  empty: string;
  amountHeader: string;
}) {
  if (rows.length === 0) return <p className="py-6 text-center text-[13px] text-[#667a70]">{empty}</p>;
  return (
    <div className="overflow-x-auto rounded-[10px] border border-[#e8eee6]">
      <table className={cn(mockTable.table, "min-w-[640px]")}>
        <thead>
          <tr>
            {cols.map((c) => (
              <th key={c.header} scope="col" className={cn(mockTable.th, c.num && "text-right")}>
                {c.header}
              </th>
            ))}
            <th scope="col" className={cn(mockTable.th, "text-right")}>
              {amountHeader}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={mockTable.tr}>
              {cols.map((c, i) => (
                <td key={c.header} className={cn(mockTable.td, "align-top", c.num && mockTable.num)}>
                  {i === 0 && r.href ? (
                    <Link href={r.href} className="font-medium hover:underline">
                      {c.cell(r)}
                    </Link>
                  ) : (
                    c.cell(r)
                  )}
                </td>
              ))}
              <td className={cn(mockTable.td, mockTable.num, "align-top font-medium")}>
                <MoneyText value={money(r.amount, locale)} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold text-[#172b25]">
            <th scope="row" colSpan={cols.length} className="p-3 text-left">
              {totalLabel}
            </th>
            <td className="whitespace-nowrap p-3 text-right tabular-nums" data-ops-list-total>
              <MoneyText value={money(sumAmount(rows), locale)} />
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function OpsList({ q, list, locale, t }: { q: OpsQuery; list: OpsRows; locale: BizLocale; t: Tr }) {
  const tStatus = useTranslations("common.finContractStatus");
  const statusText = (s: string) => (isOneOf(ACCEPTED_CONTRACT_STATUSES, s) ? tStatus(CONTRACT_STATUS_CODE[s]) : s);
  const common = { totalLabel: t("list.tong"), locale, empty: t("list.trong") };
  let table: ReactNode;
  switch (list.card) {
    case "value":
      table = (
        <RowsTable
          {...common}
          rows={list.rows}
          amountHeader={t("list.giaTriTruocVat")}
          cols={[
            { header: t("list.ma"), cell: (r) => r.code },
            { header: t("list.ten"), cell: (r) => r.title },
            { header: t("list.loai"), cell: (r) => (r.kind === "ANNEX" ? t("list.phuLuc") : t("list.hopDong")) },
            { header: t("list.trangThaiHd"), cell: (r) => statusText(r.status) },
            { header: t("list.ngayKy"), cell: (r) => ymd(r.signedYmd) },
          ]}
        />
      );
      break;
    case "collected":
      table = (
        <RowsTable
          {...common}
          rows={list.rows}
          amountHeader={t("list.daThuTruocVat")}
          cols={[
            { header: t("list.hoaDon"), cell: (r) => r.invoiceCode },
            { header: t("list.hopDong"), cell: (r) => r.contractCode },
            { header: t("list.giaoDich"), cell: (r) => r.bankCode ?? "—" },
            { header: t("list.ngayGiaoDich"), cell: (r) => ymd(r.bankYmd) },
            { header: t("list.tienChang"), num: true, cell: (r) => <MoneyText value={money(r.gross, locale)} /> },
          ]}
        />
      );
      break;
    case "receivable":
      table = (
        <RowsTable
          {...common}
          rows={list.rows}
          amountHeader={t("list.conPhaiThuTruocVat")}
          cols={[
            { header: t("list.hoaDon"), cell: (r) => r.code },
            { header: t("list.hopDong"), cell: (r) => r.contractCode },
            { header: t("list.ngayXuat"), cell: (r) => ymd(r.issueYmd) },
            {
              header: t("list.hanThanhToan"),
              cell: (r) => (
                <span className={r.overdue ? "font-medium text-os-danger" : undefined}>
                  {ymd(r.dueYmd)}
                  {r.overdue ? ` · ${t("list.quaHan")}` : ""}
                </span>
              ),
            },
          ]}
        />
      );
      break;
    case "budget":
      table = (
        <RowsTable
          {...common}
          rows={list.rows}
          amountHeader={t("list.nganSach")}
          cols={[
            { header: t("list.duAn"), cell: (r) => r.projectName },
            { header: t("list.khach"), cell: (r) => r.customerName ?? "—" },
            { header: t("list.nhan"), cell: (r) => r.brandName },
          ]}
        />
      );
      break;
    case "spent":
      table = (
        <RowsTable
          {...common}
          rows={list.rows}
          amountHeader={t("list.soTienChi")}
          cols={[
            { header: t("list.khoanChi"), cell: (r) => r.item },
            { header: t("list.duAn"), cell: (r) => r.projectName },
            { header: t("list.nguoiYeuCau"), cell: (r) => r.requesterName ?? "—" },
            { header: t("list.ngayDuyet"), cell: (r) => ymd(r.decidedYmd) },
          ]}
        />
      );
      break;
  }
  return (
    <MockCard
      id="ceo-ops-list"
      title={t("list.tieuDe", { card: t(`cards.${list.card}`) })}
      sub={t("list.phuDe", { count: list.rows.length, source: t(`list.nguon.${list.card}`) })}
      action={
        <Link href={opsHref({ ...q, card: null })} scroll={false} className={mockButton}>
          {t("list.dong")}
        </Link>
      }
    >
      {table}
    </MockCard>
  );
}

/** 5 thẻ cũ + danh sách của thẻ đang mở (dưới bộ lọc trạng thái HĐ). */
export function CeoOpsView({ data, locale }: { data: OpsViewData; locale: BizLocale }) {
  const t = useTranslations("components.ceo.ops");
  return (
    <div className="space-y-[14px]">
      <OpsCards q={data.q} m={data.money} locale={locale} t={t} />
      {data.money.list && <OpsList q={data.q} list={data.money.list} locale={locale} t={t} />}
    </div>
  );
}
