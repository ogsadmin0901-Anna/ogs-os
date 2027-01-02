"use client";

import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { FormField, FormGrid } from "@/components/os/os-ui";
import { createFinVendor, updateFinVendor } from "@/actions/finance-vendors";
import { createFinContract, updateFinContract } from "@/actions/finance-contracts";
import { createFinInvoice, createFinInvoiceLeg, updateFinInvoice, updateFinInvoiceLeg } from "@/actions/finance-invoices";
import { createFinExpense, createFinExpenseSubCategory, updateFinExpense } from "@/actions/finance-expenses";
import { createFinBankTransaction, updateFinBankTransaction } from "@/actions/finance-bank";
import {
  BILLING_FREQUENCIES,
  COLLECTION_ROUTES,
  CONTRACT_KINDS,
  DEFAULT_BILLING_FREQUENCY,
  DEFAULT_CONTRACT_STATUS,
  DEFAULT_VAT_RATE,
  LEG_ROUTES,
  DEFAULT_REVENUE_TYPE,
  PAYMENT_METHODS,
  PIT_RATES,
  REVENUE_RECOGNITIONS,
  REVENUE_TYPES,
  contractStatusChoices,
  legReachesOgs,
  pitAmountOf,
  type RevenueType,
} from "@/lib/finance/finance-catalog";
import { exVatFromGross, withVat } from "@/lib/finance/finance-formulas";
import type { BankRow, ContractRow, ExpenseRow, FinanceOptions, InvoiceRow, LegRow, SubCategoryOption, VendorRow } from "@/lib/finance/finance-model";
import { newRequestId } from "@/lib/finance/request-id";
import { isPrepaidAccount, isPrepaidPlan, prepaidMonthlyAmount, prepaidRangeText } from "@/lib/finance/prepaid-model";
import { BANK_FORM_LABEL } from "@/lib/finance/bank-sheet05-model";
import {
  FinModal,
  ModalFooter,
  MoneyField,
  PercentField,
  ReadonlyField,
  SelectField,
  SignedMoneyField,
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
        <SelectField label={t("contractStatus")} value={f.status} onChange={(v) => set("status", v)} options={contractStatusChoices(initial?.status).map((v) => ({ value: v, label: vl.contractStatus(v) }))} />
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

// ---------- Hóa đơn (Nhập Thu — OGS-203) ----------

/**
 * Chống bấm Lưu 2 lần (OGS-203 AC2): 1 mã gửi lại / lần mở form (máy chủ trả bản ghi đã tạo nếu mã đã dùng) + chặn bấm lại khi đang gửi
 * (nút Lưu khoá theo `busy`, ref chặn cú bấm thứ 2 trước khi giao diện kịp khoá). Lỗi → form giữ nguyên dữ liệu, hiện thông báo.
 */
function useSaveOnce() {
  const [requestId] = useState(newRequestId);
  const sending = useRef(false);
  async function once(fn: () => Promise<void>) {
    if (sending.current) return;
    sending.current = true;
    try {
      await fn();
    } finally {
      sending.current = false;
    }
  }
  return { requestId, once };
}

export function InvoiceFormDialog({ open, onClose, initial, options, contractId }: DialogProps<InvoiceRow> & { options: FinanceOptions; contractId?: string }) {
  const t = useTranslations("components.finance.financeForms");
  const fmt = useFinFmt();
  const vl = useFinValueLabels();
  const { run, busy } = useFinanceAction();
  const { requestId, once } = useSaveOnce();
  const startContract = initial ? (initial.contractId ?? "") : (contractId ?? "");
  const startContractOpt = options.contracts.find((c) => c.value === startContract);
  const [f, setF] = useState({
    customerId: initial?.customerId ?? "",
    projectId: initial ? (initial.projectId ?? "") : (startContractOpt?.projectId ?? ""),
    contractId: startContract,
    installment: initial?.installment ?? "",
    invoiceNo: initial?.invoiceNo ?? "",
    docUrl: initial?.docUrl ?? "",
    issueDate: initial?.issueDate ?? "",
    servicePeriod: initial?.servicePeriod ?? "",
    // Invoice Total (gồm VAT) — máy chủ tính lại tiền trước VAT.
    amountGross: initial?.gross ?? (null as number | null),
    // Thêm mới: VAT% theo hợp đồng đã chọn, không gắn hợp đồng → mặc định.
    vatRate: vatText(initial ? initial.vatRate : (startContractOpt?.vatRate ?? DEFAULT_VAT_RATE)),
    dueDate: initial?.dueDate ?? "",
    // Mặc định Dịch vụ; chỉ Dịch vụ cộng vào Doanh thu ghi nhận / KPI.
    revenueType: (initial?.revenueType ?? DEFAULT_REVENUE_TYPE) as RevenueType,
    paymentMethod: initial?.paymentMethod ?? "",
    note: initial?.note ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  function pickContract(id: string) {
    const c = options.contracts.find((x) => x.value === id);
    setF((p) => ({
      ...p,
      contractId: id,
      // Hợp đồng có dự án → dự án theo hợp đồng.
      projectId: c?.projectId ?? p.projectId,
      vatRate: initial ? p.vatRate : vatText(c?.vatRate ?? DEFAULT_VAT_RATE),
    }));
  }
  const vat = parsePercent(f.vatRate);
  const exVat = exVatFromGross(f.amountGross ?? 0, vat ?? 0);
  const none = { value: "", label: t("khongGan") };
  async function save() {
    await once(async () => {
      const input = { ...f, amountGross: f.amountGross ?? 0, vatRate: vat, paymentMethod: f.paymentMethod || null };
      const ok = initial
        ? await run(() => updateFinInvoice(initial.id, input), t("daLuuHoaDon"))
        : await run(() => createFinInvoice({ ...input, clientRequestId: requestId }), (r) => t("daTao", { code: r.code }));
      if (ok !== null) onClose();
    });
  }
  return (
    <FinModal open={open} title={initial ? t("sua", { code: initial.code }) : t("nhapThu")} onClose={onClose} busy={busy} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <FormGrid>
        <SelectField label={t("khachHang")} value={f.customerId} onChange={(v) => set("customerId", v)} options={options.customers} className="sm:col-span-2" />
        <SelectField label={t("duAnPRJThu")} value={f.projectId} onChange={(v) => set("projectId", v)} options={[none, ...options.projects]} className="sm:col-span-2" />
        <SelectField label={t("hopDongThu")} value={f.contractId} onChange={pickContract} options={[none, ...options.contracts]} className="sm:col-span-2" />
        <TextField label={t("dot")} value={f.installment} onChange={(v) => set("installment", v)} placeholder={t("dotGoiY")} />
        <TextField label={t("soHoaDon")} value={f.invoiceNo} onChange={(v) => set("invoiceNo", v)} />
        <TextField label={t("linkChungTuHoaDon")} type="url" value={f.docUrl} onChange={(v) => set("docUrl", v)} placeholder={t("https")} className="sm:col-span-2" />
        <TextField label={t("ngayHoaDon")} type="date" value={f.issueDate} onChange={(v) => set("issueDate", v)} />
        <TextField label={t("kyDichVu")} value={f.servicePeriod} onChange={(v) => set("servicePeriod", v)} placeholder={t("kyDichVuGoiY")} />
        <MoneyField label={t("tongTienGomVAT")} value={f.amountGross} onChange={(v) => set("amountGross", v)} />
        <PercentField label="VAT%" value={f.vatRate} onChange={(v) => set("vatRate", v)} />
        <ReadonlyField label={t("truocVATTuTinh")} value={t("tienD", { value: fmt.vnd(exVat) })} />
        <TextField label={t("hanThanhToan")} type="date" value={f.dueDate} onChange={(v) => set("dueDate", v)} />
        <div className="min-w-0 sm:col-span-2">
          <SelectField
            label={t("loaiDoanhThu")}
            value={f.revenueType}
            onChange={(v) => set("revenueType", v as RevenueType)}
            options={REVENUE_TYPES.map((v) => ({ value: v, label: vl.revenueType(v) }))}
          />
          <p className="mt-1 text-[11px] text-slate-500">{t("loaiDoanhThuHint")}</p>
        </div>
        <SelectField
          label={t("hinhThucThu")}
          value={f.paymentMethod}
          onChange={(v) => set("paymentMethod", v)}
          options={PAYMENT_METHODS.map((v) => ({ value: v, label: vl.paymentMethod(v) }))}
          className="sm:col-span-2"
        />
        <TextAreaField label={t("ghiChu")} value={f.note} onChange={(v) => set("note", v)} className="sm:col-span-2 lg:col-span-4" />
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

// ---------- Khoản chi (Nhập Chi — OGS-203) ----------

export function ExpenseFormDialog({ open, onClose, initial, options }: DialogProps<ExpenseRow> & { options: FinanceOptions }) {
  const t = useTranslations("components.finance.financeForms");
  const fmt = useFinFmt();
  const { run, busy } = useFinanceAction();
  const { requestId, once } = useSaveOnce();
  const [f, setF] = useState({
    date: initial?.date ?? "",
    vendorId: initial?.vendorId ?? "",
    // Sửa khoản chi thiếu CC (OGS-85): để trống, người sửa phải tự chọn mới lưu được (server cũng bắt buộc).
    costCenterId: initial ? (initial.costCenterId ?? "") : (options.defaultCostCenterId ?? ""),
    contractId: initial?.contractId ?? "",
    categoryId: initial?.categoryId ?? "",
    subCategoryId: initial?.subCategoryId ?? "",
    description: initial?.description ?? "",
    amountExVat: initial?.amountExVat ?? (null as number | null),
    vatRate: vatText(initial ? initial.vatRate : DEFAULT_VAT_RATE),
    pitRate: initial?.pitRate ?? 0,
    docUrl: initial?.docUrl ?? "",
    // OGS-202: Hạn thanh toán (Payment Due Date) — không bắt buộc; trống = xếp "Chưa đến hạn" ở AR & AP Tracker.
    dueDate: initial?.dueDate ?? "",
    // OGS-448: phân bổ chi phí trả trước — trống = không phân bổ; tháng bắt đầu trống = tháng của Ngày chi (máy chủ tự điền).
    prepaidMonths: initial?.prepaidMonths ? String(initial.prepaidMonths) : "",
    prepaidStartMonth: initial?.prepaidStartMonth ?? "",
  });
  // Sub-category vừa thêm bằng "+ Thêm mới" (chưa có trong options tới khi trang làm mới).
  const [added, setAdded] = useState<SubCategoryOption[]>([]);
  const [adding, setAdding] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  const vat = parsePercent(f.vatRate);
  const allSubs = [...options.subCategories, ...added.filter((a) => !options.subCategories.some((o) => o.value === a.value))];
  // Lọc theo Category; dòng ngừng dùng chỉ hiện khi đang là lựa chọn của khoản chi.
  const subs = allSubs
    .filter((x) => x.categoryId === f.categoryId && (x.active || x.value === f.subCategoryId))
    .map((x) => ({ value: x.value, label: x.inPnl ? x.label : t("khongGhiPnl", { label: x.label }) }));
  const categoryName = options.categories.find((c) => c.value === f.categoryId)?.label ?? "";
  // OGS-448: xem trước phần phân bổ mỗi tháng (số P&L = trước VAT; phí ngoại tệ nếu có máy chủ cộng thêm).
  const prepaidMonthsNum = f.prepaidMonths.trim() === "" ? null : Number(f.prepaidMonths);
  const prepaidStart = f.prepaidStartMonth || f.date.slice(0, 7);
  const prepaidOk = prepaidMonthsNum !== null && isPrepaidPlan({ months: prepaidMonthsNum, startMonth: prepaidStart });
  const subAccount = allSubs.find((x) => x.value === f.subCategoryId)?.accountCode ?? null;
  const prepaidMissing = !prepaidOk && isPrepaidAccount(initial?.accountOverride ?? null, subAccount);
  async function save() {
    await once(async () => {
      const input = {
        ...f,
        amountExVat: f.amountExVat ?? 0,
        vatRate: vat ?? DEFAULT_VAT_RATE,
        prepaidMonths: prepaidMonthsNum,
        prepaidStartMonth: f.prepaidStartMonth.trim() || null,
      };
      const ok = initial
        ? await run(() => updateFinExpense(initial.id, input), t("daLuuKhoanChi"))
        : await run(() => createFinExpense({ ...input, clientRequestId: requestId }), (r) => t("daTao", { code: r.code }));
      if (ok !== null) onClose();
    });
  }
  return (
    <FinModal
      open={open}
      title={initial ? t("sua", { code: initial.code }) : t("nhapChi")}
      onClose={onClose}
      // Popup Thêm Sub-category đang mở → Esc / bấm nền chỉ đóng popup, không đóng form (giữ dữ liệu đã nhập).
      busy={busy || adding}
      footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}
    >
      <FormGrid>
        <TextField label={t("ngayChi")} type="date" value={f.date} onChange={(v) => set("date", v)} />
        <SelectField label={t("nhaCungCap")} value={f.vendorId} onChange={(v) => set("vendorId", v)} options={options.vendors} allowEmpty />
        <SelectField label={t("costCenter")} value={f.costCenterId} onChange={(v) => set("costCenterId", v)} options={options.costCenters} />
        <SelectField label={t("hopDongTinhCOGS")} value={f.contractId} onChange={(v) => set("contractId", v)} options={options.contracts} allowEmpty />
        <SelectField
          label={t("category")}
          value={f.categoryId}
          onChange={(v) => setF((p) => ({ ...p, categoryId: v, subCategoryId: v === p.categoryId ? p.subCategoryId : "" }))}
          options={options.categories}
        />
        <div className="min-w-0 sm:col-span-2">
          <SelectField
            label={t("subCategory")}
            value={f.subCategoryId}
            onChange={(v) => set("subCategoryId", v)}
            options={subs}
            placeholder={f.categoryId ? undefined : t("chonCategoryTruoc")}
          />
          <button
            type="button"
            onClick={() => setAdding(true)}
            disabled={!f.categoryId || busy}
            className="mt-1 text-[11px] font-semibold text-os-accent hover:underline disabled:cursor-not-allowed disabled:text-slate-400 disabled:no-underline"
          >
            {t("themMoiSubCategory")}
          </button>
        </div>
        <div />
        <TextField label={t("noiDung")} value={f.description} onChange={(v) => set("description", v)} className="sm:col-span-2 lg:col-span-4" />
        <MoneyField label={t("tienTruocVAT")} value={f.amountExVat} onChange={(v) => set("amountExVat", v)} />
        <PercentField label="VAT%" value={f.vatRate} onChange={(v) => set("vatRate", v)} />
        <ReadonlyField label={t("gomVATTuTinh")} value={t("tienD", { value: fmt.vnd(withVat(f.amountExVat ?? 0, vat ?? 0)) })} />
        <TextField label={t("hanThanhToan")} type="date" value={f.dueDate} onChange={(v) => set("dueDate", v)} />
        <SelectField
          label={t("pitPhanTram")}
          value={String(f.pitRate)}
          onChange={(v) => set("pitRate", Number(v))}
          options={PIT_RATES.map((r) => ({ value: String(r), label: `${r}%` }))}
        />
        <ReadonlyField label={t("tienPitTuTinh")} value={t("tienD", { value: fmt.vnd(pitAmountOf(f.amountExVat ?? 0, f.pitRate)) })} />
        <p className="self-end text-[11px] text-slate-500 sm:col-span-2">{t("pitGoiY")}</p>
        <TextField label={t("linkChungTu")} type="url" value={f.docUrl} onChange={(v) => set("docUrl", v)} placeholder={t("https")} className="sm:col-span-2" />
        {/* OGS-448: phân bổ chi phí trả trước (TK 242) — chia đều vào Chi phí G&A từng tháng. */}
        <TextField label={t("soThangPhanBo")} type="number" value={f.prepaidMonths} onChange={(v) => set("prepaidMonths", v)} />
        <TextField label={t("phanBoTuThang")} type="month" value={f.prepaidStartMonth} onChange={(v) => set("prepaidStartMonth", v)} placeholder="YYYY-MM" />
        <ReadonlyField
          label={t("phanBoMoiThang")}
          value={
            prepaidOk
              ? t("phanBoMoiThangGiaTri", {
                  value: fmt.vnd(Math.round(prepaidMonthlyAmount(f.amountExVat ?? 0, prepaidMonthsNum!))),
                  ...prepaidRangeText({ months: prepaidMonthsNum!, startMonth: prepaidStart }),
                })
              : "—"
          }
          className="sm:col-span-2"
        />
        <p className={`text-[11px] sm:col-span-2 lg:col-span-4 ${prepaidMissing ? "font-semibold text-amber-700" : "text-slate-500"}`}>
          {prepaidMissing ? t("phanBoThieu242") : t("phanBoGoiY")}
        </p>
      </FormGrid>
      {/* OGS-403: thanh toán ghi bằng đợt chi trong drawer (không còn ô Giao dịch NH ở form); khoản mới / sửa tiền → chờ CEO duyệt. */}
      <p className="mt-3 rounded-lg border border-sky-100 bg-sky-50 px-3 py-2 text-[12px] leading-relaxed text-slate-700">
        {initial ? t("expenseEditApprovalHint") : t("expenseNewApprovalHint")}
      </p>
      {adding && (
        <SubCategoryDialog
          categoryId={f.categoryId}
          categoryName={categoryName}
          onClose={() => setAdding(false)}
          onCreated={(row) => {
            setAdded((p) => [...p, row]);
            setF((p) => ({ ...p, subCategoryId: row.value }));
            setAdding(false);
          }}
        />
      )}
    </FinModal>
  );
}

/** Popup "+ Thêm mới" Sub-category (OGS-203): Tên, Account_Code, Ghi P&L (mặc định Có). Lưu xong form Nhập Chi tự chọn dòng mới. */
function SubCategoryDialog({
  categoryId,
  categoryName,
  onClose,
  onCreated,
}: {
  categoryId: string;
  categoryName: string;
  onClose: () => void;
  onCreated: (row: SubCategoryOption) => void;
}) {
  const t = useTranslations("components.finance.financeForms");
  const { run, busy } = useFinanceAction();
  const { once } = useSaveOnce();
  const checkId = useId();
  const [f, setF] = useState({ name: "", accountCode: "", inPnl: true });
  async function save() {
    await once(async () => {
      const row = await run(() => createFinExpenseSubCategory({ categoryId, ...f }), (r) => t("daThemSubCategory", { name: r.name }));
      if (row) {
        onCreated({ value: row.id, label: `${row.name} (${row.accountCode})`, categoryId: row.categoryId, accountCode: row.accountCode, inPnl: row.inPnl, active: true });
      }
    });
  }
  return (
    <FinModal open title={t("themSubCategory")} onClose={onClose} busy={busy} width={520} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <FormGrid className="lg:grid-cols-2">
        <ReadonlyField label={t("category")} value={categoryName} className="sm:col-span-2" />
        <TextField label={t("tenSubCategory")} value={f.name} onChange={(v) => setF((p) => ({ ...p, name: v }))} className="sm:col-span-2" />
        <TextField label={t("accountCode")} value={f.accountCode} onChange={(v) => setF((p) => ({ ...p, accountCode: v }))} />
        <FormField label={t("ghiPnl")}>
          <label className="flex h-8 items-center gap-2 text-[12px] text-slate-700">
            <input id={checkId} type="checkbox" checked={f.inPnl} onChange={(e) => setF((p) => ({ ...p, inPnl: e.target.checked }))} className={CHECKBOX_CLASS} />
            {f.inPnl ? t("co") : t("khong")}
          </label>
        </FormField>
        <p className="text-[11px] text-slate-500 sm:col-span-2">{t("ghiPnlGoiY")}</p>
      </FormGrid>
    </FinModal>
  );
}

const CHECKBOX_CLASS = "size-4 rounded border-os-line accent-[var(--os-accent)]";

// ---------- Giao dịch NH ----------

/**
 * OGS-250: form Thêm / Sửa giao dịch NH = các cột nhập của sheet 05 (A, C–N, Phân loại dòng tiền, Review flag, Ghi chú), nhãn = tên cột
 * sheet. Money In / Money Out: 1 giao dịch chỉ có 1 trong 2 (máy chủ kiểm lại). Bank_Txn_ID trống khi thêm → tự cấp mã.
 */
export function BankFormDialog({ open, onClose, initial }: DialogProps<BankRow>) {
  const t = useTranslations("components.finance.financeForms");
  const L = BANK_FORM_LABEL;
  const { run, busy } = useFinanceAction();
  const [f, setF] = useState({
    code: initial?.code ?? "",
    date: initial?.date ?? "",
    txnTime: initial?.txnTime ?? "",
    reference: initial?.reference ?? "",
    counterBank: initial?.counterBank ?? "",
    counterAccount: initial?.counterAccount ?? "",
    counterparty: initial?.counterparty ?? "",
    content: initial?.content ?? "",
    moneyIn: initial ? (initial.direction === "IN" ? initial.amount : 0) : (null as number | null),
    moneyOut: initial ? (initial.direction === "IN" ? 0 : initial.amount) : (null as number | null),
    fee: initial?.fee ?? (null as number | null),
    feeVat: initial?.feeVat ?? (null as number | null),
    statementBalance: initial?.statementBalance ?? (null as number | null),
    cashflowCategory: initial?.cashflowCategory ?? "",
    reviewFlag: initial?.reviewFlag ?? "",
    note: initial?.note ?? "",
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  async function save() {
    const input = { ...f, moneyIn: f.moneyIn ?? 0, moneyOut: f.moneyOut ?? 0 };
    const ok = initial
      ? await run(() => updateFinBankTransaction(initial.id, input), t("daLuuGiaoDich"))
      : await run(() => createFinBankTransaction(input), (r) => t("daTao", { code: r.code }));
    if (ok !== null) onClose();
  }
  return (
    <FinModal
      open={open}
      title={initial ? t("sua", { code: initial.code }) : t("themGiaoDichNganHang")}
      onClose={onClose}
      busy={busy}
      width={860}
      footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}
    >
      <FormGrid>
        <TextField label={L.code} value={f.code} onChange={(v) => set("code", v)} placeholder={initial ? undefined : t("maTuCap")} />
        <TextField label={L.date} type="date" value={f.date} onChange={(v) => set("date", v)} />
        <TextField label={L.txnTime} value={f.txnTime} onChange={(v) => set("txnTime", v)} placeholder={t("gioVd")} />
        <TextField label={L.reference} value={f.reference} onChange={(v) => set("reference", v)} />
        <TextField label={L.counterBank} value={f.counterBank} onChange={(v) => set("counterBank", v)} />
        <TextField label={L.counterAccount} value={f.counterAccount} onChange={(v) => set("counterAccount", v)} />
        <TextField label={L.counterparty} value={f.counterparty} onChange={(v) => set("counterparty", v)} className="sm:col-span-2" />
        <TextAreaField label={L.content} value={f.content} onChange={(v) => set("content", v)} className="sm:col-span-2 lg:col-span-4" />
        <MoneyField label={L.moneyIn} value={f.moneyIn} onChange={(v) => set("moneyIn", v)} />
        <MoneyField label={L.moneyOut} value={f.moneyOut} onChange={(v) => set("moneyOut", v)} />
        <MoneyField label={L.fee} value={f.fee} onChange={(v) => set("fee", v)} />
        <MoneyField label={L.feeVat} value={f.feeVat} onChange={(v) => set("feeVat", v)} />
        <SignedMoneyField label={L.statementBalance} value={f.statementBalance} onChange={(v) => set("statementBalance", v)} />
        <TextField label={L.cashflowCategory} value={f.cashflowCategory} onChange={(v) => set("cashflowCategory", v)} />
        <TextField label={L.reviewFlag} value={f.reviewFlag} onChange={(v) => set("reviewFlag", v)} className="sm:col-span-2" />
        <TextAreaField label={L.note} value={f.note} onChange={(v) => set("note", v)} className="sm:col-span-2 lg:col-span-4" />
      </FormGrid>
      <p className="mt-2 text-[11px] text-slate-500">{t("motChieuGoiY")}</p>
    </FinModal>
  );
}
