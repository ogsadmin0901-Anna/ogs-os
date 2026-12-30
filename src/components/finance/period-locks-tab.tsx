"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { TriangleAlert, CheckCircle2 } from "lucide-react";
import { OS_ACTION_CLASS, OS_INPUT_CLASS, StatusChip, type StatusTone } from "@/components/os/os-ui";
import { BTN_DANGER, BTN_GHOST, FinModal, useFinanceAction } from "@/components/finance/finance-ui";
import { V4Panel, V4Table, type V4Column } from "@/components/finance/fin-v4-ui";
import { approveReopenFinPeriod, lockFinPeriod, rejectReopenFinPeriod, requestReopenFinPeriod } from "@/actions/finance-periods";
import { monthLabel, UNLOCK_REASON_MAX } from "@/lib/finance/period-lock";
import { finMessages, fmt, type FinLocale, type FinMessages } from "@/lib/finance/pnl-i18n";
import {
  CHECKLIST_KEYS,
  checklistHrefs,
  normalizeDecisionNote,
  normalizeReopenReason,
  openItemsOf,
  type PeriodChecklist,
  type PeriodState,
} from "@/lib/finance/period-close-model";
import type { PeriodCloseRow, PeriodCloseView } from "@/lib/finance/period-close-queries";
import type { PeriodLogRow } from "@/lib/finance/finance-model";
import { cn } from "@/lib/utils";

// Sub-tab Khóa kỳ của tab P&L — FIN Studio V4 (OGS-406, mockup 2/2). Bảng: Kỳ · Trạng thái (badge) · Chứng từ chưa khớp · Người duyệt · Thao tác.
// Thao tác: kỳ đang mở → "Rà checklist" (ai xem Finance cũng xem; nút Khóa chỉ finance.manage, còn mục tồn vẫn khóa được + cảnh báo);
// kỳ đã khóa → "Chỉ xem" + "Xin mở lại" (finance.manage, bắt buộc lý do); có yêu cầu chờ → CEO (không phải người xin) thấy Duyệt / Từ chối
// (từ chối bắt buộc lý do). Máy chủ kiểm quyền lại mọi action. Nhật ký chỉ finance.manage / CEO duyệt thấy. Điện thoại: bảng cuộn ngang, cột
// Kỳ dính trái (V4Table). Chữ VI / EN: pnl-i18n.ts.

const STATE_TONE: Record<PeriodState, StatusTone> = { OPEN: "yellow", LOCKED: "gray", PENDING: "blue" };

type Dialog = { kind: "checklist" | "request" | "decide"; row: PeriodCloseRow } | null;

export function PeriodLocksTab({ view, locale }: { view: PeriodCloseView; locale: FinLocale }) {
  const msgs = finMessages(locale);
  const t = msgs.locks;
  const [dialog, setDialog] = useState<Dialog>(null);
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(locale === "en" ? "en-GB" : "vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "—");
  const stateLabel = (s: PeriodState) => (s === "OPEN" ? t.open : s === "LOCKED" ? t.locked : t.pending);

  const columns: V4Column<PeriodCloseRow>[] = [
    { key: "month", header: t.month, cell: (r) => <span className="font-semibold text-os-ink">{monthLabel(r.month)}</span> },
    {
      key: "state",
      header: t.state,
      cell: (r) => (
        <div className="flex flex-col items-start gap-0.5">
          <StatusChip label={stateLabel(r.state)} tone={STATE_TONE[r.state]} />
          {r.lockedByName && <span className="text-[10px] text-slate-500">{fmt(t.lockedBy, { name: r.lockedByName })}</span>}
        </div>
      ),
    },
    {
      key: "unmatched",
      header: t.unmatched,
      num: true,
      cell: (r) => <span className={cn(r.checklist.unmatchedBank > 0 && "font-semibold text-amber-700")}>{r.checklist.unmatchedBank}</span>,
    },
    { key: "approver", header: t.approver, cell: (r) => <ApproverCell row={r} t={t} /> },
    { key: "act", header: t.action, cell: (r) => <RowActions row={r} t={t} onOpen={(kind) => setDialog({ kind, row: r })} /> },
  ];

  return (
    <div className="min-w-0 space-y-3">
      <V4Panel title={t.title} subtitle={t.subtitle}>
        <V4Table columns={columns} rows={view.rows} rowKey={(r) => r.month} ariaLabel={t.tableAria} minWidth="min-w-[640px]" />
      </V4Panel>
      <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">{t.callout}</p>
      {view.logs && <LogPanel logs={view.logs} t={t} when={when} />}
      {dialog?.kind === "checklist" && <ChecklistDialog row={dialog.row} msgs={msgs} onClose={() => setDialog(null)} />}
      {dialog?.kind === "request" && <RequestDialog row={dialog.row} t={t} onClose={() => setDialog(null)} />}
      {dialog?.kind === "decide" && <DecideDialog row={dialog.row} t={t} when={when} onClose={() => setDialog(null)} />}
    </div>
  );
}

function ApproverCell({ row, t }: { row: PeriodCloseRow; t: FinMessages["locks"] }) {
  if (row.pending) return <span className="text-sky-700">{t.pendingApprover}</span>;
  const d = row.lastDecision;
  if (!d) return <span className="text-slate-400">—</span>;
  return <span className="text-slate-700">{fmt(d.status === "DA_DUYET" ? t.approvedBy : t.rejectedBy, { name: d.approverName ?? "—" })}</span>;
}

function RowActions({ row, t, onOpen }: { row: PeriodCloseRow; t: FinMessages["locks"]; onOpen: (kind: "checklist" | "request" | "decide") => void }) {
  const c = row.can;
  const buttons: ReactNode[] = [];
  if (c.checklist)
    buttons.push(
      <button key="c" type="button" onClick={() => onOpen("checklist")} className={BTN_GHOST}>
        {t.reviewChecklist}
      </button>,
    );
  if (c.decide)
    buttons.push(
      <button key="d" type="button" onClick={() => onOpen("decide")} className={OS_ACTION_CLASS}>
        {t.approve} / {t.reject}
      </button>,
    );
  if (c.requestReopen)
    buttons.push(
      <button key="r" type="button" onClick={() => onOpen("request")} className={BTN_GHOST}>
        {t.requestReopen}
      </button>,
    );
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {row.state !== "OPEN" && <span className="text-[12px] text-slate-500">{c.waiting ? t.waiting : t.viewOnly}</span>}
      {buttons}
    </div>
  );
}

/** 3 dòng checklist + link "Xem" tới nơi xử lý. Dùng ở hộp Rà checklist và ô "Cần kiểm trước khóa kỳ" của Báo cáo. */
export function ChecklistLines({ checklist, months, msgs }: { checklist: PeriodChecklist; months: readonly string[]; msgs: FinMessages }) {
  const c = msgs.checklist;
  const hrefs = checklistHrefs(months);
  const hint = { unmatchedBank: c.unmatchedBankHint, invoicesNoDate: c.invoicesNoDateHint, unclassifiedExpenses: c.unclassifiedExpensesHint };
  return (
    <ul className="divide-y divide-os-line">
      {CHECKLIST_KEYS.map((k) => (
        <li key={k} className="flex items-start justify-between gap-3 py-2">
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-slate-800">{c[k]}</p>
            <p className="text-[11px] text-slate-500">{hint[k]}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className={cn("min-w-6 text-right text-[13px] font-bold tabular-nums", checklist[k] > 0 ? "text-amber-700" : "text-os-accent")}>{checklist[k]}</span>
            {checklist[k] > 0 && (
              <Link href={hrefs[k]} className="text-[11px] font-medium text-os-accent hover:underline">
                {c.open} →
              </Link>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function ChecklistDialog({ row, msgs, onClose }: { row: PeriodCloseRow; msgs: FinMessages; onClose: () => void }) {
  const t = msgs.locks;
  const { run, busy } = useFinanceAction();
  const open = openItemsOf(row.checklist);
  const month = monthLabel(row.month);
  async function lock() {
    const ok = await run(() => lockFinPeriod(row.month), fmt(t.lockedOk, { month }));
    if (ok !== null) onClose();
  }
  return (
    <FinModal
      open
      title={fmt(t.checklistTitle, { month })}
      onClose={onClose}
      busy={busy}
      width={560}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={BTN_GHOST}>
            {row.can.lock ? t.cancel : t.close}
          </button>
          {row.can.lock && (
            <button type="button" onClick={lock} disabled={busy} className={open > 0 ? BTN_DANGER : OS_ACTION_CLASS}>
              {busy ? t.saving : open > 0 ? t.lockAnyway : t.lock}
            </button>
          )}
        </>
      }
    >
      <p className="mb-2 text-[12px] text-slate-600">{t.checklistDesc}</p>
      <ChecklistLines checklist={row.checklist} months={[row.month]} msgs={msgs} />
      {open > 0 ? (
        <p role="alert" className="mt-3 flex items-start gap-1.5 rounded-md bg-amber-50 px-3 py-2 text-[12px] font-medium text-amber-900">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden /> {fmt(t.checklistWarn, { n: open })}
        </p>
      ) : (
        <p className="mt-3 flex items-center gap-1.5 text-[12px] font-medium text-os-accent">
          <CheckCircle2 size={14} aria-hidden /> {t.checklistClear}
        </p>
      )}
      {!row.can.lock && <p className="mt-2 text-[11px] text-slate-500">{t.checklistViewOnly}</p>}
    </FinModal>
  );
}

/** Ô chữ có nhãn + lỗi (lý do xin mở / ghi chú duyệt). */
function TextField({
  label,
  value,
  onChange,
  placeholder,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  error: string | null;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[11px] font-medium text-slate-500">
        {label}
      </label>
      <textarea
        id={id}
        rows={3}
        value={value}
        maxLength={UNLOCK_REASON_MAX}
        placeholder={placeholder}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-err` : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={cn(OS_INPUT_CLASS, "h-auto min-h-20 py-1.5", error && "border-red-400")}
      />
      {error && (
        <p id={`${id}-err`} role="alert" className="mt-1 text-[11px] font-medium text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

/** Finance xin mở lại: lý do bắt buộc (chỉ khoảng trắng → báo lỗi ngay, không gọi server; server cũng kiểm lại). */
function RequestDialog({ row, t, onClose }: { row: PeriodCloseRow; t: FinMessages["locks"]; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { run, busy } = useFinanceAction();
  const month = monthLabel(row.month);
  async function send() {
    if (!normalizeReopenReason(reason)) {
      setError(t.reasonRequired);
      return;
    }
    const ok = await run(() => requestReopenFinPeriod(row.month, reason), fmt(t.requestedOk, { month }));
    if (ok !== null) onClose();
  }
  return (
    <FinModal
      open
      title={fmt(t.requestTitle, { month })}
      onClose={onClose}
      busy={busy}
      width={520}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={BTN_GHOST}>
            {t.cancel}
          </button>
          <button type="button" onClick={send} disabled={busy} className={OS_ACTION_CLASS}>
            {busy ? t.saving : t.send}
          </button>
        </>
      }
    >
      <p className="mb-3 text-[12px] text-slate-600">{t.requestDesc}</p>
      <TextField
        label={t.reason}
        value={reason}
        placeholder={t.reasonPlaceholder}
        error={error}
        onChange={(v) => {
          setReason(v);
          if (error) setError(null);
        }}
      />
    </FinModal>
  );
}

/** CEO duyệt / từ chối: xem người xin, lúc xin, lý do; ghi chú bắt buộc khi từ chối. */
function DecideDialog({ row, t, when, onClose }: { row: PeriodCloseRow; t: FinMessages["locks"]; when: (iso: string | null) => string; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { run, busy } = useFinanceAction();
  const month = monthLabel(row.month);
  const p = row.pending;
  if (!p) return null;
  async function approve() {
    const ok = await run(() => approveReopenFinPeriod(p!.id, note), fmt(t.approvedOk, { month }));
    if (ok !== null) onClose();
  }
  async function reject() {
    if (normalizeDecisionNote(note, true) === undefined) {
      setError(t.noteRequired);
      return;
    }
    const ok = await run(() => rejectReopenFinPeriod(p!.id, note), fmt(t.rejectedOk, { month }));
    if (ok !== null) onClose();
  }
  return (
    <FinModal
      open
      title={fmt(t.decideTitle, { month })}
      onClose={onClose}
      busy={busy}
      width={560}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={BTN_GHOST}>
            {t.cancel}
          </button>
          <button type="button" onClick={reject} disabled={busy} className={BTN_DANGER}>
            {t.reject}
          </button>
          <button type="button" onClick={approve} disabled={busy} className={OS_ACTION_CLASS}>
            {busy ? t.saving : t.approve}
          </button>
        </>
      }
    >
      <dl className="mb-3 grid grid-cols-1 gap-2 text-[12px] sm:grid-cols-2">
        <div>
          <dt className="text-[11px] text-slate-500">{t.requestedBy}</dt>
          <dd className="text-slate-800">{p.requesterName}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-slate-500">{t.requestedAt}</dt>
          <dd className="text-slate-800">{when(p.requestedAt)}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-[11px] text-slate-500">{t.requestReason}</dt>
          <dd className="whitespace-pre-wrap break-words text-slate-800">{p.reason}</dd>
        </div>
      </dl>
      <TextField
        label={t.note}
        value={note}
        placeholder={t.notePlaceholder}
        error={error}
        onChange={(v) => {
          setNote(v);
          if (error) setError(null);
        }}
      />
    </FinModal>
  );
}

const ACTION_TONE: Record<string, StatusTone> = { LOCK: "red", UNLOCK: "yellow", REQUEST: "blue", APPROVE: "green", REJECT: "gray" };

function LogPanel({ logs, t, when }: { logs: PeriodLogRow[]; t: FinMessages["locks"]; when: (iso: string | null) => string }) {
  const label = (a: string) =>
    ({ LOCK: t.actionLOCK, UNLOCK: t.actionUNLOCK, REQUEST: t.actionREQUEST, APPROVE: t.actionAPPROVE, REJECT: t.actionREJECT })[a] ?? a;
  const columns: V4Column<PeriodLogRow>[] = [
    { key: "time", header: t.logTime, cell: (r) => when(r.createdAt) },
    { key: "month", header: t.month, cell: (r) => <span className="font-semibold">{monthLabel(r.month)}</span> },
    { key: "action", header: t.logAction, cell: (r) => <StatusChip label={label(r.action)} tone={ACTION_TONE[r.action] ?? "gray"} /> },
    { key: "actor", header: t.logActor, cell: (r) => r.actorName },
    { key: "open", header: t.logOpenItems, num: true, cell: (r) => (r.openItems === null ? "—" : r.openItems) },
    { key: "reason", header: t.logReason, className: "min-w-[220px] whitespace-pre-wrap break-words", cell: (r) => r.reason ?? "—" },
  ];
  return (
    <V4Panel title={t.logTitle} subtitle={t.logSubtitle}>
      {logs.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-slate-600">{t.logEmpty}</p>
      ) : (
        <V4Table columns={columns} rows={logs} rowKey={(r) => r.id} ariaLabel={t.logTitle} />
      )}
    </V4Panel>
  );
}
