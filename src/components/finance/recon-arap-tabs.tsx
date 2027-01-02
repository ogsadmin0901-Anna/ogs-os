"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ScreenEmpty } from "@/components/screen-state";
import { FormGrid, OS_ACTION_CLASS, OS_INPUT_CLASS, OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { BTN_DANGER, BTN_GHOST, FinModal, ModalFooter, MoneyField, ReadonlyField, SelectField, TextAreaField, TextField, useFinanceAction, useFinFmt } from "@/components/finance/finance-ui";
import { createFinBankMatch, deleteFinBankMatch, saveFinBankMonthStatement, updateFinBankMatch } from "@/actions/finance-bank";
import type { ReconciliationView, ReconOptions } from "@/lib/finance/finance-queries";
import {
  DOC_TYPES,
  formatSheet06,
  MATCH_FORM_LABEL,
  MATCH_STATUS,
  SHEET06A_COLUMNS,
  monthInputFieldOf,
  monthInputsOf,
  SHEET06B_COLUMNS,
  SHEET06B_TITLE,
  SIGNED_MONTH_FIELDS,
  sheet06AKind,
  sheet06BKind,
  type DocType,
  type MatchRow,
  type MonthInputField,
  type MonthRow,
  type Sheet06AColumn,
  type Sheet06BColumn,
} from "@/lib/finance/bank-sheet06-model";
import { MATCH_STATUS_SORT, rankIn } from "@/lib/finance/fin-sort-model";
import { cn } from "@/lib/utils";

// Tab Đối soát của /finance V6.3 (OGS-202, màn W09) — máy chủ đã kiểm quyền riêng finance.recon.view. OGS-404: ReconciliationTab (Bảng A +
// Bảng B đầy đủ) nằm cuối sub-tab Đối soát của tab Ngân hàng & Đối soát (bank-v4-tabs.tsx). OGS-405: AR & AP Tracker chuyển sang Tab 6
// "Phải thu & Phải trả" (arap-v4-tabs.tsx).
//  - Đối soát ngân hàng (OGS-250): ĐÚNG sheet "06 Bank Reconciliation" — bảng A 13 cột (dòng khớp MAT-NNNN; nút Thêm dòng khớp, Sửa, Xóa
//    cho finance.manage) + bảng B 10 cột "Đối chiếu số dư theo sao kê tháng" (4 ô "(sao kê)" sửa ngay trên dòng). Không bộ lọc; tên cột +
//    cách tính dùng chung với file Xuất Excel (bank-sheet06-model.ts). Tiền đủ chữ số, có ₫, căn phải; trống → "Chưa có dữ liệu".

const EMPTY = "—";

// ---------- Đối soát ngân hàng (sheet 06) ----------

type MatchEditing = { row: MatchRow | null } | null;

export function ReconciliationTab({ view, canManage }: { view: ReconciliationView; canManage: boolean }) {
  const t = useTranslations("components.finance.recon");
  const tTabs = useTranslations("components.finance.financeTabs");
  const [editing, setEditing] = useState<MatchEditing>(null);
  const canEdit = canManage && !!view.options;
  const docHref = (r: MatchRow): string | null => {
    if (!r.docRecordId) return null;
    if (r.docType === "INV") return `/finance/invoices/${r.docRecordId}`;
    return canManage ? `/finance?tab=expense&sub=expenses&edit=${r.docRecordId}` : null;
  };
  const columnA = (col: Sheet06AColumn): OsColumn<MatchRow> => {
    const kind = sheet06AKind(col);
    const shown = (r: MatchRow) => formatSheet06(kind, r.record[col]) || EMPTY;
    const base: OsColumn<MatchRow> = {
      key: col,
      header: col,
      className: kind === "money" ? "whitespace-nowrap text-right tabular-nums" : "whitespace-nowrap",
      mobile: col === "Bank_Txn_ID" || col === "Doc_ID" || col === "Amount matched" ? "meta" : "hide",
      cell: (r) => shown(r),
      // OGS-445: bấm tiêu đề để sắp xếp theo giá trị gốc của ô (tiền theo số, ngày "YYYY-MM-DD" theo ngày, chữ theo tiếng Việt).
      sortValue: (r) => r.record[col],
    };
    switch (col) {
      case "Match_ID":
        return { ...base, mobile: "title", cell: (r) => <span className="font-semibold text-os-ink">{r.code}</span>, mobileCell: (r) => r.code };
      case "Doc_ID":
        return {
          ...base,
          cell: (r) => {
            const href = docHref(r);
            return href ? (
              <Link href={href} className="hover:underline">
                {r.docCode}
              </Link>
            ) : (
              r.docCode
            );
          },
          mobileCell: (r) => r.docCode,
        };
      case "Line Status (auto)":
        return { ...base, mobile: "status", sortValue: (r) => rankIn(MATCH_STATUS_SORT, r.lineStatus), cell: (r) => <StatusChip label={shown(r)} tone={r.lineStatus === MATCH_STATUS.MATCHED ? "green" : "red"} /> };
      case "Ghi chú":
        return { ...base, className: "min-w-[180px]", cell: (r) => <span className="line-clamp-2">{shown(r)}</span> };
      default:
        return base;
    }
  };
  const columnsA: OsColumn<MatchRow>[] = [
    ...SHEET06A_COLUMNS.map(columnA),
    ...(canEdit ? [{ key: "act", header: tTabs("thaoTac"), mobile: "meta" as const, cell: (r: MatchRow) => <MatchActions row={r} onEdit={() => setEditing({ row: r })} /> }] : []),
  ];
  const add = canEdit ? (
    <button type="button" onClick={() => setEditing({ row: null })} className={OS_ACTION_CLASS}>
      <Plus size={12} aria-hidden /> {t("themDongKhop")}
    </button>
  ) : null;
  return (
    <div className="min-w-0 space-y-[var(--os-block-gap)]">
      <SectionCard title={t("bangA")} subtitle={t("soDong", { count: view.matches.length })} action={add ?? undefined}>
        {view.matches.length === 0 ? (
          <ScreenEmpty title={tTabs("chuaCoDuLieu")} />
        ) : (
          <OsTable columns={columnsA} rows={view.matches} rowKey={(r) => r.id} mobileOpenLabel={t("mo")} />
        )}
        <p className="mt-3 text-[12px] leading-relaxed text-slate-600">{t("thamSo")}</p>
      </SectionCard>
      <MonthTable months={view.months} canManage={canManage} />
      {editing && view.options && <MatchFormDialog initial={editing.row} options={view.options} onClose={() => setEditing(null)} />}
    </div>
  );
}

function MatchActions({ row, onEdit }: { row: MatchRow; onEdit: () => void }) {
  const t = useTranslations("components.finance.recon");
  const tTabs = useTranslations("components.finance.financeTabs");
  const [confirming, setConfirming] = useState(false);
  const { run, busy } = useFinanceAction();
  return (
    <div className="flex justify-end gap-1">
      <button type="button" onClick={onEdit} className={BTN_GHOST}>
        {tTabs("sua")}
      </button>
      <button type="button" onClick={() => setConfirming(true)} className={BTN_DANGER}>
        {tTabs("xoa")}
      </button>
      <ConfirmDialog
        open={confirming}
        title={tTabs("xoa2", { label: row.code })}
        description={row.legacy ? t("xoaDongCu") : tTabs("khongHoanTacDuoc")}
        confirmLabel={tTabs("xoa")}
        cancelLabel={tTabs("huy")}
        variant="danger"
        busy={busy}
        busyLabel={tTabs("dangXoa")}
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          await run(() => deleteFinBankMatch(row.id), tTabs("daXoa", { label: row.code }));
          setConfirming(false);
        }}
      />
    </div>
  );
}

/**
 * Form thêm / sửa dòng khớp: Bank_Txn_ID, Doc Type, Doc_ID (INV / EXP chọn từ danh sách; CAP / TD / OTH gõ tự do), Amount matched, Ghi chú.
 * OGS-404: drawer "Kiểm tra" mở form thêm với giao dịch + số còn chưa phân bổ điền sẵn (`defaults`) — phân bổ một–nhiều / nhiều–một.
 * OGS-451: ô chọn INV / EXP tìm theo mã, nhà cung cấp / khách, nội dung, số tiền (ReconOption.keywords).
 */
export function MatchFormDialog({
  initial,
  options,
  onClose,
  defaults,
}: {
  initial: MatchRow | null;
  options: ReconOptions;
  onClose: () => void;
  defaults?: { bankId: string; amount: number | null; docType?: DocType };
}) {
  const t = useTranslations("components.finance.recon");
  const tForm = useTranslations("components.finance.financeForms");
  const L = MATCH_FORM_LABEL;
  const f = useFinFmt();
  const { run, busy } = useFinanceAction();
  const [v, setV] = useState({
    bankTransactionId: initial?.bankId ?? defaults?.bankId ?? "",
    docType: (initial?.docType ?? defaults?.docType ?? "INV") as DocType,
    docCode: initial?.docCode ?? "",
    amount: initial?.amount ?? defaults?.amount ?? (null as number | null),
    note: initial?.note ?? "",
  });
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => setV((p) => ({ ...p, [k]: val }));
  const legacy = !!initial?.legacy;
  const docOptions = v.docType === "INV" ? options.invoices : v.docType === "EXP" ? options.expenses : null;
  // OGS-451: thêm từ drawer "Kiểm tra" (có `defaults`) → chọn khoản chi thì số điền sẵn = min(phần chưa phân bổ tính theo Money Out + Phí +
  // VAT phí, Còn phải trả của khoản chi) — khoản chi chuyển khoản không bị phân bổ thừa phần phí NH. Người vẫn sửa được số sau đó.
  function pickDoc(code: string) {
    const remaining = !initial && defaults && v.docType === "EXP" ? options.expenses.find((e) => e.value === code)?.remaining : undefined;
    setV((p) => ({
      ...p,
      docCode: code,
      amount: remaining !== undefined && remaining > 0 && defaults?.amount != null ? Math.min(defaults.amount, remaining) : p.amount,
    }));
  }
  async function save() {
    const input = { ...v, amount: v.amount ?? 0 };
    const ok = initial
      ? await run(() => updateFinBankMatch(initial.id, input), t("daLuu"))
      : await run(() => createFinBankMatch(input), (r) => tForm("daTao", { code: r.code }));
    if (ok !== null) onClose();
  }
  const bankLabel = options.banks.find((b) => b.value === v.bankTransactionId)?.label ?? initial?.bankCode ?? EMPTY;
  return (
    <FinModal
      open
      title={initial ? tForm("sua", { code: initial.code }) : t("themDongKhop")}
      onClose={onClose}
      busy={busy}
      width={720}
      footer={<ModalFooter busy={busy} onClose={onClose} onSave={save} />}
    >
      {legacy && <p className="mb-3 rounded-md bg-amber-50 px-3 py-2 text-[12px] text-amber-800">{t("dongCuChiSuaGhiChu")}</p>}
      <FormGrid>
        {legacy ? (
          <>
            <ReadonlyField label={L.bank} value={bankLabel} className="sm:col-span-2" />
            <ReadonlyField label={L.docType} value={`${v.docType} · ${t(`docType.${v.docType}`)}`} />
            <ReadonlyField label={L.docCode} value={v.docCode} />
            <ReadonlyField label={L.amount} value={f.vnd(v.amount ?? 0)} />
          </>
        ) : (
          <>
            <SelectField
              label={L.bank}
              value={v.bankTransactionId}
              onChange={(id) =>
                setV((p) => ({ ...p, bankTransactionId: id, amount: p.amount ?? options.banks.find((b) => b.value === id)?.amount ?? null }))
              }
              options={options.banks}
              className="sm:col-span-2 lg:col-span-4"
            />
            <SelectField
              label={L.docType}
              value={v.docType}
              onChange={(d) => setV((p) => ({ ...p, docType: d as DocType, docCode: d === p.docType ? p.docCode : "" }))}
              options={DOC_TYPES.map((d) => ({ value: d, label: `${d} · ${t(`docType.${d}`)}` }))}
            />
            {docOptions ? (
              <SelectField label={L.docCode} value={v.docCode} onChange={pickDoc} options={docOptions} className="sm:col-span-2" />
            ) : (
              <TextField label={L.docCode} value={v.docCode} onChange={(c) => set("docCode", c)} placeholder={t("docIdTuDo")} className="sm:col-span-2" />
            )}
            <MoneyField label={L.amount} value={v.amount} onChange={(a) => set("amount", a)} />
          </>
        )}
        <TextAreaField label={L.note} value={v.note} onChange={(n) => set("note", n)} className="sm:col-span-2 lg:col-span-4" />
      </FormGrid>
    </FinModal>
  );
}

// ---------- Bảng B: đối chiếu số dư theo sao kê tháng ----------

type MonthDraft = Record<MonthInputField, number | null>;

/** Ô tiền gõ trên dòng: số nguyên (được âm với Opening / Closing), hiện dấu chấm nghìn. Rỗng → null. */
function InlineMoney({ value, onChange, signed, label }: { value: number | null; onChange: (v: number | null) => void; signed: boolean; label: string }) {
  const f = useFinFmt();
  const [neg, setNeg] = useState(false);
  const shown = value === null ? (neg ? "-" : "") : `${value < 0 ? "-" : ""}${f.vnd(Math.abs(value)).replace(/[^\d.,]/g, "")}`;
  return (
    <input
      inputMode="numeric"
      aria-label={label}
      value={shown}
      onChange={(e) => {
        const raw = e.target.value.trim();
        const isNeg = signed && raw.startsWith("-");
        const digits = raw.replace(/\D/g, "").slice(0, 16);
        setNeg(isNeg && !digits);
        onChange(digits ? (isNeg ? -Number(digits) : Number(digits)) : null);
      }}
      className={cn(OS_INPUT_CLASS, "h-7 w-36 text-right tabular-nums")}
    />
  );
}

function MonthTable({ months, canManage }: { months: MonthRow[]; canManage: boolean }) {
  const t = useTranslations("components.finance.recon");
  const tTabs = useTranslations("components.finance.financeTabs");
  const tForm = useTranslations("components.finance.financeUi");
  const [drafts, setDrafts] = useState<Record<string, MonthDraft>>({});
  const { run, busy } = useFinanceAction();
  const draft = (m: MonthRow): MonthDraft => drafts[m.month] ?? monthInputsOf(m.record);
  const dirty = (m: MonthRow) => {
    const d = drafts[m.month];
    if (!d) return false;
    const saved = monthInputsOf(m.record);
    return (Object.keys(saved) as MonthInputField[]).some((k) => d[k] !== saved[k]);
  };
  async function save(m: MonthRow) {
    const d = draft(m);
    const ok = await run(() => saveFinBankMonthStatement({ month: m.month, ...d }), t("daLuuThang", { month: m.month }));
    if (ok !== null) setDrafts((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== m.month)));
  }
  const column = (col: Sheet06BColumn): OsColumn<MonthRow> => {
    const kind = sheet06BKind(col);
    const base: OsColumn<MonthRow> = {
      key: col,
      header: col,
      className: kind === "money" ? "whitespace-nowrap text-right tabular-nums" : "whitespace-nowrap",
      mobile: col === "Tháng" ? "title" : col === "Chênh lệch" ? "status" : "meta",
      cell: (m): ReactNode => formatSheet06(kind, m.record[col]) || EMPTY,
    };
    const field = monthInputFieldOf(col);
    if (canManage && field) {
      return {
        ...base,
        cell: (m) => (
          <InlineMoney
            label={`${col} ${m.month}`}
            signed={SIGNED_MONTH_FIELDS.has(field)}
            value={draft(m)[field]}
            onChange={(val) => setDrafts((p) => ({ ...p, [m.month]: { ...draft(m), [field]: val } }))}
          />
        ),
        mobileCell: (m) => formatSheet06(kind, m.record[col]) || EMPTY,
      };
    }
    if (col === "Chênh lệch") {
      return {
        ...base,
        cell: (m) => {
          const v = m.record[col];
          return <span className={cn(typeof v === "number" && v !== 0 && "font-semibold text-red-600")}>{formatSheet06(kind, v) || EMPTY}</span>;
        },
      };
    }
    return base;
  };
  const columns: OsColumn<MonthRow>[] = [
    ...SHEET06B_COLUMNS.map(column),
    ...(canManage
      ? [
          {
            key: "act",
            header: tTabs("thaoTac"),
            mobile: "meta" as const,
            cell: (m: MonthRow) => (
              <button type="button" onClick={() => save(m)} disabled={busy || !dirty(m)} className={cn(OS_ACTION_CLASS, "disabled:opacity-50")}>
                {tForm("luu")}
              </button>
            ),
          },
        ]
      : []),
  ];
  return (
    <SectionCard title={SHEET06B_TITLE} subtitle={t("bangBGoiY")}>
      {months.length === 0 ? <ScreenEmpty title={tTabs("chuaCoDuLieu")} /> : <OsTable columns={columns} rows={months} rowKey={(m) => m.month} mobileOpenLabel={t("mo")} />}
    </SectionCard>
  );
}
