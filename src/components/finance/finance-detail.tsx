"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FormGrid, OS_ACTION_CLASS, OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { deleteFinContract } from "@/actions/finance-contracts";
import { deleteFinInvoice, deleteFinInvoiceLeg } from "@/actions/finance-invoices";
import { countsAsRevenue, type CollectionRoute, type ContractKind, type LegRoute } from "@/lib/finance/finance-catalog";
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
  useFinanceAction,
  useFinFmt,
  useFinValueLabels,
  type FinFmt,
} from "@/components/finance/finance-ui";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Chi tiết hợp đồng (/finance/contracts/[id]) và hóa đơn (/finance/invoices/[id]) — OGS-69. Ô tự tính chỉ đọc (máy chủ tính sẵn).
// Nút sửa / xóa / thêm chỉ khi finance.manage (action kiểm lại).

const money = (t: Translate, f: FinFmt, n: number) => t("d", { value: f.vnd(n) });

function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="mb-3 inline-flex items-center gap-1 text-[12px] font-medium text-slate-600 hover:text-slate-900">
      <ArrowLeft size={14} aria-hidden /> {label}
    </Link>
  );
}

/** Nút Xóa có hộp xác nhận; xóa xong về `afterHref`. */
function DeleteButton({ label, onDelete, afterHref }: { label: string; onDelete: () => Promise<unknown>; afterHref?: string }) {
  const t = useTranslations("components.finance.financeDetail");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { run, busy } = useFinanceAction();
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={BTN_DANGER}>
        {t("xoa")}
      </button>
      <ConfirmDialog
        open={open}
        title={t("xoa2", { label })}
        description={t("khongHoanTacDuoc")}
        confirmLabel={t("xoa")}
        cancelLabel={t("huy")}
        variant="danger"
        busy={busy}
        busyLabel={t("dangXoa")}
        onCancel={() => setOpen(false)}
        onConfirm={async () => {
          const ok = await run(onDelete, t("daXoa", { label }));
          setOpen(false);
          if (ok !== null && afterHref) router.push(afterHref);
        }}
      />
    </>
  );
}

function invoiceColumns(t: Translate, f: FinFmt, withContract: boolean): OsColumn<InvoiceRow>[] {
  return [
    { key: "code", header: t("ma"), mobile: "title", cell: (r) => <Link href={`/finance/invoices/${r.id}`} className="font-semibold text-os-ink hover:underline">{r.code}</Link> },
    ...(withContract ? [{ key: "con", header: "CON", cell: (r: InvoiceRow) => r.contractCode ?? "—" }] : []),
    { key: "no", header: t("soHD"), cell: (r) => r.invoiceNo ?? "—" },
    { key: "issue", header: t("ngay"), cell: (r) => f.ymd(r.issueDate) },
    { key: "due", header: t("han"), cell: (r) => f.ymd(r.dueDate) },
    { key: "gross", header: t("gomVAT"), className: "text-right tabular-nums", cell: (r) => f.vnd(r.gross) },
    { key: "received", header: t("daVeOGS"), className: "text-right tabular-nums", cell: (r) => f.vnd(r.received) },
    { key: "outstanding", header: t("outstanding"), className: "text-right tabular-nums", cell: (r) => f.vnd(r.outstanding) },
    { key: "pay", header: t("paymentStatus"), mobile: "status", cell: (r) => <PaymentChip status={r.paymentStatus} /> },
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
  const t = useTranslations("components.finance.financeDetail");
  const f = useFinFmt();
  const tlContractKind = useTranslations("common.contractKind");
  const tlCollectionRoute = useTranslations("common.collectionRoute");
  const vl = useFinValueLabels();
  const [editing, setEditing] = useState(false);
  const [addingInvoice, setAddingInvoice] = useState(false);
  const canManage = viewer.canManage && !!options;
  const annexColumns: OsColumn<ContractRow>[] = [
    { key: "code", header: t("ma"), mobile: "title", cell: (r) => <Link href={`/finance/contracts/${r.id}`} className="font-semibold text-os-ink hover:underline">{r.code}</Link> },
    { key: "title", header: t("ten"), cell: (r) => r.title },
    { key: "status", header: t("contractStatus"), cell: (r) => <StatusChip label={vl.contractStatus(r.status)} tone="blue" /> },
    { key: "gross", header: t("giaTriGomVAT"), className: "text-right tabular-nums", cell: (r) => f.vnd(r.gross) },
    { key: "outstanding", header: t("outstanding"), className: "text-right tabular-nums", cell: (r) => f.vnd(r.outstanding) },
    { key: "pay", header: t("paymentStatus"), mobile: "status", cell: (r) => <PaymentChip status={r.paymentStatus} /> },
  ];
  const expenseColumns: OsColumn<ExpenseRow>[] = [
    { key: "code", header: t("ma"), mobile: "title", cell: (r) => <span className="font-semibold">{r.code}</span> },
    { key: "date", header: t("ngay"), cell: (r) => f.ymd(r.date) },
    { key: "vendor", header: t("nhaCungCap"), cell: (r) => r.vendorName ?? "—" },
    { key: "desc", header: t("noiDung"), cell: (r) => r.description || "—" },
    { key: "ex", header: t("truocVAT"), className: "text-right tabular-nums", cell: (r) => f.vnd(r.amountExVat) },
    { key: "cc", header: t("costCenter"), mobile: "status", cell: (r) => <CostCenterChip code={r.costCenterCode} /> },
  ];
  return (
    <div className="min-w-0">
      <BackLink href="/finance?tab=revenue&sub=contracts" label={t("danhSachHopDong")} />
      <SectionCard
        num={c.kind === "ANNEX" ? t("phuLucCua", { value: c.parentCode ?? "—" }) : tlContractKind(c.kind as ContractKind)}
        title={`${c.code} · ${c.title}`}
        subtitle={c.project ? t("duAn", { value: c.project.code ?? "", name: c.project.name }).trim() : t("chuaGanDuAn")}
        action={
          canManage ? (
            <>
              <button type="button" onClick={() => setEditing(true)} className={BTN_GHOST}>
                {t("sua")}
              </button>
              <DeleteButton label={c.code} onDelete={() => deleteFinContract(c.id)} afterHref="/finance?tab=revenue&sub=contracts" />
            </>
          ) : undefined
        }
      >
        <InfoGrid
          items={[
            { label: t("contractStatus"), value: <StatusChip label={vl.contractStatus(c.status)} tone="blue" /> },
            { label: t("billingFrequency"), value: vl.billingFrequency(c.billingFrequency) },
            { label: t("revenueRecognition"), value: c.revenueRecognition ? vl.revenueRecognition(c.revenueRecognition) : "—" },
            { label: t("ngayKy"), value: f.ymd(c.signedDate) },
            { label: t("batDauKetThuc"), value: `${f.ymd(c.startDate)} – ${f.ymd(c.endDate)}` },
            { label: t("giaTriTruocVAT"), value: money(t, f, c.valueExVat) },
            { label: "VAT%", value: `${c.vatRate}%` },
            { label: t("costCenter"), value: c.costCenterCode },
            { label: t("duongThu"), value: `${tlCollectionRoute(c.collectionRoute as CollectionRoute)}${c.partnerVendorName ? ` · ${c.partnerVendorName}` : ""}` },
            { label: t("nguoiPhuTrach"), value: c.ownerName ?? "—" },
            { label: t("chungTu"), value: <DocLink url={c.docUrl} /> },
            { label: t("ghiChu"), value: c.note ?? "—" },
          ]}
        />
      </SectionCard>

      <SectionCard title={t("soTuTinh")} subtitle={t("chiDocTinhTuHoa")}>
        <FormGrid>
          <ReadonlyField label={t("soThang")} value={c.months ?? "—"} />
          <ReadonlyField label={t("giaTriGomVAT")} value={money(t, f, c.gross)} />
          <ReadonlyField label="COGS" value={money(t, f, c.cogs)} />
          <ReadonlyField label={t("oGSProfit")} value={money(t, f, c.profit)} />
          <ReadonlyField label="% COGS" value={formatPercent(c.cogsRatio)} />
          <ReadonlyField label={t("outstanding")} value={money(t, f, c.outstanding)} />
          <ReadonlyField label={t("daysOverdue")} value={c.daysOverdue} />
          <ReadonlyField label={t("paymentStatus")} value={<PaymentChip status={c.paymentStatus} />} />
        </FormGrid>
      </SectionCard>

      {c.kind === "CONTRACT" && (
        <SectionCard title={t("phuLuc")} subtitle={t("phuLuc2", { length: annexes.length })}>
          <OsTable columns={annexColumns} rows={annexes} rowKey={(r) => r.id} empty={<p className="py-4 text-center text-[12px] text-slate-500">{t("chuaCoPhuLuc")}</p>} />
        </SectionCard>
      )}

      <SectionCard
        title={t("hoaDon")}
        subtitle={t("hoaDon2", { length: invoices.length, value: annexes.length ? t("gomHoaDonCuaPhu") : "" })}
        action={
          canManage ? (
            <button type="button" onClick={() => setAddingInvoice(true)} className={OS_ACTION_CLASS}>
              <Plus size={12} aria-hidden /> {t("themHoaDon")}
            </button>
          ) : undefined
        }
      >
        <OsTable columns={invoiceColumns(t, f, annexes.length > 0)} rows={invoices} rowKey={(r) => r.id} empty={<p className="py-4 text-center text-[12px] text-slate-500">{t("chuaCoHoaDon")}</p>} />
      </SectionCard>

      <SectionCard title={t("khoanChiCOGS")} subtitle={t("khoanChiGanHopDong", { length: expenses.length })}>
        <OsTable columns={expenseColumns} rows={expenses} rowKey={(r) => r.id} empty={<p className="py-4 text-center text-[12px] text-slate-500">{t("chuaCoKhoanChi")}</p>} />
      </SectionCard>

      {editing && options && <ContractFormDialog open initial={c} options={options} onClose={() => setEditing(false)} />}
      {addingInvoice && options && <InvoiceFormDialog open initial={null} contractId={c.id} options={options} onClose={() => setAddingInvoice(false)} />}
    </div>
  );
}

// ---------- Hóa đơn ----------

export function InvoiceDetailView({ invoice: inv, legs, viewer, options }: { invoice: InvoiceRow; legs: LegRow[]; viewer: FinanceViewer; options: FinanceOptions | null }) {
  const t = useTranslations("components.finance.financeDetail");
  const f = useFinFmt();
  const vl = useFinValueLabels();
  const isRevenue = countsAsRevenue(inv.revenueType);
  const tlLegRoute = useTranslations("common.legRoute");
  const [editing, setEditing] = useState(false);
  const [leg, setLeg] = useState<{ row: LegRow | null } | null>(null);
  const canManage = viewer.canManage && !!options;
  const legColumns: OsColumn<LegRow>[] = [
    { key: "route", header: t("chang"), mobile: "title", cell: (r) => tlLegRoute(r.route as LegRoute) },
    { key: "date", header: t("ngay"), cell: (r) => f.ymd(r.date) },
    { key: "amount", header: t("soTien"), className: "text-right tabular-nums", cell: (r) => f.vnd(r.amount) },
    { key: "bnk", header: t("giaoDichNH"), cell: (r) => r.bankCode ?? "—" },
    {
      key: "state",
      header: t("tinhVaoDaVeOGS"),
      mobile: "status",
      cell: (r) => (
        <span className="flex flex-wrap gap-1">
          <StatusChip label={r.counted ? t("co") : t("khong")} tone={r.counted ? "green" : "gray"} />
          {r.unverified && <UnverifiedChip />}
        </span>
      ),
    },
    { key: "doc", header: t("chungTu"), cell: (r) => <DocLink url={r.docUrl} /> },
    { key: "note", header: t("ghiChu"), cell: (r) => r.note ?? "—" },
    ...(canManage
      ? [
          {
            key: "act",
            header: t("thaoTac"),
            mobile: "meta" as const,
            cell: (r: LegRow) => (
              <div className="flex justify-end gap-1">
                <button type="button" onClick={() => setLeg({ row: r })} className={BTN_GHOST}>
                  {t("sua")}
                </button>
                <DeleteButton label={t("changThu")} onDelete={() => deleteFinInvoiceLeg(r.id)} />
              </div>
            ),
          },
        ]
      : []),
  ];
  return (
    <div className="min-w-0">
      <BackLink href="/finance?tab=revenue&sub=invoices" label={t("danhSachHoaDon")} />
      <SectionCard
        num={inv.contractCode ? t("hopDong", { contractCode: inv.contractCode }) : t("khongGanHopDong")}
        title={`${inv.code}${inv.invoiceNo ? t("so", { invoiceNo: inv.invoiceNo }) : ""}`}
        subtitle={
          inv.contractId ? (
            <Link href={`/finance/contracts/${inv.contractId}`} className="hover:underline">
              {inv.contractCode} · {inv.contractTitle}
            </Link>
          ) : undefined
        }
        action={
          canManage ? (
            <>
              <button type="button" onClick={() => setEditing(true)} className={BTN_GHOST}>
                {t("sua")}
              </button>
              <DeleteButton label={inv.code} onDelete={() => deleteFinInvoice(inv.id)} afterHref="/finance?tab=revenue&sub=invoices" />
            </>
          ) : undefined
        }
      >
        <InfoGrid
          items={[
            // OGS-203: các ô của form Nhập Thu.
            { label: t("khachHang"), value: inv.customerName ?? "—" },
            { label: t("duAnPRJ"), value: inv.projectId ? (inv.projectCode ?? inv.projectName) : t("khongGan") },
            { label: t("dot"), value: inv.installment ?? "—" },
            { label: t("kyDichVu"), value: inv.servicePeriod ?? "—" },
            { label: t("hinhThucThu"), value: inv.paymentMethod ? vl.paymentMethod(inv.paymentMethod) : "—" },
            { label: t("ngayXuat"), value: f.ymd(inv.issueDate) },
            { label: t("hanThanhToan"), value: f.ymd(inv.dueDate) },
            { label: t("tienTruocVAT"), value: money(t, f, inv.amountExVat) },
            { label: "VAT%", value: `${inv.vatRate}%` },
            { label: t("loaiDoanhThu"), value: <StatusChip label={vl.revenueType(inv.revenueType)} tone={isRevenue ? "green" : "yellow"} /> },
            { label: t("chungTu"), value: <DocLink url={inv.docUrl} /> },
            { label: t("ghiChu"), value: inv.note ?? "—" },
          ]}
        />
        <div className="mt-4">
          <FormGrid className="lg:grid-cols-5">
            <ReadonlyField label={t("gomVAT")} value={money(t, f, inv.gross)} />
            <ReadonlyField label={t("daVeOGS")} value={money(t, f, inv.received)} />
            <ReadonlyField label={t("outstanding")} value={money(t, f, inv.outstanding)} />
            <ReadonlyField label={t("daysOverdue")} value={inv.daysOverdue} />
            <ReadonlyField label={t("paymentStatus")} value={<PaymentChip status={inv.paymentStatus} />} />
          </FormGrid>
        </div>
        {!isRevenue && (
          <p role="note" className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            {t("khongTinhDoanhThu")}
          </p>
        )}
        {inv.overReceived && (
          <p role="status" className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
            {t("tongCacChangVeOGS")}
          </p>
        )}
      </SectionCard>

      <SectionCard
        title={t("changThu2")}
        subtitle={t("chiChangCoDichOGS")}
        action={
          canManage ? (
            <button type="button" onClick={() => setLeg({ row: null })} className={OS_ACTION_CLASS}>
              <Plus size={12} aria-hidden /> {t("themChang")}
            </button>
          ) : undefined
        }
      >
        <OsTable columns={legColumns} rows={legs} rowKey={(r) => r.id} empty={<p className="py-4 text-center text-[12px] text-slate-500">{t("chuaCoChangThu")}</p>} />
      </SectionCard>

      {editing && options && <InvoiceFormDialog open initial={inv} options={options} onClose={() => setEditing(false)} />}
      {leg && options && <LegFormDialog open initial={leg.row} invoiceId={inv.id} options={options} onClose={() => setLeg(null)} />}
    </div>
  );
}
