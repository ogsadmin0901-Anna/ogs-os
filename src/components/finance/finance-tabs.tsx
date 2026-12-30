"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { OS_ACTION_CLASS, OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { deleteFinExpense } from "@/actions/finance-expenses";
import { deleteFinBankTransaction } from "@/actions/finance-bank";
import { deleteFinVendor } from "@/actions/finance-vendors";
import { withFilterParam } from "@/lib/finance/finance-filter-model";
import { formatSheet05, SHEET05_COLUMNS, SHEET05_MOBILE_META, sheet05Kind, type Sheet05Column } from "@/lib/finance/bank-sheet05-model";
import { MATCH_STATUS } from "@/lib/finance/bank-sheet06-model";
import { cn } from "@/lib/utils";
import type { BankRow, ExpenseRow, FinanceOptions, VendorRow } from "@/lib/finance/finance-model";
import { BankFormDialog, ExpenseFormDialog, VendorFormDialog } from "@/components/finance/finance-forms";
import {
  BTN_DANGER,
  BTN_GHOST,
  CostCenterChip,
  ListToolbar,
  NO_COST_CENTER,
  matchSearch,
  useFinanceAction,
  useFinFmt,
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

// OGS-402: Hợp đồng / Hóa đơn của tab Doanh thu & Hóa đơn chuyển sang revenue-v4-tabs.tsx (FIN Studio V4: bảng 12 cột + drawer).

const EMPTY = "—";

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

// OGS-406: tab Khóa kỳ chuyển sang period-locks-tab.tsx (FIN Studio V4 — checklist, xin mở lại có CEO duyệt; bỏ nút tự mở khóa).
