"use client";

// OGS-403 — drawer chi tiết khoản chi của tab Chi phí & Thanh toán V4 (bấm 1 dòng bảng 12 cột). Đọc qua getExpenseDrawer (máy chủ kiểm
// finance.view). Có: (a) đủ 37 cột FO sheet "04 Expense & Payment" (Approval Status, Payment Status tự tính, Bank match = BNK của đợt chi);
// (b) hóa đơn / chứng từ đang có; (c) đợt chi + "+ Thêm đợt chi" (finance.manage, chỉ khi Đã duyệt và còn phải trả); (d) lịch sử duyệt;
// (e) Duyệt / Từ chối (chỉ CEO, khi Chờ duyệt — từ chối bắt buộc lý do). Form thêm đợt chi / lý do từ chối mở NGAY TRONG drawer (không
// chồng hộp thoại lên drawer). Máy chủ kiểm lại mọi quyền / điều kiện (action finance-expenses.ts).

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ScreenError, ScreenLoading } from "@/components/screen-state";
import { OS_ACTION_CLASS, StatusChip, type StatusTone } from "@/components/os/os-ui";
import { BTN_DANGER, BTN_GHOST, DocLink, MoneyField, SelectField, TextField, useFinanceAction, useFinFmt } from "@/components/finance/finance-ui";
import { DrawerBlock, DrawerFields, FinDrawer } from "@/components/finance/fin-v4-ui";
import { getExpenseDrawer } from "@/actions/finance-expense-drawer";
import {
  addFinExpensePayment,
  approveFinExpense,
  deleteFinExpense,
  deleteFinExpensePayment,
  rejectFinExpense,
  resubmitFinExpense,
} from "@/actions/finance-expenses";
import { actionErrorMessage } from "@/lib/action-error";
import { vnToday } from "@/lib/calendar-time";
import type { ExpenseRow, FinanceOptions } from "@/lib/finance/finance-model";
import {
  canAddPayment,
  FO_EXPENSE_COLUMNS,
  foExpenseKind,
  foExpenseRecord,
  projectCcLabel,
  REJECT_REASON_MAX,
  type ApprovalStatus,
  type ExpenseDrawerData,
  type ExpenseStatusCode,
} from "@/lib/finance/expense-tab-model";
import { finMessages } from "@/lib/finance/pnl-i18n";
import { pnlLineOfExpense, rowLabel } from "@/lib/finance/pnl-model";
import { useAppLocale } from "@/components/i18n/use-format";
import type { ExportValue } from "@/lib/finance/finance-export-model";

export const EXPENSE_STATUS_TONE: Record<ExpenseStatusCode, StatusTone> = {
  CHO_DUYET: "blue",
  TU_CHOI: "red",
  PAID: "green",
  OVERDUE: "red",
  PARTIAL: "yellow",
  UNPAID: "gray",
};

export const APPROVAL_TONE: Record<ApprovalStatus, StatusTone> = { CHO_DUYET: "blue", DA_DUYET: "green", TU_CHOI: "red" };

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: ExpenseDrawerData<ExpenseRow> };

export function ExpenseDrawer({
  expenseId,
  preview,
  options,
  onClose,
  onEdit,
}: {
  expenseId: string;
  preview: ExpenseRow | null;
  /** Lựa chọn BNK cho form đợt chi — null khi người xem không có finance.manage. */
  options: FinanceOptions | null;
  onClose: () => void;
  /** Mở form sửa khoản chi (drawer đóng trước). */
  onEdit: (row: ExpenseRow) => void;
}) {
  const t = useTranslations("components.finance.expenseV4.drawer");
  const tStatus = useTranslations("components.finance.expenseV4.status");
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const retry = useCallback(() => {
    setState({ status: "loading" });
    setAttempt((n) => n + 1);
  }, []);

  useEffect(() => {
    let alive = true;
    getExpenseDrawer(expenseId)
      .then((data) => alive && setState({ status: "ready", data }))
      .catch((err: unknown) => alive && setState({ status: "error", message: actionErrorMessage(err, t("error")) }));
    return () => {
      alive = false;
    };
  }, [expenseId, attempt, t]);

  const row = state.status === "ready" ? state.data.expense : preview;
  return (
    <FinDrawer
      title={row?.code ?? t("eyebrow")}
      eyebrow={t("eyebrow")}
      closeLabel={t("close")}
      onClose={onClose}
      chips={row ? <StatusChip label={tStatus(row.status)} tone={EXPENSE_STATUS_TONE[row.status]} /> : undefined}
      footer={state.status === "ready" ? <DrawerFooter data={state.data} onChanged={reload} onClose={onClose} onEdit={onEdit} /> : undefined}
    >
      {state.status === "loading" && <ScreenLoading variant="list" rows={6} label={t("loading")} />}
      {state.status === "error" && <ScreenError message={state.message} onRetry={retry} />}
      {state.status === "ready" && <ExpenseDrawerBody data={state.data} options={options} onChanged={reload} />}
    </FinDrawer>
  );
}

/** Nút cuối drawer: Duyệt / Từ chối (CEO, Chờ duyệt), Gửi duyệt lại (Từ chối), Sửa, Xoá (finance.manage). */
function DrawerFooter({
  data,
  onChanged,
  onClose,
  onEdit,
}: {
  data: ExpenseDrawerData<ExpenseRow>;
  onChanged: () => void;
  onClose: () => void;
  onEdit: (row: ExpenseRow) => void;
}) {
  const t = useTranslations("components.finance.expenseV4.drawer");
  const { run, busy } = useFinanceAction();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const e = data.expense;
  const pending = e.approvalStatus === "CHO_DUYET";
  const approve = async () => {
    if ((await run(() => approveFinExpense(e.id), t("approved"))) !== null) onChanged();
  };
  const resubmit = async () => {
    if ((await run(() => resubmitFinExpense(e.id), t("resubmitted"))) !== null) onChanged();
  };
  const remove = async () => {
    if ((await run(() => deleteFinExpense(e.id), t("deleted", { code: e.code }))) !== null) onClose();
  };
  if (confirmDelete) {
    return (
      <>
        <span className="mr-auto text-[12px] text-slate-600">{t("confirmDelete", { code: e.code })}</span>
        <button type="button" onClick={() => setConfirmDelete(false)} disabled={busy} className={BTN_GHOST}>
          {t("cancel")}
        </button>
        <button type="button" onClick={remove} disabled={busy} className={BTN_DANGER}>
          {t("delete")}
        </button>
      </>
    );
  }
  return (
    <>
      {data.can.edit && (
        <>
          <button type="button" onClick={() => setConfirmDelete(true)} disabled={busy} className={`${BTN_DANGER} mr-auto`}>
            {t("delete")}
          </button>
          <button type="button" onClick={() => onEdit(e)} disabled={busy} className={BTN_GHOST}>
            {t("edit")}
          </button>
          {e.approvalStatus === "TU_CHOI" && (
            <button type="button" onClick={resubmit} disabled={busy} className={BTN_GHOST}>
              {t("resubmit")}
            </button>
          )}
        </>
      )}
      {data.can.approve && pending && (
        <button type="button" onClick={approve} disabled={busy} className={OS_ACTION_CLASS}>
          {t("approve")}
        </button>
      )}
    </>
  );
}

/** Thân drawer khoản chi — OGS-405: drawer Tab 6 Phải thu & Phải trả dùng lại (phần "Chứng từ gốc"). */
export function ExpenseDrawerBody({ data, options, onChanged }: { data: ExpenseDrawerData<ExpenseRow>; options: FinanceOptions | null; onChanged: () => void }) {
  const t = useTranslations("components.finance.expenseV4.drawer");
  const tCol = useTranslations("components.finance.expenseV4.col");
  const tApproval = useTranslations("components.finance.expenseV4.approval");
  const tLog = useTranslations("components.finance.expenseV4.log");
  const f = useFinFmt();
  const locale = useAppLocale();
  const e = data.expense;
  const pnlLine = e.inPnl ? rowLabel(pnlLineOfExpense({ hasContract: !!e.contractId, categoryId: e.categoryId, ccCode: e.costCenterCode }), finMessages(locale)) : t("notInPnl");
  const rec = foExpenseRecord({ ...e, pnlLine });
  const foText = (c: (typeof FO_EXPENSE_COLUMNS)[number], v: ExportValue): string => {
    if (v === null || v === "") return "—";
    const kind = foExpenseKind(c);
    if (kind === "money" && typeof v === "number") return f.vnd(v);
    if (kind === "date" && typeof v === "string") return f.ymd(v);
    if (kind === "percent" && typeof v === "number") return `${v}%`;
    return String(v);
  };
  const time = (iso: string) => new Date(iso).toLocaleString(locale === "en" ? "en-GB" : "vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });

  return (
    <>
      {data.can.approve && e.approvalStatus === "CHO_DUYET" && <RejectBox expenseId={e.id} onChanged={onChanged} />}
      {e.approvalStatus === "TU_CHOI" && e.rejectReason && (
        <p role="status" className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-[12px] text-red-800">
          {t("rejectedBecause", { reason: e.rejectReason })}
        </p>
      )}

      <DrawerBlock title={t("summary")}>
        <DrawerFields
          items={[
            { label: tCol("vendor"), value: e.vendorName },
            { label: tCol("projectCc"), value: projectCcLabel(e) },
            { label: t("approvalStatus"), value: <StatusChip label={tApproval(e.approvalStatus)} tone={APPROVAL_TONE[e.approvalStatus]} /> },
            { label: t("approvedBy"), value: e.approvedByName ? `${e.approvedByName}${e.approvedAt ? ` · ${time(e.approvedAt)}` : ""}` : null },
            { label: tCol("gross"), value: f.vnd(e.payable), num: true },
            { label: tCol("paid"), value: f.vnd(e.paid), num: true },
            { label: tCol("outstanding"), value: f.vnd(e.outstanding), num: true },
            { label: tCol("due"), value: e.dueDate ? f.ymd(e.dueDate) : null },
          ]}
        />
      </DrawerBlock>

      <DrawerBlock title={t("docs")}>
        <DrawerFields
          items={[
            { label: t("docLink"), value: <DocLink url={e.docUrl} /> },
            // OGS-439: tên file hóa đơn (sheet 04 ghi tên file thay vì link) — trống thì ẩn.
            ...(e.invoiceFileName ? [{ label: t("invoiceFileName"), value: <span className="break-all">{e.invoiceFileName}</span> }] : []),
            { label: t("accountCode"), value: e.accountCode },
          ]}
        />
      </DrawerBlock>

      <DrawerBlock title={t("payments")} note={t("paymentsNote")}>
        <PaymentList data={data} onChanged={onChanged} />
        {data.can.pay && canAddPayment(e) && <AddPaymentForm expense={e} options={options} onChanged={onChanged} />}
        {data.can.pay && e.approvalStatus !== "DA_DUYET" && <p className="mt-2 text-[12px] text-slate-500">{t("payNeedsApproval")}</p>}
      </DrawerBlock>

      <DrawerBlock title={t("history")}>
        {data.logs.length === 0 ? (
          <p className="text-[12px] text-slate-500">{t("noHistory")}</p>
        ) : (
          <ol className="space-y-1.5">
            {data.logs.map((l) => (
              <li key={l.id} className="text-[12px]">
                <span className="text-slate-500">{time(l.at)}</span>
                {" · "}
                <span className="font-medium text-slate-800">{tLog.has(l.action) ? tLog(l.action) : l.action}</span>
                {l.byName && <span className="text-slate-500">{` · ${l.byName}`}</span>}
                {l.note && <span className="block whitespace-pre-wrap break-words text-slate-600">{l.note}</span>}
              </li>
            ))}
          </ol>
        )}
      </DrawerBlock>

      <DrawerBlock title={t("fo")} note={t("foNote")}>
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 sm:grid-cols-2">
          {FO_EXPENSE_COLUMNS.map((c) => (
            <div key={c} className="min-w-0">
              <dt className="text-[11px] text-slate-500">{c}</dt>
              <dd className="break-words text-[12px] tabular-nums text-slate-800">{foText(c, rec[c])}</dd>
            </div>
          ))}
        </dl>
      </DrawerBlock>
    </>
  );
}

function PaymentList({ data, onChanged }: { data: ExpenseDrawerData<ExpenseRow>; onChanged: () => void }) {
  const t = useTranslations("components.finance.expenseV4.drawer");
  const f = useFinFmt();
  const { run, busy } = useFinanceAction();
  const [confirmId, setConfirmId] = useState<string | null>(null);
  if (data.payments.length === 0) return <p className="text-[12px] text-slate-500">{t("noPayments")}</p>;
  const remove = async (id: string) => {
    if ((await run(() => deleteFinExpensePayment(id), t("paymentDeleted"))) !== null) {
      setConfirmId(null);
      onChanged();
    }
  };
  return (
    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
      {data.payments.map((p) => (
        <li key={p.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-3 py-2 text-[12px]">
          <div className="min-w-0">
            <p className="font-medium text-slate-800">{f.ymd(p.paidDate)}</p>
            <p className="text-slate-500">
              {t("bank")}: {p.bankCode ?? "—"}
              {p.matchCode ? ` · ${p.matchCode}` : ""}
            </p>
            {p.note && <p className="whitespace-pre-wrap break-words text-slate-500">{p.note}</p>}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <span className="font-semibold tabular-nums text-slate-900">{f.vnd(p.amount)}</span>
            {data.can.pay &&
              (confirmId === p.id ? (
                <span className="flex gap-1">
                  <button type="button" onClick={() => setConfirmId(null)} disabled={busy} className={BTN_GHOST}>
                    {t("cancel")}
                  </button>
                  <button type="button" onClick={() => remove(p.id)} disabled={busy} className={BTN_DANGER}>
                    {t("confirmDeletePayment")}
                  </button>
                </span>
              ) : (
                <button type="button" onClick={() => setConfirmId(p.id)} disabled={busy} className={BTN_GHOST}>
                  {t("deletePayment")}
                </button>
              ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

function AddPaymentForm({ expense, options, onChanged }: { expense: ExpenseRow; options: FinanceOptions | null; onChanged: () => void }) {
  const t = useTranslations("components.finance.expenseV4.drawer");
  const f = useFinFmt();
  const { run, busy } = useFinanceAction();
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ amount: expense.outstanding as number | null, paidDate: vnToday(), note: "", bankTransactionId: "" });
  const banks = (options?.banks ?? []).filter((b) => b.direction === "OUT").map((b) => ({ value: b.value, label: b.label }));
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${OS_ACTION_CLASS} mt-2`}>
        {t("addPayment")}
      </button>
    );
  }
  const save = async () => {
    const ok = await run(
      () => addFinExpensePayment({ expenseId: expense.id, amount: v.amount ?? 0, paidDate: v.paidDate, note: v.note, bankTransactionId: v.bankTransactionId || null }),
      t("paymentAdded"),
    );
    if (ok !== null) {
      setOpen(false);
      onChanged();
    }
  };
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <p className="text-[12px] text-slate-600">{t("outstandingLeft", { amount: f.vnd(expense.outstanding) })}</p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <MoneyField label={t("amount")} value={v.amount} onChange={(x) => setV((p) => ({ ...p, amount: x }))} />
        <TextField label={t("paidDate")} type="date" value={v.paidDate} onChange={(x) => setV((p) => ({ ...p, paidDate: x }))} />
        <SelectField label={t("bankOptional")} value={v.bankTransactionId} onChange={(x) => setV((p) => ({ ...p, bankTransactionId: x }))} options={banks} allowEmpty className="sm:col-span-2" />
        <TextField label={t("note")} value={v.note} onChange={(x) => setV((p) => ({ ...p, note: x }))} className="sm:col-span-2" />
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className={BTN_GHOST}>
          {t("cancel")}
        </button>
        <button type="button" onClick={save} disabled={busy} className={OS_ACTION_CLASS}>
          {busy ? t("saving") : t("savePayment")}
        </button>
      </div>
    </div>
  );
}

/** CEO từ chối: ô lý do bắt buộc ngay trong drawer. */
function RejectBox({ expenseId, onChanged }: { expenseId: string; onChanged: () => void }) {
  const t = useTranslations("components.finance.expenseV4.drawer");
  const { run, busy } = useFinanceAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const missing = !reason.trim();
  if (!open) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-100 bg-sky-50 px-3 py-2 text-[12px] text-slate-700">
        <span>{t("pendingHint")}</span>
        <button type="button" onClick={() => setOpen(true)} className={BTN_DANGER}>
          {t("reject")}
        </button>
      </div>
    );
  }
  const save = async () => {
    setTouched(true);
    if (missing) return;
    if ((await run(() => rejectFinExpense({ expenseId, reason }), t("rejected"))) !== null) onChanged();
  };
  return (
    <div className="space-y-2 rounded-lg border border-red-100 bg-red-50 p-3">
      <label className="block text-[12px] font-medium text-slate-700" htmlFor={`reject-${expenseId}`}>
        {t("rejectReason")}
      </label>
      <textarea
        id={`reject-${expenseId}`}
        rows={3}
        maxLength={REJECT_REASON_MAX}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        aria-invalid={touched && missing}
        className="w-full rounded-lg border border-os-line bg-white px-2.5 py-1.5 text-[13px] text-slate-800 focus:border-os-accent focus:outline-none focus:ring-2 focus:ring-os-accent/20"
      />
      {touched && missing && <p className="text-[12px] text-red-700">{t("rejectReasonRequired")}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className={BTN_GHOST}>
          {t("cancel")}
        </button>
        <button type="button" onClick={save} disabled={busy} className={BTN_DANGER}>
          {t("confirmReject")}
        </button>
      </div>
    </div>
  );
}
