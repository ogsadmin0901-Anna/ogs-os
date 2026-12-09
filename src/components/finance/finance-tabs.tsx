"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { OS_ACTION_CLASS, OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { deleteFinExpense } from "@/actions/finance-expenses";
import { deleteFinBankTransaction } from "@/actions/finance-bank";
import { deleteFinVendor } from "@/actions/finance-vendors";
import { lockFinPeriod, unlockFinPeriod } from "@/actions/finance-periods";
import { BANK_DIRECTION_LABEL, CONTRACT_KIND_LABEL, CONTRACT_STATUSES, type BankDirection, type ContractKind } from "@/lib/finance/finance-catalog";
import { PAYMENT_STATUS } from "@/lib/finance/finance-formulas";
import { monthLabel } from "@/lib/finance/period-lock";
import type { BankRow, ContractRow, ExpenseRow, FinanceOptions, InvoiceRow, PeriodRow, VendorRow } from "@/lib/finance/finance-model";
import { BankFormDialog, ContractFormDialog, ExpenseFormDialog, InvoiceFormDialog, VendorFormDialog } from "@/components/finance/finance-forms";
import { BTN_DANGER, BTN_GHOST, ListToolbar, PaymentChip, formatVnd, formatYmd, matchSearch, useFinanceAction } from "@/components/finance/finance-ui";

// 6 tab của /finance (OGS-69): bảng OsTable + tìm theo mã / tên + lọc theo trạng thái chính + nút Thêm (chỉ finance.manage).
// Bảng trống → "Chưa có …" + nút Thêm; đang lọc mà rỗng → "Không có kết quả" + Xóa bộ lọc. Lỗi tải: trang (page.tsx) hiện Thử lại.

const money = (n: number) => <span className="tabular-nums">{formatVnd(n)}</span>;
const PAYMENT_FILTER = Object.values(PAYMENT_STATUS).map((v) => ({ value: v, label: v }));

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
}) {
  const add = onAdd ? <AddButton label={addLabel} onClick={onAdd} /> : null;
  if (rows.length === 0) return <ScreenEmpty title={emptyTitle} hint={emptyHint} action={add ?? undefined} />;
  return (
    <SectionCard title={title} subtitle={`${filtered.length} / ${rows.length} dòng`}>
      <ListToolbar
        search={search}
        onSearch={setSearch}
        searchPlaceholder={searchPlaceholder}
        filterLabel={filterLabel}
        filter={filter}
        onFilter={setFilter}
        filterOptions={filterOptions}
        action={add}
      />
      {filtered.length === 0 ? (
        <ScreenNoResults
          onClear={() => {
            setSearch("");
            setFilter?.("");
          }}
        />
      ) : (
        <OsTable columns={columns} rows={filtered} rowKey={rowKey} openHref={openHref} mobileOpenLabel="Mở →" />
      )}
    </SectionCard>
  );
}

/** Nút Sửa / Xóa trên dòng + hộp xác nhận xóa. */
function RowActions({ onEdit, onDelete, label }: { onEdit: () => void; onDelete: () => Promise<unknown>; label: string }) {
  const [confirming, setConfirming] = useState(false);
  const { run, busy } = useFinanceAction();
  return (
    <div className="flex justify-end gap-1">
      <button type="button" onClick={onEdit} className={BTN_GHOST}>
        Sửa
      </button>
      <button type="button" onClick={() => setConfirming(true)} className={BTN_DANGER}>
        Xóa
      </button>
      <ConfirmDialog
        open={confirming}
        title={`Xóa ${label}?`}
        description="Không hoàn tác được."
        confirmLabel="Xóa"
        cancelLabel="Hủy"
        variant="danger"
        busy={busy}
        busyLabel="Đang xóa…"
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          await run(onDelete, `Đã xóa ${label}`);
          setConfirming(false);
        }}
      />
    </div>
  );
}

type Editing<T> = { row: T | null } | null;

// ---------- Hợp đồng ----------

export function ContractsTab({ rows, options, canManage }: { rows: ContractRow[]; options: FinanceOptions | null; canManage: boolean }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<Editing<ContractRow>>(null);
  const filtered = rows.filter((r) => (!filter || r.status === filter) && matchSearch(search, r.code, r.title, r.project?.code, r.project?.name));
  const columns: OsColumn<ContractRow>[] = [
    { key: "code", header: "Mã", mobile: "title", cell: (r) => <Link href={`/finance/contracts/${r.id}`} className="font-semibold text-[#1E3A2B] hover:underline">{r.code}</Link>, mobileCell: (r) => r.code },
    { key: "project", header: "Dự án (PRJ)", cell: (r) => (r.project ? <span title={r.project.name}>{r.project.code ?? r.project.name}</span> : "—") },
    { key: "title", header: "Tên", cell: (r) => <span className="line-clamp-2">{r.title}</span> },
    { key: "kind", header: "Loại", cell: (r) => (r.kind === "ANNEX" ? `Phụ lục của ${r.parentCode ?? "—"}` : CONTRACT_KIND_LABEL[r.kind as ContractKind] ?? r.kind) },
    { key: "status", header: "Status", cell: (r) => <StatusChip label={r.status} tone="blue" /> },
    { key: "gross", header: "Giá trị gồm VAT", className: "text-right", cell: (r) => money(r.gross) },
    { key: "outstanding", header: "Outstanding", className: "text-right", cell: (r) => money(r.outstanding) },
    { key: "pay", header: "Payment Status", mobile: "status", cell: (r) => <PaymentChip status={r.paymentStatus} /> },
    { key: "overdue", header: "Days Overdue", className: "text-right", cell: (r) => (r.daysOverdue > 0 ? <span className="font-semibold text-red-600">{r.daysOverdue}</span> : "0") },
  ];
  return (
    <>
      <ListFrame
        title="Hợp đồng & Phụ lục"
        emptyTitle="Chưa có hợp đồng"
        emptyHint="Thêm hợp đồng đầu tiên và chọn dự án (PRJ) của hợp đồng."
        addLabel="Thêm"
        onAdd={canManage && options ? () => setEditing({ row: null }) : null}
        rows={rows}
        filtered={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        openHref={(r) => `/finance/contracts/${r.id}`}
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Tìm mã CON, tên, dự án…"
        filterLabel="Status"
        filter={filter}
        setFilter={setFilter}
        filterOptions={CONTRACT_STATUSES.map((s) => ({ value: s, label: s }))}
      />
      {editing && options && <ContractFormDialog open initial={editing.row} options={options} onClose={() => setEditing(null)} />}
    </>
  );
}

// ---------- Hóa đơn ----------

export function InvoicesTab({ rows, options, canManage }: { rows: InvoiceRow[]; options: FinanceOptions | null; canManage: boolean }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [adding, setAdding] = useState(false);
  const filtered = rows.filter((r) => (!filter || r.paymentStatus === filter) && matchSearch(search, r.code, r.contractCode, r.contractTitle, r.invoiceNo));
  const columns: OsColumn<InvoiceRow>[] = [
    { key: "code", header: "Mã", mobile: "title", cell: (r) => <Link href={`/finance/invoices/${r.id}`} className="font-semibold text-[#1E3A2B] hover:underline">{r.code}</Link>, mobileCell: (r) => r.code },
    { key: "con", header: "CON", cell: (r) => <Link href={`/finance/contracts/${r.contractId}`} className="hover:underline" title={r.contractTitle}>{r.contractCode}</Link>, mobileCell: (r) => r.contractCode },
    { key: "issue", header: "Ngày", cell: (r) => formatYmd(r.issueDate) },
    { key: "due", header: "Hạn", cell: (r) => formatYmd(r.dueDate) },
    { key: "gross", header: "Gồm VAT", className: "text-right", cell: (r) => money(r.gross) },
    { key: "received", header: "Đã về OGS", className: "text-right", cell: (r) => money(r.received) },
    { key: "outstanding", header: "Outstanding", className: "text-right", cell: (r) => money(r.outstanding) },
    { key: "pay", header: "Payment Status", mobile: "status", cell: (r) => <PaymentChip status={r.paymentStatus} /> },
  ];
  return (
    <>
      <ListFrame
        title="Hóa đơn"
        emptyTitle="Chưa có hóa đơn"
        emptyHint="Mỗi hóa đơn gắn đúng 1 hợp đồng."
        addLabel="Thêm"
        onAdd={canManage && options ? () => setAdding(true) : null}
        rows={rows}
        filtered={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        openHref={(r) => `/finance/invoices/${r.id}`}
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Tìm mã INV, CON, số hóa đơn…"
        filterLabel="Payment Status"
        filter={filter}
        setFilter={setFilter}
        filterOptions={PAYMENT_FILTER.filter((o) => o.value !== PAYMENT_STATUS.NO_INVOICE)}
      />
      {adding && options && <InvoiceFormDialog open initial={null} options={options} onClose={() => setAdding(false)} />}
    </>
  );
}

// ---------- Khoản chi ----------

export function ExpensesTab({ rows, options, canManage }: { rows: ExpenseRow[]; options: FinanceOptions | null; canManage: boolean }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<Editing<ExpenseRow>>(null);
  const costCenters = [...new Set(rows.map((r) => r.costCenterCode))].sort().map((c) => ({ value: c, label: c }));
  const filtered = rows.filter((r) => (!filter || r.costCenterCode === filter) && matchSearch(search, r.code, r.description, r.vendorName, r.contractCode));
  const columns: OsColumn<ExpenseRow>[] = [
    { key: "code", header: "Mã", mobile: "title", cell: (r) => <span className="font-semibold text-[#1E3A2B]">{r.code}</span> },
    { key: "date", header: "Ngày", cell: (r) => formatYmd(r.date) },
    { key: "vendor", header: "Nhà cung cấp", cell: (r) => r.vendorName ?? "—" },
    { key: "desc", header: "Nội dung", cell: (r) => <span className="line-clamp-2">{r.description || "—"}</span> },
    { key: "cc", header: "Cost Center", mobile: "status", cell: (r) => <StatusChip label={r.costCenterCode} tone="gray" /> },
    { key: "con", header: "CON", cell: (r) => (r.contractId ? <Link href={`/finance/contracts/${r.contractId}`} className="hover:underline">{r.contractCode}</Link> : "—"), mobileCell: (r) => r.contractCode ?? "—" },
    { key: "ex", header: "Trước VAT", className: "text-right", cell: (r) => money(r.amountExVat) },
    { key: "gross", header: "Gồm VAT", className: "text-right", cell: (r) => money(r.gross) },
    { key: "bnk", header: "BNK", cell: (r) => r.bankCode ?? "—" },
    ...(canManage && options
      ? [{ key: "act", header: "Thao tác", mobile: "meta" as const, cell: (r: ExpenseRow) => <RowActions label={r.code} onEdit={() => setEditing({ row: r })} onDelete={() => deleteFinExpense(r.id)} /> }]
      : []),
  ];
  return (
    <>
      <ListFrame
        title="Khoản chi"
        emptyTitle="Chưa có khoản chi"
        emptyHint="Khoản chi gắn hợp đồng được tính vào COGS của hợp đồng đó."
        addLabel="Thêm"
        onAdd={canManage && options ? () => setEditing({ row: null }) : null}
        rows={rows}
        filtered={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Tìm mã EXP, nội dung, nhà cung cấp…"
        filterLabel="Cost Center"
        filter={filter}
        setFilter={setFilter}
        filterOptions={costCenters}
      />
      {editing && options && <ExpenseFormDialog open initial={editing.row} options={options} onClose={() => setEditing(null)} />}
    </>
  );
}

// ---------- Giao dịch NH ----------

export function BankTab({ rows, canManage }: { rows: BankRow[]; canManage: boolean }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<Editing<BankRow>>(null);
  const filtered = rows.filter((r) => (!filter || r.direction === filter) && matchSearch(search, r.code, r.counterparty, r.content, r.reference, r.account));
  const columns: OsColumn<BankRow>[] = [
    { key: "code", header: "Mã", mobile: "title", cell: (r) => <span className="font-semibold text-[#1E3A2B]">{r.code}</span> },
    { key: "date", header: "Ngày", cell: (r) => formatYmd(r.date) },
    {
      key: "dir",
      header: "Chiều",
      mobile: "status",
      cell: (r) => <StatusChip label={BANK_DIRECTION_LABEL[r.direction as BankDirection] ?? r.direction} tone={r.direction === "IN" ? "green" : "yellow"} />,
    },
    { key: "amount", header: "Số tiền", className: "text-right", cell: (r) => money(r.amount) },
    { key: "linked", header: "Đã nối chặng thu", className: "text-right", cell: (r) => (r.direction === "IN" ? money(r.legAmount) : "—") },
    { key: "cp", header: "Đối tác giao dịch", cell: (r) => r.counterparty ?? "—" },
    { key: "content", header: "Nội dung", cell: (r) => <span className="line-clamp-2">{r.content ?? "—"}</span> },
    ...(canManage
      ? [{ key: "act", header: "Thao tác", mobile: "meta" as const, cell: (r: BankRow) => <RowActions label={r.code} onEdit={() => setEditing({ row: r })} onDelete={() => deleteFinBankTransaction(r.id)} /> }]
      : []),
  ];
  return (
    <>
      <ListFrame
        title="Giao dịch ngân hàng"
        emptyTitle="Chưa có giao dịch ngân hàng"
        emptyHint="Tạo giao dịch khi tiền vào / ra tài khoản, rồi nối với chặng thu hoặc khoản chi."
        addLabel="Thêm"
        onAdd={canManage ? () => setEditing({ row: null }) : null}
        rows={rows}
        filtered={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Tìm mã BNK, đối tác, nội dung…"
        filterLabel="Chiều"
        filter={filter}
        setFilter={setFilter}
        filterOptions={[
          { value: "IN", label: "Vào" },
          { value: "OUT", label: "Ra" },
        ]}
      />
      {editing && <BankFormDialog open initial={editing.row} onClose={() => setEditing(null)} />}
    </>
  );
}

// ---------- Nhà cung cấp ----------

export function VendorsTab({ rows, canManage }: { rows: VendorRow[]; canManage: boolean }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [editing, setEditing] = useState<Editing<VendorRow>>(null);
  const filtered = rows.filter((r) => (!filter || (filter === "1") === r.active) && matchSearch(search, r.code, r.name, r.taxCode, r.contactName));
  const columns: OsColumn<VendorRow>[] = [
    { key: "code", header: "Mã", cell: (r) => <span className="font-semibold text-[#1E3A2B]">{r.code}</span> },
    { key: "name", header: "Tên", mobile: "title", cell: (r) => r.name },
    { key: "tax", header: "Mã số thuế", cell: (r) => r.taxCode ?? "—" },
    { key: "contact", header: "Liên hệ", cell: (r) => [r.contactName, r.phone, r.email].filter(Boolean).join(" · ") || "—" },
    { key: "count", header: "Khoản chi", className: "text-right", cell: (r) => r.expenseCount },
    { key: "active", header: "Trạng thái", mobile: "status", cell: (r) => <StatusChip label={r.active ? "Đang dùng" : "Ngừng dùng"} tone={r.active ? "green" : "gray"} /> },
    ...(canManage
      ? [{ key: "act", header: "Thao tác", mobile: "meta" as const, cell: (r: VendorRow) => <RowActions label={r.code} onEdit={() => setEditing({ row: r })} onDelete={() => deleteFinVendor(r.id)} /> }]
      : []),
  ];
  return (
    <>
      <ListFrame
        title="Nhà cung cấp"
        emptyTitle="Chưa có nhà cung cấp"
        emptyHint="Nhà cung cấp dùng cho khoản chi và làm đối tác thu hộ của hợp đồng."
        addLabel="Thêm"
        onAdd={canManage ? () => setEditing({ row: null }) : null}
        rows={rows}
        filtered={filtered}
        columns={columns}
        rowKey={(r) => r.id}
        search={search}
        setSearch={setSearch}
        searchPlaceholder="Tìm mã VEN, tên, mã số thuế…"
        filterLabel="Trạng thái"
        filter={filter}
        setFilter={setFilter}
        filterOptions={[
          { value: "1", label: "Đang dùng" },
          { value: "0", label: "Ngừng dùng" },
        ]}
      />
      {editing && <VendorFormDialog open initial={editing.row} onClose={() => setEditing(null)} />}
    </>
  );
}

// ---------- Khóa kỳ ----------

export function LocksTab({ rows, canManage }: { rows: PeriodRow[]; canManage: boolean }) {
  const [confirm, setConfirm] = useState<PeriodRow | null>(null);
  const { run, busy } = useFinanceAction();
  const columns: OsColumn<PeriodRow>[] = [
    { key: "month", header: "Kỳ", mobile: "title", cell: (r) => <span className="font-semibold">{monthLabel(r.month)}</span> },
    { key: "state", header: "Trạng thái", mobile: "status", cell: (r) => <StatusChip label={r.locked ? "Đã chốt" : "Đang mở"} tone={r.locked ? "red" : "green"} /> },
    {
      key: "by",
      header: "Chốt bởi",
      cell: (r) => (r.locked ? `${r.lockedByName ?? "—"} · ${r.lockedAt ? new Date(r.lockedAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : ""}` : "—"),
    },
    ...(canManage
      ? [
          {
            key: "act",
            header: "Thao tác",
            mobile: "meta" as const,
            cell: (r: PeriodRow): ReactNode => (
              <div className="flex justify-end">
                <button type="button" onClick={() => setConfirm(r)} className={r.locked ? BTN_GHOST : BTN_DANGER}>
                  {r.locked ? "Mở lại" : "Chốt"}
                </button>
              </div>
            ),
          },
        ]
      : []),
  ];
  return (
    <SectionCard
      title="Khóa kỳ"
      subtitle="12 tháng gần nhất. Kỳ đã chốt: không thêm / sửa / xóa hóa đơn, khoản chi, giao dịch NH, chặng thu có ngày trong tháng đó."
    >
      <OsTable columns={columns} rows={rows} rowKey={(r) => r.month} />
      {confirm && (
        <ConfirmDialog
          open
          title={confirm.locked ? `Mở lại kỳ ${monthLabel(confirm.month)}?` : `Chốt kỳ ${monthLabel(confirm.month)}?`}
          description={
            confirm.locked
              ? "Sau khi mở lại, chứng từ trong tháng này sửa được như bình thường."
              : "Sau khi chốt, không ai thêm / sửa / xóa được hóa đơn, khoản chi, giao dịch NH, chặng thu có ngày trong tháng này."
          }
          confirmLabel={confirm.locked ? "Mở lại" : "Chốt kỳ"}
          cancelLabel="Hủy"
          variant={confirm.locked ? "default" : "danger"}
          busy={busy}
          busyLabel="Đang lưu…"
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            const target = confirm;
            await run(
              () => (target.locked ? unlockFinPeriod(target.month) : lockFinPeriod(target.month)),
              target.locked ? `Đã mở lại kỳ ${monthLabel(target.month)}` : `Đã chốt kỳ ${monthLabel(target.month)}`,
            );
            setConfirm(null);
          }}
        />
      )}
    </SectionCard>
  );
}
