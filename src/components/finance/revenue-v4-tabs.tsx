"use client";

// OGS-402 — tab "Doanh thu & Hóa đơn" của /finance theo FIN Studio V4: 3 sub-tab Hóa đơn | Hợp đồng | Phụ lục (thanh mục con của khung).
//  - Hóa đơn: 4 thẻ KPI (cùng phạm vi lọc với bảng — revenue-tab-model.ts revenueKpis) + bảng ĐÚNG 12 cột (Mã INV cuối, cột Client/Brand
//    dính trái, cuộn ngang trên điện thoại) + ô tìm + callout. Bấm dòng → drawer chi tiết (invoice-drawer.tsx). ?new=1 (nút + Nhập Thu)
//    → form Nhập Thu mở sẵn như trước.
//  - Hợp đồng: ĐÚNG record fin_contract (Client Studio), chỉ hợp đồng chính. Bấm dòng → /finance/contracts/<id>.
//  - Phụ lục: phụ lục V6.3 (bảng annexes) + phụ lục cũ (fin_contract loại Phụ lục — G2). Phụ lục V6.3 không có liên kết hợp đồng → "—".
// Rỗng theo bộ lọc → "Chưa có dữ liệu"; tìm không ra → "Không có dòng khớp" + Xóa tìm kiếm. Đang tải: khung (finance-frame.tsx); lỗi tải:
// page.tsx hiện Thử lại.

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { OS_ACTION_CLASS, StatusChip } from "@/components/os/os-ui";
import { matchSearch, useFinFmt, useFinValueLabels } from "@/components/finance/finance-ui";
import { ContractFormDialog, InvoiceFormDialog } from "@/components/finance/finance-forms";
import { AnnexStatusChip } from "@/components/finance/annex-ui";
import { V4KpiCards, V4Panel, V4Search, V4Table, type V4Column } from "@/components/finance/fin-v4-ui";
import { InvoiceDrawer, REVENUE_STATUS_TONE } from "@/components/finance/invoice-drawer";
import { withFilterParam } from "@/lib/finance/finance-filter-model";
import { CONTRACT_STATUS_SORT, REVENUE_STATUS_SORT, annexListStatusRank, pairSortValue, rankIn } from "@/lib/finance/fin-sort-model";
import type { SortValue } from "@/lib/app-shell/shell-ux-model";
import type { FinanceOptions, InvoiceRow } from "@/lib/finance/finance-model";
import type { AnnexDto, AnnexStatusValue } from "@/lib/annexes/annex-model";
import {
  REVENUE_MONEY_COLUMNS,
  REVENUE_TABLE_COLUMNS,
  revenueKpis,
  revenueSearchMatches,
  revenueStatusCode,
  type ContractListRow,
  type LegacyAnnexRow,
  type RevenueTableColumn,
} from "@/lib/finance/revenue-tab-model";

const EMPTY = "—";

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={OS_ACTION_CLASS}>
      <Plus size={12} aria-hidden /> {label}
    </button>
  );
}

/** Rỗng theo bộ lọc chung của khung. */
function EmptyByFilter({ action }: { action?: ReactNode }) {
  const tTabs = useTranslations("components.finance.financeTabs");
  return <ScreenEmpty title={tTabs("chuaCoDuLieu")} hint={tTabs("khongCoBanGhiTheoBoLoc")} action={action} />;
}

// ---------- Hóa đơn ----------

export function RevenueInvoicesTab({
  rows,
  range,
  options,
  canManage,
  openNew,
}: {
  rows: InvoiceRow[];
  /** Kỳ đang lọc (ngày ghi nhận) — cho thẻ Doanh thu ghi nhận. */
  range: { from: string; to: string };
  options: FinanceOptions | null;
  canManage: boolean;
  openNew?: boolean;
}) {
  const t = useTranslations("components.finance.revenueV4");
  const tCol = useTranslations("components.finance.revenueV4.col");
  const tStatus = useTranslations("components.finance.revenueV4.status");
  const f = useFinFmt();
  const vl = useFinValueLabels();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(!!openNew && canManage && !!options);
  const kpi = useMemo(() => revenueKpis(rows, range), [rows, range]);
  const shown = rows.filter((r) => revenueSearchMatches(search, r));
  const money = (n: number) => f.vnd(n);

  const cell: Record<RevenueTableColumn, (r: InvoiceRow) => ReactNode> = {
    client: (r) => (
      <div className="min-w-0">
        <p className="truncate font-medium text-slate-900" title={r.customerOnlyName ?? undefined}>
          {r.customerOnlyName ?? EMPTY}
        </p>
        {r.brandName && <p className="truncate text-[11px] text-slate-500">{r.brandName}</p>}
      </div>
    ),
    project: (r) => <span title={r.projectName ?? undefined}>{r.projectCode ?? r.projectName ?? EMPTY}</span>,
    installment: (r) => <span className="inline-block max-w-[220px] truncate align-bottom">{[r.installment, r.servicePeriod].filter(Boolean).join(" · ") || EMPTY}</span>,
    revenueType: (r) => <StatusChip label={vl.revenueType(r.revenueType)} tone={r.revenueType === "REVENUE" ? "green" : "yellow"} />,
    exVat: (r) => money(r.amountExVat),
    vat: (r) => money(r.gross - r.amountExVat),
    gross: (r) => money(r.gross),
    received: (r) => money(r.received),
    outstanding: (r) => <span className={r.outstanding > 0 && revenueStatusCode(r) === "OVERDUE" ? "font-semibold text-red-600" : undefined}>{money(r.outstanding)}</span>,
    due: (r) => (r.dueDate ? f.ymd(r.dueDate) : EMPTY),
    status: (r) => {
      const s = revenueStatusCode(r);
      return <StatusChip label={tStatus(s)} tone={REVENUE_STATUS_TONE[s]} />;
    },
    code: (r) => (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpenId(r.id);
        }}
        className="font-semibold text-os-ink hover:underline"
      >
        {r.code}
      </button>
    ),
  };
  // OGS-445: giá trị sắp xếp của từng cột (bấm tiêu đề) — tiền theo số, Hạn theo ngày, Status việc gấp trước.
  const sortBy: Record<RevenueTableColumn, (r: InvoiceRow) => SortValue> = {
    client: (r) => pairSortValue(r.customerOnlyName, r.brandName),
    project: (r) => r.projectCode ?? r.projectName,
    installment: (r) => [r.installment, r.servicePeriod].filter(Boolean).join(" · "),
    revenueType: (r) => vl.revenueType(r.revenueType),
    exVat: (r) => r.amountExVat,
    vat: (r) => r.gross - r.amountExVat,
    gross: (r) => r.gross,
    received: (r) => r.received,
    outstanding: (r) => r.outstanding,
    due: (r) => r.dueDate,
    status: (r) => rankIn(REVENUE_STATUS_SORT, revenueStatusCode(r)),
    code: (r) => r.code,
  };
  const columns: V4Column<InvoiceRow>[] = REVENUE_TABLE_COLUMNS.map((key) => ({
    key,
    header: tCol(key),
    num: REVENUE_MONEY_COLUMNS.has(key),
    cell: cell[key],
    sortValue: sortBy[key],
  }));

  const closeForm = () => {
    setAdding(false);
    if (openNew) router.replace(`/finance?${withFilterParam(searchParams.toString(), {})}`, { scroll: false });
  };

  return (
    <>
      <V4KpiCards
        ariaLabel={t("kpi.aria")}
        items={[
          { label: t("kpi.recognized"), value: money(kpi.recognized), hint: t("kpi.recognizedHint") },
          { label: t("kpi.collected"), value: money(kpi.collected), hint: t("kpi.collectedHint") },
          { label: t("kpi.outstanding"), value: money(kpi.outstanding), hint: t("kpi.outstandingHint") },
          { label: t("kpi.held"), value: money(kpi.held.total), hint: t("kpi.heldHint", { deposit: money(kpi.held.deposit), collection: money(kpi.held.collection) }) },
        ]}
      />
      {rows.length === 0 ? (
        <EmptyByFilter />
      ) : (
        <V4Panel
          title={t("invoicesTitle")}
          subtitle={t("rows", { shown: shown.length, total: rows.length })}
          search={<V4Search value={search} onChange={setSearch} placeholder={t("searchPlaceholder")} />}
        >
          {shown.length === 0 ? (
            <ScreenNoResults title={t("noResults")} clearLabel={t("clearSearch")} onClear={() => setSearch("")} />
          ) : (
            <V4Table
              ariaLabel={t("tableAria", { title: t("invoicesTitle") })}
              columns={columns}
              rows={shown}
              rowKey={(r) => r.id}
              onOpen={(r) => setOpenId(r.id)}
              openLabel={(r) => t("openRow", { code: r.code })}
              minWidth="min-w-[1180px]"
            />
          )}
        </V4Panel>
      )}
      <p className="mt-3 rounded-lg border border-sky-100 bg-sky-50 px-3 py-2 text-[12px] leading-relaxed text-slate-700">{t("callout")}</p>
      {openId && <InvoiceDrawer invoiceId={openId} preview={rows.find((r) => r.id === openId) ?? null} onClose={() => setOpenId(null)} />}
      {adding && options && <InvoiceFormDialog open initial={null} options={options} onClose={closeForm} />}
    </>
  );
}

// ---------- Hợp đồng ----------

export function RevenueContractsTab({ rows, options, canManage }: { rows: ContractListRow[]; options: FinanceOptions | null; canManage: boolean }) {
  const t = useTranslations("components.finance.revenueV4");
  const tc = useTranslations("components.finance.revenueV4.contracts");
  const f = useFinFmt();
  const vl = useFinValueLabels();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const shown = rows.filter((r) => matchSearch(search, r.code, r.title, r.clientName, r.brandName, r.projectCode));
  const open = (r: ContractListRow) => router.push(`/finance/contracts/${r.id}`);
  const columns: V4Column<ContractListRow>[] = [
    {
      key: "client",
      header: tc("client"),
      cell: (r) => <span className="block truncate font-medium text-slate-900">{r.clientName ?? EMPTY}</span>,
      sortValue: (r) => r.clientName,
    },
    { key: "brand", header: tc("brand"), cell: (r) => r.brandName ?? EMPTY, sortValue: (r) => r.brandName },
    {
      key: "code",
      header: tc("code"),
      sortValue: (r) => r.code,
      cell: (r) => (
        <Link href={`/finance/contracts/${r.id}`} onClick={(e) => e.stopPropagation()} className="font-semibold text-os-ink hover:underline" title={r.title}>
          {r.code}
        </Link>
      ),
    },
    { key: "status", header: tc("status"), cell: (r) => <StatusChip label={vl.contractStatus(r.status)} tone="blue" />, sortValue: (r) => rankIn(CONTRACT_STATUS_SORT, r.status) },
    { key: "date", header: tc("date"), cell: (r) => f.ymd(r.date), sortValue: (r) => r.date },
  ];
  const add = canManage && options ? <AddButton label={tc("add")} onClick={() => setAdding(true)} /> : undefined;
  return (
    <>
      {rows.length === 0 ? (
        <EmptyByFilter action={add} />
      ) : (
        <V4Panel
          title={tc("title")}
          subtitle={t("rows", { shown: shown.length, total: rows.length })}
          search={
            <div className="flex flex-wrap items-center gap-2">
              <V4Search value={search} onChange={setSearch} placeholder={t("searchPlaceholder")} />
              {add}
            </div>
          }
        >
          {shown.length === 0 ? (
            <ScreenNoResults title={t("noResults")} clearLabel={t("clearSearch")} onClear={() => setSearch("")} />
          ) : (
            <V4Table ariaLabel={t("tableAria", { title: tc("title") })} columns={columns} rows={shown} rowKey={(r) => r.id} onOpen={open} openLabel={(r) => t("openRow", { code: r.code })} minWidth="min-w-[560px]" />
          )}
        </V4Panel>
      )}
      {adding && options && <ContractFormDialog open initial={null} options={options} onClose={() => setAdding(false)} />}
    </>
  );
}

// ---------- Phụ lục ----------
// OGS-368: không còn nút Tạo phụ lục riêng — phụ lục mới sinh cùng Project (form Tạo dự án), theo dõi trong Project.

type AnnexListItem =
  | { kind: "annex"; id: string; code: string; clientName: string; brandName: string; status: AnnexStatusValue; contractId: null; contractCode: null; href: string }
  | { kind: "legacy"; id: string; code: string; clientName: string | null; brandName: string | null; status: string; contractId: string | null; contractCode: string | null; href: string };

/** OGS-368: không có nút Tạo phụ lục — phụ lục mới sinh cùng Project. */
export function RevenueAnnexesTab({ annexes, legacy }: { annexes: AnnexDto[]; legacy: LegacyAnnexRow[] }) {
  const t = useTranslations("components.finance.revenueV4");
  const ta = useTranslations("components.finance.revenueV4.annexes");
  const tc = useTranslations("components.finance.revenueV4.contracts");
  const tAnnex = useTranslations("components.finance.annexes");
  const vl = useFinValueLabels();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const items: AnnexListItem[] = [
    ...annexes.map(
      (a): AnnexListItem => ({
        kind: "annex",
        id: a.id,
        code: a.number ?? tAnnex("chuaCoSo"),
        clientName: a.client.name,
        brandName: a.brand.name,
        status: a.status as AnnexStatusValue,
        contractId: null,
        contractCode: null,
        href: `/finance/annexes/${a.id}`,
      }),
    ),
    ...legacy.map(
      (a): AnnexListItem => ({
        kind: "legacy",
        id: a.id,
        code: a.code,
        clientName: a.clientName,
        brandName: a.brandName,
        status: a.status,
        contractId: a.parentId,
        contractCode: a.parentCode,
        href: `/finance/contracts/${a.id}`,
      }),
    ),
  ];
  const shown = items.filter((r) => matchSearch(search, r.code, r.clientName, r.brandName, r.contractCode));
  const columns: V4Column<AnnexListItem>[] = [
    {
      key: "client",
      header: tc("client"),
      cell: (r) => <span className="block truncate font-medium text-slate-900">{r.clientName ?? EMPTY}</span>,
      sortValue: (r) => r.clientName,
    },
    { key: "brand", header: tc("brand"), cell: (r) => r.brandName ?? EMPTY, sortValue: (r) => r.brandName },
    {
      key: "code",
      header: tc("code"),
      sortValue: (r) => r.code,
      cell: (r) => (
        <span className="inline-flex flex-wrap items-center gap-1">
          <Link href={r.href} onClick={(e) => e.stopPropagation()} className="font-semibold text-os-ink hover:underline">
            {r.code}
          </Link>
          {r.kind === "legacy" && <StatusChip label={ta("legacy")} tone="gray" />}
        </span>
      ),
    },
    {
      key: "status",
      header: tc("status"),
      cell: (r) => (r.kind === "annex" ? <AnnexStatusChip status={r.status} /> : <StatusChip label={vl.contractStatus(r.status)} tone="blue" />),
      sortValue: (r) => annexListStatusRank(r.kind, r.status),
    },
    {
      key: "contract",
      header: ta("contract"),
      sortValue: (r) => r.contractCode,
      cell: (r) =>
        r.contractId ? (
          <Link href={`/finance/contracts/${r.contractId}`} onClick={(e) => e.stopPropagation()} className="hover:underline">
            {r.contractCode}
          </Link>
        ) : (
          EMPTY
        ),
    },
  ];
  return (
    <>
      {items.length === 0 ? (
        <EmptyByFilter />
      ) : (
        <V4Panel
          title={ta("title")}
          subtitle={t("rows", { shown: shown.length, total: items.length })}
          search={<V4Search value={search} onChange={setSearch} placeholder={t("searchPlaceholder")} />}
        >
          {shown.length === 0 ? (
            <ScreenNoResults title={t("noResults")} clearLabel={t("clearSearch")} onClear={() => setSearch("")} />
          ) : (
            <V4Table
              ariaLabel={t("tableAria", { title: ta("title") })}
              columns={columns}
              rows={shown}
              rowKey={(r) => `${r.kind}:${r.id}`}
              onOpen={(r) => router.push(r.href)}
              openLabel={(r) => t("openRow", { code: r.code })}
              minWidth="min-w-[560px]"
            />
          )}
        </V4Panel>
      )}
    </>
  );
}
