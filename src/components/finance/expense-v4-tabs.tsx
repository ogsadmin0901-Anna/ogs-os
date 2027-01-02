"use client";

// OGS-403 — tab "Chi phí & Thanh toán" của /finance theo FIN Studio V4, sub-tab Khoản chi (Nhà cung cấp, Sub-category giữ màn đang có):
//  - 4 thẻ KPI: Khoản chi (Σ Tổng phải trả) · Đã thanh toán · Còn phải trả · Quá hạn — chỉ khoản ĐÃ DUYỆT trong các dòng của bảng (cùng kỳ +
//    bộ lọc — expense-tab-model.ts expenseKpis).
//  - Khối Budget: Cost Center | Kỳ | Budget được duyệt | Thực chi | Còn lại (Còn lại < 0 → đỏ); nút "Nhập budget" (finance.manage).
//  - Bảng ĐÚNG 12 cột (Mã EXP cuối, cột Nhà cung cấp dính trái, cuộn ngang trên điện thoại) + ô tìm (tên, nội dung, mã). Bấm dòng → drawer.
//  - ?new=1 (nút + Nhập Chi) → form Nhập Chi mở sẵn; ?edit=<id> (link từ P&L) → form sửa mở sẵn.
// Rỗng theo bộ lọc → "Chưa có dữ liệu"; tìm không ra → "Không có dòng khớp" + Xóa tìm kiếm. Đang tải: khung (finance-frame.tsx); lỗi tải:
// page.tsx hiện Thử lại.

import { useMemo, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { FormGrid, OS_ACTION_CLASS, StatusChip } from "@/components/os/os-ui";
import { FinModal, ModalFooter, MoneyField, SelectField, TextField, useFinanceAction, useFinFmt } from "@/components/finance/finance-ui";
import { ExpenseFormDialog } from "@/components/finance/finance-forms";
import { V4KpiCards, V4Panel, V4Search, V4Table, type V4Column } from "@/components/finance/fin-v4-ui";
import { EXPENSE_STATUS_TONE, ExpenseDrawer } from "@/components/finance/expense-drawer";
import { saveFinCostCenterBudget } from "@/actions/finance-expenses";
import { withFilterParam } from "@/lib/finance/finance-filter-model";
import { EXPENSE_STATUS_SORT, rankIn } from "@/lib/finance/fin-sort-model";
import type { SortValue } from "@/lib/app-shell/shell-ux-model";
import type { ExpenseRow, FinanceOptions } from "@/lib/finance/finance-model";
import {
  EXPENSE_MONEY_COLUMNS,
  EXPENSE_TABLE_COLUMNS,
  expenseKpis,
  expenseSearchMatches,
  projectCcLabel,
  type BudgetLine,
  type ExpenseBudgetView,
  type ExpenseTableColumn,
} from "@/lib/finance/expense-tab-model";
import { cn } from "@/lib/utils";

const EMPTY = "—";

/** "2026-12" → "12/2026". */
const periodText = (p: string) => `${p.slice(5, 7)}/${p.slice(0, 4)}`;

export function ExpensesV4Tab({
  rows,
  budget,
  options,
  canManage,
  editId,
  openNew,
}: {
  rows: ExpenseRow[];
  budget: ExpenseBudgetView;
  options: FinanceOptions | null;
  canManage: boolean;
  editId?: string | null;
  openNew?: boolean;
}) {
  const t = useTranslations("components.finance.expenseV4");
  const tCol = useTranslations("components.finance.expenseV4.col");
  const tStatus = useTranslations("components.finance.expenseV4.status");
  const tTabs = useTranslations("components.finance.financeTabs");
  const f = useFinFmt();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const editRow = editId && canManage && options ? (rows.find((r) => r.id === editId) ?? null) : null;
  const [editing, setEditing] = useState<{ row: ExpenseRow | null } | null>(editRow ? { row: editRow } : openNew && canManage && options ? { row: null } : null);
  // OGS-432: Tổng phải trả = gồm VAT − thuế TNCN khấu trừ + phí ngoại tệ (payable); khoản chi cũ payable = gồm VAT.
  const kpi = useMemo(() => expenseKpis(rows.map((r) => ({ ...r, gross: r.payable }))), [rows]);
  const shown = rows.filter((r) => expenseSearchMatches(search, r));
  const money = (n: number) => f.vnd(n);

  const cell: Record<ExpenseTableColumn, (r: ExpenseRow) => ReactNode> = {
    vendor: (r) => (
      <p className="truncate font-medium text-slate-900" title={r.vendorName ?? undefined}>
        {r.vendorName ?? EMPTY}
      </p>
    ),
    description: (r) => (
      <span className="inline-block max-w-[240px] truncate align-bottom" title={r.description || undefined}>
        {r.description || EMPTY}
      </span>
    ),
    projectCc: (r) => <span title={r.projectName ? (r.contractCode ?? undefined) : (r.costCenterName ?? undefined)}>{projectCcLabel(r) ?? EMPTY}</span>,
    category: (r) => r.categoryName ?? <StatusChip label={tTabs("chuaPhanLoai")} tone="gray" />,
    exVat: (r) => money(r.amountExVat),
    vat: (r) => money(r.gross - r.amountExVat),
    gross: (r) => money(r.payable),
    paid: (r) => money(r.paid),
    outstanding: (r) => <span className={r.status === "OVERDUE" ? "font-semibold text-red-600" : undefined}>{money(r.outstanding)}</span>,
    due: (r) => (r.dueDate ? f.ymd(r.dueDate) : EMPTY),
    status: (r) => <StatusChip label={tStatus(r.status)} tone={EXPENSE_STATUS_TONE[r.status]} />,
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
  const sortBy: Record<ExpenseTableColumn, (r: ExpenseRow) => SortValue> = {
    vendor: (r) => r.vendorName,
    description: (r) => r.description,
    projectCc: (r) => projectCcLabel(r),
    category: (r) => r.categoryName,
    exVat: (r) => r.amountExVat,
    vat: (r) => r.gross - r.amountExVat,
    gross: (r) => r.payable,
    paid: (r) => r.paid,
    outstanding: (r) => r.outstanding,
    due: (r) => r.dueDate,
    status: (r) => rankIn(EXPENSE_STATUS_SORT, r.status),
    code: (r) => r.code,
  };
  const columns: V4Column<ExpenseRow>[] = EXPENSE_TABLE_COLUMNS.map((key) => ({
    key,
    header: tCol(key),
    num: EXPENSE_MONEY_COLUMNS.has(key),
    cell: cell[key],
    sortValue: sortBy[key],
  }));

  const closeEditor = () => {
    setEditing(null);
    // Bỏ ?edit= / ?new= nhưng giữ tab + bộ lọc đang chọn.
    if (editId || openNew) router.replace(`/finance?${withFilterParam(searchParams.toString(), {})}`, { scroll: false });
  };

  return (
    <>
      <V4KpiCards
        ariaLabel={t("kpi.aria")}
        items={[
          { label: t("kpi.total"), value: money(kpi.total), hint: t("kpi.totalHint", { count: kpi.count }) },
          { label: t("kpi.paid"), value: money(kpi.paid), hint: t("kpi.paidHint") },
          { label: t("kpi.outstanding"), value: money(kpi.outstanding), hint: t("kpi.outstandingHint") },
          { label: t("kpi.overdue"), value: money(kpi.overdue), hint: t("kpi.overdueHint") },
        ]}
      />
      <BudgetBlock budget={budget} canManage={canManage} />
      <div className="mt-3">
        {rows.length === 0 ? (
          <ScreenEmpty title={tTabs("chuaCoDuLieu")} hint={tTabs("khongCoBanGhiTheoBoLoc")} />
        ) : (
          <V4Panel
            title={t("title")}
            subtitle={t("rows", { shown: shown.length, total: rows.length })}
            search={<V4Search value={search} onChange={setSearch} placeholder={t("searchPlaceholder")} />}
          >
            {shown.length === 0 ? (
              <ScreenNoResults title={t("noResults")} clearLabel={t("clearSearch")} onClear={() => setSearch("")} />
            ) : (
              <V4Table
                ariaLabel={t("tableAria", { title: t("title") })}
                columns={columns}
                rows={shown}
                rowKey={(r) => r.id}
                onOpen={(r) => setOpenId(r.id)}
                openLabel={(r) => t("openRow", { code: r.code })}
                minWidth="min-w-[1240px]"
              />
            )}
          </V4Panel>
        )}
      </div>
      <p className="mt-3 rounded-lg border border-sky-100 bg-sky-50 px-3 py-2 text-[12px] leading-relaxed text-slate-700">{t("callout")}</p>
      {openId && (
        <ExpenseDrawer
          expenseId={openId}
          preview={rows.find((r) => r.id === openId) ?? null}
          options={options}
          onClose={() => setOpenId(null)}
          onEdit={(row) => {
            setOpenId(null);
            if (options) setEditing({ row });
          }}
        />
      )}
      {editing && options && <ExpenseFormDialog open initial={editing.row} options={options} onClose={closeEditor} />}
    </>
  );
}

// ---------- Budget ----------

function BudgetBlock({ budget, canManage }: { budget: ExpenseBudgetView; canManage: boolean }) {
  const t = useTranslations("components.finance.expenseV4.budget");
  const f = useFinFmt();
  const [editing, setEditing] = useState<{ costCenterId: string; period: string; amount: number | null; note: string } | null>(null);
  const columns: V4Column<BudgetLine>[] = [
    {
      key: "cc",
      header: t("costCenter"),
      cell: (r) => <span title={r.costCenterName}>{`${r.costCenterCode} · ${r.costCenterName}`}</span>,
      sortValue: (r) => `${r.costCenterCode} · ${r.costCenterName}`,
    },
    { key: "period", header: t("period"), cell: (r) => periodText(r.period), sortValue: (r) => r.period },
    { key: "budget", header: t("budget"), num: true, cell: (r) => (r.budget === null ? EMPTY : f.vnd(r.budget)), sortValue: (r) => r.budget },
    { key: "actual", header: t("actual"), num: true, cell: (r) => f.vnd(r.actual), sortValue: (r) => r.actual },
    {
      key: "remaining",
      header: t("remaining"),
      num: true,
      sortValue: (r) => r.remaining,
      cell: (r) => (r.remaining === null ? EMPTY : <span className={cn(r.remaining < 0 && "font-semibold text-red-600")}>{f.vnd(r.remaining)}</span>),
    },
  ];
  const lastPeriod = budget.periods[budget.periods.length - 1] ?? "";
  const add = canManage ? (
    <button
      type="button"
      onClick={() => setEditing({ costCenterId: budget.costCenters[0]?.value ?? "", period: lastPeriod, amount: null, note: "" })}
      className={OS_ACTION_CLASS}
    >
      {t("add")}
    </button>
  ) : undefined;
  return (
    <>
      <V4Panel title={t("title")} subtitle={t("subtitle")} search={add}>
        {budget.lines.length === 0 ? (
          <p className="text-[12px] text-slate-500">{t("empty")}</p>
        ) : (
          <V4Table
            ariaLabel={t("title")}
            columns={columns}
            rows={budget.lines}
            rowKey={(r) => `${r.costCenterId}|${r.period}`}
            onOpen={
              canManage
                ? (r) => setEditing({ costCenterId: r.costCenterId, period: r.period, amount: r.budget, note: r.note ?? "" })
                : undefined
            }
            openLabel={(r) => t("editRow", { cc: r.costCenterCode, period: periodText(r.period) })}
            minWidth="min-w-[560px]"
          />
        )}
      </V4Panel>
      {editing && <BudgetDialog initial={editing} periods={budget.periods} costCenters={budget.costCenters} onClose={() => setEditing(null)} />}
    </>
  );
}

function BudgetDialog({
  initial,
  periods,
  costCenters,
  onClose,
}: {
  initial: { costCenterId: string; period: string; amount: number | null; note: string };
  periods: readonly string[];
  costCenters: readonly { value: string; label: string }[];
  onClose: () => void;
}) {
  const t = useTranslations("components.finance.expenseV4.budget");
  const { run, busy } = useFinanceAction();
  const [v, setV] = useState(initial);
  const periodOptions = [...new Set([...periods, initial.period].filter(Boolean))].sort().reverse().map((p) => ({ value: p, label: periodText(p) }));
  const save = async () => {
    const ok = await run(() => saveFinCostCenterBudget({ costCenterId: v.costCenterId, period: v.period, amount: v.amount ?? 0, note: v.note }), t("saved"));
    if (ok !== null) onClose();
  };
  return (
    <FinModal open title={t("dialogTitle")} onClose={onClose} busy={busy} width={560} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <FormGrid>
        <SelectField label={t("costCenter")} value={v.costCenterId} onChange={(x) => setV((p) => ({ ...p, costCenterId: x }))} options={costCenters} className="sm:col-span-2" />
        <SelectField label={t("period")} value={v.period} onChange={(x) => setV((p) => ({ ...p, period: x }))} options={periodOptions} className="sm:col-span-2" />
        <MoneyField label={t("budget")} value={v.amount} onChange={(x) => setV((p) => ({ ...p, amount: x }))} className="sm:col-span-2" />
        <TextField label={t("note")} value={v.note} onChange={(x) => setV((p) => ({ ...p, note: x }))} className="sm:col-span-2" />
      </FormGrid>
      <p className="mt-2 text-[12px] text-slate-500">{t("dialogHint")}</p>
    </FinModal>
  );
}
