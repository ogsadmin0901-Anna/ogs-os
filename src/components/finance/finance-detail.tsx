"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormGrid, OS_ACTION_CLASS, OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { deleteFinContract } from "@/actions/finance-contracts";
import { deleteFinInvoice, deleteFinInvoiceLeg } from "@/actions/finance-invoices";
import {
  COLLECTION_ROUTE_LABEL,
  CONTRACT_KIND_LABEL,
  LEG_ROUTE_LABEL,
  type CollectionRoute,
  type ContractKind,
  type LegRoute,
} from "@/lib/finance/finance-catalog";
import type { ContractRow, ExpenseRow, FinanceOptions, FinanceViewer, InvoiceRow, LegRow } from "@/lib/finance/finance-model";
import { ContractFormDialog, InvoiceFormDialog, LegFormDialog } from "@/components/finance/finance-forms";
import {
  BTN_DANGER,
  BTN_GHOST,
  CostCenterChip,
  DocLink,
  InfoGrid,
  PaymentChip,
  ReadonlyField,
  UnverifiedChip,
  formatPercent,
  formatVnd,
  formatYmd,
  useFinanceAction,
} from "@/components/finance/finance-ui";

// Chi tiết hợp đồng (/finance/contracts/[id]) và hóa đơn (/finance/invoices/[id]) — OGS-69. Ô tự tính chỉ đọc (máy chủ tính sẵn).
// Nút sửa / xóa / thêm chỉ khi finance.manage (action kiểm lại).

const money = (n: number) => `${formatVnd(n)} đ`;

function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="mb-3 inline-flex items-center gap-1 text-[12px] font-medium text-slate-600 hover:text-slate-900">
      <ArrowLeft size={14} aria-hidden /> {label}
    </Link>
  );
}

/** Nút Xóa có hộp xác nhận; xóa xong về `afterHref`. */
function DeleteButton({ label, onDelete, afterHref }: { label: string; onDelete: () => Promise<unknown>; afterHref?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, busy } = useFinanceAction();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={BTN_DANGER}>
        Xóa
      </button>
      <ConfirmDialog
        open={open}
        title={`Xóa ${label}?`}
        description="Không hoàn tác được."
        confirmLabel="Xóa"
        cancelLabel="Hủy"
        variant="danger"
        busy={busy}
        busyLabel="Đang xóa…"
        onCancel={() => setOpen(false)}
        onConfirm={async () => {
          const ok = await run(onDelete, `Đã xóa ${label}`);
          setOpen(false);
          if (ok !== null && afterHref) router.push(afterHref);
        }}
      />
    </>
  );
}

function invoiceColumns(withContract: boolean): OsColumn<InvoiceRow>[] {
  return [
    { key: "code", header: "Mã", mobile: "title", cell: (r) => <Link href={`/finance/invoices/${r.id}`} className="font-semibold text-[#1E3A2B] hover:underline">{r.code}</Link> },
    ...(withContract ? [{ key: "con", header: "CON", cell: (r: InvoiceRow) => r.contractCode }] : []),
    { key: "no", header: "Số HĐ", cell: (r) => r.invoiceNo ?? "—" },
    { key: "issue", header: "Ngày", cell: (r) => formatYmd(r.issueDate) },
    { key: "due", header: "Hạn", cell: (r) => formatYmd(r.dueDate) },
    { key: "gross", header: "Gồm VAT", className: "text-right tabular-nums", cell: (r) => formatVnd(r.gross) },
    { key: "received", header: "Đã về OGS", className: "text-right tabular-nums", cell: (r) => formatVnd(r.received) },
    { key: "outstanding", header: "Outstanding", className: "text-right tabular-nums", cell: (r) => formatVnd(r.outstanding) },
    { key: "pay", header: "Payment Status", mobile: "status", cell: (r) => <PaymentChip status={r.paymentStatus} /> },
  ];
}

// ---------- Hợp đồng ----------

export function ContractDetailView({
  contract: c,
  annexes,
  invoices,
  expenses,
  viewer,
  options,
}: {
  contract: ContractRow;
  annexes: ContractRow[];
  invoices: InvoiceRow[];
  expenses: ExpenseRow[];
  viewer: FinanceViewer;
  options: FinanceOptions | null;
}) {
  const [editing, setEditing] = useState(false);
  const [addingInvoice, setAddingInvoice] = useState(false);
  const canManage = viewer.canManage && !!options;
  const annexColumns: OsColumn<ContractRow>[] = [
    { key: "code", header: "Mã", mobile: "title", cell: (r) => <Link href={`/finance/contracts/${r.id}`} className="font-semibold text-[#1E3A2B] hover:underline">{r.code}</Link> },
    { key: "title", header: "Tên", cell: (r) => r.title },
    { key: "status", header: "Status", cell: (r) => <StatusChip label={r.status} tone="blue" /> },
    { key: "gross", header: "Giá trị gồm VAT", className: "text-right tabular-nums", cell: (r) => formatVnd(r.gross) },
    { key: "outstanding", header: "Outstanding", className: "text-right tabular-nums", cell: (r) => formatVnd(r.outstanding) },
    { key: "pay", header: "Payment Status", mobile: "status", cell: (r) => <PaymentChip status={r.paymentStatus} /> },
  ];
  const expenseColumns: OsColumn<ExpenseRow>[] = [
    { key: "code", header: "Mã", mobile: "title", cell: (r) => <span className="font-semibold">{r.code}</span> },
    { key: "date", header: "Ngày", cell: (r) => formatYmd(r.date) },
    { key: "vendor", header: "Nhà cung cấp", cell: (r) => r.vendorName ?? "—" },
    { key: "desc", header: "Nội dung", cell: (r) => r.description || "—" },
    { key: "ex", header: "Trước VAT", className: "text-right tabular-nums", cell: (r) => formatVnd(r.amountExVat) },
    { key: "cc", header: "Cost Center", mobile: "status", cell: (r) => <CostCenterChip code={r.costCenterCode} /> },
  ];
  return (
    <div className="min-w-0">
      <BackLink href="/finance?tab=contracts" label="Danh sách hợp đồng" />
      <SectionCard
        num={c.kind === "ANNEX" ? `Phụ lục của ${c.parentCode ?? "—"}` : CONTRACT_KIND_LABEL[c.kind as ContractKind]}
        title={`${c.code} · ${c.title}`}
        subtitle={c.project ? `Dự án ${c.project.code ?? ""} ${c.project.name}`.trim() : "Chưa gắn dự án"}
        action={
          canManage ? (
            <>
              <button type="button" onClick={() => setEditing(true)} className={BTN_GHOST}>
                Sửa
              </button>
              <DeleteButton label={c.code} onDelete={() => deleteFinContract(c.id)} afterHref="/finance?tab=contracts" />
            </>
          ) : undefined
        }
      >
        <InfoGrid
          items={[
            { label: "Contract Status", value: <StatusChip label={c.status} tone="blue" /> },
            { label: "Billing Frequency", value: c.billingFrequency },
            { label: "Revenue Recognition", value: c.revenueRecognition ?? "—" },
            { label: "Ngày ký", value: formatYmd(c.signedDate) },
            { label: "Bắt đầu – Kết thúc", value: `${formatYmd(c.startDate)} – ${formatYmd(c.endDate)}` },
            { label: "Giá trị trước VAT", value: money(c.valueExVat) },
            { label: "VAT%", value: `${c.vatRate}%` },
            { label: "Cost Center", value: c.costCenterCode },
            { label: "Đường thu", value: `${COLLECTION_ROUTE_LABEL[c.collectionRoute as CollectionRoute] ?? c.collectionRoute}${c.partnerVendorName ? ` · ${c.partnerVendorName}` : ""}` },
            { label: "Người phụ trách", value: c.ownerName ?? "—" },
            { label: "Chứng từ", value: <DocLink url={c.docUrl} /> },
            { label: "Ghi chú", value: c.note ?? "—" },
          ]}
        />
      </SectionCard>

      <SectionCard title="Số tự tính" subtitle="Chỉ đọc — tính từ hóa đơn (gồm hóa đơn của phụ lục), chặng thu và khoản chi.">
        <FormGrid>
          <ReadonlyField label="Số tháng" value={c.months ?? "—"} />
          <ReadonlyField label="Giá trị gồm VAT" value={money(c.gross)} />
          <ReadonlyField label="COGS" value={money(c.cogs)} />
          <ReadonlyField label="OGS Profit" value={money(c.profit)} />
          <ReadonlyField label="% COGS" value={formatPercent(c.cogsRatio)} />
          <ReadonlyField label="Outstanding" value={money(c.outstanding)} />
          <ReadonlyField label="Days Overdue" value={c.daysOverdue} />
          <ReadonlyField label="Payment Status" value={<PaymentChip status={c.paymentStatus} />} />
        </FormGrid>
      </SectionCard>

      {c.kind === "CONTRACT" && (
        <SectionCard title="Phụ lục" subtitle={`${annexes.length} phụ lục`}>
          <OsTable columns={annexColumns} rows={annexes} rowKey={(r) => r.id} empty={<p className="py-4 text-center text-[12px] text-slate-500">Chưa có phụ lục</p>} />
        </SectionCard>
      )}

      <SectionCard
        title="Hóa đơn"
        subtitle={`${invoices.length} hóa đơn${annexes.length ? " (gồm hóa đơn của phụ lục)" : ""}`}
        action={
          canManage ? (
            <button type="button" onClick={() => setAddingInvoice(true)} className={OS_ACTION_CLASS}>
              <Plus size={12} aria-hidden /> Thêm hóa đơn
            </button>
          ) : undefined
        }
      >
        <OsTable columns={invoiceColumns(annexes.length > 0)} rows={invoices} rowKey={(r) => r.id} empty={<p className="py-4 text-center text-[12px] text-slate-500">Chưa có hóa đơn</p>} />
      </SectionCard>

      <SectionCard title="Khoản chi (COGS)" subtitle={`${expenses.length} khoản chi gắn hợp đồng này`}>
        <OsTable columns={expenseColumns} rows={expenses} rowKey={(r) => r.id} empty={<p className="py-4 text-center text-[12px] text-slate-500">Chưa có khoản chi</p>} />
      </SectionCard>

      {editing && options && <ContractFormDialog open initial={c} options={options} onClose={() => setEditing(false)} />}
      {addingInvoice && options && <InvoiceFormDialog open initial={null} contractId={c.id} options={options} onClose={() => setAddingInvoice(false)} />}
    </div>
  );
}

// ---------- Hóa đơn ----------

export function InvoiceDetailView({ invoice: inv, legs, viewer, options }: { invoice: InvoiceRow; legs: LegRow[]; viewer: FinanceViewer; options: FinanceOptions | null }) {
  const [editing, setEditing] = useState(false);
  const [leg, setLeg] = useState<{ row: LegRow | null } | null>(null);
  const canManage = viewer.canManage && !!options;
  const legColumns: OsColumn<LegRow>[] = [
    { key: "route", header: "Chặng", mobile: "title", cell: (r) => LEG_ROUTE_LABEL[r.route as LegRoute] ?? r.route },
    { key: "date", header: "Ngày", cell: (r) => formatYmd(r.date) },
    { key: "amount", header: "Số tiền", className: "text-right tabular-nums", cell: (r) => formatVnd(r.amount) },
    { key: "bnk", header: "Giao dịch NH", cell: (r) => r.bankCode ?? "—" },
    {
      key: "state",
      header: "Tính vào Đã về OGS",
      mobile: "status",
      cell: (r) => (
        <span className="flex flex-wrap gap-1">
          <StatusChip label={r.counted ? "Có" : "Không"} tone={r.counted ? "green" : "gray"} />
          {r.unverified && <UnverifiedChip />}
        </span>
      ),
    },
    { key: "doc", header: "Chứng từ", cell: (r) => <DocLink url={r.docUrl} /> },
    { key: "note", header: "Ghi chú", cell: (r) => r.note ?? "—" },
    ...(canManage
      ? [
          {
            key: "act",
            header: "Thao tác",
            mobile: "meta" as const,
            cell: (r: LegRow) => (
              <div className="flex justify-end gap-1">
                <button type="button" onClick={() => setLeg({ row: r })} className={BTN_GHOST}>
                  Sửa
                </button>
                <DeleteButton label="chặng thu" onDelete={() => deleteFinInvoiceLeg(r.id)} />
              </div>
            ),
          },
        ]
      : []),
  ];
  return (
    <div className="min-w-0">
      <BackLink href="/finance?tab=invoices" label="Danh sách hóa đơn" />
      <SectionCard
        num={`Hợp đồng ${inv.contractCode}`}
        title={`${inv.code}${inv.invoiceNo ? ` · Số ${inv.invoiceNo}` : ""}`}
        subtitle={
          <Link href={`/finance/contracts/${inv.contractId}`} className="hover:underline">
            {inv.contractCode} · {inv.contractTitle}
          </Link>
        }
        action={
          canManage ? (
            <>
              <button type="button" onClick={() => setEditing(true)} className={BTN_GHOST}>
                Sửa
              </button>
              <DeleteButton label={inv.code} onDelete={() => deleteFinInvoice(inv.id)} afterHref="/finance?tab=invoices" />
            </>
          ) : undefined
        }
      >
        <InfoGrid
          items={[
            { label: "Ngày xuất", value: formatYmd(inv.issueDate) },
            { label: "Hạn thanh toán", value: formatYmd(inv.dueDate) },
            { label: "Tiền trước VAT", value: money(inv.amountExVat) },
            { label: "VAT%", value: `${inv.vatRate}%` },
            { label: "Chứng từ", value: <DocLink url={inv.docUrl} /> },
            { label: "Ghi chú", value: inv.note ?? "—" },
          ]}
        />
        <div className="mt-4">
          <FormGrid className="lg:grid-cols-5">
            <ReadonlyField label="Gồm VAT" value={money(inv.gross)} />
            <ReadonlyField label="Đã về OGS" value={money(inv.received)} />
            <ReadonlyField label="Outstanding" value={money(inv.outstanding)} />
            <ReadonlyField label="Days Overdue" value={inv.daysOverdue} />
            <ReadonlyField label="Payment Status" value={<PaymentChip status={inv.paymentStatus} />} />
          </FormGrid>
        </div>
        {inv.overReceived && (
          <p role="status" className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            Tổng các chặng về OGS đang vượt số tiền gồm VAT — Outstanding âm. Kiểm lại chặng thu.
          </p>
        )}
      </SectionCard>

      <SectionCard
        title="Chặng thu"
        subtitle="Chỉ chặng có đích OGS và đã nối giao dịch NH chiều Vào mới tính vào Đã về OGS."
        action={
          canManage ? (
            <button type="button" onClick={() => setLeg({ row: null })} className={OS_ACTION_CLASS}>
              <Plus size={12} aria-hidden /> Thêm chặng
            </button>
          ) : undefined
        }
      >
        <OsTable columns={legColumns} rows={legs} rowKey={(r) => r.id} empty={<p className="py-4 text-center text-[12px] text-slate-500">Chưa có chặng thu</p>} />
      </SectionCard>

      {editing && options && <InvoiceFormDialog open initial={inv} options={options} onClose={() => setEditing(false)} />}
      {leg && options && <LegFormDialog open initial={leg.row} invoiceId={inv.id} options={options} onClose={() => setLeg(null)} />}
    </div>
  );
}
