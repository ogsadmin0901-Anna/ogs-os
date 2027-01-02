"use client";

// OGS-449 — sub-tab "Tiền gửi & CCTG" của tab Ngân hàng & Đối soát (/finance?tab=bank&sub=deposits). Luật: deposit-model.ts.
//  - 4 ô tại ngày cuối kỳ đang chọn (như app ngân hàng): Tài khoản thanh toán (Cuối kỳ của tab — chỉ khi chọn Tất cả tài khoản) · Tiền gửi
//    có kỳ hạn (gốc) · CCTG (mệnh giá, chưa có → giá mua + "Chưa có mệnh giá") · Tổng tiền.
//  - OGS-449 (bổ sung 02/01 19:13): hàng "Số dư đầu kỳ" (4 ô tại ngày trước ngày đầu kỳ; TK thanh toán = Đầu kỳ của tab = cuối kỳ trước
//    trên OS, kỳ đầu tiên lấy Opening FO) + ô Vốn góp (lũy kế tới cuối kỳ, phát sinh trong kỳ; bấm → các đợt).
//  - Danh sách mọi khoản, lọc Đang giữ / Đã tất toán / Tất cả; bấm dòng → chi tiết (CCTG: Giá mua, Mệnh giá, Chênh lệch) + Sửa.
//  - Giao dịch "Tất toán tiền gửi" chưa ghép → nhãn "Chưa ghép" + chọn khoản Đang giữ để ghép.
//  - Thêm / Sửa / Ghép: finance.manage (ai sửa được giao dịch NH). Trống → "Chưa có khoản tiền gửi". Không ghi số tiền vào log.

import { useState } from "react";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { ScreenEmpty } from "@/components/screen-state";
import { CustomSelect } from "@/components/custom-select";
import { FormGrid, OS_ACTION_CLASS, StatusChip } from "@/components/os/os-ui";
import { BTN_GHOST, FinModal, ModalFooter, MoneyField, ReadonlyField, SelectField, TextAreaField, TextField, useFinanceAction, useFinFmt } from "@/components/finance/finance-ui";
import { DrawerBlock, DrawerFields, FinDrawer, V4KpiCards, V4Panel, V4Table, type V4Column } from "@/components/finance/fin-v4-ui";
import { CapitalCard } from "@/components/finance/capital-card";
import { DEPOSIT_STATUS_SORT, rankIn } from "@/lib/finance/fin-sort-model";
import { capitalSummaryOf, type CapitalTxn } from "@/lib/finance/capital-model";
import { linkFinDepositClose, saveFinDeposit } from "@/actions/finance-deposit";
import {
  cashAssetsAt,
  cdMissingFace,
  cdPremiumOf,
  dayBefore,
  DEPOSIT_FILTERS,
  DEPOSIT_KINDS,
  DEPOSIT_STATUSES,
  depositListOf,
  maturityOf,
  periodEndOf,
  periodStartOf,
  txnOptionsFor,
  type DepositFilter,
  type DepositKind,
  type DepositRow,
  type DepositStatus,
  type DepositTxnOption,
  type DepositTxnRef,
  type UnmatchedCloseTxn,
} from "@/lib/finance/deposit-model";
import type { DepositTabData } from "@/lib/finance/deposit-queries";
import type { BankTabView } from "@/lib/finance/finance-v63-queries";
import { cn } from "@/lib/utils";

const EMPTY = "—";

function StatusOf({ status }: { status: DepositStatus }) {
  const t = useTranslations("components.finance.deposits.status");
  return <StatusChip label={t(status)} tone={status === "HOLDING" ? "green" : "gray"} />;
}

function NoFaceChip() {
  const t = useTranslations("components.finance.deposits");
  return <StatusChip label={t("noFace")} tone="yellow" />;
}

function TxnRef({ txn }: { txn: DepositTxnRef | null }) {
  const f = useFinFmt();
  if (!txn) return <span className="text-slate-400">{EMPTY}</span>;
  return (
    <span className="block leading-tight">
      <b className="font-semibold text-os-ink">{txn.code}</b>
      <span className="block text-[11px] text-slate-500">{f.ymd(txn.date)}</span>
    </span>
  );
}

// ---------- 4 ô ----------

function DepositKpis({ bank, rows, capital, accountSelected }: { bank: BankTabView; rows: readonly DepositRow[]; capital: readonly CapitalTxn[]; accountSelected: boolean }) {
  const t = useTranslations("components.finance.deposits.kpi");
  const f = useFinFmt();
  const from = periodStartOf(bank.month);
  const asOf = periodEndOf(bank.month);
  const openAsOf = dayBefore(from);
  const checking = accountSelected ? null : bank.summary.closing;
  const openingChecking = accountSelected ? null : bank.summary.opening;
  const a = cashAssetsAt(checking, rows, asOf);
  const o = cashAssetsAt(openingChecking, rows, openAsOf);
  const cap = capitalSummaryOf(capital, from, asOf);
  const date = f.ymd(asOf);
  const openDate = f.ymd(openAsOf);
  const title = (text: string) => <p className="mb-1.5 text-[12px] font-semibold text-slate-600">{text}</p>;
  return (
    <div className="min-w-0" data-fin-deposit-kpis>
      {title(t("openingTitle", { date: openDate }))}
      <V4KpiCards
        ariaLabel={t("openingTitle", { date: openDate })}
        items={[
          openingChecking === null
            ? { label: t("checking"), value: accountSelected ? t("allOnly") : t("noOpening"), hint: t("checkingHint", { date: openDate }), note: true }
            : { label: t("checking"), value: f.vnd(openingChecking), hint: t("openingCheckingHint", { date: openDate }) },
          { label: t("savings"), value: f.vnd(o.savings), hint: t("savingsHint", { count: o.savingsCount, date: openDate }) },
          { label: t("cd"), value: f.vnd(o.cd), hint: o.cdMissingFace > 0 ? t("cdMissing", { count: o.cdMissingFace }) : t("cdHint", { count: o.cdCount }) },
          o.total === null ? { label: t("total"), value: t("totalMissing"), hint: t("totalHint"), note: true } : { label: t("total"), value: f.vnd(o.total), hint: t("totalHint") },
        ]}
      />
      {title(t("closingTitle", { date }))}
      <V4KpiCards
        ariaLabel={t("aria", { date })}
        items={[
          checking === null
            ? { label: t("checking"), value: accountSelected ? t("allOnly") : t("noOpening"), hint: t("checkingHint", { date }), note: true }
            : { label: t("checking"), value: f.vnd(checking), hint: t("checkingHint", { date }) },
          { label: t("savings"), value: f.vnd(a.savings), hint: t("savingsHint", { count: a.savingsCount, date }) },
          { label: t("cd"), value: f.vnd(a.cd), hint: a.cdMissingFace > 0 ? t("cdMissing", { count: a.cdMissingFace }) : t("cdHint", { count: a.cdCount }) },
          a.total === null ? { label: t("total"), value: t("totalMissing"), hint: t("totalHint"), note: true } : { label: t("total"), value: f.vnd(a.total), hint: t("totalHint") },
        ]}
      />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <CapitalCard summary={cap} from={from} />
      </div>
    </div>
  );
}

// ---------- Sub-tab ----------

export function DepositsTab({ bank, data, accountSelected, canManage }: { bank: BankTabView; data: DepositTabData; accountSelected: boolean; canManage: boolean }) {
  const t = useTranslations("components.finance.deposits");
  const tCol = useTranslations("components.finance.deposits.col");
  const tKind = useTranslations("components.finance.deposits.kind");
  const f = useFinFmt();
  const [filter, setFilter] = useState<DepositFilter>("HOLDING");
  const [openId, setOpenId] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ row: DepositRow | null } | null>(null);
  const shown = depositListOf(data.rows, filter);
  const open = openId ? (data.rows.find((r) => r.id === openId) ?? null) : null;
  const canEdit = canManage && !!data.options;

  const columns: V4Column<DepositRow>[] = [
    // OGS-445: cột có sortValue → bấm tiêu đề để sắp xếp (ngày theo ngày, tiền theo số, Trạng thái: Đang giữ trước).
    { key: "kind", header: tCol("kind"), cell: (r) => <span className="font-medium text-os-ink">{tKind(r.kind)}</span>, sortValue: (r) => tKind(r.kind) },
    {
      key: "number",
      header: tCol("number"),
      cell: (r) => r.number ?? r.openTxn?.code ?? r.closeTxn?.code ?? EMPTY,
      sortValue: (r) => r.number ?? r.openTxn?.code ?? r.closeTxn?.code,
    },
    { key: "openDate", header: tCol("openDate"), cell: (r) => (r.openDate ? f.ymd(r.openDate) : EMPTY), sortValue: (r) => r.openDate },
    {
      key: "term",
      header: tCol("term"),
      sortValue: (r) => r.termMonths,
      cell: (r) => (
        <span className="block leading-tight">
          {r.termMonths ? t("termMonths", { count: r.termMonths }) : EMPTY}
          {r.maturityDate && <span className="block text-[11px] text-slate-500">{f.ymd(r.maturityDate)}</span>}
        </span>
      ),
    },
    { key: "principal", header: tCol("principal"), num: true, cell: (r) => (r.principal === null ? EMPTY : f.vnd(r.principal)), sortValue: (r) => r.principal },
    {
      key: "faceValue",
      header: tCol("faceValue"),
      num: true,
      sortValue: (r) => (r.kind === "CD" ? r.faceValue : null),
      cell: (r) => (r.kind !== "CD" ? EMPTY : r.faceValue === null ? <NoFaceChip /> : f.vnd(r.faceValue)),
    },
    { key: "interest", header: tCol("interest"), num: true, cell: (r) => f.vnd(r.interestReceived), sortValue: (r) => r.interestReceived },
    { key: "status", header: tCol("status"), cell: (r) => <StatusOf status={r.status} />, sortValue: (r) => rankIn(DEPOSIT_STATUS_SORT, r.status) },
    { key: "openTxn", header: tCol("openTxn"), cell: (r) => <TxnRef txn={r.openTxn} />, sortValue: (r) => r.openTxn?.code },
    { key: "closeTxn", header: tCol("closeTxn"), cell: (r) => <TxnRef txn={r.closeTxn} />, sortValue: (r) => r.closeTxn?.code },
  ];

  const add = canEdit ? (
    <button type="button" onClick={() => setEditing({ row: null })} className={cn(OS_ACTION_CLASS, "shrink-0")}>
      <Plus size={12} aria-hidden /> {t("add")}
    </button>
  ) : null;

  const filters = (
    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
      <div role="group" aria-label={t("filterAria")} className="inline-flex rounded-lg border border-os-line bg-os-surface p-0.5">
        {DEPOSIT_FILTERS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={filter === k}
            onClick={() => setFilter(k)}
            className={cn("h-7 rounded-md px-2.5 text-[12px] font-semibold", filter === k ? "bg-white text-os-ink shadow-sm" : "text-slate-500 hover:text-slate-700")}
          >
            {t(`filter.${k}`)}
          </button>
        ))}
      </div>
      {add}
    </div>
  );

  return (
    <div className="min-w-0 space-y-[var(--os-block-gap)]">
      <DepositKpis bank={bank} rows={data.rows} capital={data.capital} accountSelected={accountSelected} />
      {data.unmatched.length > 0 && <UnmatchedPanel rows={data.unmatched} deposits={data.rows} canManage={canManage} />}
      <V4Panel title={t("title")} subtitle={t("rows", { shown: shown.length, total: data.rows.length })} search={data.rows.length > 0 ? filters : undefined}>
        {data.rows.length === 0 ? (
          <ScreenEmpty title={t("empty")} hint={t("emptyHint")} action={add ?? undefined} />
        ) : shown.length === 0 ? (
          <ScreenEmpty title={t("emptyFiltered")} />
        ) : (
          <V4Table
            ariaLabel={t("tableAria", { title: t("title") })}
            columns={columns}
            rows={shown}
            rowKey={(r) => r.id}
            onOpen={(r) => setOpenId(r.id)}
            openLabel={(r) => t("openRow", { label: r.number ?? r.openTxn?.code ?? tKind(r.kind) })}
            minWidth="min-w-[1080px]"
          />
        )}
      </V4Panel>
      <p className="rounded-lg border border-sky-100 bg-sky-50 px-3 py-2 text-[12px] leading-relaxed text-slate-700">{t("callout")}</p>
      {open && (
        <DepositDrawer
          row={open}
          canEdit={canEdit}
          onEdit={() => {
            setEditing({ row: open });
            setOpenId(null);
          }}
          onClose={() => setOpenId(null)}
        />
      )}
      {editing && data.options && <DepositFormDialog initial={editing.row} options={data.options} onClose={() => setEditing(null)} />}
    </div>
  );
}

// ---------- Chi tiết ----------

function DepositDrawer({ row, canEdit, onEdit, onClose }: { row: DepositRow; canEdit: boolean; onEdit: () => void; onClose: () => void }) {
  const t = useTranslations("components.finance.deposits");
  const tD = useTranslations("components.finance.deposits.drawer");
  const tKind = useTranslations("components.finance.deposits.kind");
  const f = useFinFmt();
  const premium = cdPremiumOf(row);
  const txnLine = (x: DepositTxnRef | null) => (x ? `${x.code} · ${f.ymd(x.date)} · ${f.vnd(x.amount)}` : EMPTY);
  return (
    <FinDrawer
      title={row.number ?? row.openTxn?.code ?? tKind(row.kind)}
      eyebrow={`${tD("eyebrow")} · ${tKind(row.kind)}`}
      closeLabel={tD("close")}
      onClose={onClose}
      chips={
        <>
          <StatusOf status={row.status} />
          {cdMissingFace(row) && <NoFaceChip />}
        </>
      }
      footer={
        canEdit ? (
          <button type="button" onClick={onEdit} className={BTN_GHOST}>
            {tD("edit")}
          </button>
        ) : undefined
      }
    >
      {row.kind === "CD" && (
        <DrawerBlock title={tD("cdBlock")} note={tD("premiumNote")}>
          <DrawerFields
            items={[
              { label: tD("purchase"), value: row.principal === null ? EMPTY : f.vnd(row.principal), num: true },
              { label: tD("face"), value: row.faceValue === null ? <NoFaceChip /> : f.vnd(row.faceValue), num: true },
              { label: tD("premium"), value: premium === null ? EMPTY : f.vnd(premium), num: true },
            ]}
          />
        </DrawerBlock>
      )}
      <DrawerBlock title={tD("info")}>
        <DrawerFields
          items={[
            { label: t("col.kind"), value: tKind(row.kind) },
            { label: t("col.number"), value: row.number ?? EMPTY },
            { label: t("col.openDate"), value: row.openDate ? f.ymd(row.openDate) : EMPTY },
            { label: tD("term"), value: row.termMonths ? t("termMonths", { count: row.termMonths }) : EMPTY },
            { label: tD("maturity"), value: row.maturityDate ? f.ymd(row.maturityDate) : EMPTY },
            ...(row.kind === "CD" ? [] : [{ label: t("col.principal"), value: row.principal === null ? EMPTY : f.vnd(row.principal), num: true }]),
            { label: t("col.interest"), value: f.vnd(row.interestReceived), num: true },
            { label: tD("closedDate"), value: row.closedDate ? f.ymd(row.closedDate) : EMPTY },
          ]}
        />
      </DrawerBlock>
      <DrawerBlock title={tD("txns")}>
        <DrawerFields
          items={[
            { label: t("col.openTxn"), value: txnLine(row.openTxn) },
            { label: t("col.closeTxn"), value: txnLine(row.closeTxn) },
          ]}
        />
      </DrawerBlock>
      {row.note && (
        <DrawerBlock title={tD("note")}>
          <p className="whitespace-pre-wrap text-[12px] text-slate-700">{row.note}</p>
        </DrawerBlock>
      )}
    </FinDrawer>
  );
}

// ---------- Giao dịch tất toán chưa ghép ----------

function UnmatchedPanel({ rows, deposits, canManage }: { rows: readonly UnmatchedCloseTxn[]; deposits: readonly DepositRow[]; canManage: boolean }) {
  const t = useTranslations("components.finance.deposits.unmatched");
  const tKind = useTranslations("components.finance.deposits.kind");
  const f = useFinFmt();
  const holding = deposits.filter((d) => d.status === "HOLDING" && !d.closeTxn);
  const options = holding.map((d) => ({
    value: d.id,
    label: [tKind(d.kind), d.number ?? d.openTxn?.code, d.openDate ? f.ymd(d.openDate) : null, d.principal === null ? null : f.vnd(d.principal)].filter(Boolean).join(" · "),
  }));
  return (
    <V4Panel title={t("title")} subtitle={t("subtitle", { count: rows.length })}>
      <ul className="divide-y divide-slate-100 rounded-lg border border-os-line">
        {rows.map((r) => (
          <UnmatchedRow key={r.id} row={r} options={options} canManage={canManage} />
        ))}
      </ul>
      {canManage && holding.length === 0 && <p className="mt-2 text-[12px] text-slate-500">{t("noHolding")}</p>}
      {!canManage && <p className="mt-2 text-[11px] text-slate-500">{t("needManage")}</p>}
    </V4Panel>
  );
}

function UnmatchedRow({ row, options, canManage }: { row: UnmatchedCloseTxn; options: { value: string; label: string }[]; canManage: boolean }) {
  const t = useTranslations("components.finance.deposits.unmatched");
  const f = useFinFmt();
  const { run, busy } = useFinanceAction();
  const [pick, setPick] = useState("");
  return (
    <li className="flex flex-col gap-2 px-3 py-2 text-[12px] sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-1.5 font-semibold text-os-ink">
          {row.code} <StatusChip label={t("chip")} tone="yellow" />
        </p>
        <p className="truncate text-[11px] text-slate-500" title={row.content ?? undefined}>
          {[f.ymd(row.date), f.vnd(row.amount), row.content].filter(Boolean).join(" · ")}
        </p>
      </div>
      {canManage && options.length > 0 && (
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <div className="min-w-0 flex-1 sm:w-[300px]">
            <CustomSelect size="sm" value={pick} onChange={setPick} options={options} placeholder={t("pick")} aria-label={t("pick")} fullWidth />
          </div>
          <button
            type="button"
            disabled={busy || !pick}
            onClick={() => run(() => linkFinDepositClose(pick, row.id), t("linked", { code: row.code }))}
            className={cn(OS_ACTION_CLASS, "shrink-0 disabled:opacity-50")}
          >
            {t("link")}
          </button>
        </div>
      )}
    </li>
  );
}

// ---------- Form Thêm / Sửa ----------

type Draft = {
  kind: DepositKind;
  number: string;
  openTxnId: string;
  closeTxnId: string;
  openDate: string;
  termMonths: string;
  maturityDate: string;
  principal: number | null;
  faceValue: number | null;
  interestReceived: number | null;
  status: DepositStatus;
  closedDate: string;
  note: string;
};

function draftOf(row: DepositRow | null): Draft {
  return {
    kind: row?.kind ?? "SAVINGS",
    number: row?.number ?? "",
    openTxnId: row?.openTxn?.id ?? "",
    closeTxnId: row?.closeTxn?.id ?? "",
    openDate: row?.openDate ?? "",
    termMonths: row?.termMonths ? String(row.termMonths) : "",
    maturityDate: row?.maturityDate ?? "",
    principal: row?.principal ?? null,
    faceValue: row?.faceValue ?? null,
    interestReceived: row ? row.interestReceived : null,
    status: row?.status ?? "HOLDING",
    closedDate: row?.closedDate ?? "",
    note: row?.note ?? "",
  };
}

function DepositFormDialog({ initial, options, onClose }: { initial: DepositRow | null; options: { open: DepositTxnOption[]; close: DepositTxnOption[] }; onClose: () => void }) {
  const t = useTranslations("components.finance.deposits.form");
  const tKind = useTranslations("components.finance.deposits.kind");
  const tStatus = useTranslations("components.finance.deposits.status");
  const f = useFinFmt();
  const { run, busy } = useFinanceAction();
  const [v, setV] = useState<Draft>(() => draftOf(initial));
  const set = <K extends keyof Draft>(k: K, val: Draft[K]) => setV((p) => ({ ...p, [k]: val }));
  const txnOpts = (list: DepositTxnOption[]) =>
    txnOptionsFor(list, initial?.id ?? null).map((o) => ({ value: o.id, label: t("txnLabel", { code: o.code, date: f.ymd(o.date), amount: f.vnd(o.amount) }) }));
  const openTxn = options.open.find((o) => o.id === v.openTxnId) ?? null;
  const closeTxn = options.close.find((o) => o.id === v.closeTxnId) ?? null;
  const suggested = maturityOf(openTxn?.date ?? (v.openDate || null), Number(v.termMonths) || null);

  async function save() {
    const input = {
      kind: v.kind,
      number: v.number,
      openTxnId: v.openTxnId || null,
      closeTxnId: v.closeTxnId || null,
      openDate: v.openDate || null,
      termMonths: v.termMonths ? Number(v.termMonths) : null,
      maturityDate: v.maturityDate || null,
      principal: v.principal,
      faceValue: v.kind === "CD" ? v.faceValue : null,
      interestReceived: v.interestReceived,
      status: v.status,
      closedDate: v.closedDate || null,
      note: v.note,
    };
    const ok = await run(() => saveFinDeposit(initial?.id ?? null, input), initial ? t("saved") : t("created"));
    if (ok !== null) onClose();
  }

  return (
    <FinModal open title={initial ? t("editTitle") : t("addTitle")} onClose={onClose} busy={busy} width={760} footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}>
      <FormGrid>
        <SelectField label={t("kind")} value={v.kind} onChange={(k) => set("kind", k as DepositKind)} options={DEPOSIT_KINDS.map((k) => ({ value: k, label: tKind(k) }))} />
        <TextField label={t("number")} value={v.number} onChange={(s) => set("number", s)} className="sm:col-span-1 lg:col-span-3" />
        <SelectField label={t("openTxn")} value={v.openTxnId} onChange={(id) => set("openTxnId", id)} options={txnOpts(options.open)} allowEmpty className="sm:col-span-2" />
        <SelectField label={t("closeTxn")} value={v.closeTxnId} onChange={(id) => set("closeTxnId", id)} options={txnOpts(options.close)} allowEmpty className="sm:col-span-2" />
        {openTxn ? (
          <>
            <ReadonlyField label={t("openDate")} value={f.ymd(openTxn.date)} />
            <ReadonlyField label={t("principalFromTxn")} value={f.vnd(openTxn.amount)} />
          </>
        ) : (
          <>
            <TextField label={t("openDate")} type="date" value={v.openDate} onChange={(s) => set("openDate", s)} />
            <MoneyField label={v.kind === "CD" ? t("purchase") : t("principal")} value={v.principal} onChange={(n) => set("principal", n)} />
          </>
        )}
        {v.kind === "CD" && <MoneyField label={t("faceValue")} value={v.faceValue} onChange={(n) => set("faceValue", n)} />}
        <MoneyField label={t("interest")} value={v.interestReceived} onChange={(n) => set("interestReceived", n)} />
        <TextField label={t("termMonths")} value={v.termMonths} onChange={(s) => set("termMonths", s.replace(/\D/g, "").slice(0, 3))} />
        <TextField label={t("maturityDate")} type="date" value={v.maturityDate} onChange={(s) => set("maturityDate", s)} placeholder={suggested ?? undefined} />
        {suggested && !v.maturityDate && (
          <p className="self-end pb-2 text-[11px] text-slate-500 sm:col-span-2">
            {t("maturityHint", { date: f.ymd(suggested) })}{" "}
            <button type="button" className="font-semibold text-os-accent hover:underline" onClick={() => set("maturityDate", suggested)}>
              {t("useSuggestion")}
            </button>
          </p>
        )}
        {closeTxn ? (
          <ReadonlyField label={t("status")} value={t("closedByTxn", { date: f.ymd(closeTxn.date) })} className="sm:col-span-2" />
        ) : (
          <>
            <SelectField label={t("status")} value={v.status} onChange={(s) => set("status", s as DepositStatus)} options={DEPOSIT_STATUSES.map((s) => ({ value: s, label: tStatus(s) }))} />
            {v.status === "CLOSED" && <TextField label={t("closedDate")} type="date" value={v.closedDate} onChange={(s) => set("closedDate", s)} />}
          </>
        )}
        <TextAreaField label={t("note")} value={v.note} onChange={(s) => set("note", s)} className="sm:col-span-2 lg:col-span-4" />
      </FormGrid>
      <p className="mt-3 text-[11px] leading-relaxed text-slate-500">{t("hint")}</p>
    </FinModal>
  );
}
