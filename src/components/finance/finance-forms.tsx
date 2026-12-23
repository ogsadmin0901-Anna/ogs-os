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
  BANK_DIRECTIONS,
  BILLING_FREQUENCIES,
  COLLECTION_ROUTES,
  CONTRACT_KINDS,
  CONTRACT_STATUSES,
  DEFAULT_BILLING_FREQUENCY,
  DEFAULT_CONTRACT_STATUS,
  DEFAULT_VAT_RATE,
  LEG_ROUTES,
  DEFAULT_REVENUE_TYPE,
  REVENUE_RECOGNITIONS,
  REVENUE_TYPES,
  legReachesOgs,
  type RevenueType,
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
  useFinFmt,
  useFinValueLabels,
  parsePercent,
  useFinanceAction,
} from "@/components/finance/finance-ui";
import { useTranslations } from "next-intl";

// Form thêm / sửa bản ghi Finance (OGS-69) — hộp thoại FormGrid. Server kiểm lại mọi thứ (quyền, danh mục, khóa kỳ, BNK…).

const labelled = <T extends string>(values: readonly T[], labelOf: (v: T) => string) => values.map((v) => ({ value: v, label: labelOf(v) }));
const vatText = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

interface DialogProps<T> {
  open: boolean;
  onClose: () => void;
  /** null = thêm mới. */
  initial: T | null;
}

// ---------- Nhà cung cấp ----------

export function VendorFormDialog({ open, onClose, initial }: DialogProps<VendorRow>) {
  const t = useTranslations("components.finance.financeForms");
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
      ? await run(() => updateFinVendor(initial.id, f), t("daLuuNhaCungCap"))
      : await run(() => createFinVendor(f), (r) => t("daThem", { code: r.code }));
    if (ok !== null) onClose();
  }
  return (
    <FinModal open={open} title={initial ? t("sua", { code: initial.code }) : t("themNhaCungCap")} onClose={onClose} busy={busy} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <FormGrid>
        <TextField label={t("tenNhaCungCap")} value={f.name} onChange={(v) => set("name", v)} className="sm:col-span-2" />
        <TextField label={t("maSoThue")} value={f.taxCode} onChange={(v) => set("taxCode", v)} />
        <TextField label={t("nguoiLienHe")} value={f.contactName} onChange={(v) => set("contactName", v)} />
        <TextField label={t("dienThoai")} type="tel" value={f.phone} onChange={(v) => set("phone", v)} />
        <TextField label={t("email")} type="email" value={f.email} onChange={(v) => set("email", v)} />
        <SelectField
          label={t("trangThai")}
          value={f.active ? "1" : "0"}
          onChange={(v) => set("active", v === "1")}
          options={[
            { value: "1", label: t("dangDung") },
            { value: "0", label: t("ngungDung") },
          ]}
        />
        <TextAreaField label={t("ghiChu")} value={f.note} onChange={(v) => set("note", v)} className="sm:col-span-2 lg:col-span-4" />
      </FormGrid>
    </FinModal>
  );
}

// ---------- Hợp đồng / Phụ lục ----------

export function ContractFormDialog({ open, onClose, initial, options }: DialogProps<ContractRow> & { options: FinanceOptions }) {
  const t = useTranslations("components.finance.financeForms");
  const fmt = useFinFmt();
  const tlContractKind = useTranslations("common.contractKind");
  const tlCollectionRoute = useTranslations("common.collectionRoute");
  const vl = useFinValueLabels();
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
      ? await run(() => updateFinContract(initial.id, input), t("daLuuHopDong"))
      : await run(() => createFinContract(input), (r) => t("daTao", { code: r.code }));
    if (ok !== null) onClose();
  }
  return (
    <FinModal
      open={open}
      title={initial ? t("sua", { code: initial.code }) : t("themHopDongPhuLuc")}
      onClose={onClose}
      busy={busy}
      footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}
    >
      <FormGrid>
        <SelectField label={t("loaiHD")} value={f.kind} onChange={(v) => set("kind", v)} options={labelled(CONTRACT_KINDS, (v) => tlContractKind(v))} />
        {f.kind === "ANNEX" && (
          <SelectField label={t("hopDongGoc")} value={f.parentContractId} onChange={pickParent} options={parents} className="sm:col-span-1 lg:col-span-3" />
        )}
        {/* OGS-177: Hợp đồng để trống dự án được — ký xong bấm Cấp PRJ ở chi tiết hợp đồng. Phụ lục cũ vẫn bắt buộc. */}
        <SelectField label={t("duAnPRJ")} value={f.projectId} onChange={(v) => set("projectId", v)} options={options.projects} className="sm:col-span-2" allowEmpty={f.kind === "CONTRACT"} />
        <TextField label={t("tenHopDong")} value={f.title} onChange={(v) => set("title", v)} className="sm:col-span-2" />
        <SelectField label={t("contractStatus")} value={f.status} onChange={(v) => set("status", v)} options={CONTRACT_STATUSES.map((v) => ({ value: v, label: vl.contractStatus(v) }))} />
        <SelectField label={t("billingFrequency")} value={f.billingFrequency} onChange={(v) => set("billingFrequency", v)} options={BILLING_FREQUENCIES.map((v) => ({ value: v, label: vl.billingFrequency(v) }))} />
        <SelectField label={t("revenueRecognition")} value={f.revenueRecognition} onChange={(v) => set("revenueRecognition", v)} options={REVENUE_RECOGNITIONS.map((v) => ({ value: v, label: vl.revenueRecognition(v) }))} allowEmpty />
        <SelectField label={t("nguoiPhuTrach")} value={f.ownerId} onChange={(v) => set("ownerId", v)} options={options.users} allowEmpty />
        <TextField label={t("ngayKy")} type="date" value={f.signedDate} onChange={(v) => set("signedDate", v)} />
        <TextField label={t("ngayBatDau")} type="date" value={f.startDate} onChange={(v) => set("startDate", v)} />
        <TextField label={t("ngayKetThuc")} type="date" value={f.endDate} onChange={(v) => set("endDate", v)} />
        <SelectField label={t("costCenter")} value={f.costCenterId} onChange={(v) => set("costCenterId", v)} options={options.costCenters} />
        <MoneyField label={t("giaTriTruocVAT")} value={f.valueExVat} onChange={(v) => set("valueExVat", v)} />
        <PercentField label="VAT%" value={f.vatRate} onChange={(v) => set("vatRate", v)} />
        <ReadonlyField label={t("giaTriGomVATTu")} value={t("tienD", { value: fmt.vnd(withVat(f.valueExVat ?? 0, vat ?? 0)) })} />
        <SelectField label={t("duongThu")} value={f.collectionRoute} onChange={(v) => set("collectionRoute", v)} options={labelled(COLLECTION_ROUTES, (v) => tlCollectionRoute(v))} />
        {f.collectionRoute === "PARTNER" && (
          <SelectField label={t("doiTacNhaCungCap")} value={f.partnerVendorId} onChange={(v) => set("partnerVendorId", v)} options={options.vendors} className="sm:col-span-2" />
        )}
        <TextField label={t("linkChungTuHopDong")} type="url" value={f.docUrl} onChange={(v) => set("docUrl", v)} placeholder={t("https")} className="sm:col-span-2" />
        <TextAreaField label={t("ghiChu")} value={f.note} onChange={(v) => set("note", v)} className="sm:col-span-2 lg:col-span-4" />
      </FormGrid>
    </FinModal>
  );
}

// ---------- Hóa đơn ----------

export function InvoiceFormDialog({ open, onClose, initial, options, contractId }: DialogProps<InvoiceRow> & { options: FinanceOptions; contractId?: string }) {
  const t = useTranslations("components.finance.financeForms");
  const fmt = useFinFmt();
  const vl = useFinValueLabels();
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
    // OGS-182: mặc định Doanh thu; Đặt cọc / Thu hộ (TK 3388) không cộng vào Doanh thu ghi nhận / KPI.
    revenueType: (initial?.revenueType ?? DEFAULT_REVENUE_TYPE) as RevenueType,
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
      ? await run(() => updateFinInvoice(initial.id, input), t("daLuuHoaDon"))
      : await run(() => createFinInvoice(input), (r) => t("daTao", { code: r.code }));
    if (ok !== null) onClose();
  }
  return (
    <FinModal open={open} title={initial ? t("sua", { code: initial.code }) : t("themHoaDon")} onClose={onClose} busy={busy} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <FormGrid>
        <SelectField label={t("hopDongCON")} value={f.contractId} onChange={pickContract} options={options.contracts} className="sm:col-span-2" />
        <TextField label={t("soHoaDon")} value={f.invoiceNo} onChange={(v) => set("invoiceNo", v)} />
        <TextField label={t("ngayXuat")} type="date" value={f.issueDate} onChange={(v) => set("issueDate", v)} />
        <TextField label={t("hanThanhToan")} type="date" value={f.dueDate} onChange={(v) => set("dueDate", v)} />
        <MoneyField label={t("tienTruocVAT")} value={f.amountExVat} onChange={(v) => set("amountExVat", v)} />
        <PercentField label="VAT%" value={f.vatRate} onChange={(v) => set("vatRate", v)} placeholder={t("theoHopDong")} />
        <ReadonlyField label={t("gomVATTuTinh")} value={t("tienD", { value: fmt.vnd(withVat(f.amountExVat ?? 0, vat ?? 0)) })} />
        <div className="min-w-0 sm:col-span-2">
          <SelectField
            label={t("loaiDoanhThu")}
            value={f.revenueType}
            onChange={(v) => set("revenueType", v as RevenueType)}
            options={REVENUE_TYPES.map((v) => ({ value: v, label: vl.revenueType(v) }))}
          />
          <p className="mt-1 text-[11px] text-slate-500">{t("loaiDoanhThuHint")}</p>
        </div>
        <TextField label={t("linkChungTuHoaDon")} type="url" value={f.docUrl} onChange={(v) => set("docUrl", v)} placeholder={t("https")} className="sm:col-span-2" />
        <TextAreaField label={t("ghiChu")} value={f.note} onChange={(v) => set("note", v)} className="sm:col-span-2" />
      </FormGrid>
    </FinModal>
  );
}

// ---------- Chặng thu ----------

export function LegFormDialog({ open, onClose, initial, options, invoiceId }: DialogProps<LegRow> & { options: FinanceOptions; invoiceId: string }) {
  const t = useTranslations("components.finance.financeForms");
  const fmt = useFinFmt();
  const tlLegRoute = useTranslations("common.legRoute");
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
      return { value: b.value, label: t("conD", { label: b.label, value: fmt.vnd(b.amount - b.legAmount + own) }) };
    });
  async function save() {
    const input = { ...f, amount: f.amount ?? 0, bankTransactionId: canLinkBank ? f.bankTransactionId : "" };
    const res = initial ? await run(() => updateFinInvoiceLeg(initial.id, input)) : await run(() => createFinInvoiceLeg(invoiceId, input));
    if (res === null) return;
    if (res.warning) toast.warning(res.warning);
    else toast.success(t("daLuuChangThu"));
    onClose();
  }
  return (
    <FinModal open={open} title={initial ? t("suaChangThu") : t("themChangThu")} onClose={onClose} busy={busy} width={720} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <FormGrid>
        <SelectField label={t("chang")} value={f.route} onChange={(v) => set("route", v)} options={labelled(LEG_ROUTES, (v) => tlLegRoute(v))} />
        <MoneyField label={t("soTien")} value={f.amount} onChange={(v) => set("amount", v)} />
        <TextField label={t("ngay")} type="date" value={f.date} onChange={(v) => set("date", v)} />
        <div />
        {canLinkBank ? (
          <SelectField label={t("giaoDichNHChieuVao")} value={f.bankTransactionId} onChange={(v) => set("bankTransactionId", v)} options={banks} allowEmpty className="sm:col-span-2 lg:col-span-4" />
        ) : (
          <p className="text-[11px] text-slate-500 sm:col-span-2 lg:col-span-4">{t("changClientDoiTacChua")}</p>
        )}
        <TextField label={t("linkChungTu")} type="url" value={f.docUrl} onChange={(v) => set("docUrl", v)} placeholder={t("https")} className="sm:col-span-2" />
        <TextAreaField label={t("ghiChu")} value={f.note} onChange={(v) => set("note", v)} className="sm:col-span-2" />
      </FormGrid>
    </FinModal>
  );
}

// ---------- Khoản chi ----------

export function ExpenseFormDialog({ open, onClose, initial, options }: DialogProps<ExpenseRow> & { options: FinanceOptions }) {
  const t = useTranslations("components.finance.financeForms");
  const fmt = useFinFmt();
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
    // OGS-202: Hạn thanh toán (Payment Due Date) — không bắt buộc; trống = xếp "Chưa đến hạn" ở AR & AP Tracker.
    dueDate: initial?.dueDate ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const vat = parsePercent(f.vatRate);
  const banks = options.banks.filter((b) => b.direction === "OUT").map((b) => ({ value: b.value, label: b.label }));
  async function save() {
    const input = { ...f, amountExVat: f.amountExVat ?? 0, vatRate: vat ?? DEFAULT_VAT_RATE };
    const ok = initial
      ? await run(() => updateFinExpense(initial.id, input), t("daLuuKhoanChi"))
      : await run(() => createFinExpense(input), (r) => t("daTao", { code: r.code }));
    if (ok !== null) onClose();
  }
  return (
    <FinModal open={open} title={initial ? t("sua", { code: initial.code }) : t("themKhoanChi")} onClose={onClose} busy={busy} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <FormGrid>
        <TextField label={t("ngayChi")} type="date" value={f.date} onChange={(v) => set("date", v)} />
        <SelectField label={t("nhaCungCap")} value={f.vendorId} onChange={(v) => set("vendorId", v)} options={options.vendors} allowEmpty />
        <SelectField label={t("costCenter")} value={f.costCenterId} onChange={(v) => set("costCenterId", v)} options={options.costCenters} />
        <SelectField label={t("hopDongTinhCOGS")} value={f.contractId} onChange={(v) => set("contractId", v)} options={options.contracts} allowEmpty />
        <TextField label={t("noiDung")} value={f.description} onChange={(v) => set("description", v)} className="sm:col-span-2 lg:col-span-4" />
        <MoneyField label={t("tienTruocVAT")} value={f.amountExVat} onChange={(v) => set("amountExVat", v)} />
        <PercentField label="VAT%" value={f.vatRate} onChange={(v) => set("vatRate", v)} />
        <ReadonlyField label={t("gomVATTuTinh")} value={t("tienD", { value: fmt.vnd(withVat(f.amountExVat ?? 0, vat ?? 0)) })} />
        <TextField label={t("hanThanhToan")} type="date" value={f.dueDate} onChange={(v) => set("dueDate", v)} />
        <SelectField label={t("giaoDichNHChieuRa")} value={f.bankTransactionId} onChange={(v) => set("bankTransactionId", v)} options={banks} allowEmpty className="sm:col-span-2" />
        <TextField label={t("linkChungTu")} type="url" value={f.docUrl} onChange={(v) => set("docUrl", v)} placeholder={t("https")} className="sm:col-span-2" />
      </FormGrid>
    </FinModal>
  );
}

// ---------- Giao dịch NH ----------

export function BankFormDialog({ open, onClose, initial }: DialogProps<BankRow>) {
  const t = useTranslations("components.finance.financeForms");
  const tlBankDirection = useTranslations("common.bankDirection");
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
      ? await run(() => updateFinBankTransaction(initial.id, input), t("daLuuGiaoDich"))
      : await run(() => createFinBankTransaction(input), (r) => t("daTao", { code: r.code }));
    if (ok !== null) onClose();
  }
  return (
    <FinModal open={open} title={initial ? t("sua", { code: initial.code }) : t("themGiaoDichNganHang")} onClose={onClose} busy={busy} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <FormGrid>
        <TextField label={t("ngay")} type="date" value={f.date} onChange={(v) => set("date", v)} />
        <SelectField label={t("chieu")} value={f.direction} onChange={(v) => set("direction", v)} options={labelled(BANK_DIRECTIONS, (v) => tlBankDirection(v))} />
        <MoneyField label={t("soTien")} value={f.amount} onChange={(v) => set("amount", v)} />
        <TextField label={t("taiKhoan")} value={f.account} onChange={(v) => set("account", v)} />
        <TextField label={t("doiTacGiaoDich")} value={f.counterparty} onChange={(v) => set("counterparty", v)} className="sm:col-span-2" />
        <TextField label={t("maThamChieu")} value={f.reference} onChange={(v) => set("reference", v)} />
        <div />
        <TextAreaField label={t("noiDung")} value={f.content} onChange={(v) => set("content", v)} className="sm:col-span-2 lg:col-span-4" />
      </FormGrid>
    </FinModal>
  );
}
