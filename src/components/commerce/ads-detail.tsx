"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import { KpiCard, KpiGrid, OS_ACTION_CLASS, OsTable, SectionCard, type OsColumn } from "@/components/os/os-ui";
import { BTN_GHOST, FinModal, InfoGrid, ModalFooter, MoneyField, TextField, useFinanceAction } from "@/components/finance/finance-ui";
import { AdsCampaignFormDialog } from "@/components/commerce/ads-campaign-form";
import { AdsFlags, VarianceCell } from "@/components/commerce/ads-tab";
import { importAdsCsv, saveAdsMetric } from "@/actions/commerce-ads";
import { actionErrorMessage } from "@/lib/action-error";
import { formatVnd, formatYmd } from "@/lib/finance/finance-format";
import { formatLogValue, formatRoas, formatVnDateTime, logFieldLabel } from "@/lib/commerce/ads-model";
import type { AdsCsvError } from "@/lib/commerce/ads-csv";
import { isCommerceMsgKey, type CommerceLocale, type CommerceMsgKey } from "@/lib/commerce/commerce-i18n";
import { useCommerceT } from "@/components/commerce/commerce-locale";
import type { AdsCampaignRow, AdsFormOptions, AdsMetricRow, ChangeLogRow } from "@/lib/commerce/commerce-types";

// Chi tiết chiến dịch Media Ads (OGS-81 mục 7): thông tin + nút Sửa, ngân sách & hiệu quả (tự tính), số liệu theo ngày (nhập tay / Tải
// CSV), Log thay đổi. Doanh thu quy gán + đơn sau hoàn / huỷ ghi chú "Theo số nhập, chưa đối soát". Nút ghi chỉ khi có commerce.manage.

type Ct = (key: CommerceMsgKey, vars?: Readonly<Record<string, string | number>>) => string;

const money = (n: number | null, locale: CommerceLocale) => <span className="tabular-nums">{n === null ? "—" : formatVnd(n, locale)}</span>;
const count = (n: number | null, locale: CommerceLocale) => (
  <span className="tabular-nums">{n === null ? "—" : n.toLocaleString(locale === "en" ? "en-US" : "vi-VN")}</span>
);
function Unreconciled() {
  const { t: ct } = useCommerceT();
  return <span className="text-[10px] italic text-amber-700">{ct("detail.unreconciled")}</span>;
}

export function AdsCampaignDetailView({
  campaign,
  metrics,
  logs,
  canManage,
  formOptions,
}: {
  campaign: AdsCampaignRow;
  metrics: AdsMetricRow[];
  logs: ChangeLogRow[];
  canManage: boolean;
  formOptions: AdsFormOptions | null;
}) {
  const { t: ct, locale } = useCommerceT();
  const f = campaign.facts;
  const [editing, setEditing] = useState(false);
  const [metricDialog, setMetricDialog] = useState<{ row: AdsMetricRow | null } | null>(null);
  const [csvErrors, setCsvErrors] = useState<AdsCsvError[] | null>(null);

  const metricColumns: OsColumn<AdsMetricRow>[] = [
    { key: "date", header: ct("field.date"), mobile: "title", cell: (m) => formatYmd(m.date, locale) },
    { key: "spend", header: ct("field.spendVnd"), className: "text-right", cell: (m) => money(m.spendVnd, locale) },
    { key: "revenue", header: ct("field.attributedRevenueVnd"), className: "text-right", cell: (m) => money(m.attributedRevenueVnd, locale) },
    { key: "orders", header: ct("field.ordersSuccess"), className: "text-right", cell: (m) => count(m.ordersSuccess, locale) },
    { key: "net", header: ct("field.ordersNetAfterReturn"), className: "text-right", cell: (m) => count(m.ordersNetAfterReturn, locale) },
    { key: "source", header: ct("field.source"), cell: (m) => sourceLabel(ct, m.source) },
    { key: "by", header: ct("detail.updatedBy"), cell: (m) => m.updatedBy ?? "—" },
    ...(canManage
      ? [
          {
            key: "edit",
            header: "",
            mobile: "status",
            className: "text-right",
            cell: (m: AdsMetricRow) => (
              <button type="button" onClick={() => setMetricDialog({ row: m })} className={BTN_GHOST}>
                {ct("detail.editMetric")}
              </button>
            ),
          } satisfies OsColumn<AdsMetricRow>,
        ]
      : []),
  ];

  return (
    <div className="min-w-0">
      <Link href="/commerce?tab=ads" className="mb-3 inline-flex text-[12px] font-semibold text-[#377301] hover:underline">
        {ct("detail.back")}
      </Link>

      <SectionCard
        title={campaign.name}
        subtitle={<AdsFlags row={campaign} />}
        action={
          canManage && formOptions ? (
            <button type="button" onClick={() => setEditing(true)} className={OS_ACTION_CLASS}>
              <Pencil size={12} aria-hidden /> {ct("detail.edit")}
            </button>
          ) : !canManage ? (
            <span className="text-[11px] text-slate-500">{ct("detail.noPermissionNote")}</span>
          ) : null
        }
      >
        <InfoGrid
          items={[
            {
              label: ct("field.customerId"),
              value: campaign.customer ? (
                <Link href={`/spaces/${campaign.customer.spaceId}/customers/${campaign.customer.id}`} className="text-[#377301] hover:underline">
                  {campaign.customer.name}
                </Link>
              ) : null,
            },
            {
              label: ct("field.projectId"),
              value: campaign.project ? (
                <Link href={`/spaces/${campaign.project.spaceId}/projects/${campaign.project.id}`} className="text-[#377301] hover:underline">
                  {campaign.project.code ? `${campaign.project.code} · ` : ""}
                  {campaign.project.name}
                </Link>
              ) : null,
            },
            { label: ct("field.picUserId"), value: campaign.pic?.name },
            { label: ct("field.objective"), value: campaign.objective },
            { label: `${ct("field.startDate")} → ${ct("field.endDate")}`, value: `${formatYmd(campaign.startDate, locale)} → ${formatYmd(campaign.endDate, locale)}` },
            { label: ct("field.changeApproverId"), value: campaign.changeApprover?.name },
            { label: ct("field.cpaThresholdVnd"), value: campaign.cpaThresholdVnd === null ? null : formatVnd(campaign.cpaThresholdVnd, locale) },
            { label: ct("field.roasThreshold"), value: campaign.roasThreshold === null ? null : formatRoas(campaign.roasThreshold, locale) },
            { label: ct("field.skuText"), value: campaign.skuText },
            { label: ct("field.brief"), value: campaign.brief ? <BriefText text={campaign.brief} /> : null },
          ]}
        />
      </SectionCard>

      <SectionCard title={ct("detail.summary")}>
        <KpiGrid>
          <KpiCard label={ct("ads.col.budget")} value={formatVnd(f.budget, locale)} />
          <KpiCard label={ct("ads.col.spent")} value={formatVnd(f.spent, locale)} danger={f.overBudget} hint={f.overBudget ? ct("ads.flag.overBudget") : undefined} />
          <KpiCard label={ct("ads.col.variance")} value={<VarianceCell value={f.variance} />} danger={f.variance < 0} />
        </KpiGrid>
        <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-[12px] sm:grid-cols-3 lg:grid-cols-5">
          <Stat label={ct("ads.col.cpa")} value={money(f.cpa, locale)} warn={f.cpaWarn} />
          <Stat label={ct("ads.col.roas")} value={formatRoas(f.roas, locale)} warn={f.roasWarn} />
          <Stat label={ct("field.attributedRevenueVnd")} value={money(f.revenue, locale)} note={<Unreconciled />} />
          <Stat label={ct("field.ordersSuccess")} value={count(f.orders, locale)} />
          <Stat label={ct("field.ordersNetAfterReturn")} value={count(f.ordersNet, locale)} note={<Unreconciled />} />
        </dl>
      </SectionCard>

      <SectionCard
        title={ct("detail.metrics")}
        subtitle={canManage ? ct("detail.csvHint") : undefined}
        action={
          canManage ? (
            <>
              <CsvUploadButton campaignId={campaign.id} onErrors={setCsvErrors} />
              <button type="button" onClick={() => setMetricDialog({ row: null })} className={OS_ACTION_CLASS}>
                <Plus size={12} aria-hidden /> {ct("detail.addMetric")}
              </button>
            </>
          ) : null
        }
      >
        {csvErrors && <CsvErrorPanel errors={csvErrors} onClose={() => setCsvErrors(null)} />}
        <OsTable
          columns={metricColumns}
          rows={metrics}
          rowKey={(m) => m.id}
          empty={<p className="py-6 text-center text-[12px] text-slate-500">{ct("detail.metricsEmpty")}</p>}
        />
      </SectionCard>

      <SectionCard title={ct("detail.log")} subtitle={logs.length ? `${logs.length}` : undefined}>
        <ChangeLogList logs={logs} />
      </SectionCard>

      {editing && formOptions && <AdsCampaignFormDialog open onClose={() => setEditing(false)} initial={campaign} options={formOptions} />}
      {metricDialog && (
        <MetricDialog key={metricDialog.row?.id ?? "new"} campaignId={campaign.id} initial={metricDialog.row} existing={metrics} onClose={() => setMetricDialog(null)} />
      )}
    </div>
  );
}

function sourceLabel(ct: Ct, source: string): string {
  const key = `detail.source.${source}`;
  return isCommerceMsgKey(key) ? ct(key) : source;
}

function Stat({ label, value, warn, note }: { label: string; value: React.ReactNode; warn?: boolean; note?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-slate-500">{label}</dt>
      <dd className={warn ? "font-semibold text-amber-700" : "font-semibold text-slate-800"}>{value}</dd>
      {note && <dd>{note}</dd>}
    </div>
  );
}

function BriefText({ text }: { text: string }) {
  if (/^https?:\/\/\S+$/i.test(text.trim())) {
    return (
      <a href={text.trim()} target="_blank" rel="noopener noreferrer" className="break-all text-[#377301] underline underline-offset-2">
        {text.trim()}
      </a>
    );
  }
  return <span className="whitespace-pre-line">{text}</span>;
}

// ---------- Số liệu ----------

function MetricDialog({ campaignId, initial, existing, onClose }: { campaignId: string; initial: AdsMetricRow | null; existing: AdsMetricRow[]; onClose: () => void }) {
  const { t: ct, locale } = useCommerceT();
  const { run, busy } = useFinanceAction();
  const [date, setDate] = useState(initial?.date ?? "");
  const [spend, setSpend] = useState<number | null>(initial?.spendVnd ?? null);
  const [revenue, setRevenue] = useState<number | null>(initial?.attributedRevenueVnd ?? 0);
  const [orders, setOrders] = useState(initial ? String(initial.ordersSuccess) : "0");
  const [net, setNet] = useState(initial?.ordersNetAfterReturn === null || initial === null ? "" : String(initial.ordersNetAfterReturn));
  const overwrite = !initial && existing.some((m) => m.date === date);

  async function save() {
    const result = await run(
      () =>
        saveAdsMetric(campaignId, {
          date,
          spendVnd: spend,
          attributedRevenueVnd: revenue ?? 0,
          ordersSuccess: orders.trim() === "" ? 0 : Number(orders),
          ordersNetAfterReturn: net.trim() === "" ? null : Number(net),
        }),
      ct("detail.metricSaved"),
    );
    if (result) onClose();
  }

  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 9);
  return (
    <FinModal open title={ct("detail.metricTitle")} onClose={onClose} busy={busy} width={560} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {initial ? (
          <div className="min-w-0">
            <p className="mb-1 text-[11px] font-medium text-slate-500">{ct("field.date")}</p>
            <p className="flex h-8 items-center text-[12px] font-semibold text-slate-800">{formatYmd(initial.date, locale)}</p>
          </div>
        ) : (
          <TextField label={`${ct("field.date")} *`} type="date" value={date} onChange={setDate} />
        )}
        <MoneyField label={`${ct("field.spendVnd")} *`} value={spend} onChange={setSpend} />
        <MoneyField label={ct("field.attributedRevenueVnd")} value={revenue} onChange={setRevenue} />
        <TextField label={ct("field.ordersSuccess")} value={orders} onChange={(v) => setOrders(digits(v))} />
        <TextField label={ct("field.ordersNetAfterReturn")} value={net} onChange={(v) => setNet(digits(v))} />
      </div>
      <p className="mt-2 text-[11px] italic text-amber-700">
        {ct("field.attributedRevenueVnd")} · {ct("field.ordersNetAfterReturn")}: {ct("detail.unreconciled")}
      </p>
      {(overwrite || initial) && <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-[12px] text-amber-800">{ct("detail.metricOverwrite")}</p>}
    </FinModal>
  );
}

function CsvUploadButton({ campaignId, onErrors }: { campaignId: string; onErrors: (errors: AdsCsvError[] | null) => void }) {
  const { t: ct } = useCommerceT();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    onErrors(null);
    try {
      const text = await file.text();
      const result = await importAdsCsv(campaignId, text);
      if (result.ok) {
        toast.success(ct("csv.imported", { count: result.count, created: result.created, updated: result.updated }));
        router.refresh();
      } else {
        onErrors(result.errors);
      }
    } catch (err) {
      toast.error(actionErrorMessage(err, ct("detail.csvFailed")));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <>
      <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} aria-label={ct("field.csv")} />
      <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} className={BTN_GHOST}>
        <Upload size={12} aria-hidden /> {busy ? ct("detail.csvReading") : ct("detail.uploadCsv")}
      </button>
    </>
  );
}

function CsvErrorPanel({ errors, onClose }: { errors: AdsCsvError[]; onClose: () => void }) {
  const { t: ct } = useCommerceT();
  const lineErrors = errors.filter((e) => e.line > 0);
  return (
    <div role="alert" className="mb-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700">
      <div className="flex items-start justify-between gap-2">
        <p className="font-semibold">{ct("detail.csvErrorsTitle")}</p>
        <button type="button" onClick={onClose} className="text-[11px] text-red-600 underline">
          {ct("detail.close")}
        </button>
      </div>
      {lineErrors.length > 0 && <p className="mt-1">{ct("csv.rejected", { count: lineErrors.length })}</p>}
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {errors.map((e, i) => (
          <li key={i}>{e.line > 0 ? ct("csv.lineError", { line: e.line, message: e.message }) : e.message}</li>
        ))}
      </ul>
    </div>
  );
}

// ---------- Log ----------

function ChangeLogList({ logs }: { logs: ChangeLogRow[] }) {
  const { t: ct, locale } = useCommerceT();
  if (logs.length === 0) return <p className="py-4 text-center text-[12px] text-slate-500">{ct("detail.logEmpty")}</p>;
  return (
    <ol className="divide-y divide-[#EEF2EF] text-[12px]">
      {logs.map((l) => {
        const actionKey = `log.action.${l.action}`;
        const what = l.metricDate ? `${ct("log.metricOf", { date: formatYmd(l.metricDate, locale) })} · ` : "";
        return (
          <li key={l.id} className="flex flex-col gap-0.5 py-2 sm:flex-row sm:items-baseline sm:gap-3">
            <span className="shrink-0 tabular-nums text-slate-500 sm:w-32">{formatVnDateTime(l.createdAt, locale)}</span>
            <span className="shrink-0 font-semibold text-slate-800 sm:w-36 sm:truncate">{l.userName ?? ct("log.systemUser")}</span>
            <span className="min-w-0 break-words text-slate-700">
              <span className="mr-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">{isCommerceMsgKey(actionKey) ? ct(actionKey) : l.action}</span>
              {what}
              {l.field === "csv" ? (
                <>
                  {ct("field.csv")}: {l.newValue}
                </>
              ) : (
                <>
                  <b className="font-semibold">{logFieldLabel(l.field, locale)}</b>: <span className="text-slate-500">{formatLogValue(l.field, l.oldValue, locale)}</span> →{" "}
                  <span className="font-semibold">{formatLogValue(l.field, l.newValue, locale)}</span>
                </>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
