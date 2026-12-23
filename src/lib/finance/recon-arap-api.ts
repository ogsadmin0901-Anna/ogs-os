// Dạng JSON trả ra của API 2 tab Bank Reconciliation + AR & AP Tracker (OGS-202) — THUẦN, snake_case như các API v1 khác. Tiền là số
// nguyên ₫, ngày "YYYY-MM-DD". Test: recon-arap-api.test.ts.

import type { AgingView, MatRow } from "@/lib/finance/finance-formulas";

export interface MatRowApi {
  match_id: string | null;
  bank_txn_id: string;
  doc_type: "INVOICE" | "EXPENSE" | null;
  doc_id: string | null;
  amount_matched: number | null;
  line_status: string;
}

/** 1 dòng MAT — đúng 6 cột của bảng, đúng thứ tự (Match_ID, Bank_Txn_ID, Doc Type, Doc_ID, Amount matched, Line Status). */
export function matRowApiDto(r: MatRow): MatRowApi {
  return {
    match_id: r.matchId,
    bank_txn_id: r.bankCode,
    doc_type: r.docType,
    doc_id: r.docId,
    amount_matched: r.amount,
    line_status: r.lineStatus,
  };
}

export interface ReconciliationApi {
  from: string;
  to: string;
  line_status: string | null;
  bank_count: number;
  truncated: boolean;
  rows: MatRowApi[];
}

export function reconciliationApiDto(
  f: { from: string; to: string; status: string | null },
  view: { rows: readonly MatRow[]; bankCount: number; truncated: boolean },
): ReconciliationApi {
  return { from: f.from, to: f.to, line_status: f.status, bank_count: view.bankCount, truncated: view.truncated, rows: view.rows.map(matRowApiDto) };
}

export interface AgingApi {
  total: number;
  buckets: { key: string; total: number; count: number }[];
  items: {
    id: string;
    code: string;
    label: string | null;
    due_date: string | null;
    days_overdue: number;
    bucket: string;
    /** "red" | "orange" | null. */
    alert: string | null;
    outstanding: number;
  }[];
}

export function agingApiDto(v: AgingView): AgingApi {
  return {
    total: v.total,
    buckets: v.buckets.map((b) => ({ key: b.key, total: b.total, count: b.count })),
    items: v.rows.map((r) => ({
      id: r.id,
      code: r.code,
      label: r.label,
      due_date: r.dueDate,
      days_overdue: r.daysOverdue,
      bucket: r.bucket,
      alert: r.tone,
      outstanding: r.outstanding,
    })),
  };
}

export function arapApiDto(view: { asOf: string; ar: AgingView; ap: AgingView }): { as_of: string; ar: AgingApi; ap: AgingApi } {
  return { as_of: view.asOf, ar: agingApiDto(view.ar), ap: agingApiDto(view.ap) };
}
