"use client";

import { useState } from "react";
import { toast } from "sonner";
import { FormGrid } from "@/components/os/os-ui";
import { createFinVendor, updateFinVendor } from "@/actions/finance-vendors";
import { createFinContract, updateFinContract } from "@/actions/finance-contracts";
import { createFinInvoice, createFinInvoiceLeg, updateFinInvoice, updateFinInvoiceLeg } from "@/actions/finance-invoices";
import { createFinExpense, updateFinExpense } from "@/actions/finance-expenses";
import { createFinBankTransaction, updateFinBankTransaction } from "@/actions/finance-bank";
import {
  BANK_DIRECTION_LABEL,
  BANK_DIRECTIONS,
  BILLING_FREQUENCIES,
  COLLECTION_ROUTE_LABEL,
  COLLECTION_ROUTES,
  CONTRACT_KIND_LABEL,
  CONTRACT_KINDS,
  CONTRACT_STATUSES,
  DEFAULT_BILLING_FREQUENCY,
  DEFAULT_CONTRACT_STATUS,
  DEFAULT_VAT_RATE,
  LEG_ROUTE_LABEL,
  LEG_ROUTES,
  REVENUE_RECOGNITIONS,
  legReachesOgs,
} from "@/lib/finance/finance-catalog";
import { withVat } from "@/lib/finance/finance-formulas";
import type { BankRow, ContractRow, ExpenseRow, FinanceOptions, InvoiceRow, LegRow, VendorRow } from "@/lib/finance/finance-model";
import {
  FinModal,
  ModalFooter,
  MoneyField,
  PercentField,
  ReadonlyField,
  SelectField,
  TextAreaField,
  TextField,
  formatVnd,
  parsePercent,
  useFinanceAction,
} from "@/components/finance/finance-ui";

// Form thêm / sửa bản ghi Finance (OGS-69) — hộp thoại FormGrid. Server kiểm lại mọi thứ (quyền, danh mục, khóa kỳ, BNK…).

const list = (values: readonly string[]) => values.map((v) => ({ value: v, label: v }));
const labelled = <T extends string>(values: readonly T[], labels: Record<T, string>) => values.map((v) => ({ value: v, label: labels[v] }));
const vatText = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

interface DialogProps<T> {
  open: boolean;
  onClose: () => void;
  /** null = thêm mới. */
  initial: T | null;
}

// ---------- Nhà cung cấp ----------

export function VendorFormDialog({ open, onClose, initial }: DialogProps<VendorRow>) {
  const { run, busy } = useFinanceAction();
  const [f, setF] = useState({
    name: initial?.name ?? "",
    taxCode: initial?.taxCode ?? "",
    contactName: initial?.contactName ?? "",
    phone: initial?.phone ?? "",
    email: initial?.email ?? "",
    note: initial?.note ?? "",
    active: initial?.active ?? true,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  async function save() {
    const ok = initial
      ? await run(() => updateFinVendor(initial.id, f), "Đã lưu nhà cung cấp")
      : await run(() => createFinVendor(f), (r) => `Đã thêm ${r.code}`);
    if (ok !== null) onClose();
  }
  return (
    <FinModal open={open} title={initial ? `Sửa ${initial.code}` : "Thêm nhà cung cấp"} onClose={onClose} busy={busy} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <FormGrid>
        <TextField label="Tên nhà cung cấp *" value={f.name} onChange={(v) => set("name", v)} className="sm:col-span-2" />
        <TextField label="Mã số thuế" value={f.taxCode} onChange={(v) => set("taxCode", v)} />
        <TextField label="Người liên hệ" value={f.contactName} onChange={(v) => set("contactName", v)} />
        <TextField label="Điện thoại" type="tel" value={f.phone} onChange={(v) => set("phone", v)} />
        <TextField label="Email" type="email" value={f.email} onChange={(v) => set("email", v)} />
        <SelectField
          label="Trạng thái"
          value={f.active ? "1" : "0"}
          onChange={(v) => set("active", v === "1")}
          options={[
            { value: "1", label: "Đang dùng" },
            { value: "0", label: "Ngừng dùng" },
          ]}
        />
        <TextAreaField label="Ghi chú" value={f.note} onChange={(v) => set("note", v)} className="sm:col-span-2 lg:col-span-4" />
      </FormGrid>
    </FinModal>
  );
}

// ---------- Hợp đồng / Phụ lục ----------

export function ContractFormDialog({ open, onClose, initial, options }: DialogProps<ContractRow> & { options: FinanceOptions }) {
  const { run, busy } = useFinanceAction();
  const [f, setF] = useState({
    kind: initial?.kind ?? "CONTRACT",
    parentContractId: initial?.parentId ?? "",
    projectId: initial?.project?.id ?? "",
    title: initial?.title ?? "",
    status: initial?.status ?? DEFAULT_CONTRACT_STATUS,
    billingFrequency: initial?.billingFrequency ?? DEFAULT_BILLING_FREQUENCY,
    revenueRecognition: initial?.revenueRecognition ?? "",
    signedDate: initial?.signedDate ?? "",
    startDate: initial?.startDate ?? "",
    endDate: initial?.endDate ?? "",
    valueExVat: initial?.valueExVat ?? (null as number | null),
    vatRate: vatText(initial ? initial.vatRate : DEFAULT_VAT_RATE),
    costCenterId: initial?.costCenterId ?? options.defaultCostCenterId ?? "",
    collectionRoute: initial?.collectionRoute ?? "DIRECT",
    partnerVendorId: initial?.partnerVendorId ?? "",
    ownerId: initial?.ownerId ?? "",
    docUrl: initial?.docUrl ?? "",
    note: initial?.note ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  // Hợp đồng gốc của phụ lục: chỉ Hợp đồng (không phụ lục), không phải chính nó.
  const parents = options.contracts.filter((c) => c.kind === "CONTRACT" && c.value !== initial?.id);
  function pickParent(id: string) {
    const parent = options.contracts.find((c) => c.value === id);
    setF((p) => ({ ...p, parentContractId: id, projectId: parent?.projectId ?? p.projectId }));
  }
  const vat = parsePercent(f.vatRate);
  async function save() {
    const input = { ...f, vatRate: vat ?? DEFAULT_VAT_RATE, valueExVat: f.valueExVat ?? 0 };
    const ok = initial
      ? await run(() => updateFinContract(initial.id, input), "Đã lưu hợp đồng")
      : await run(() => createFinContract(input), (r) => `Đã tạo ${r.code}`);
    if (ok !== null) onClose();
  }
  return (
    <FinModal
      open={open}
      title={initial ? `Sửa ${initial.code}` : "Thêm hợp đồng / phụ lục"}
      onClose={onClose}
      busy={busy}
      footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}
    >
      <FormGrid>
        <SelectField label="Loại HĐ *" value={f.kind} onChange={(v) => set("kind", v)} options={labelled(CONTRACT_KINDS, CONTRACT_KIND_LABEL)} />
        {f.kind === "ANNEX" && (
          <SelectField label="Hợp đồng gốc *" value={f.parentContractId} onChange={pickParent} options={parents} className="sm:col-span-1 lg:col-span-3" />
        )}
        <SelectField label="Dự án (PRJ) *" value={f.projectId} onChange={(v) => set("projectId", v)} options={options.projects} className="sm:col-span-2" />
        <TextField label="Tên hợp đồng *" value={f.title} onChange={(v) => set("title", v)} className="sm:col-span-2" />
        <SelectField label="Contract Status *" value={f.status} onChange={(v) => set("status", v)} options={list(CONTRACT_STATUSES)} />
        <SelectField label="Billing Frequency *" value={f.billingFrequency} onChange={(v) => set("billingFrequency", v)} options={list(BILLING_FREQUENCIES)} />
        <SelectField label="Revenue Recognition" value={f.revenueRecognition} onChange={(v) => set("revenueRecognition", v)} options={list(REVENUE_RECOGNITIONS)} allowEmpty />
        <SelectField label="Người phụ trách" value={f.ownerId} onChange={(v) => set("ownerId", v)} options={options.users} allowEmpty />
        <TextField label="Ngày ký" type="date" value={f.signedDate} onChange={(v) => set("signedDate", v)} />
        <TextField label="Ngày bắt đầu" type="date" value={f.startDate} onChange={(v) => set("startDate", v)} />
        <TextField label="Ngày kết thúc" type="date" value={f.endDate} onChange={(v) => set("endDate", v)} />
        <SelectField label="Cost Center *" value={f.costCenterId} onChange={(v) => set("costCenterId", v)} options={options.costCenters} />
        <MoneyField label="Giá trị trước VAT" value={f.valueExVat} onChange={(v) => set("valueExVat", v)} />
        <PercentField label="VAT%" value={f.vatRate} onChange={(v) => set("vatRate", v)} />
        <ReadonlyField label="Giá trị gồm VAT (tự tính)" value={`${formatVnd(withVat(f.valueExVat ?? 0, vat ?? 0))} đ`} />
        <SelectField label="Đường thu *" value={f.collectionRoute} onChange={(v) => set("collectionRoute", v)} options={labelled(COLLECTION_ROUTES, COLLECTION_ROUTE_LABEL)} />
        {f.collectionRoute === "PARTNER" && (
          <SelectField label="Đối tác (nhà cung cấp) *" value={f.partnerVendorId} onChange={(v) => set("partnerVendorId", v)} options={options.vendors} className="sm:col-span-2" />
        )}
        <TextField label="Link chứng từ (hợp đồng scan)" type="url" value={f.docUrl} onChange={(v) => set("docUrl", v)} placeholder="https://…" className="sm:col-span-2" />
        <TextAreaField label="Ghi chú" value={f.note} onChange={(v) => set("note", v)} className="sm:col-span-2 lg:col-span-4" />
      </FormGrid>
    </FinModal>
  );
}

// ---------- Hóa đơn ----------

export function InvoiceFormDialog({ open, onClose, initial, options, contractId }: DialogProps<InvoiceRow> & { options: FinanceOptions; contractId?: string }) {
  const { run, busy } = useFinanceAction();
  const startContract = initial?.contractId ?? contractId ?? "";
  const [f, setF] = useState({
    contractId: startContract,
    invoiceNo: initial?.invoiceNo ?? "",
    issueDate: initial?.issueDate ?? "",
    dueDate: initial?.dueDate ?? "",
    amountExVat: initial?.amountExVat ?? (null as number | null),
    // Thêm mới: VAT% lấy theo hợp đồng đã chọn.
    vatRate: vatText(initial ? initial.vatRate : options.contracts.find((c) => c.value === startContract)?.vatRate),
    docUrl: initial?.docUrl ?? "",
    note: initial?.note ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  function pickContract(id: string) {
    const c = options.contracts.find((x) => x.value === id);
    setF((p) => ({ ...p, contractId: id, vatRate: initial ? p.vatRate : vatText(c?.vatRate) }));
  }
  const vat = parsePercent(f.vatRate);
  async function save() {
    const input = { ...f, amountExVat: f.amountExVat ?? 0, vatRate: vat };
    const ok = initial
      ? await run(() => updateFinInvoice(initial.id, input), "Đã lưu hóa đơn")
      : await run(() => createFinInvoice(input), (r) => `Đã tạo ${r.code}`);
    if (ok !== null) onClose();
  }
  return (
    <FinModal open={open} title={initial ? `Sửa ${initial.code}` : "Thêm hóa đơn"} onClose={onClose} busy={busy} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <FormGrid>
        <SelectField label="Hợp đồng (CON) *" value={f.contractId} onChange={pickContract} options={options.contracts} className="sm:col-span-2" />
        <TextField label="Số hóa đơn" value={f.invoiceNo} onChange={(v) => set("invoiceNo", v)} />
        <TextField label="Ngày xuất" type="date" value={f.issueDate} onChange={(v) => set("issueDate", v)} />
        <TextField label="Hạn thanh toán" type="date" value={f.dueDate} onChange={(v) => set("dueDate", v)} />
        <MoneyField label="Tiền trước VAT" value={f.amountExVat} onChange={(v) => set("amountExVat", v)} />
        <PercentField label="VAT%" value={f.vatRate} onChange={(v) => set("vatRate", v)} placeholder="Theo hợp đồng" />
        <ReadonlyField label="Gồm VAT (tự tính)" value={`${formatVnd(withVat(f.amountExVat ?? 0, vat ?? 0))} đ`} />
        <TextField label="Link chứng từ (hóa đơn)" type="url" value={f.docUrl} onChange={(v) => set("docUrl", v)} placeholder="https://…" className="sm:col-span-2" />
        <TextAreaField label="Ghi chú" value={f.note} onChange={(v) => set("note", v)} className="sm:col-span-2" />
      </FormGrid>
    </FinModal>
  );
}

// ---------- Chặng thu ----------

export function LegFormDialog({ open, onClose, initial, options, invoiceId }: DialogProps<LegRow> & { options: FinanceOptions; invoiceId: string }) {
  const { run, busy } = useFinanceAction();
  const [f, setF] = useState({
    route: initial?.route ?? "CLIENT_OGS",
    amount: initial?.amount ?? (null as number | null),
    date: initial?.date ?? "",
    bankTransactionId: initial?.bankTransactionId ?? "",
    docUrl: initial?.docUrl ?? "",
    note: initial?.note ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const canLinkBank = legReachesOgs(f.route);
  // BNK chiều Vào, kèm số còn nối được (tiền BNK − các chặng khác đã nối).
  const banks = options.banks
    .filter((b) => b.direction === "IN")
    .map((b) => {
      const own = initial && initial.bankTransactionId === b.value ? initial.amount : 0;
      return { value: b.value, label: `${b.label} · còn ${formatVnd(b.amount - b.legAmount + own)} đ` };
    });
  async function save() {
    const input = { ...f, amount: f.amount ?? 0, bankTransactionId: canLinkBank ? f.bankTransactionId : "" };
    const res = initial ? await run(() => updateFinInvoiceLeg(initial.id, input)) : await run(() => createFinInvoiceLeg(invoiceId, input));
    if (res === null) return;
    if (res.warning) toast.warning(res.warning);
    else toast.success("Đã lưu chặng thu");
    onClose();
  }
  return (
    <FinModal open={open} title={initial ? "Sửa chặng thu" : "Thêm chặng thu"} onClose={onClose} busy={busy} width={720} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <FormGrid>
        <SelectField label="Chặng *" value={f.route} onChange={(v) => set("route", v)} options={labelled(LEG_ROUTES, LEG_ROUTE_LABEL)} />
        <MoneyField label="Số tiền *" value={f.amount} onChange={(v) => set("amount", v)} />
        <TextField label="Ngày *" type="date" value={f.date} onChange={(v) => set("date", v)} />
        <div />
        {canLinkBank ? (
          <SelectField label="Giao dịch NH (chiều Vào)" value={f.bankTransactionId} onChange={(v) => set("bankTransactionId", v)} options={banks} allowEmpty className="sm:col-span-2 lg:col-span-4" />
        ) : (
          <p className="text-[11px] text-slate-500 sm:col-span-2 lg:col-span-4">Chặng Client → Đối tác chưa về OGS — không nối giao dịch ngân hàng.</p>
        )}
        <TextField label="Link chứng từ" type="url" value={f.docUrl} onChange={(v) => set("docUrl", v)} placeholder="https://…" className="sm:col-span-2" />
        <TextAreaField label="Ghi chú" value={f.note} onChange={(v) => set("note", v)} className="sm:col-span-2" />
      </FormGrid>
    </FinModal>
  );
}

// ---------- Khoản chi ----------

export function ExpenseFormDialog({ open, onClose, initial, options }: DialogProps<ExpenseRow> & { options: FinanceOptions }) {
  const { run, busy } = useFinanceAction();
  const [f, setF] = useState({
    date: initial?.date ?? "",
    vendorId: initial?.vendorId ?? "",
    // Sửa khoản chi thiếu CC (OGS-85): để trống, người sửa phải tự chọn mới lưu được (server cũng bắt buộc).
    costCenterId: initial ? (initial.costCenterId ?? "") : (options.defaultCostCenterId ?? ""),
    contractId: initial?.contractId ?? "",
    description: initial?.description ?? "",
    amountExVat: initial?.amountExVat ?? (null as number | null),
    vatRate: vatText(initial ? initial.vatRate : DEFAULT_VAT_RATE),
    bankTransactionId: initial?.bankTransactionId ?? "",
    docUrl: initial?.docUrl ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const vat = parsePercent(f.vatRate);
  const banks = options.banks.filter((b) => b.direction === "OUT").map((b) => ({ value: b.value, label: b.label }));
  async function save() {
    const input = { ...f, amountExVat: f.amountExVat ?? 0, vatRate: vat ?? DEFAULT_VAT_RATE };
    const ok = initial
      ? await run(() => updateFinExpense(initial.id, input), "Đã lưu khoản chi")
      : await run(() => createFinExpense(input), (r) => `Đã tạo ${r.code}`);
    if (ok !== null) onClose();
  }
  return (
    <FinModal open={open} title={initial ? `Sửa ${initial.code}` : "Thêm khoản chi"} onClose={onClose} busy={busy} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <FormGrid>
        <TextField label="Ngày chi *" type="date" value={f.date} onChange={(v) => set("date", v)} />
        <SelectField label="Nhà cung cấp" value={f.vendorId} onChange={(v) => set("vendorId", v)} options={options.vendors} allowEmpty />
        <SelectField label="Cost Center *" value={f.costCenterId} onChange={(v) => set("costCenterId", v)} options={options.costCenters} />
        <SelectField label="Hợp đồng (tính COGS)" value={f.contractId} onChange={(v) => set("contractId", v)} options={options.contracts} allowEmpty />
        <TextField label="Nội dung" value={f.description} onChange={(v) => set("description", v)} className="sm:col-span-2 lg:col-span-4" />
        <MoneyField label="Tiền trước VAT" value={f.amountExVat} onChange={(v) => set("amountExVat", v)} />
        <PercentField label="VAT%" value={f.vatRate} onChange={(v) => set("vatRate", v)} />
        <ReadonlyField label="Gồm VAT (tự tính)" value={`${formatVnd(withVat(f.amountExVat ?? 0, vat ?? 0))} đ`} />
        <div />
        <SelectField label="Giao dịch NH (chiều Ra)" value={f.bankTransactionId} onChange={(v) => set("bankTransactionId", v)} options={banks} allowEmpty className="sm:col-span-2" />
        <TextField label="Link chứng từ" type="url" value={f.docUrl} onChange={(v) => set("docUrl", v)} placeholder="https://…" className="sm:col-span-2" />
      </FormGrid>
    </FinModal>
  );
}

// ---------- Giao dịch NH ----------

export function BankFormDialog({ open, onClose, initial }: DialogProps<BankRow>) {
  const { run, busy } = useFinanceAction();
  const [f, setF] = useState({
    date: initial?.date ?? "",
    direction: initial?.direction ?? "IN",
    amount: initial?.amount ?? (null as number | null),
    account: initial?.account ?? "",
    counterparty: initial?.counterparty ?? "",
    content: initial?.content ?? "",
    reference: initial?.reference ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  async function save() {
    const input = { ...f, amount: f.amount ?? 0 };
    const ok = initial
      ? await run(() => updateFinBankTransaction(initial.id, input), "Đã lưu giao dịch")
      : await run(() => createFinBankTransaction(input), (r) => `Đã tạo ${r.code}`);
    if (ok !== null) onClose();
  }
  return (
    <FinModal open={open} title={initial ? `Sửa ${initial.code}` : "Thêm giao dịch ngân hàng"} onClose={onClose} busy={busy} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <FormGrid>
        <TextField label="Ngày *" type="date" value={f.date} onChange={(v) => set("date", v)} />
        <SelectField label="Chiều *" value={f.direction} onChange={(v) => set("direction", v)} options={labelled(BANK_DIRECTIONS, BANK_DIRECTION_LABEL)} />
        <MoneyField label="Số tiền *" value={f.amount} onChange={(v) => set("amount", v)} />
        <TextField label="Tài khoản" value={f.account} onChange={(v) => set("account", v)} />
        <TextField label="Đối tác giao dịch" value={f.counterparty} onChange={(v) => set("counterparty", v)} className="sm:col-span-2" />
        <TextField label="Mã tham chiếu" value={f.reference} onChange={(v) => set("reference", v)} />
        <div />
        <TextAreaField label="Nội dung" value={f.content} onChange={(v) => set("content", v)} className="sm:col-span-2 lg:col-span-4" />
      </FormGrid>
    </FinModal>
  );
}
