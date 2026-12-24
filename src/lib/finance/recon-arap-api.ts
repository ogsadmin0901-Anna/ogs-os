// Dạng JSON trả ra của API 2 tab Bank Reconciliation (OGS-250: bảng A dòng khớp) + AR & AP Tracker (OGS-202) — THUẦN, snake_case như các API v1 khác. Tiền là số
// nguyên ₫, ngày "YYYY-MM-DD". Test: recon-arap-api.test.ts.

import type { AgingView } from "@/lib/finance/finance-formulas";
import { MATCH_STATUS, type MatchRow } from "@/lib/finance/bank-sheet06-model";

export interface MatRowApi {
  match_id: string;
  bank_txn_id: string;
  doc_type: string;
  doc_id: string;
  amount_matched: number;
  /** MATCHED ("Khớp") | UNMATCHED ("Chưa khớp"). */
  line_status: string;
}

/** 1 dòng khớp (bảng A sheet 06 — OGS-250): Match_ID, Bank_Txn_ID, Doc Type, Doc_ID, Amount matched, Line Status. */
export function matRowApiDto(r: MatchRow): MatRowApi {
  return {
    match_id: r.code,
    bank_txn_id: r.bankCode,
    doc_type: r.docType,
    doc_id: r.docCode,
    amount_matched: r.amount,
    line_status: r.lineStatus === MATCH_STATUS.MATCHED ? "MATCHED" : "UNMATCHED",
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

/** bank_count = số giao dịch NH có trong các dòng; truncated luôn false (OGS-250 đọc đủ dòng — giữ trường cho bên gọi cũ). */
export function reconciliationApiDto(f: { from: string; to: string; status: string | null }, rows: readonly MatchRow[]): ReconciliationApi {
  return { from: f.from, to: f.to, line_status: f.status, bank_count: new Set(rows.map((r) => r.bankId)).size, truncated: false, rows: rows.map(matRowApiDto) };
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
