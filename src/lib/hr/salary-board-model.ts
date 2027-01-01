// Tab 6 "Lương & phúc lợi" (OGS-422) — logic THUẦN (test ở salary-board-model.test.ts). Dùng ở server (salary-server.ts, hr-salary action)
// và client (bảng lương, khu chính sách / tỷ lệ BH, xuất Excel). Không đọc DB.
//
// Trạng thái TỰ TÍNH theo ngày hiệu lực (không lưu, không có bước duyệt):
//   Sắp áp dụng = ngày hiệu lực > hôm nay · Đang áp dụng = ngày ≤ hôm nay và mới nhất · Hết hiệu lực = cũ hơn bản đang áp dụng.
//   Trùng ngày hiệu lực: bản tạo sau thắng, bản trước là Hết hiệu lực (kể cả khi cả hai còn ở tương lai).

import { foldText } from "@/lib/hr/hr-model";

export const SALARY_POLICY_TYPES = ["THIRTEENTH_MONTH", "BENEFIT", "INCENTIVE"] as const;
export type SalaryPolicyType = (typeof SALARY_POLICY_TYPES)[number];

export const INSURANCE_KINDS = ["BHXH", "BHYT", "BHTN"] as const;
export type InsuranceKind = (typeof INSURANCE_KINDS)[number];

export const POLICY_CONTENT_MAX = 10_000;
export const BONUS_NOTE_MAX = 200;
/** Tỷ lệ BH tối đa (%). */
export const RATE_MAX = 100;

export const isPolicyType = (v: unknown): v is SalaryPolicyType => SALARY_POLICY_TYPES.includes(v as SalaryPolicyType);
export const isInsuranceKind = (v: unknown): v is InsuranceKind => INSURANCE_KINDS.includes(v as InsuranceKind);

// ---------- Trạng thái theo ngày hiệu lực ----------

export type VersionStatus = "current" | "upcoming" | "past";

export interface VersionLike {
  id: string;
  /** "YYYY-MM-DD" */
  effectiveDate: string;
  /** ISO thời điểm tạo — trùng ngày hiệu lực thì bản tạo sau thắng. */
  createdAt: string;
}

/** Mới nhất trên cùng: ngày hiệu lực giảm dần, trùng ngày → tạo sau trước. */
export function sortVersions<T extends VersionLike>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) =>
    a.effectiveDate === b.effectiveDate ? b.createdAt.localeCompare(a.createdAt) : b.effectiveDate.localeCompare(a.effectiveDate),
  );
}

/** Trạng thái từng bản (id → trạng thái). */
export function versionStatuses<T extends VersionLike>(rows: readonly T[], today: string): Map<string, VersionStatus> {
  const out = new Map<string, VersionStatus>();
  const seenDates = new Set<string>();
  let currentFound = false;
  for (const r of sortVersions(rows)) {
    // Đã có bản tạo sau cùng ngày → bản này bị thay, Hết hiệu lực.
    const superseded = seenDates.has(r.effectiveDate);
    seenDates.add(r.effectiveDate);
    if (superseded) out.set(r.id, "past");
    else if (r.effectiveDate > today) out.set(r.id, "upcoming");
    else if (!currentFound) {
      currentFound = true;
      out.set(r.id, "current");
    } else out.set(r.id, "past");
  }
  return out;
}

/** Bản đang áp dụng (ngày ≤ hôm nay, mới nhất; trùng ngày → tạo sau). Không có → null. */
export function currentVersion<T extends VersionLike>(rows: readonly T[], today: string): T | null {
  return sortVersions(rows.filter((r) => r.effectiveDate <= today))[0] ?? null;
}

/** Bản sắp áp dụng gần nhất (ngày > hôm nay nhỏ nhất; trùng ngày → tạo sau). Không có → null. */
export function nextUpcomingVersion<T extends VersionLike>(rows: readonly T[], today: string): T | null {
  const upcoming = sortVersions(rows.filter((r) => r.effectiveDate > today));
  if (upcoming.length === 0) return null;
  const earliest = upcoming[upcoming.length - 1].effectiveDate;
  return upcoming.find((r) => r.effectiveDate === earliest) ?? null;
}

/** Bảng lương lấy mức đang áp dụng; chưa có thì lấy mức sắp áp dụng gần nhất. */
export function boardPick<T extends VersionLike>(rows: readonly T[], today: string): { row: T; status: "current" | "upcoming" } | null {
  const current = currentVersion(rows, today);
  if (current) return { row: current, status: "current" };
  const next = nextUpcomingVersion(rows, today);
  return next ? { row: next, status: "upcoming" } : null;
}

/** Nhóm các bản theo trạng thái (để hiện bản đang áp dụng + sắp áp dụng + các bản cũ). */
export function groupVersions<T extends VersionLike>(rows: readonly T[], today: string): { current: T | null; upcoming: T[]; past: T[] } {
  const statuses = versionStatuses(rows, today);
  const sorted = sortVersions(rows);
  return {
    current: sorted.find((r) => statuses.get(r.id) === "current") ?? null,
    upcoming: sorted.filter((r) => statuses.get(r.id) === "upcoming"),
    past: sorted.filter((r) => statuses.get(r.id) === "past"),
  };
}

// ---------- Tỷ lệ bảo hiểm ----------

/**
 * Ô tỷ lệ (%) người dùng gõ ("8", "8.5", "8,5", " 17,50 ") → số, tối đa 2 chữ số lẻ, 0–100. Rỗng / chữ / âm / quá 100 → null.
 */
export function parseRate(value: unknown): number | null {
  if (typeof value === "number") {
    const ok = Number.isFinite(value) && value >= 0 && value <= RATE_MAX && Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
    return ok ? Math.round(value * 100) / 100 : null;
  }
  if (typeof value !== "string") return null;
  const raw = value.trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw)) return null;
  const n = Number(raw);
  return n <= RATE_MAX ? n : null;
}

export interface InsuranceAmount {
  employee: number;
  employer: number;
}

/** Mức lương đóng BH × tỷ lệ (làm tròn tới đồng). Thiếu mức đóng hoặc tỷ lệ → null ("Chưa có dữ liệu"). */
export function insuranceAmountOf(
  insuranceSalary: number | null | undefined,
  rate: { employeeRate: number; employerRate: number } | null | undefined,
): InsuranceAmount | null {
  if (insuranceSalary == null || !rate) return null;
  return {
    employee: Math.round((insuranceSalary * rate.employeeRate) / 100),
    employer: Math.round((insuranceSalary * rate.employerRate) / 100),
  };
}

export interface InsuranceRateView extends VersionLike {
  kind: InsuranceKind;
  /** % phần người lao động. */
  employeeRate: number;
  /** % phần công ty. */
  employerRate: number;
  createdByName: string | null;
}

/** Tỷ lệ đang áp dụng của từng loại (loại chưa có → null). */
export function currentRates(rates: readonly InsuranceRateView[], today: string): Record<InsuranceKind, InsuranceRateView | null> {
  return Object.fromEntries(
    INSURANCE_KINDS.map((kind) => [kind, currentVersion(rates.filter((r) => r.kind === kind), today)]),
  ) as Record<InsuranceKind, InsuranceRateView | null>;
}

// ---------- Chính sách ----------

export interface SalaryPolicyView extends VersionLike {
  type: SalaryPolicyType;
  content: string;
  createdByName: string | null;
}

// ---------- Bảng lương ----------

/** Dòng lương tối thiểu để dựng bảng (đã đổi ngày hiệu lực sang effectiveDate). */
export interface BoardSalaryInput extends VersionLike {
  baseSalary: number;
  phoneAllowance: number;
  travelAllowance: number;
  mealAllowance: number;
  bonusAmount: number | null;
  bonusNote: string | null;
}

export interface BoardEmployeeInput {
  id: string;
  code: string | null;
  fullName: string;
  /** Role = chức danh trong hồ sơ (OGS-422 Q1). */
  jobTitleName: string | null;
}

export interface SalaryBoardRow {
  employeeId: string;
  code: string | null;
  fullName: string;
  role: string | null;
  /** null = chưa có mức lương nào → các ô tiền "Chưa có dữ liệu". */
  effectiveDate: string | null;
  status: "current" | "upcoming" | null;
  baseSalary: number | null;
  /** Tổng 3 phụ cấp (điện thoại + di chuyển + cơm). */
  allowance: number | null;
  bonusAmount: number | null;
  bonusNote: string | null;
  /** Mỗi loại BH: null = thiếu mức đóng BH hoặc thiếu tỷ lệ. */
  insurance: Record<InsuranceKind, InsuranceAmount | null>;
}

export function buildBoardRow(
  employee: BoardEmployeeInput,
  salaries: readonly BoardSalaryInput[],
  insuranceSalary: number | null,
  rates: Record<InsuranceKind, InsuranceRateView | null>,
  today: string,
): SalaryBoardRow {
  const pick = boardPick(salaries, today);
  const row = pick?.row ?? null;
  return {
    employeeId: employee.id,
    code: employee.code,
    fullName: employee.fullName,
    role: employee.jobTitleName,
    effectiveDate: row?.effectiveDate ?? null,
    status: pick?.status ?? null,
    baseSalary: row ? row.baseSalary : null,
    allowance: row ? row.phoneAllowance + row.travelAllowance + row.mealAllowance : null,
    bonusAmount: row?.bonusAmount ?? null,
    bonusNote: row?.bonusNote ?? null,
    insurance: Object.fromEntries(INSURANCE_KINDS.map((k) => [k, insuranceAmountOf(insuranceSalary, rates[k])])) as Record<
      InsuranceKind,
      InsuranceAmount | null
    >,
  };
}

/** Ô tìm: theo tên / mã NV, không phân biệt dấu / hoa thường. */
export function filterBoardRows<T extends { fullName: string; code: string | null }>(rows: readonly T[], query: string | null | undefined): T[] {
  const q = foldText((query ?? "").trim());
  if (!q) return [...rows];
  return rows.filter((r) => foldText(`${r.fullName} ${r.code ?? ""}`).includes(q));
}

/** Dữ liệu tab 6 trả về client — CHỈ sau khi máy chủ đã kiểm quyền lương. */
export interface SalaryBoardData {
  today: string;
  rows: SalaryBoardRow[];
  policies: SalaryPolicyView[];
  rates: InsuranceRateView[];
}
