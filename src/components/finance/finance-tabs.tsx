"use client";

import { useId, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { OS_ACTION_CLASS, OS_INPUT_CLASS, OsTable, SectionCard, StatusChip, type OsColumn, type StatusTone } from "@/components/os/os-ui";
import { deleteFinExpense } from "@/actions/finance-expenses";
import { deleteFinBankTransaction } from "@/actions/finance-bank";
import { deleteFinVendor } from "@/actions/finance-vendors";
import { lockFinPeriod, unlockFinPeriod } from "@/actions/finance-periods";
import { CONTRACT_STATUSES, REVENUE_TYPES, type ContractKind } from "@/lib/finance/finance-catalog";
import { PAYMENT_STATUS } from "@/lib/finance/finance-formulas";
import { monthLabel, normalizeUnlockReason, UNLOCK_REASON_MAX } from "@/lib/finance/period-lock";
import { finMessages, fmt, type FinLocale } from "@/lib/finance/pnl-i18n";
import { withFilterParam } from "@/lib/finance/finance-filter-model";
import {
  formatSheet03,
  SHEET03_COLUMNS,
  SHEET03_MOBILE_META,
  SHEET03_NOTE,
  SHEET03_STATUS,
  sheet03Kind,
  sheet03Record,
  type Sheet03Column,
  type Sheet03Record,
} from "@/lib/finance/invoice-sheet03-model";
import { formatSheet05, SHEET05_COLUMNS, SHEET05_MOBILE_META, sheet05Kind, type Sheet05Column } from "@/lib/finance/bank-sheet05-model";
import { MATCH_STATUS } from "@/lib/finance/bank-sheet06-model";
import { cn } from "@/lib/utils";
import type { BankRow, ContractRow, ExpenseRow, FinanceOptions, InvoiceRow, PeriodLogRow, PeriodRow, VendorRow } from "@/lib/finance/finance-model";
import { BankFormDialog, ContractFormDialog, ExpenseFormDialog, InvoiceFormDialog, VendorFormDialog } from "@/components/finance/finance-forms";
import {
  BTN_DANGER,
  BTN_GHOST,
  CostCenterChip,
  FinModal,
  ListToolbar,
  NO_COST_CENTER,
  PaymentChip,
  matchSearch,
  useFinanceAction,
  useFinFmt,
  useFinValueLabels,
  usePaymentStatusLabel,
  type ExtraFilter,
  type FinFmt,
} from "@/components/finance/finance-ui";
import { useTranslations } from "next-intl";

// 6 tab của /finance (OGS-69): bảng OsTable + tìm theo mã / tên + lọc theo trạng thái chính + nút Thêm (chỉ finance.manage).
// Bảng trống → "Chưa có …" + nút Thêm; đang lọc mà rỗng → "Không có kết quả" + Xóa bộ lọc. Lỗi tải: trang (page.tsx) hiện Thử lại.
// OGS-201: các màn này là tab / mục con của khung 9 tab V6.3 — `inFrame`: máy chủ đã lọc theo bộ lọc chung (Client, Brand, Status,
// From–To) → ô Status riêng của màn ẩn (ô Status chung thay), bảng rỗng → "Chưa có dữ liệu" theo bộ lọc.

const money = (f: FinFmt, n: number) => <span className="tabular-nums">{f.vnd(n)}</span>;

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={OS_ACTION_CLASS}>
      <Plus size={12} aria-hidden /> {label}
    </button>
  );
}

/** Khung chung: thẻ + thanh tìm/lọc + bảng / trạng thái trống. */
function ListFrame<T>({
  title,
  emptyTitle,
  emptyHint,
  addLabel,
  onAdd,
  rows,
  filtered,
  columns,
  rowKey,
  openHref,
  search,
  setSearch,
  searchPlaceholder,
  filterLabel,
  filter,
  setFilter,
  filterOptions,
  extraFilter,
  inFrame,
  footer,
  noResultsTitle,
}: {
  title: string;
  emptyTitle: string;
  emptyHint?: string;
  addLabel: string;
  /** null = không có quyền thêm. */
  onAdd: (() => void) | null;
  rows: readonly T[];
  filtered: readonly T[];
  columns: readonly OsColumn<T>[];
  rowKey: (row: T) => string;
  openHref?: (row: T) => string | null;
  search: string;
  setSearch: (v: string) => void;
  searchPlaceholder: string;
  filterLabel?: string;
  filter?: string;
  setFilter?: (v: string) => void;
  filterOptions?: readonly { value: string; label: string }[];
  extraFilter?: ExtraFilter;
  /** OGS-201: nằm trong khung 9 tab — rỗng là "Chưa có dữ liệu" theo bộ lọc chung. */
  inFrame?: boolean;
  /** OGS-249: ghi chú dưới bảng. */
  footer?: ReactNode;
  /** Câu khi lọc không ra dòng (mặc định "Không có kết quả"). */
  noResultsTitle?: string;
}) {
  const tr = useTranslations("components.finance.financeTabs");
  const add = onAdd ? <AddButton label={addLabel} onClick={onAdd} /> : null;
  if (rows.length === 0 && inFrame) return <ScreenEmpty title={tr("chuaCoDuLieu")} hint={tr("khongCoBanGhiTheoBoLoc")} action={add ?? undefined} />;
  if (rows.length === 0) return <ScreenEmpty title={emptyTitle} hint={emptyHint} action={add ?? undefined} />;
  return (
    <SectionCard title={title} subtitle={tr("dong", { length: filtered.length, length2: rows.length })}>
      <ListToolbar
        search={search}
        onSearch={setSearch}
        searchPlaceholder={searchPlaceholder}
        filterLabel={filterLabel}
        filter={filter}
        onFilter={setFilter}
        filterOptions={filterOptions}
        extraFilter={extraFilter}
        action={add}
      />
      {filtered.length === 0 ? (
        <ScreenNoResults
          title={noResultsTitle}
          onClear={() => {
            setSearch("");
            setFilter?.("");
            extraFilter?.onChange("");
          }}
        />
      ) : (
        <OsTable columns={columns} rows={filtered} rowKey={rowKey} openHref={openHref} mobileOpenLabel={tr("mo")} />
      )}
      {footer}
    </SectionCard>
  );
}

/** Nút Sửa / Xóa trên dòng + hộp xác nhận xóa. */
function RowActions({ onEdit, onDelete, label }: { onEdit: () => void; onDelete: () => Promise<unknown>; label: string }) {
  const tr = useTranslations("components.finance.financeTabs");
  const [confirming, setConfirming] = useState(false);
  const { run, busy } = useFinanceAction();
  return (
    <div className="flex justify-end gap-1">
      <button type="button" onClick={onEdit} className={BTN_GHOST}>
        {tr("sua")}
      </button>
      <button type="button" onClick={() => setConfirming(true)} className={BTN_DANGER}>
        {tr("xoa")}
      </button>
      <ConfirmDialog
        open={confirming}
        title={tr("xoa2", { label })}
        description={tr("khongHoanTacDuoc")}
        confirmLabel={tr("xoa")}
        cancelLabel={tr("huy")}
        variant="danger"
        busy={busy}
        busyLabel={tr("dangXoa")}
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          await run(onDelete, tr("daXoa", { label }));
          setConfirming(false);
        }}
      />
    </div>
  );
}

type Editing<T> = { row: T | null } | null;

// ---------- Hợp đồng ----------

export function ContractsTab({ rows, options, canManage, inFrame }: { rows: ContractRow[]; options: FinanceOptions | null; canManage: boolean; inFrame?: boolean }) {
  const tr = useTranslations("components.finance.financeTabs");
  const f = useFinFmt();
  const tlContractKind = useTranslations("common.contractKind");
  const vl = useFinValueLabels();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<Editing<ContractRow>>(null);
  const filtered = rows.filter((r) => (!filter || r.status === filter) && matchSearch(search, r.code, r.title, r.project?.code, r.project?.name));
  const columns: OsColumn<ContractRow>[] = [
    { key: "code", header: tr("ma"), mobile: "title", cell: (r) => <Link href={`/finance/contracts/${r.id}`} className="font-semibold text-os-ink hover:underline">{r.code}</Link>, mobileCell: (r) => r.code },
    { key: "project", header: tr("duAnPRJ"), cell: (r) => (r.project ? <span title={r.project.name}>{r.project.code ?? r.project.name}</span> : "—") },
    { key: "title", header: tr("ten"), cell: (r) => <span className="line-clamp-2">{r.title}</span> },
    { key: "kind", header: tr("loai"), cell: (r) => (r.kind === "ANNEX" ? tr("phuLucCua", { value: r.parentCode ?? "—" }) : tlContractKind(r.kind as ContractKind)) },
    { key: "status", header: tr("status"), cell: (r) => <StatusChip label={vl.contractStatus(r.status)} tone="blue" /> },
    { key: "gross", header: tr("giaTriGomVAT"), className: "text-right", cell: (r) => money(f, r.gross) },
    { key: "outstanding", header: tr("outstanding"), className: "text-right", cell: (r) => money(f, r.outstanding) },
    { key: "pay", header: tr("paymentStatus"), mobile: "status", cell: (r) => <PaymentChip status={r.paymentStatus} /> },
    { key: "overdue", header: tr("daysOverdue"), className: "text-right", cell: (r) => (r.daysOverdue > 0 ? <span className="font-semibold text-red-600">{r.daysOverdue}</span> : "0") },
  ];
  return (
    <>
      <ListFrame
        title={tr("hopDongPhuLuc")}
        emptyTitle={tr("chuaCoHopDong")}
        emptyHint={tr("themHopDongDauTien")}
        addLabel={tr("them")}
        onAdd={canManage && options ? () => setEditing({ row: null }) : null}
        rows={rows}
        filtered={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        openHref={(r) => `/finance/contracts/${r.id}`}
        search={search}
        setSearch={setSearch}
        searchPlaceholder={tr("timMaCONTenDu")}
        filterLabel={inFrame ? undefined : tr("status")}
        filter={filter}
        setFilter={setFilter}
        filterOptions={inFrame ? undefined : CONTRACT_STATUSES.map((s) => ({ value: s, label: vl.contractStatus(s) }))}
        inFrame={inFrame}
      />
      {editing && options && <ContractFormDialog open initial={editing.row} options={options} onClose={() => setEditing(null)} />}
    </>
  );
}

// ---------- Hóa đơn ----------

/** Bỏ ?new= (form Nhập Thu / Nhập Chi mở từ nút đầu trang — OGS-203) khỏi URL khi đóng form, giữ tab + bộ lọc. */
function useClearNewParam(active: boolean) {
  const router = useRouter();
  const searchParams = useSearchParams();
  return () => {
    if (active) router.replace(`/finance?${withFilterParam(searchParams.toString(), {})}`, { scroll: false });
  };
}

export function InvoicesTab({
  rows,
  options,
  canManage,
  openNew,
  inFrame,
}: {
  rows: InvoiceRow[];
  options: FinanceOptions | null;
  canManage: boolean;
  /** OGS-203: ?new=1 (nút Nhập Thu) → mở sẵn form. */
  openNew?: boolean;
  inFrame?: boolean;
}) {
  const tr = useTranslations("components.finance.financeTabs");
  const paymentLabel = usePaymentStatusLabel();
  const vl = useFinValueLabels();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [revenueType, setRevenueType] = useState("");
  const [adding, setAdding] = useState(!!openNew && canManage && !!options);
  const clearNew = useClearNewParam(!!openNew);
  const filtered = rows.filter(
    (r) =>
      (!filter || r.paymentStatus === filter) &&
      (!revenueType || r.revenueType === revenueType) &&
      matchSearch(search, r.code, r.contractCode, r.contractTitle, r.invoiceNo, r.customerName, r.projectCode),
  );
  // OGS-249: đúng 27 cột sheet "03 Revenue & Invoice" (tên + thứ tự + cách tính dùng chung với file Xuất / Nhập Excel).
  const records = useMemo(() => new Map(rows.map((r) => [r.id, sheet03Record(r)])), [rows]);
  const columns: OsColumn<InvoiceRow>[] = SHEET03_COLUMNS.map((col) => sheet03Column(col, (r) => records.get(r.id) ?? sheet03Record(r)));
  return (
    <>
      <ListFrame
        title={tr("hoaDon")}
        emptyTitle={tr("chuaCoHoaDon")}
        emptyHint={tr("hoaDonNhapThuGoiY")}
        addLabel={tr("them")}
        // OGS-249: bỏ nút "+ Thêm" (Anna 24/12) — tạo hóa đơn bằng nút Nhập Thu đầu trang (?new=1 vẫn mở form bên dưới).
        onAdd={null}
        rows={rows}
        filtered={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        openHref={(r) => `/finance/invoices/${r.id}`}
        search={search}
        setSearch={setSearch}
        searchPlaceholder={tr("timMaINVCONSo")}
        filterLabel={inFrame ? undefined : tr("paymentStatus")}
        filter={filter}
        setFilter={setFilter}
        filterOptions={inFrame ? undefined : Object.values(PAYMENT_STATUS).filter((v) => v !== PAYMENT_STATUS.NO_INVOICE).map((v) => ({ value: v, label: paymentLabel(v) }))}
        inFrame={inFrame}
        extraFilter={{ label: tr("loaiDoanhThu"), value: revenueType, onChange: setRevenueType, options: REVENUE_TYPES.map((v) => ({ value: v, label: vl.revenueType(v) })) }}
        footer={<p className="mt-3 text-[12px] leading-relaxed text-slate-600">{SHEET03_NOTE}</p>}
        noResultsTitle={tr("khongCoKetQuaBoLoc")}
      />
      {adding && options && (
        <InvoiceFormDialog
          open
          initial={null}
          options={options}
          onClose={() => {
            setAdding(false);
            clearNew();
          }}
        />
      )}
    </>
  );
}

const SHEET03_STATUS_TONE: Record<string, StatusTone> = {
  [SHEET03_STATUS.PAID]: "green",
  [SHEET03_STATUS.PARTIAL]: "yellow",
  [SHEET03_STATUS.OVERDUE]: "red",
  [SHEET03_STATUS.UNPAID]: "gray",
};

/** Payment Status (auto) dạng tag; Quá hạn có chấm đỏ. */
function Sheet03StatusTag({ status }: { status: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {status === SHEET03_STATUS.OVERDUE && <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500" />}
      <StatusChip label={status} tone={SHEET03_STATUS_TONE[status] ?? "gray"} />
    </span>
  );
}

const EMPTY = "—";

/** 1 cột của bảng Hóa đơn theo sheet 03: tiền căn phải (có ₫, 0 → "0 ₫"), ngày dd/mm/yyyy, VAT % dạng 8.0%. */
function sheet03Column(col: Sheet03Column, rec: (r: InvoiceRow) => Sheet03Record): OsColumn<InvoiceRow> {
  const kind = sheet03Kind(col);
  const shown = (r: InvoiceRow) => formatSheet03(col, rec(r)[col]) || EMPTY;
  const base = {
    key: col,
    header: col,
    className: kind === "money" || kind === "int" || kind === "vat" ? "whitespace-nowrap text-right tabular-nums" : "whitespace-nowrap",
    mobile: SHEET03_MOBILE_META.has(col) ? ("meta" as const) : ("hide" as const),
    cell: (r: InvoiceRow): ReactNode => shown(r),
  };
  switch (col) {
    case "Invoice_ID":
      return {
        ...base,
        mobile: "title",
        cell: (r) => (
          <Link href={`/finance/invoices/${r.id}`} className="font-semibold text-os-ink hover:underline">
            {r.code}
          </Link>
        ),
        mobileCell: (r) => r.code,
      };
    case "Contract_ID":
      return {
        ...base,
        cell: (r) =>
          r.contractId ? (
            <Link href={`/finance/contracts/${r.contractId}`} className="hover:underline" title={r.contractTitle ?? undefined}>
              {r.contractCode}
            </Link>
          ) : (
            EMPTY
          ),
        mobileCell: (r) => r.contractCode ?? EMPTY,
      };
    case "Khách hàng (auto)":
    case "Ghi chú":
      return { ...base, className: "min-w-[160px]", cell: (r) => <span className="line-clamp-2">{shown(r)}</span> };
    case "Revenue Type":
      // OGS-182: Đặt cọc / Thu hộ / thu nhập khác hiện chip vàng — không tính vào Doanh thu ghi nhận / KPI.
      return { ...base, cell: (r) => <StatusChip label={shown(r)} tone={r.revenueType === "REVENUE" ? "green" : "yellow"} /> };
    case "Số / link hóa đơn":
      return {
        ...base,
        cell: (r) => {
          const v = rec(r)[col];
          return typeof v === "string" && /^https?:\/\//i.test(v) ? (
            <a href={v} target="_blank" rel="noopener noreferrer" className="inline-block max-w-[200px] truncate align-bottom text-os-accent hover:underline">
              {v}
            </a>
          ) : (
            shown(r)
          );
        },
      };
    case "Payment Status (auto)":
      return { ...base, mobile: "status", cell: (r) => <Sheet03StatusTag status={String(rec(r)[col] ?? "")} /> };
    default:
      return base;
  }
}

// ---------- Khoản chi ----------

/** Giá trị lọc "Chưa phân loại" (khoản chi cũ chưa có Category — OGS-203). */
const NO_CATEGORY = "__uncategorized";

/**
 * `editId` (?edit= — link "Sửa khoản chi" ở khối Chưa phân loại, OGS-85): mở sẵn form sửa khoản chi đó (chỉ khi có finance.manage).
 * Đóng form → bỏ ?edit= khỏi URL.
 */
export function ExpensesTab({
  rows,
  options,
  canManage,
  editId,
  openNew,
  inFrame,
}: {
  rows: ExpenseRow[];
  options: FinanceOptions | null;
  canManage: boolean;
  editId?: string | null;
  /** OGS-203: ?new=1 (nút Nhập Chi) → mở sẵn form. */
  openNew?: boolean;
  inFrame?: boolean;
}) {
  const tr = useTranslations("components.finance.financeTabs");
  const f = useFinFmt();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [search, setSearch] = useState("");
  const editRow = editId && canManage && options ? (rows.find((r) => r.id === editId) ?? null) : null;
  const [filter, setFilter] = useState(editRow && !editRow.costCenterCode ? NO_COST_CENTER : "");
  const [category, setCategory] = useState("");
  const [editing, setEditing] = useState<Editing<ExpenseRow>>(editRow ? { row: editRow } : openNew && canManage && options ? { row: null } : null);
  const codes = [...new Set(rows.map((r) => r.costCenterCode).filter((c): c is string => !!c))].sort().map((c) => ({ value: c, label: c }));
  const costCenters = rows.some((r) => !r.costCenterCode) ? [...codes, { value: NO_COST_CENTER, label: tr("thieuCC") }] : codes;
  const ccMatches = (r: ExpenseRow) => !filter || (filter === NO_COST_CENTER ? !r.costCenterCode : r.costCenterCode === filter);
  // OGS-203: lọc Category trong bảng; khoản chi cũ chưa có Category = "Chưa phân loại".
  const categories = [...new Map(rows.map((r) => [r.categoryId ?? NO_CATEGORY, r.categoryName ?? tr("chuaPhanLoai")])).entries()]
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => (a.value === NO_CATEGORY ? 1 : b.value === NO_CATEGORY ? -1 : a.label.localeCompare(b.label)));
  const categoryMatches = (r: ExpenseRow) => !category || (r.categoryId ?? NO_CATEGORY) === category;
  const filtered = rows.filter(
    (r) => ccMatches(r) && categoryMatches(r) && matchSearch(search, r.code, r.description, r.vendorName, r.contractCode, r.subCategoryName, r.accountCode),
  );
  const closeEditor = () => {
    setEditing(null);
    // Bỏ ?edit= / ?new= nhưng giữ tab + bộ lọc đang chọn (OGS-201).
    if (editId || openNew) router.replace(`/finance?${withFilterParam(searchParams.toString(), {})}`, { scroll: false });
  };
  const columns: OsColumn<ExpenseRow>[] = [
    { key: "code", header: tr("ma"), mobile: "title", cell: (r) => <span className="font-semibold text-os-ink">{r.code}</span> },
    { key: "date", header: tr("ngay"), cell: (r) => f.ymd(r.date) },
    // OGS-202: Hạn thanh toán (không bắt buộc).
    { key: "due", header: tr("han"), cell: (r) => f.ymd(r.dueDate) },
    { key: "vendor", header: tr("nhaCungCap"), cell: (r) => r.vendorName ?? "—" },
    { key: "desc", header: tr("noiDung"), cell: (r) => <span className="line-clamp-2">{r.description || "—"}</span> },
    { key: "cc", header: tr("costCenter"), mobile: "status", cell: (r) => <CostCenterChip code={r.costCenterCode} /> },
    // OGS-203: Category / Sub-category (Account_Code); khoản chi cũ "Chưa phân loại". Sub-category không Ghi P&L → chip "Không vào P&L".
    {
      key: "category",
      header: tr("category"),
      cell: (r) => (r.categoryName ? <span className="whitespace-nowrap">{r.categoryName}</span> : <StatusChip label={tr("chuaPhanLoai")} tone="gray" />),
    },
    {
      key: "sub",
      header: tr("subCategory"),
      cell: (r) =>
        r.subCategoryName ? (
          <span className="flex flex-wrap items-center gap-1">
            <span>
              {r.subCategoryName} <span className="text-slate-500">({r.accountCode})</span>
            </span>
            {!r.inPnl && <StatusChip label={tr("khongVaoPnl")} tone="yellow" />}
          </span>
        ) : (
          "—"
        ),
    },
    { key: "con", header: "CON", cell: (r) => (r.contractId ? <Link href={`/finance/contracts/${r.contractId}`} className="hover:underline">{r.contractCode}</Link> : "—"), mobileCell: (r) => r.contractCode ?? "—" },
    { key: "ex", header: tr("truocVAT"), className: "text-right", cell: (r) => money(f, r.amountExVat) },
    { key: "gross", header: tr("gomVAT"), className: "text-right", cell: (r) => money(f, r.gross) },
    { key: "pit", header: tr("pit"), className: "text-right", cell: (r) => (r.pitRate ? <span className="tabular-nums">{`${r.pitRate}% · ${f.vnd(r.pitAmount)}`}</span> : "—") },
    { key: "bnk", header: "BNK", cell: (r) => r.bankCode ?? "—" },
    ...(canManage && options
      ? [{ key: "act", header: tr("thaoTac"), mobile: "meta" as const, cell: (r: ExpenseRow) => <RowActions label={r.code} onEdit={() => setEditing({ row: r })} onDelete={() => deleteFinExpense(r.id)} /> }]
      : []),
  ];
  return (
    <>
      <ListFrame
        title={tr("khoanChi")}
        emptyTitle={tr("chuaCoKhoanChi")}
        emptyHint={tr("khoanChiGanHopDong")}
        addLabel={tr("them")}
        onAdd={canManage && options ? () => setEditing({ row: null }) : null}
        rows={rows}
        filtered={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        search={search}
        setSearch={setSearch}
        searchPlaceholder={tr("timMaEXPNoiDung")}
        filterLabel={tr("costCenter")}
        filter={filter}
        setFilter={setFilter}
        filterOptions={costCenters}
        extraFilter={{ label: tr("category"), value: category, onChange: setCategory, options: categories }}
        inFrame={inFrame}
      />
      {editing && options && <ExpenseFormDialog open initial={editing.row} options={options} onClose={closeEditor} />}
    </>
  );
}

// ---------- Giao dịch NH ----------

/** 1 cột của bảng Giao dịch NH theo sheet 05: tiền căn phải (có ₫, 0 → "0 ₫"), ngày dd/mm/yyyy. */
function sheet05Column(col: Sheet05Column): OsColumn<BankRow> {
  const kind = sheet05Kind(col);
  const shown = (r: BankRow) => formatSheet05(col, r.sheet[col]) || EMPTY;
  const base = {
    key: col,
    header: col,
    className: kind === "money" ? "whitespace-nowrap text-right tabular-nums" : "whitespace-nowrap",
    mobile: SHEET05_MOBILE_META.has(col) ? ("meta" as const) : ("hide" as const),
    cell: (r: BankRow): ReactNode => shown(r),
  };
  switch (col) {
    case "Bank_Txn_ID":
      return { ...base, mobile: "title", cell: (r) => <span className="font-semibold text-os-ink">{r.code}</span>, mobileCell: (r) => r.code };
    case "Tên đối ứng":
    case "Description":
    case "Ghi chú":
    case "Chứng từ khớp (auto)":
      return { ...base, className: "min-w-[180px]", cell: (r) => <span className="line-clamp-2">{shown(r)}</span> };
    case "Lệch số dư (auto)":
      // Lệch khác 0 → tô đỏ (thiếu / trùng giao dịch so với sao kê).
      return { ...base, cell: (r) => <span className={cn(typeof r.sheet[col] === "number" && r.sheet[col] !== 0 && "font-semibold text-red-600")}>{shown(r)}</span> };
    case "Matching Status (auto)":
      return { ...base, mobile: "status", cell: (r) => <StatusChip label={shown(r)} tone={r.sheet[col] === MATCH_STATUS.MATCHED ? "green" : "red"} /> };
    default:
      return base;
  }
}

/**
 * OGS-250: bảng 25 cột ĐÚNG tên + thứ tự sheet "05 Bank Transactions" (bank-sheet05-model.ts — cùng hàm với Xuất / Nhập Excel), cuộn ngang.
 * Cột OS có mà sheet không có ("Đã nối chặng thu") để cuối, trước Thao tác. Giữ ô tìm, lọc Chiều, nút Thêm / Sửa / Xóa (finance.manage).
 */
export function BankTab({ rows, canManage, inFrame }: { rows: BankRow[]; canManage: boolean; inFrame?: boolean }) {
  const tr = useTranslations("components.finance.financeTabs");
  const f = useFinFmt();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<Editing<BankRow>>(null);
  const filtered = rows.filter(
    (r) =>
      (!filter || r.direction === filter) &&
      matchSearch(search, r.code, r.counterparty, r.content, r.reference, r.account, r.counterBank, r.counterAccount, r.cashflowCategory, r.note, r.sheet["Chứng từ khớp (auto)"] as string | null),
  );
  const columns: OsColumn<BankRow>[] = [
    ...SHEET05_COLUMNS.map(sheet05Column),
    { key: "linked", header: tr("daNoiChangThu"), className: "whitespace-nowrap text-right", mobile: "hide", cell: (r) => (r.direction === "IN" ? money(f, r.legAmount) : EMPTY) },
    ...(canManage
      ? [{ key: "act", header: tr("thaoTac"), mobile: "meta" as const, cell: (r: BankRow) => <RowActions label={r.code} onEdit={() => setEditing({ row: r })} onDelete={() => deleteFinBankTransaction(r.id)} /> }]
      : []),
  ];
  return (
    <>
      <ListFrame
        title={tr("giaoDichNganHang")}
        emptyTitle={tr("chuaCoGiaoDichNgan")}
        emptyHint={tr("taoGiaoDichKhiTien")}
        addLabel={tr("them")}
        onAdd={canManage ? () => setEditing({ row: null }) : null}
        rows={rows}
        filtered={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        search={search}
        setSearch={setSearch}
        searchPlaceholder={tr("timMaBNKDoiTac")}
        filterLabel={tr("chieu")}
        filter={filter}
        setFilter={setFilter}
        filterOptions={[
          { value: "IN", label: tr("vao") },
          { value: "OUT", label: tr("ra") },
        ]}
        inFrame={inFrame}
        noResultsTitle={tr("khongCoKetQuaBoLoc")}
      />
      {editing && <BankFormDialog open initial={editing.row} onClose={() => setEditing(null)} />}
    </>
  );
}

// ---------- Nhà cung cấp ----------

export function VendorsTab({ rows, canManage }: { rows: VendorRow[]; canManage: boolean }) {
  const tr = useTranslations("components.finance.financeTabs");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<Editing<VendorRow>>(null);
  const filtered = rows.filter((r) => (!filter || (filter === "1") === r.active) && matchSearch(search, r.code, r.name, r.taxCode, r.contactName));
  const columns: OsColumn<VendorRow>[] = [
    { key: "code", header: tr("ma"), cell: (r) => <span className="font-semibold text-os-ink">{r.code}</span> },
    { key: "name", header: tr("ten"), mobile: "title", cell: (r) => r.name },
    { key: "tax", header: tr("maSoThue"), cell: (r) => r.taxCode ?? "—" },
    { key: "contact", header: tr("lienHe"), cell: (r) => [r.contactName, r.phone, r.email].filter(Boolean).join(" · ") || "—" },
    { key: "count", header: tr("khoanChi"), className: "text-right", cell: (r) => r.expenseCount },
    { key: "active", header: tr("trangThai"), mobile: "status", cell: (r) => <StatusChip label={r.active ? tr("dangDung") : tr("ngungDung")} tone={r.active ? "green" : "gray"} /> },
    ...(canManage
      ? [{ key: "act", header: tr("thaoTac"), mobile: "meta" as const, cell: (r: VendorRow) => <RowActions label={r.code} onEdit={() => setEditing({ row: r })} onDelete={() => deleteFinVendor(r.id)} /> }]
      : []),
  ];
  return (
    <>
      <ListFrame
        title={tr("nhaCungCap")}
        emptyTitle={tr("chuaCoNhaCungCap")}
        emptyHint={tr("nhaCungCapDungCho")}
        addLabel={tr("them")}
        onAdd={canManage ? () => setEditing({ row: null }) : null}
        rows={rows}
        filtered={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        search={search}
        setSearch={setSearch}
        searchPlaceholder={tr("timMaVENTenMa")}
        filterLabel={tr("trangThai")}
        filter={filter}
        setFilter={setFilter}
        filterOptions={[
          { value: "1", label: tr("dangDung") },
          { value: "0", label: tr("ngungDung") },
        ]}
      />
      {editing && <VendorFormDialog open initial={editing.row} onClose={() => setEditing(null)} />}
    </>
  );
}

// ---------- Khóa kỳ ----------

/**
 * Tab Khóa kỳ (OGS-69 + OGS-85): chốt = hộp xác nhận; mở khóa = hộp nhập lý do BẮT BUỘC (trống / chỉ khoảng trắng → báo lỗi, không gửi).
 * Nhật ký chốt / mở (tháng, hành động, người, giờ, lý do) chỉ hiện cho finance.manage (`logs` = null khi không có quyền). Song ngữ VI / EN.
 */
export function LocksTab({ rows, canManage, logs, locale }: { rows: PeriodRow[]; canManage: boolean; logs: PeriodLogRow[] | null; locale: FinLocale }) {
  const t = finMessages(locale).locks;
  const [confirm, setConfirm] = useState<PeriodRow | null>(null);
  const [unlocking, setUnlocking] = useState<PeriodRow | null>(null);
  const { run, busy } = useFinanceAction();
  const when = (iso: string) => new Date(iso).toLocaleString(locale === "en" ? "en-GB" : "vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
  const columns: OsColumn<PeriodRow>[] = [
    { key: "month", header: t.month, mobile: "title", cell: (r) => <span className="font-semibold">{monthLabel(r.month)}</span> },
    { key: "state", header: t.state, mobile: "status", cell: (r) => <StatusChip label={r.locked ? t.locked : t.open} tone={r.locked ? "red" : "green"} /> },
    { key: "by", header: t.lockedBy, cell: (r) => (r.locked ? `${r.lockedByName ?? "—"} · ${r.lockedAt ? when(r.lockedAt) : ""}` : "—") },
    ...(canManage
      ? [
          {
            key: "act",
            header: t.action,
            mobile: "meta" as const,
            cell: (r: PeriodRow): ReactNode => (
              <div className="flex justify-end">
                <button type="button" onClick={() => (r.locked ? setUnlocking(r) : setConfirm(r))} className={r.locked ? BTN_GHOST : BTN_DANGER}>
                  {r.locked ? t.unlock : t.lock}
                </button>
              </div>
            ),
          },
        ]
      : []),
  ];
  const logColumns: OsColumn<PeriodLogRow>[] = [
    { key: "time", header: t.logTime, cell: (r) => when(r.createdAt) },
    { key: "month", header: t.month, mobile: "title", cell: (r) => <span className="font-semibold">{monthLabel(r.month)}</span> },
    {
      key: "action",
      header: t.logAction,
      mobile: "status",
      cell: (r) => <StatusChip label={r.action === "UNLOCK" ? t.actionUNLOCK : t.actionLOCK} tone={r.action === "UNLOCK" ? "yellow" : "red"} />,
    },
    { key: "actor", header: t.logActor, cell: (r) => r.actorName },
    { key: "reason", header: t.logReason, cell: (r) => <span className="whitespace-pre-wrap break-words">{r.reason ?? "—"}</span> },
  ];
  return (
    <>
      <SectionCard title={t.title} subtitle={t.subtitle}>
        <OsTable columns={columns} rows={rows} rowKey={(r) => r.month} />
        {confirm && (
          <ConfirmDialog
            open
            title={fmt(t.lockTitle, { month: monthLabel(confirm.month) })}
            description={t.lockDesc}
            confirmLabel={t.lockConfirm}
            cancelLabel={t.cancel}
            variant="danger"
            busy={busy}
            busyLabel={t.saving}
            onCancel={() => setConfirm(null)}
            onConfirm={async () => {
              const target = confirm;
              await run(() => lockFinPeriod(target.month), fmt(t.lockedOk, { month: monthLabel(target.month) }));
              setConfirm(null);
            }}
          />
        )}
        {unlocking && <UnlockDialog row={unlocking} locale={locale} onClose={() => setUnlocking(null)} />}
      </SectionCard>
      {logs && (
        <SectionCard title={t.logTitle} subtitle={t.logSubtitle}>
          <OsTable columns={logColumns} rows={logs} rowKey={(r) => r.id} empty={<p className="py-6 text-center text-[13px] text-slate-600">{t.logEmpty}</p>} />
        </SectionCard>
      )}
    </>
  );
}

/** Hộp mở khóa kỳ: ô lý do bắt buộc. Lý do chỉ có khoảng trắng → báo lỗi ngay, không gọi server (server cũng kiểm lại). */
function UnlockDialog({ row, locale, onClose }: { row: PeriodRow; locale: FinLocale; onClose: () => void }) {
  const t = finMessages(locale).locks;
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { run, busy } = useFinanceAction();
  const id = useId();
  async function save() {
    if (!normalizeUnlockReason(reason)) {
      setError(t.reasonRequired);
      return;
    }
    const ok = await run(() => unlockFinPeriod(row.month, reason), fmt(t.unlockedOk, { month: monthLabel(row.month) }));
    if (ok !== null) onClose();
  }
  return (
    <FinModal
      open
      title={fmt(t.unlockTitle, { month: monthLabel(row.month) })}
      onClose={onClose}
      busy={busy}
      width={520}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={BTN_GHOST}>
            {t.cancel}
          </button>
          <button type="button" onClick={save} disabled={busy} className={OS_ACTION_CLASS}>
            {busy ? t.saving : t.unlock}
          </button>
        </>
      }
    >
      <p className="mb-3 text-[12px] text-slate-600">{t.unlockDesc}</p>
      <label htmlFor={id} className="mb-1 block text-[11px] font-medium text-slate-500">
        {t.reason}
      </label>
      <textarea
        id={id}
        rows={3}
        value={reason}
        maxLength={UNLOCK_REASON_MAX}
        placeholder={t.reasonPlaceholder}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-err` : undefined}
        onChange={(e) => {
          setReason(e.target.value);
          if (error) setError(null);
        }}
        className={cn(OS_INPUT_CLASS, "h-auto min-h-20 py-1.5", error && "border-red-400")}
      />
      {error && (
        <p id={`${id}-err`} role="alert" className="mt-1 text-[11px] font-medium text-red-600">
          {error}
        </p>
      )}
    </FinModal>
  );
}
