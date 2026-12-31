// OGS-405 — Tab 6 "Phải thu & Phải trả" của /finance (FIN Studio V4): luật THUẦN dùng chung màn hình (recon-arap-tabs.tsx) + file Xuất CSV /
// Excel (finance-export.ts). Không DB, không giờ hệ thống. Test: arap-tab-model.test.ts.
//  - Số liệu (Còn nợ, khoảng tuổi nợ, sắp đến hạn) đến từ buildArApAging (finance-queries.ts) — cùng hàm với Tổng quan + CEO. File này chỉ
//    lọc / cộng / sắp cột, KHÔNG tính lại công nợ.
//  - Ngày báo cáo (?asof=YYYY-MM-DD, mặc định hôm nay) · Trạng thái (?status= — 4 cảnh báo) · NCC (?vendor=, chỉ AP) · ô tìm (?q=).
//  - Bảng ĐÚNG 8 cột: Client/NCC | Nội dung | Hạn | Số ngày quá hạn | Còn nợ | PIC | Cảnh báo | Mã chứng từ (cuối).
//  - 7 KPI: Tổng còn nợ · Chưa đến hạn · Quá hạn 1–30 · 31–60 · trên 60 · Không có hạn · Sắp đến hạn (≤ 7 ngày, nằm trong Chưa đến hạn).

import { summarizeAging, type AgingBucket, type AgingRow, type AgingSummary } from "@/lib/finance/finance-formulas";

// Không import finance-filter-model (file đó import ARAP_ALERTS từ đây) — 2 hàm nhỏ dưới giữ đúng luật của finance-filter-model.ts.
/** = FIN_NONE ("Không gắn"). */
const NONE = "none";
const isYmd = (v: unknown): v is string => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const y = Number(v.slice(0, 4));
  const d = new Date(`${v}T00:00:00.000Z`);
  return y >= 2000 && y <= 2100 && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
/** id → đúng id; "none" → dòng không có; null → mọi dòng (như scopeValueMatches). */
const partyMatches = (filter: string | null, value: string | null) => (!filter ? true : filter === NONE ? !value : value === filter);

export type ArApSide = "ar" | "ap";

/** Cảnh báo của 1 khoản (tính từ số liệu, không theo Status): Quá hạn · Sắp đến hạn · Thu (Trả) một phần · Không có hạn. */
export const ARAP_ALERTS = ["OVERDUE", "DUE_SOON", "PARTIAL", "NO_DUE"] as const;
export type ArApAlert = (typeof ARAP_ALERTS)[number];

export function isArApAlert(v: unknown): v is ArApAlert {
  return typeof v === "string" && (ARAP_ALERTS as readonly string[]).includes(v);
}

/** Các cảnh báo của 1 dòng (có thể nhiều, vd Quá hạn + Thu một phần), đúng thứ tự ARAP_ALERTS. */
export function alertsOf(row: AgingRow): ArApAlert[] {
  const out: ArApAlert[] = [];
  if (row.daysOverdue > 0) out.push("OVERDUE");
  if (row.dueSoon) out.push("DUE_SOON");
  if ((row.detail?.allocated ?? 0) > 0) out.push("PARTIAL");
  if (row.dueDate === null) out.push("NO_DUE");
  return out;
}

/** ?asof= hợp lệ ("YYYY-MM-DD" có thật) → ngày đó; thiếu / sai → hôm nay. */
export function parseAsOf(raw: unknown, today: string): string {
  return isYmd(raw) ? raw : today;
}

/** Ô tìm: tối đa 100 ký tự, bỏ khoảng trắng 2 đầu. */
export function cleanArApQuery(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().slice(0, 100) : "";
}

export interface ArApTableFilter {
  status: ArApAlert | null;
  /** AP: id nhà cung cấp | "none" (không có NCC) | null (tất cả). AR không dùng (lọc khách = ô Client của thanh lọc). */
  vendor: string | null;
  q: string;
}

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();

/** Ô tìm khớp tên Client / NCC, nội dung, mã chứng từ, PIC (không phân biệt hoa thường / dấu). */
export function arapSearchMatches(q: string, row: AgingRow): boolean {
  const needle = norm(q.trim());
  if (!needle) return true;
  const d = row.detail;
  return [row.code, row.label, d?.party, d?.content, d?.pic].some((v) => !!v && norm(v).includes(needle));
}

/** Lọc dòng theo Trạng thái (cảnh báo), NCC (chỉ AP), ô tìm — dùng chung bảng, KPI và file xuất. */
export function filterArApRows(rows: readonly AgingRow[], f: ArApTableFilter, side: ArApSide): AgingRow[] {
  return rows.filter(
    (r) =>
      (!f.status || alertsOf(r).includes(f.status)) &&
      (side !== "ap" || partyMatches(f.vendor, r.detail?.partyId ?? null)) &&
      arapSearchMatches(f.q, r),
  );
}

/** Lựa chọn ô NCC (AP): nhà cung cấp có trong danh sách, theo tên; có khoản không có NCC → thêm "none" (chữ do giao diện đặt). */
export function vendorOptionsOf(rows: readonly AgingRow[]): { value: string; label: string }[] {
  const by = new Map<string, string>();
  let none = false;
  for (const r of rows) {
    const id = r.detail?.partyId;
    if (id) by.set(id, r.detail?.party ?? id);
    else none = true;
  }
  const list = [...by.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, "vi"));
  return none ? [...list, { value: NONE, label: "" }] : list;
}

// ---------- KPI ----------

/** 7 KPI đúng thứ tự thẻ. Chữ: messages components.finance.arapV4.kpi.<key>. */
export const ARAP_KPI_KEYS = ["total", "NOT_DUE", "OVERDUE_1_30", "OVERDUE_31_60", "OVERDUE_60_PLUS", "NO_DUE_DATE", "dueSoon"] as const;
export type ArApKpiKey = (typeof ARAP_KPI_KEYS)[number];

export interface ArApKpi {
  key: ArApKpiKey;
  total: number;
  count: number;
}

/** 7 KPI của 1 nhóm dòng (đã lọc). Tổng 5 khoảng = Tổng còn nợ; Sắp đến hạn là phần của Chưa đến hạn (không cộng thêm). */
export function arapKpis(rows: readonly AgingRow[]): ArApKpi[] {
  const s: AgingSummary = summarizeAging(rows);
  const bucket = (key: AgingBucket) => s.buckets.find((b) => b.key === key) ?? { total: 0, count: 0 };
  return ARAP_KPI_KEYS.map((key) => {
    if (key === "total") return { key, total: s.total, count: rows.length };
    if (key === "dueSoon") return { key, ...s.dueSoon };
    const b = bucket(key);
    return { key, total: b.total, count: b.count };
  });
}

// ---------- Bảng 8 cột + file xuất ----------

/** ĐÚNG 8 cột, Mã chứng từ cuối. Chữ: messages components.finance.arapV4.col.<key> (AR: party = Client, AP: party = NCC). */
export const ARAP_TABLE_COLUMNS = ["party", "content", "due", "daysOverdue", "outstanding", "pic", "alert", "code"] as const;
export type ArApTableColumn = (typeof ARAP_TABLE_COLUMNS)[number];

/** Số ngày quá hạn: ghi số khi > 0, còn lại để trống (null). */
export function daysOverdueCell(row: Pick<AgingRow, "daysOverdue">): number | null {
  return row.daysOverdue > 0 ? row.daysOverdue : null;
}

/**
 * Giá trị 8 cột của 1 dòng cho file xuất (đúng thứ tự ARAP_TABLE_COLUMNS): ngày "YYYY-MM-DD", tiền số nguyên, trống = null.
 * `alertText` = chữ các cảnh báo (giao diện / ngôn ngữ người xuất).
 */
export function arapBaseValues(row: AgingRow, alertText: (a: ArApAlert) => string): (string | number | null)[] {
  const d = row.detail;
  return [
    d?.party ?? null,
    d?.content ?? null,
    row.dueDate,
    daysOverdueCell(row),
    row.outstanding,
    d?.pic ?? null,
    alertsOf(row).map(alertText).join(", ") || null,
    row.code,
  ];
}
