"use client";

// OGS-405 — Tab 6 "Phải thu & Phải trả" của /finance (FIN Studio V4), 2 sub-tab AR | AP (thanh mục con của khung). Máy chủ đã kiểm
// finance.view + finance.recon.view; số liệu = buildArApAging (cùng hàm Tổng quan + CEO) tại Ngày báo cáo (?asof=, mặc định hôm nay).
// Thanh lọc chung (finance-frame.tsx): Client · Brand · Trạng thái (4 cảnh báo) · Ngày báo cáo · NCC (chỉ AP) · Xuất Excel / CSV.
//  - AR: 3 thẻ tổng (Tổng còn nợ = thương mại + khác) rồi 2 bảng "Phải thu thương mại" (hóa đơn Dịch vụ) và "Phải thu khác" (Đặt cọc, Thu
//    hộ 3388, Thu nhập tài chính, Thu nhập khác) — mỗi bảng có 7 KPI tính riêng.
//  - AP: 7 KPI + bảng "Phải trả nhà cung cấp".
//  - Bảng ĐÚNG 8 cột (arap-tab-model.ts ARAP_TABLE_COLUMNS), Mã chứng từ cuối, cột đầu dính trái, tiền đủ chữ số căn phải.
//  - Bấm dòng → drawer: công nợ tại ngày báo cáo, các đợt thu / chi (đợt nào đã trừ), chứng từ gốc (INV / EXP — drawer có sẵn của tab 3 / 4:
//    lịch sử + đủ cột FO sheet 03 / 04).
// Ô tìm lọc ngay trên máy (ghi ?q= bằng history.replaceState để Xuất CSV / Excel theo đúng ô tìm). Rỗng / lọc không ra → thông báo; đang
// tải: khung xương của khung trang; lỗi tải: page.tsx hiện Thử lại (không hiện số 0).

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ScreenEmpty, ScreenError, ScreenLoading, ScreenNoResults } from "@/components/screen-state";
import { OS_ACTION_CLASS, StatusChip, type StatusTone } from "@/components/os/os-ui";
import { useFinFmt } from "@/components/finance/finance-ui";
import { useFinValueLabels } from "@/components/finance/fin-labels";
import { DrawerBlock, DrawerFields, FinDrawer, V4KpiCards, V4Panel, V4Search, V4Table, type V4Column } from "@/components/finance/fin-v4-ui";
import { InvoiceDrawerBody } from "@/components/finance/invoice-drawer";
import { ExpenseDrawerBody } from "@/components/finance/expense-drawer";
import { getInvoiceDrawer } from "@/actions/finance-invoice-drawer";
import { getExpenseDrawer } from "@/actions/finance-expense-drawer";
import { actionErrorMessage } from "@/lib/action-error";
import { ARAP_ANCHOR } from "@/lib/finance/finance-catalog";
import type { AgingRow, ArApAllocation } from "@/lib/finance/finance-formulas";
import type { ArApView } from "@/lib/finance/finance-queries";
import type { ExpenseRow, InvoiceRow } from "@/lib/finance/finance-model";
import type { InvoiceDrawerData } from "@/lib/finance/revenue-tab-model";
import type { ExpenseDrawerData } from "@/lib/finance/expense-tab-model";
import {
  ARAP_TABLE_COLUMNS,
  alertsOf,
  arapKpis,
  cleanArApQuery,
  daysOverdueCell,
  filterArApRows,
  type ArApAlert,
  type ArApSide,
  type ArApTableColumn,
  type ArApTableFilter,
} from "@/lib/finance/arap-tab-model";
import { alertRank } from "@/lib/finance/fin-sort-model";
import type { SortValue } from "@/lib/app-shell/shell-ux-model";
import { cn } from "@/lib/utils";

const EMPTY = "—";

const ALERT_TONE: Record<ArApAlert, StatusTone> = { OVERDUE: "red", DUE_SOON: "yellow", PARTIAL: "blue", NO_DUE: "gray" };

/** Chữ cảnh báo theo phía: AR "Thu một phần", AP "Trả một phần". */
function useAlertLabel(side: ArApSide): (a: ArApAlert) => string {
  const t = useTranslations("components.finance.arapV4");
  return (a) => t(side === "ar" ? `alertAr.${a}` : `alertAp.${a}`);
}

function AlertChips({ row, side }: { row: AgingRow; side: ArApSide }) {
  const label = useAlertLabel(side);
  const t = useTranslations("components.finance.arapV4");
  const alerts = alertsOf(row);
  if (alerts.length === 0) return <span className="text-slate-400">{EMPTY}</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {alerts.map((a) => (
        <StatusChip key={a} label={a === "OVERDUE" ? t("overdueDays", { days: row.daysOverdue }) : label(a)} tone={ALERT_TONE[a]} />
      ))}
    </span>
  );
}

// ---------- Tab ----------

export function ArApTab({
  view,
  side,
  filter,
  today,
  canManage,
}: {
  view: ArApView;
  side: ArApSide;
  /** Trạng thái + NCC từ URL (ô tìm giữ ở máy, khởi tạo từ ?q=). */
  filter: ArApTableFilter;
  /** Hôm nay (giờ VN) "YYYY-MM-DD" — báo khi Ngày báo cáo khác hôm nay. */
  today: string;
  canManage: boolean;
}) {
  const t = useTranslations("components.finance.arapV4");
  const f = useFinFmt();
  const [q, setQ] = useState(filter.q);
  // ?q= đổi từ ngoài ô tìm (Xoá bộ lọc, Quay lại) → ô tìm theo URL. Gõ phím cũng ghi ?q= (đã cắt khoảng trắng) nên chỉ đặt lại khi khác chữ đang gõ.
  const urlQ = useSearchParams().get("q") ?? "";
  const [syncedQ, setSyncedQ] = useState(urlQ);
  if (urlQ !== syncedQ) {
    setSyncedQ(urlQ);
    if (cleanArApQuery(q) !== cleanArApQuery(urlQ)) setQ(cleanArApQuery(urlQ));
  }
  const [open, setOpen] = useState<AgingRow | null>(null);
  const onSearch = useCallback((value: string) => {
    setQ(value);
    // Ghi ?q= lên URL (không tải lại trang) để nút Xuất CSV / Excel gửi đúng ô tìm.
    const url = new URL(window.location.href);
    if (value.trim()) url.searchParams.set("q", value.trim().slice(0, 100));
    else url.searchParams.delete("q");
    window.history.replaceState(null, "", url.toString());
  }, []);
  const active: ArApTableFilter = { ...filter, q };
  const filtering = !!(active.status || active.vendor || q.trim());
  const base = side === "ar" ? view.ar : view.ap;
  const shown = filterArApRows(base.rows, active, side);
  const clearSearch = q.trim() ? () => onSearch("") : undefined;

  const note = (
    <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-[12px] text-slate-600">
        {t(view.asOf === today ? "asOfToday" : view.asOf > today ? "asOfFuture" : "asOfPast", { date: f.ymd(view.asOf) })}
      </p>
      <V4Search value={q} onChange={onSearch} placeholder={t("searchPlaceholder")} />
    </div>
  );

  if (base.rows.length === 0) {
    return (
      <div className="min-w-0">
        {note}
        <ScreenEmpty title={t(side === "ar" ? "emptyAr" : "emptyAp", { date: f.ymd(view.asOf) })} hint={t("emptyHint")} />
        <Callout />
      </div>
    );
  }

  if (side === "ap") {
    return (
      <div id={ARAP_ANCHOR.ap} className="min-w-0 scroll-mt-4">
        {note}
        <KpiCards rows={shown} label={t("kpiAria", { title: t("apTitle") })} side="ap" />
        <ArApPanel id={null} title={t("apTitle")} rows={shown} total={base.rows.length} side="ap" filtering={filtering} onClear={clearSearch} onOpen={setOpen} />
        <Callout />
        {open && <ArApDrawer row={open} side="ap" asOf={view.asOf} canManage={canManage} onClose={() => setOpen(null)} />}
      </div>
    );
  }

  const trade = shown.filter((r) => r.detail?.arKind === "TRADE");
  const other = shown.filter((r) => r.detail?.arKind === "OTHER");
  const sum = (rows: readonly AgingRow[]) => rows.reduce((s, r) => s + r.outstanding, 0);
  return (
    <div id={ARAP_ANCHOR.ar} className="min-w-0 scroll-mt-4">
      {note}
      <V4KpiCards
        cols={3}
        ariaLabel={t("arTotalsAria")}
        items={[
          { label: t("arTotal"), value: f.vnd(sum(shown)), hint: t("arTotalHint", { count: shown.length }) },
          { label: t("arTradeTitle"), value: f.vnd(sum(trade)), hint: t("countItems", { count: trade.length }) },
          { label: t("arOtherTitle"), value: f.vnd(sum(other)), hint: t("countItems", { count: other.length }) },
        ]}
      />
      <div className="space-y-[var(--os-block-gap)]">
        <ArApPanel
          id="fin-ar-trade"
          title={t("arTradeTitle")}
          hint={t("arTradeHint")}
          rows={trade}
          total={base.rows.filter((r) => r.detail?.arKind === "TRADE").length}
          side="ar"
          filtering={filtering}
          onClear={clearSearch}
          onOpen={setOpen}
          kpis
        />
        <ArApPanel
          id="fin-ar-other"
          title={t("arOtherTitle")}
          hint={t("arOtherHint")}
          rows={other}
          total={base.rows.filter((r) => r.detail?.arKind === "OTHER").length}
          side="ar"
          filtering={filtering}
          onClear={clearSearch}
          onOpen={setOpen}
          kpis
        />
      </div>
      <Callout />
      {open && <ArApDrawer row={open} side="ar" asOf={view.asOf} canManage={canManage} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Callout() {
  const t = useTranslations("components.finance.arapV4");
  return <p className="mt-3 rounded-lg border border-sky-100 bg-sky-50 px-3 py-2 text-[12px] leading-relaxed text-slate-700">{t("callout")}</p>;
}

/** 7 KPI của 1 nhóm dòng (đã lọc): Tổng còn nợ · 5 khoảng · Sắp đến hạn. */
function KpiCards({ rows, label, side }: { rows: readonly AgingRow[]; label: string; side: ArApSide }) {
  const t = useTranslations("components.finance.arapV4");
  const f = useFinFmt();
  return (
    <V4KpiCards
      cols={7}
      ariaLabel={label}
      items={arapKpis(rows).map((k) => ({
        label: k.key === "total" ? t(side === "ar" ? "kpi.totalAr" : "kpi.totalAp") : t(`kpi.${k.key}`),
        value: f.vnd(k.total),
        hint: k.key === "dueSoon" ? t("kpi.dueSoonHint", { count: k.count }) : k.key === "total" ? t("kpi.totalHint", { count: k.count }) : t("countItems", { count: k.count }),
      }))}
    />
  );
}

function ArApPanel({
  id,
  title,
  hint,
  rows,
  total,
  side,
  filtering,
  onClear,
  onOpen,
  kpis,
}: {
  id: string | null;
  title: string;
  hint?: string;
  rows: AgingRow[];
  /** Số dòng trước khi lọc. */
  total: number;
  side: ArApSide;
  filtering: boolean;
  onClear?: () => void;
  onOpen: (row: AgingRow) => void;
  /** AR: 7 KPI riêng của bảng trong khung. */
  kpis?: boolean;
}) {
  const t = useTranslations("components.finance.arapV4");
  const tCol = useTranslations("components.finance.arapV4.col");
  const f = useFinFmt();
  const cell: Record<ArApTableColumn, (r: AgingRow) => ReactNode> = {
    party: (r) => (
      <span className="block truncate font-medium text-slate-900" title={r.detail?.party ?? r.label ?? undefined}>
        {r.detail?.party ?? EMPTY}
      </span>
    ),
    content: (r) => (
      <span className="block max-w-[280px] truncate" title={r.detail?.content ?? undefined}>
        {r.detail?.content ?? EMPTY}
      </span>
    ),
    due: (r) => (r.dueDate ? <span className={cn(r.tone === "red" && "font-semibold text-os-danger", r.tone === "orange" && "font-semibold text-orange-700")}>{f.ymd(r.dueDate)}</span> : <span className="text-slate-500">{t("noDue")}</span>),
    daysOverdue: (r) => {
      const n = daysOverdueCell(r);
      return n === null ? "" : <span className="font-semibold text-os-danger">{n}</span>;
    },
    outstanding: (r) => <span className={cn("font-semibold", r.daysOverdue > 0 ? "text-os-danger" : "text-slate-900")}>{f.vnd(r.outstanding)}</span>,
    pic: (r) => r.detail?.pic ?? EMPTY,
    alert: (r) => <AlertChips row={r} side={side} />,
    code: (r) => (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpen(r);
        }}
        className="font-semibold text-os-ink hover:underline"
      >
        {r.code}
      </button>
    ),
  };
  // OGS-445: giá trị sắp xếp của từng cột (bấm tiêu đề) — Hạn theo ngày (không có hạn ở cuối), tiền theo số, Cảnh báo gấp nhất trước.
  const sortBy: Record<ArApTableColumn, (r: AgingRow) => SortValue> = {
    party: (r) => r.detail?.party,
    content: (r) => r.detail?.content,
    due: (r) => r.dueDate,
    daysOverdue: (r) => daysOverdueCell(r),
    outstanding: (r) => r.outstanding,
    pic: (r) => r.detail?.pic,
    alert: (r) => alertRank(alertsOf(r)),
    code: (r) => r.code,
  };
  const columns: V4Column<AgingRow>[] = ARAP_TABLE_COLUMNS.map((key) => ({
    key,
    header: key === "party" ? tCol(side === "ar" ? "partyAr" : "partyAp") : tCol(key),
    num: key === "outstanding" || key === "daysOverdue",
    cell: cell[key],
    sortValue: sortBy[key],
  }));
  const sum = rows.reduce((s, r) => s + r.outstanding, 0);
  return (
    <V4Panel title={title} subtitle={[hint, t("rows", { shown: rows.length, total, sum: f.vnd(sum) })].filter(Boolean).join(" · ")}>
      <div id={id ?? undefined} className="scroll-mt-4">
        {kpis && <KpiCards rows={rows} label={t("kpiAria", { title })} side={side} />}
        {rows.length === 0 ? (
          total === 0 ? (
            <p className="py-6 text-center text-[13px] text-slate-600">{t("panelEmpty")}</p>
          ) : (
            <ScreenNoResults title={t("noResults")} hint={filtering ? t("noResultsHint") : undefined} onClear={onClear} clearLabel={onClear ? t("clearSearch") : undefined} />
          )
        ) : (
          <V4Table
            ariaLabel={t("tableAria", { title })}
            columns={columns}
            rows={rows}
            rowKey={(r) => r.id}
            onOpen={onOpen}
            openLabel={(r) => t("openRow", { code: r.code })}
            minWidth="min-w-[980px]"
          />
        )}
      </div>
    </V4Panel>
  );
}

// ---------- Drawer ----------

type DocState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "invoice"; data: InvoiceDrawerData<InvoiceRow> }
  | { status: "expense"; data: ExpenseDrawerData<ExpenseRow> };

function ArApDrawer({ row, side, asOf, canManage, onClose }: { row: AgingRow; side: ArApSide; asOf: string; canManage: boolean; onClose: () => void }) {
  const t = useTranslations("components.finance.arapV4.drawer");
  const tBucket = useTranslations("components.finance.arap.bucket");
  const tV4 = useTranslations("components.finance.arapV4");
  const f = useFinFmt();
  const vl = useFinValueLabels();
  const d = row.detail;
  const [doc, setDoc] = useState<DocState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const retry = useCallback(() => {
    setDoc({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);
  useEffect(() => {
    let alive = true;
    const load: Promise<DocState> =
      side === "ar"
        ? getInvoiceDrawer(row.id).then((data) => ({ status: "invoice", data }))
        : getExpenseDrawer(row.id).then((data) => ({ status: "expense", data }));
    load.then(
      (s) => alive && setDoc(s),
      (err: unknown) => alive && setDoc({ status: "error", message: actionErrorMessage(err, t("docError")) }),
    );
    return () => {
      alive = false;
    };
  }, [row.id, side, attempt, t]);

  const footer =
    side === "ar" ? (
      <Link href={`/finance/invoices/${row.id}`} className={OS_ACTION_CLASS}>
        {t("openInvoice")}
      </Link>
    ) : canManage ? (
      <Link href={`/finance?tab=expense&sub=expenses&edit=${row.id}`} className={OS_ACTION_CLASS}>
        {t("openExpense")}
      </Link>
    ) : undefined;

  return (
    <FinDrawer
      title={row.code}
      eyebrow={t(side === "ar" ? "eyebrowAr" : "eyebrowAp")}
      closeLabel={t("close")}
      onClose={onClose}
      chips={<AlertChips row={row} side={side} />}
      footer={footer}
    >
      <DrawerBlock title={t("debt", { date: f.ymd(asOf) })} note={t("debtNote")}>
        <DrawerFields
          items={[
            { label: tV4(side === "ar" ? "col.partyAr" : "col.partyAp"), value: d?.party },
            { label: tV4("col.content"), value: d?.content },
            { label: tV4("col.pic"), value: d?.pic ?? EMPTY },
            ...(side === "ar" && d?.arKind
              ? [{ label: t("arKind"), value: `${tV4(d.arKind === "TRADE" ? "arTradeTitle" : "arOtherTitle")}${d.revenueType ? ` · ${vl.revenueType(d.revenueType)}` : ""}` }]
              : []),
            { label: tV4("col.due"), value: row.dueDate ? f.ymd(row.dueDate) : tV4("noDue") },
            { label: tV4("col.daysOverdue"), value: daysOverdueCell(row) ?? "", num: true },
            { label: t("bucket"), value: tBucket(row.bucket) },
            { label: t("gross"), value: d ? f.vnd(d.gross) : null, num: true },
            { label: t(side === "ar" ? "allocatedAr" : "allocatedAp"), value: d ? f.vnd(d.allocated) : null, num: true },
            { label: tV4("col.outstanding"), value: <span className="font-semibold">{f.vnd(row.outstanding)}</span>, num: true },
          ]}
        />
      </DrawerBlock>

      <DrawerBlock title={t(side === "ar" ? "legs" : "payments")} note={t(side === "ar" ? "legsNote" : "paymentsNote")}>
        <AllocationList items={d?.allocations ?? []} asOf={asOf} side={side} />
      </DrawerBlock>

      <section className="border-t border-slate-100 pt-4">
        <h3 className="mb-3 text-[12px] font-semibold uppercase tracking-wide text-slate-500">{t(side === "ar" ? "docInvoice" : "docExpense")}</h3>
        {doc.status === "loading" && <ScreenLoading variant="list" rows={5} label={t("docLoading")} />}
        {doc.status === "error" && <ScreenError message={doc.message} onRetry={retry} />}
        {doc.status === "invoice" && (
          <div className="space-y-5">
            <InvoiceDrawerBody data={doc.data} />
          </div>
        )}
        {doc.status === "expense" && (
          <div className="space-y-5">
            <ExpenseDrawerBody data={doc.data} options={null} onChanged={reload} />
          </div>
        )}
      </section>
    </FinDrawer>
  );
}

function AllocationList({ items, asOf, side }: { items: readonly ArApAllocation[]; asOf: string; side: ArApSide }) {
  const t = useTranslations("components.finance.arapV4.drawer");
  const f = useFinFmt();
  if (items.length === 0) return <p className="text-[12px] text-slate-500">{t(side === "ar" ? "noLegs" : "noPayments")}</p>;
  return (
    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
      {items.map((a, i) => {
        const after = a.date > asOf;
        const state = a.counted ? "counted" : after ? "after" : "unlinked";
        return (
          <li key={`${a.date}-${i}`} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-3 py-2 text-[12px]">
            <div className="min-w-0">
              <p className="font-medium text-slate-800">
                {f.ymd(a.date)} · {t("bank")}: {a.bankCode ?? EMPTY}
              </p>
              {a.note && <p className="whitespace-pre-wrap break-words text-slate-500">{a.note}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className={cn("font-semibold tabular-nums", a.counted ? "text-slate-900" : "text-slate-500")}>{f.vnd(a.amount)}</span>
              <StatusChip label={t(`allocation.${state}`)} tone={state === "counted" ? "green" : "gray"} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
