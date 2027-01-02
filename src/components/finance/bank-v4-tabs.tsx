"use client";

// OGS-404 — tab "Ngân hàng & Đối soát" của /finance (FIN Studio V4 Tab 5): gộp Giao dịch NH + Đối soát, 2 sub-tab (thanh mục con của khung).
// Thanh nút chung (khung finance-frame.tsx): Kỳ · Tài khoản · Trạng thái · Nhập sao kê · Xuất CSV · Nhập từ Sheet · Xuất Excel (FO).
//  - 4 KPI dùng chung 2 sub-tab (bank-tab-model.ts bankPeriodSummary): Đầu kỳ = cuối kỳ trước trên OS, kỳ đầu tiên lấy Opening từ file FO
//    (OGS-449), Vào, Ra (gồm phí + VAT phí), Cuối kỳ = Đầu + Vào − Ra; chưa có Opening FO nào → "Chưa có số dư đầu kỳ từ FO". Chọn 1 tài khoản → KPI + đối chiếu số
//    dư chỉ ghi "chỉ có khi chọn Tất cả" (Bảng B gộp mọi tài khoản).
//  - Giao dịch: bảng ĐÚNG 6 cột (Mã BNK cuối) + ô tìm; bấm dòng → drawer đủ 25 cột sheet 05 (+ Sửa / Xóa cho finance.manage).
//  - Đối soát (finance.recon.view): 4 thẻ đếm, hàng chờ (nút Kiểm tra → drawer: phân bổ hiện có, số còn chưa phân bổ, gợi ý khớp — chỉ tạo
//    dòng khớp khi người có finance.manage bấm Xác nhận), bảng Đối chiếu số dư sao kê, rồi Bảng A + Bảng B sheet 06 đầy đủ như tab cũ.
// OGS-451 — giao dịch chiều Ra có phí: trạng thái / gợi ý / số điền sẵn tính cả mức Money Out + Phí + VAT phí (drawer hiện thêm dòng này).
// OGS-434 — kỳ "Cả năm YYYY": bảng / số đếm / hàng chờ lấy cả 12 tháng; Đầu kỳ = số dư đầu tháng 01, Vào / Ra = tổng năm, Chênh lệch cả năm
// chỉ theo Closing tháng 12 (thiếu → "Chưa có"); tháng chưa có dòng Bảng B → "Chưa có dữ liệu: 12/2026" dưới thẻ Vào / Ra / Cuối kỳ.
// Ô "số kỳ có chênh lệch" giữ cách đếm cũ (PO chốt Q4 = A).
// Rỗng → "Chưa có…"; lọc / tìm không ra → "Không có dòng khớp"; đang tải: khung; lỗi tải: page.tsx hiện Thử lại. Không ghi số tiền / nội
// dung giao dịch vào log.

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScreenEmpty, ScreenError, ScreenNoResults } from "@/components/screen-state";
import { OS_ACTION_CLASS, StatusChip, type StatusTone } from "@/components/os/os-ui";
import { BTN_DANGER, BTN_GHOST, useFinanceAction, useFinFmt } from "@/components/finance/finance-ui";
import { BankFormDialog } from "@/components/finance/finance-forms";
import { MatchFormDialog, ReconciliationTab } from "@/components/finance/recon-arap-tabs";
import { DrawerBlock, DrawerFields, FinDrawer, V4KpiCards, V4Panel, V4Search, V4Table, type V4Column } from "@/components/finance/fin-v4-ui";
import { createFinBankMatch, deleteFinBankTransaction } from "@/actions/finance-bank";
import { getBankMatchSuggestions } from "@/actions/finance-bank-suggest";
import { formatSheet05 } from "@/lib/finance/bank-sheet05-model";
import { MATCH_STATUS, type MatchRow } from "@/lib/finance/bank-sheet06-model";
import type { BankRow } from "@/lib/finance/finance-model";
import type { ReconciliationView } from "@/lib/finance/finance-queries";
import type { BankTabView } from "@/lib/finance/finance-v63-queries";
import {
  BANK_DRAWER_GROUPS,
  BANK_TABLE_COLUMNS,
  allocatedOf,
  amountWithFeesOfTxn,
  balanceCheckRows,
  bankSearchMatches,
  reconCounts,
  reconQueue,
  txnReconStatus,
  unallocatedOf,
  type BankPeriodSummary,
  type BankReconStatus,
  type BankTableColumn,
  type MatchSuggestion,
} from "@/lib/finance/bank-tab-model";
import { inPeriod, isYearPeriod, monthSlash } from "@/lib/finance/finance-year-period";
import { BANK_STATUS_SORT, pairSortValue, rankIn } from "@/lib/finance/fin-sort-model";
import type { SortValue } from "@/lib/app-shell/shell-ux-model";
import { cn } from "@/lib/utils";

const EMPTY = "—";

export const BANK_STATUS_TONE: Record<BankReconStatus, StatusTone> = { MATCHED: "green", PARTIAL: "yellow", UNMATCHED: "yellow", OVER: "red" };

function ReconChip({ row }: { row: BankRow }) {
  const t = useTranslations("components.finance.bankV4.status");
  const s = txnReconStatus(row);
  return <StatusChip label={t(s)} tone={BANK_STATUS_TONE[s]} />;
}

function DirectionChip({ row }: { row: BankRow }) {
  const t = useTranslations("components.finance.bankV4");
  return row.direction === "IN" ? <StatusChip label={t("dirIn")} tone="green" /> : <StatusChip label={t("dirOut")} tone="gray" />;
}

// ---------- 4 KPI (dùng chung 2 sub-tab) ----------

function BankKpis({ summary, accountSelected }: { summary: BankPeriodSummary; accountSelected: boolean }) {
  const t = useTranslations("components.finance.bankV4.kpi");
  const f = useFinFmt();
  const label = { opening: t("opening"), moneyIn: t("moneyIn"), totalOut: t("totalOut"), closing: t("closing") };
  if (accountSelected) {
    const note = { value: t("allOnly"), hint: t("allOnlyHint"), note: true };
    return <V4KpiCards ariaLabel={t("aria")} items={Object.values(label).map((l) => ({ label: l, ...note }))} />;
  }
  const noOpening = summary.opening === null;
  if (isYearPeriod(summary.month)) return <BankYearKpis summary={summary} />;
  const closingHint =
    summary.closing === null
      ? t("noOpeningHint")
      : summary.statementClosing === null
        ? t("closingNoStatement")
        : t("closingDiff", { closing: f.vnd(summary.statementClosing), diff: f.vnd(summary.diff ?? 0) });
  return (
    <V4KpiCards
      ariaLabel={t("aria")}
      items={[
        noOpening
          ? { label: label.opening, value: t("noOpening"), hint: t("noOpeningHint"), note: true }
          : { label: label.opening, value: f.vnd(summary.opening), hint: t("openingHint") },
        { label: label.moneyIn, value: f.vnd(summary.moneyIn), hint: t("moneyInHint") },
        { label: label.totalOut, value: f.vnd(summary.totalOut), hint: t("totalOutHint", { fees: f.vnd(summary.fees) }) },
        noOpening ? { label: label.closing, value: t("noOpening"), hint: closingHint, note: true } : { label: label.closing, value: f.vnd(summary.closing), hint: closingHint },
      ]}
    />
  );
}

/** OGS-434: 4 KPI của kỳ năm — Opening tháng 01, Vào / Ra cả năm, Cuối kỳ + Chênh lệch cả năm theo Closing tháng 12; ghi tháng thiếu dữ liệu. */
function BankYearKpis({ summary }: { summary: BankPeriodSummary }) {
  const t = useTranslations("components.finance.bankV4.kpi");
  const f = useFinFmt();
  const year = summary.month;
  const missing = summary.missingMonths?.length ? t("missing", { months: summary.missingMonths.map(monthSlash).join(", ") }) : null;
  const withMissing = (hint: string) => (missing ? `${hint} · ${missing}` : hint);
  const diffText =
    summary.statementClosing === null
      ? t("yearDiffMissing", { year })
      : summary.diff === null
        ? t("yearStatementOnly", { year, closing: f.vnd(summary.statementClosing) })
        : t("yearDiff", { year, closing: f.vnd(summary.statementClosing), diff: f.vnd(summary.diff) });
  return (
    <V4KpiCards
      ariaLabel={t("aria")}
      items={[
        summary.opening === null
          ? { label: t("opening"), value: t("noOpeningShort"), hint: t("noOpeningYearHint", { year }), note: true }
          : { label: t("opening"), value: f.vnd(summary.opening), hint: t("openingYearHint", { year }) },
        { label: t("moneyIn"), value: f.vnd(summary.moneyIn), hint: withMissing(t("moneyInYearHint")) },
        { label: t("totalOut"), value: f.vnd(summary.totalOut), hint: withMissing(t("totalOutHint", { fees: f.vnd(summary.fees) })) },
        summary.closing === null
          ? { label: t("closing"), value: t("noOpeningShort"), hint: withMissing(`${t("noOpeningYearHint", { year })} · ${diffText}`), note: true }
          : { label: t("closing"), value: f.vnd(summary.closing), hint: withMissing(diffText) },
      ]}
    />
  );
}

// ---------- Sub-tab Giao dịch ----------

export function BankTransactionsTab({
  view,
  status,
  accountSelected,
  canManage,
}: {
  view: BankTabView;
  status: BankReconStatus | null;
  accountSelected: boolean;
  canManage: boolean;
}) {
  const t = useTranslations("components.finance.bankV4");
  const tCol = useTranslations("components.finance.bankV4.col");
  const f = useFinFmt();
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const byStatus = status ? view.rows.filter((r) => txnReconStatus(r) === status) : view.rows;
  const shown = byStatus.filter((r) => bankSearchMatches(search, r));
  const open = openId ? (view.rows.find((r) => r.id === openId) ?? null) : null;

  const cell: Record<BankTableColumn, (r: BankRow) => ReactNode> = {
    date: (r) => f.ymd(r.date),
    direction: (r) => <DirectionChip row={r} />,
    counterparty: (r) => (
      <div className="min-w-0 max-w-[280px]">
        <p className="truncate font-medium text-slate-900" title={r.counterparty ?? undefined}>
          {r.counterparty || EMPTY}
        </p>
        {r.content && (
          <p className="truncate text-[11px] text-slate-500" title={r.content}>
            {r.content}
          </p>
        )}
      </div>
    ),
    amount: (r) => f.vnd(r.amount),
    status: (r) => <ReconChip row={r} />,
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
  // OGS-445: giá trị sắp xếp của từng cột (bấm tiêu đề) — Ngày theo ngày, Số tiền theo số, Trạng thái việc cần xử lý trước.
  const sortBy: Record<BankTableColumn, (r: BankRow) => SortValue> = {
    date: (r) => r.date,
    direction: (r) => (r.direction === "IN" ? t("dirIn") : t("dirOut")),
    counterparty: (r) => pairSortValue(r.counterparty, r.content),
    amount: (r) => r.amount,
    status: (r) => rankIn(BANK_STATUS_SORT, txnReconStatus(r)),
    code: (r) => r.code,
  };
  const columns: V4Column<BankRow>[] = BANK_TABLE_COLUMNS.map((key) => ({ key, header: tCol(key), num: key === "amount", cell: cell[key], sortValue: sortBy[key] }));
  const add = canManage ? (
    <button type="button" onClick={() => setAdding(true)} className={cn(OS_ACTION_CLASS, "shrink-0")}>
      <Plus size={12} aria-hidden /> {t("add")}
    </button>
  ) : null;

  return (
    <>
      <BankKpis summary={view.summary} accountSelected={accountSelected} />
      {view.rows.length === 0 ? (
        <ScreenEmpty title={t("emptyTitle")} hint={t("emptyHint")} action={add ?? undefined} />
      ) : (
        <V4Panel
          title={t("txnTitle")}
          subtitle={t("rows", { shown: shown.length, total: view.rows.length })}
          search={
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <V4Search value={search} onChange={setSearch} placeholder={t("searchPlaceholder")} />
              {add}
            </div>
          }
        >
          {shown.length === 0 ? (
            <ScreenNoResults title={t("noResults")} clearLabel={t("clearSearch")} onClear={() => setSearch("")} />
          ) : (
            <V4Table
              ariaLabel={t("tableAria", { title: t("txnTitle") })}
              columns={columns}
              rows={shown}
              rowKey={(r) => r.id}
              onOpen={(r) => setOpenId(r.id)}
              openLabel={(r) => t("openRow", { code: r.code })}
              minWidth="min-w-[760px]"
            />
          )}
        </V4Panel>
      )}
      {open && <BankTxnDrawer row={open} canManage={canManage} onClose={() => setOpenId(null)} />}
      {adding && <BankFormDialog open initial={null} onClose={() => setAdding(false)} />}
    </>
  );
}

// ---------- Drawer giao dịch ----------

function BankTxnDrawer({
  row,
  canManage,
  onClose,
  recon,
}: {
  row: BankRow;
  canManage: boolean;
  onClose: () => void;
  /** Sub-tab Đối soát: phân bổ hiện có + gợi ý khớp. */
  recon?: { matches: MatchRow[]; view: ReconciliationView };
}) {
  const tDrawer = useTranslations("components.finance.bankV4.drawer");
  const f = useFinFmt();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { run, busy } = useFinanceAction();
  const allocated = allocatedOf(row);
  const remaining = unallocatedOf(row);
  const withFees = amountWithFeesOfTxn(row);
  const fields = (cols: readonly (keyof BankRow["sheet"])[]) =>
    cols.map((c) => {
      const raw = row.sheet[c];
      return { label: c, value: formatSheet05(c, raw), num: typeof raw === "number" };
    });

  const footer = canManage ? (
    <>
      <button type="button" onClick={() => setEditing(true)} className={BTN_GHOST}>
        {tDrawer("edit")}
      </button>
      <button type="button" onClick={() => setDeleting(true)} className={BTN_DANGER}>
        {tDrawer("delete")}
      </button>
    </>
  ) : undefined;

  return (
    <>
      <FinDrawer
        title={row.code}
        eyebrow={tDrawer("eyebrow")}
        closeLabel={tDrawer("close")}
        onClose={onClose}
        chips={
          <>
            <DirectionChip row={row} />
            <ReconChip row={row} />
          </>
        }
        footer={footer}
      >
        <DrawerBlock title={tDrawer("allocation")} note={tDrawer("allocationNote")}>
          <DrawerFields
            items={[
              { label: tDrawer("amount"), value: f.vnd(row.amount), num: true },
              // OGS-451: giao dịch chiều Ra có phí → mức thứ 2 để đối soát (Money Out + Phí + VAT phí).
              ...(withFees !== row.amount ? [{ label: tDrawer("amountWithFees"), value: f.vnd(withFees), num: true }] : []),
              { label: tDrawer("allocated"), value: f.vnd(allocated), num: true },
              {
                label: tDrawer("remaining"),
                value: <span className={cn(remaining < 0 && "font-semibold text-red-600")}>{f.vnd(remaining)}</span>,
                num: true,
              },
              { label: tDrawer("status"), value: <ReconChip row={row} /> },
            ]}
          />
        </DrawerBlock>
        {recon && <AllocationsBlock row={row} matches={recon.matches} view={recon.view} canManage={canManage} remaining={remaining} />}
        {recon && <SuggestionsBlock row={row} canManage={canManage} />}
        {BANK_DRAWER_GROUPS.map((g) => (
          <DrawerBlock key={g.key} title={tDrawer(`group.${g.key}`)}>
            <DrawerFields items={fields(g.columns)} />
          </DrawerBlock>
        ))}
        {row.direction === "IN" && (
          <DrawerBlock title={tDrawer("group.os")}>
            <DrawerFields items={[{ label: tDrawer("legAmount"), value: f.vnd(row.legAmount), num: true }]} />
          </DrawerBlock>
        )}
        <p className="text-[11px] text-slate-500">{tDrawer("fo")}</p>
      </FinDrawer>
      {editing && <BankFormDialog open initial={row} onClose={() => setEditing(false)} />}
      <ConfirmDialog
        open={deleting}
        title={tDrawer("deleteTitle", { code: row.code })}
        description={tDrawer("deleteHint")}
        confirmLabel={tDrawer("delete")}
        cancelLabel={tDrawer("cancel")}
        variant="danger"
        busy={busy}
        busyLabel={tDrawer("deleting")}
        onCancel={() => setDeleting(false)}
        onConfirm={async () => {
          const ok = await run(() => deleteFinBankTransaction(row.id), tDrawer("deleted", { code: row.code }));
          setDeleting(false);
          if (ok !== null) onClose();
        }}
      />
    </>
  );
}

/** Phân bổ hiện có của giao dịch (dòng khớp bảng A) — mỗi dòng có Tổng đã khớp / cần khớp của chứng từ (khớp nhiều–một). */
function AllocationsBlock({
  row,
  matches,
  view,
  canManage,
  remaining,
}: {
  row: BankRow;
  matches: MatchRow[];
  view: ReconciliationView;
  canManage: boolean;
  remaining: number;
}) {
  const tDrawer = useTranslations("components.finance.bankV4.drawer");
  const f = useFinFmt();
  const [adding, setAdding] = useState(false);
  const canAdd = canManage && !!view.options;
  return (
    <DrawerBlock title={tDrawer("allocations")} note={tDrawer("allocationsNote")}>
      {matches.length === 0 ? (
        <p className="text-[12px] text-slate-500">{tDrawer("noAllocations")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-os-line">
          {matches.map((m) => {
            const docTotal = m.record["Tổng đã khớp cho chứng từ (auto)"];
            const docNeed = m.record["Số chứng từ cần khớp (auto)"];
            return (
              <li key={m.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2 text-[12px]">
                <div className="min-w-0">
                  <p className="font-semibold text-os-ink">
                    {m.docType} · {m.docCode}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {m.code}
                    {typeof docNeed === "number" && typeof docTotal === "number"
                      ? ` · ${tDrawer("docProgress", { matched: f.vnd(docTotal), need: f.vnd(docNeed) })}`
                      : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular-nums font-medium">{f.vnd(m.amount)}</span>
                  <StatusChip label={m.lineStatus} tone={m.lineStatus === MATCH_STATUS.MATCHED ? "green" : "yellow"} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {canAdd && (
        <button type="button" onClick={() => setAdding(true)} className={cn(BTN_GHOST, "mt-2")}>
          <Plus size={12} aria-hidden /> {tDrawer("addAllocation")}
        </button>
      )}
      {adding && view.options && (
        <MatchFormDialog
          initial={null}
          options={view.options}
          defaults={{ bankId: row.id, amount: remaining > 0 ? remaining : null, docType: row.direction === "IN" ? "INV" : "EXP" }}
          onClose={() => setAdding(false)}
        />
      )}
    </DrawerBlock>
  );
}

type SuggestState = { kind: "loading" } | { kind: "error" } | { kind: "ok"; items: MatchSuggestion[] };

/** Gợi ý khớp (cùng số tiền, ngày lệch ≤ 7) — CHỈ là gợi ý; Xác nhận (finance.manage) mới tạo dòng khớp. */
function SuggestionsBlock({ row, canManage }: { row: BankRow; canManage: boolean }) {
  const tDrawer = useTranslations("components.finance.bankV4.drawer");
  const f = useFinFmt();
  const { run, busy } = useFinanceAction();
  const [state, setState] = useState<SuggestState>({ kind: "loading" });
  const allocated = allocatedOf(row);
  const load = useCallback(() => {
    setState({ kind: "loading" });
    getBankMatchSuggestions(row.id).then(
      (items) => setState({ kind: "ok", items }),
      () => setState({ kind: "error" }),
    );
  }, [row.id]);
  // Tải lại khi số đã phân bổ đổi (vừa xác nhận / thêm phân bổ).
  useEffect(() => {
    load();
  }, [load, allocated]);

  async function confirm(s: MatchSuggestion) {
    await run(
      () => createFinBankMatch({ bankTransactionId: row.id, docType: s.docType, docCode: s.code, amount: s.amount, note: "" }),
      (r) => tDrawer("confirmed", { code: r.code }),
    );
  }

  return (
    <DrawerBlock title={tDrawer("suggestions")} note={tDrawer("suggestionsNote")}>
      {state.kind === "loading" ? (
        <p className="text-[12px] text-slate-500" role="status">
          {tDrawer("suggestLoading")}
        </p>
      ) : state.kind === "error" ? (
        <ScreenError message={tDrawer("suggestError")} onRetry={load} />
      ) : state.items.length === 0 ? (
        <p className="text-[12px] text-slate-500">{tDrawer("noSuggestions")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-os-line">
          {state.items.map((s) => (
            <li key={`${s.docType}-${s.code}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[12px]">
              <div className="min-w-0">
                <p className="font-semibold text-os-ink">
                  {s.docType} · {s.code}
                </p>
                <p className="text-[11px] text-slate-500">
                  {[s.name, f.ymd(s.date), tDrawer("dayGap", { days: s.dayGap }), tDrawer("docRemaining", { amount: f.vnd(s.docRemaining) })].filter(Boolean).join(" · ")}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="tabular-nums font-medium">{f.vnd(s.amount)}</span>
                {canManage && (
                  <button type="button" disabled={busy} onClick={() => confirm(s)} className={cn(OS_ACTION_CLASS, "disabled:opacity-50")}>
                    {tDrawer("confirm")}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {!canManage && state.kind === "ok" && state.items.length > 0 && <p className="mt-2 text-[11px] text-slate-500">{tDrawer("confirmNeedsManage")}</p>}
    </DrawerBlock>
  );
}

// ---------- Sub-tab Đối soát ----------

export function BankReconTab({
  view,
  recon,
  status,
  accountSelected,
  canManage,
}: {
  view: BankTabView;
  recon: ReconciliationView;
  status: BankReconStatus | null;
  accountSelected: boolean;
  canManage: boolean;
}) {
  const t = useTranslations("components.finance.bankV4");
  const tR = useTranslations("components.finance.bankV4.recon");
  const tCol = useTranslations("components.finance.bankV4.col");
  const tStatus = useTranslations("components.finance.bankV4.status");
  const f = useFinFmt();
  const [openId, setOpenId] = useState<string | null>(null);
  const counts = reconCounts(view.rows, view.months);
  const queue = reconQueue(view.rows).filter((r) => !status || txnReconStatus(r) === status);
  const open = openId ? (view.rows.find((r) => r.id === openId) ?? null) : null;

  const queueColumns: V4Column<BankRow>[] = [
    {
      key: "content",
      header: tR("colContent"),
      sortValue: (r) => r.counterparty || r.content,
      cell: (r) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900" title={r.counterparty ?? undefined}>
            {r.counterparty || r.content || EMPTY}
          </p>
          <p className="text-[11px] text-slate-500">{f.ymd(r.date)}</p>
        </div>
      ),
    },
    { key: "amount", header: tCol("amount"), num: true, cell: (r) => f.vnd(r.amount), sortValue: (r) => r.amount },
    {
      key: "remaining",
      header: tR("colRemaining"),
      num: true,
      sortValue: (r) => unallocatedOf(r),
      cell: (r) => {
        const rem = unallocatedOf(r);
        return <span className={cn(rem < 0 && "font-semibold text-red-600")}>{f.vnd(rem)}</span>;
      },
    },
    { key: "status", header: tCol("status"), cell: (r) => <ReconChip row={r} />, sortValue: (r) => rankIn(BANK_STATUS_SORT, txnReconStatus(r)) },
    { key: "code", header: tR("colCode"), cell: (r) => <b className="font-semibold text-os-ink">{r.code}</b>, sortValue: (r) => r.code },
    {
      key: "act",
      header: tR("colAction"),
      cell: (r) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpenId(r.id);
          }}
          className={BTN_GHOST}
        >
          {tR("check")}
        </button>
      ),
    },
  ];

  const balanceRows = balanceCheckRows(view.months);
  const balanceColumns: V4Column<BankPeriodSummary>[] = [
    { key: "month", header: tR("colMonth"), cell: (s) => <span className={cn(inPeriod(`${s.month}-01`, view.month) && "font-semibold text-os-ink")}>{`${s.month.slice(5, 7)}/${s.month.slice(0, 4)}`}</span> },
    { key: "opening", header: tR("colOpening"), num: true, cell: (s) => (s.opening === null ? <span className="text-amber-700">{tR("noOpeningShort")}</span> : f.vnd(s.opening)) },
    { key: "in", header: tR("colIn"), num: true, cell: (s) => f.vnd(s.moneyIn) },
    { key: "out", header: tR("colOut"), num: true, cell: (s) => f.vnd(s.totalOut) },
    { key: "closing", header: tR("colClosing"), num: true, cell: (s) => (s.closing === null ? EMPTY : f.vnd(s.closing)) },
    {
      key: "diff",
      header: tR("colDiff"),
      num: true,
      cell: (s) =>
        s.diff === null ? (
          <span className="text-slate-500" title={tR("diffMissing")}>
            {EMPTY}
          </span>
        ) : (
          <span className={cn(s.diff !== 0 && "font-semibold text-red-600")}>{f.vnd(s.diff)}</span>
        ),
    },
  ];

  return (
    <div className="min-w-0 space-y-[var(--os-block-gap)]">
      <BankKpis summary={view.summary} accountSelected={accountSelected} />
      <V4Panel title={tR("queueTitle")} subtitle={tR("queueSubtitle", { count: queue.length })}>
        <V4KpiCards
          ariaLabel={tR("countsAria")}
          items={[
            { label: tStatus("MATCHED"), value: String(counts.MATCHED), hint: tR("countTxn") },
            { label: tStatus("PARTIAL"), value: String(counts.PARTIAL), hint: tR("countPartialHint") },
            { label: tStatus("UNMATCHED"), value: String(counts.UNMATCHED), hint: counts.OVER > 0 ? tR("countOverHint", { count: counts.OVER }) : tR("countTxn") },
            { label: tR("diffCard"), value: String(counts.diffMonths), hint: tR("diffCardHint") },
          ]}
        />
        {view.rows.length === 0 ? (
          <ScreenEmpty title={t("emptyTitle")} hint={t("emptyHint")} />
        ) : queue.length === 0 ? (
          <ScreenEmpty title={tR("queueEmpty")} hint={status ? tR("queueEmptyFiltered") : undefined} />
        ) : (
          <V4Table
            ariaLabel={t("tableAria", { title: tR("queueTitle") })}
            columns={queueColumns}
            rows={queue}
            rowKey={(r) => r.id}
            onOpen={(r) => setOpenId(r.id)}
            openLabel={(r) => t("openRow", { code: r.code })}
            minWidth="min-w-[720px]"
          />
        )}
      </V4Panel>
      <V4Panel title={tR("balanceTitle")} subtitle={tR("balanceSubtitle")}>
        {accountSelected ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">{t("kpi.allOnly")}</p>
        ) : balanceRows.length === 0 ? (
          <ScreenEmpty title={tR("balanceEmpty")} hint={t("kpi.noOpeningHint")} />
        ) : (
          <V4Table ariaLabel={t("tableAria", { title: tR("balanceTitle") })} columns={balanceColumns} rows={balanceRows} rowKey={(s) => s.month} minWidth="min-w-[720px]" />
        )}
      </V4Panel>
      <p className="rounded-lg border border-sky-100 bg-sky-50 px-3 py-2 text-[12px] leading-relaxed text-slate-700">{tR("callout")}</p>
      <details className="group rounded-xl border border-os-line bg-white">
        <summary className="cursor-pointer select-none px-3 py-2.5 text-[13px] font-semibold text-os-ink sm:px-4">{tR("sheet06")}</summary>
        <div className="border-t border-os-line p-2 sm:p-3">
          <ReconciliationTab view={recon} canManage={canManage} />
        </div>
      </details>
      {open && (
        <BankTxnDrawer row={open} canManage={canManage} onClose={() => setOpenId(null)} recon={{ matches: recon.matches.filter((m) => m.bankId === open.id), view: recon }} />
      )}
    </div>
  );
}
