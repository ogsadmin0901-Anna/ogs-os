import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { KpiCard, MoneyText, SectionCard } from "@/components/os/os-ui";
import { cn } from "@/lib/utils";
import type { ApprovalItem } from "@/lib/approvals/approval-model";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { formatBizValue } from "@/lib/ceo/goal-business-model";
import { formatOneDecimal } from "@/lib/ceo/ceo-goal-cards-model";
import { CONTRACT_STATUS_CODE, isOneOf, ACCEPTED_CONTRACT_STATUSES } from "@/lib/finance/finance-catalog";
import { OPS_CARDS, fmtYmd, isAllMonths, opsHref, sumAmount, type OpsCard, type OpsQuery, type OpsRows, type OpsSummary } from "@/lib/ceo/ceo-ops-model";

// Tab "Điều hành" của CEO Overview (OGS-190, V6.3 CEO · 02 — Mockup V6.3): 5 thẻ tiền theo Tháng + Trạng thái HĐ, dòng số hợp đồng khớp
// bộ lọc, danh sách gốc của thẻ đang mở (dòng Tổng = số trên thẻ), khối Chờ CEO duyệt (cùng nguồn nút Chờ tôi duyệt — OGS-179) và ghi chú
// công nợ kèm tổng quá hạn. Phần HIỂN THỊ thuần (không db) — trang /ceo nạp dữ liệu. Không có finance.view → không có số tiền nào.

export interface OpsMoney {
  summary: OpsSummary;
  /** Danh sách của thẻ đang mở (?card=); null = chưa mở thẻ nào. */
  list: OpsRows | null;
}

export interface OpsViewData {
  q: OpsQuery;
  /** null = người xem không có finance.view. */
  money: OpsMoney | null;
  /** null = người xem không có hàng chờ duyệt (khối hiện "Chưa có"). */
  approvals: { count: number; items: ApprovalItem[] } | null;
}

type Tr = ReturnType<typeof useTranslations>;

const money = (v: number, locale: BizLocale) => formatBizValue("VND", v, locale);
const pct = (ratio: number | null, locale: BizLocale) => (ratio === null ? "—" : `${formatOneDecimal(ratio * 100, locale)}%`);
const ymd = (d: string | null) => (d ? fmtYmd(d) : "—");

function Missing({ text }: { text: string }) {
  return <span className="text-[18px] font-medium text-os-muted">{text}</span>;
}

function CardLink({ q, card, active, children }: { q: OpsQuery; card: OpsCard; active: boolean; children: ReactNode }) {
  return (
    <Link
      href={opsHref({ ...q, card: active ? null : card })}
      aria-current={active ? "true" : undefined}
      data-ops-card={card}
      className={cn(
        "block min-w-0 rounded-xl outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-os-accent",
        active ? "ring-2 ring-os-accent" : "hover:ring-1 hover:ring-os-line",
      )}
    >
      {children}
    </Link>
  );
}

function OpsCards({ q, m, locale, t }: { q: OpsQuery; m: OpsMoney; locale: BizLocale; t: Tr }) {
  const s = m.summary;
  const notAvailable = t("chuaCo");
  // OGS-240: Tất cả tháng → câu gợi ý theo mọi thời gian (Còn phải thu tới hôm nay).
  const h = isAllMonths(q.month) ? "hintAll" : "hint";
  const cards: Record<OpsCard, { value: ReactNode; hint: ReactNode }> = {
    value: { value: money(s.value, locale), hint: t(`${h}.value`) },
    collected: { value: money(s.collected, locale), hint: t("hint.collected", { pct: pct(s.collectedRatio, locale) }) },
    receivable: { value: money(s.receivable, locale), hint: t(`${h}.receivable`) },
    budget: { value: s.budget === null ? <Missing text={notAvailable} /> : money(s.budget, locale), hint: s.budget === null ? t(`${h}.budgetMissing`) : t(`${h}.budget`) },
    spent: { value: s.spent === null ? <Missing text={notAvailable} /> : money(s.spent, locale), hint: t("hint.spent", { pct: pct(s.spentRatio, locale) }) },
  };
  return (
    <div className="space-y-2">
      <div role="group" aria-label={t(isAllMonths(q.month) ? "cardsAriaAll" : "cardsAria")} className="grid grid-cols-1 gap-4 min-[560px]:grid-cols-2 min-[1180px]:grid-cols-5">
        {OPS_CARDS.map((card) => (
          <CardLink key={card} q={q} card={card} active={q.card === card}>
            <KpiCard label={t(`cards.${card}`)} value={cards[card].value} hint={cards[card].hint} />
          </CardLink>
        ))}
      </div>
      <p className="text-[12px] text-os-muted" data-ops-contract-count>
        {t("soHopDong", { contracts: s.contractCount, annexes: s.annexCount })}
      </p>
    </div>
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
  if (rows.length === 0) return <p className="py-6 text-center text-[13px] text-os-muted">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-os-line bg-os-soft text-left text-[12px] font-medium text-os-muted">
            {cols.map((c) => (
              <th key={c.header} scope="col" className={cn("px-3 py-2 font-medium", c.num && "text-right")}>
                {c.header}
              </th>
            ))}
            <th scope="col" className="px-3 py-2 text-right font-medium">
              {amountHeader}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-os-line last:border-b-0 hover:bg-os-soft">
              {cols.map((c, i) => (
                <td key={c.header} className={cn("px-3 py-2 align-top text-os-ink", c.num && "text-right tabular-nums")}>
                  {i === 0 && r.href ? (
                    <Link href={r.href} className="font-medium hover:underline">
                      {c.cell(r)}
                    </Link>
                  ) : (
                    c.cell(r)
                  )}
                </td>
              ))}
              <td className="px-3 py-2 text-right align-top font-medium text-os-ink">
                <MoneyText value={money(r.amount, locale)} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-os-line font-semibold text-os-ink">
            <th scope="row" colSpan={cols.length} className="px-3 py-2 text-left">
              {totalLabel}
            </th>
            <td className="px-3 py-2 text-right" data-ops-list-total>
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
    <SectionCard
      id="ceo-ops-list"
      title={t("list.tieuDe", { card: t(`cards.${list.card}`) })}
      subtitle={t("list.phuDe", { count: list.rows.length, source: t(`list.${isAllMonths(q.month) ? "nguonAll" : "nguon"}.${list.card}`) })}
      action={
        <Link href={opsHref({ ...q, card: null })} className="inline-flex h-8 items-center rounded-md px-2.5 text-[12px] font-medium text-os-muted hover:bg-os-soft">
          {t("list.dong")}
        </Link>
      }
    >
      {table}
    </SectionCard>
  );
}

// ---------- Chờ CEO duyệt ----------

function Approvals({ data, t }: { data: OpsViewData["approvals"]; t: Tr }) {
  const tKind = useTranslations("components.approvals.myApprovals");
  return (
    <SectionCard
      id="ceo-ops-approvals"
      title={t("approvals.tieuDe")}
      subtitle={data ? t("approvals.phuDe", { count: data.count }) : undefined}
    >
      {!data ? (
        <p className="py-4 text-center text-[13px] text-os-muted">{t("chuaCo")}</p>
      ) : data.items.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-os-muted" data-screen-state="empty">
          {t("approvals.trong")}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-[13px]" data-ceo-approvals={data.count}>
            <thead>
              <tr className="border-b border-os-line bg-os-soft text-left text-[12px] text-os-muted">
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("approvals.viec")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("approvals.tu")}
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  {t("approvals.loai")}
                </th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((item) => {
                const title = (
                  <>
                    {item.code && <span className="mr-1.5 font-mono text-[12px] text-os-muted">{item.code}</span>}
                    {item.title}
                  </>
                );
                return (
                  <tr key={item.id} className="border-b border-os-line last:border-b-0 hover:bg-os-soft" data-approval-item={item.id}>
                    <td className="px-3 py-2 align-top text-os-ink">
                      {item.href ? (
                        <Link href={item.href} className="font-medium hover:underline">
                          {title}
                        </Link>
                      ) : (
                        title
                      )}
                      {item.context && <span className="block text-[12px] text-os-muted">{item.context}</span>}
                    </td>
                    <td className="px-3 py-2 align-top text-os-ink">{item.submittedBy?.name ?? "—"}</td>
                    <td className="px-3 py-2 align-top text-os-ink">
                      {tKind(`nhom.${item.kind}`)}
                      {item.kind === "task" && <span className="ml-1 text-[12px] text-os-muted">· {item.level === 1 ? tKind("capMot") : tKind("capCeo")}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

// ---------- Ghi chú công nợ ----------

function DebtNote({ m, locale, t }: { m: OpsMoney | null; locale: BizLocale; t: Tr }) {
  return (
    <SectionCard id="ceo-ops-debt" title={t("debt.tieuDe")}>
      <p className="text-[13px] text-os-ink" data-ops-debt-note>
        {t("debtNote")}
      </p>
      <p className="mt-2 text-[13px] text-os-muted">
        {m ? (
          <>
            {t("debt.tongQuaHan")}{" "}
            <MoneyText value={money(m.summary.overdue.amount, locale)} className={cn("font-semibold", m.summary.overdue.amount > 0 ? "text-os-danger" : "text-os-ink")} />{" "}
            {t("debt.soHoaDon", { count: m.summary.overdue.count })}
          </>
        ) : (
          t("canQuyenFinance")
        )}
      </p>
    </SectionCard>
  );
}

/** Toàn bộ tab Điều hành (dưới thanh lọc). */
export function CeoOpsView({ data, locale }: { data: OpsViewData; locale: BizLocale }) {
  const t = useTranslations("components.ceo.ops");
  return (
    <div className="space-y-5">
      {data.money ? (
        <>
          <OpsCards q={data.q} m={data.money} locale={locale} t={t} />
          {data.money.list && <OpsList q={data.q} list={data.money.list} locale={locale} t={t} />}
        </>
      ) : (
        <p role="note" className="rounded-xl border border-os-line bg-os-surface px-4 py-6 text-center text-[13px] text-os-muted">
          {t("canQuyenFinance")}
        </p>
      )}
      <div className="grid grid-cols-1 gap-x-4 min-[1180px]:grid-cols-[2fr_1fr]">
        <Approvals data={data.approvals} t={t} />
        <DebtNote m={data.money} locale={locale} t={t} />
      </div>
    </div>
  );
}
