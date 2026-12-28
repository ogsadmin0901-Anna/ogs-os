import { RADAR_ROLE_KEYS, radarScenarioInputsSchema, radarSettingsInputSchema, type RadarRoleKey, type RadarRoleMapping } from "@/lib/ceo/radar-model";
import { daysOfMonth, isWorkDay } from "@/lib/attendance/attendance-rules-model";

// Tab 6 «Nhân sự & Năng lực» của CEO Command Center (OGS-343) — luật THUẦN (không DB, không giờ hệ thống: "hôm nay" do người gọi truyền).
// Test: people-model.test.ts. Đọc DB + kiểm quyền ở people-server.ts. Màn CHỈ XEM, chỉ ĐẾM NGƯỜI — không có số tiền / lương nào trong dữ
// liệu trả về (spec AC2: không đọc bảng lương; kịch bản Base chỉ lấy số người theo vai, bỏ lương gross).
//
// Nguồn số (spec v2 mục 6):
//  - Vai (Role): bảng gán vai của Cài đặt Radar (Tab 1) — mỗi vai = Cấp bậc và / hoặc Chức danh trong hồ sơ nhân sự. 3 vai Manager (Manager 1,
//    Manager 2 / Senior, Manager bổ sung) gộp 1 dòng «Manager» như mockup.
//  - Actual: nhân viên đang làm (Thử việc / Đang làm, không phải tài khoản hệ thống) khớp vai — mỗi người vào đúng 1 vai (roleKeyOfEmployee).
//  - Budget: số người theo vai của kịch bản Base (PLAN_DEFAULT_SCENARIO) cùng năm với kỳ. Chưa có kịch bản → «Chưa có dữ liệu».
//  - Trạng thái: Actual < Budget → «Thiếu N»; Actual ≥ Budget → «Ổn»; không có Budget → «Chưa đủ dữ liệu». Không xét OT cao.
//  - OT: cộng các tháng của kỳ, mỗi tháng = báo cáo Chấm công & OT «Tất cả bộ phận» của trang /attendance (ot-server.ts otMonthReports).
//  - Chuyên cần: Σ Công thực tế ÷ Σ Công chuẩn (Quy tắc tính công) của các tháng đã tới trong kỳ; tháng hiện tại chỉ tính công chuẩn tới hôm
//    nay. Freelancer (Loại nhân sự) và hồ sơ chưa có tài khoản (không chấm công được) không tính. Kỳ không có chấm công → «Chưa có dữ liệu».
//  - Capacity, FTE, Workload, Nghỉ phép: chưa có nguồn → «Chưa có dữ liệu» (không có số giả).

// ---------- Vai ----------

export const PEOPLE_ROLE_GROUPS = ["manager", "seniorExec", "juniorExec", "intern", "finance", "ceo"] as const;
export type PeopleRoleGroup = (typeof PEOPLE_ROLE_GROUPS)[number];

const GROUP_OF: Record<RadarRoleKey, PeopleRoleGroup> = {
  manager1: "manager",
  manager2: "manager",
  managerExtra: "manager",
  seniorExec: "seniorExec",
  juniorExec: "juniorExec",
  intern: "intern",
  finance: "finance",
  ceo: "ceo",
};

export const peopleGroupOf = (k: RadarRoleKey): PeopleRoleGroup => GROUP_OF[k];

const emptyMapping = (): RadarRoleMapping =>
  Object.fromEntries(RADAR_ROLE_KEYS.map((k) => [k, { levelId: null, jobTitleId: null }])) as RadarRoleMapping;

/** Ô roleMapping (JSON) của Cài đặt Radar → bảng gán vai; chưa có dòng / hỏng → chưa gán vai nào. */
export function roleMappingOf(raw: unknown): RadarRoleMapping {
  const r = radarSettingsInputSchema.shape.roleMapping.safeParse(raw);
  return r.success ? (r.data as RadarRoleMapping) : emptyMapping();
}

const isMapped = (m: { levelId: string | null; jobTitleId: string | null }) => !!m.levelId || !!m.jobTitleId;

/**
 * Vai của 1 nhân viên: vai có ít nhất 1 ô (Cấp bậc / Chức danh) đã gán và MỌI ô đã gán đều trùng hồ sơ. Khớp nhiều vai → vai gán đủ 2 ô
 * trước (khớp chặt hơn), cùng mức thì theo thứ tự vai của Cài đặt Radar — mỗi người chỉ đếm vào 1 vai. Không khớp vai nào → null.
 */
export function roleKeyOfEmployee(emp: { levelId: string | null; jobTitleId: string | null }, mapping: RadarRoleMapping): RadarRoleKey | null {
  let best: RadarRoleKey | null = null;
  let bestScore = 0;
  for (const k of RADAR_ROLE_KEYS) {
    const m = mapping[k];
    if (!isMapped(m)) continue;
    if (m.levelId && m.levelId !== emp.levelId) continue;
    if (m.jobTitleId && m.jobTitleId !== emp.jobTitleId) continue;
    const score = (m.levelId ? 1 : 0) + (m.jobTitleId ? 1 : 0);
    if (score > bestScore) {
      best = k;
      bestScore = score;
    }
  }
  return best;
}

/** Các nhóm vai đã gán trong Cài đặt Radar (ít nhất 1 vai con có Cấp bậc / Chức danh), đúng thứ tự mockup. */
export function mappedGroups(mapping: RadarRoleMapping): PeopleRoleGroup[] {
  const set = new Set(RADAR_ROLE_KEYS.filter((k) => isMapped(mapping[k])).map(peopleGroupOf));
  return PEOPLE_ROLE_GROUPS.filter((g) => set.has(g));
}

/**
 * Số người theo vai của kịch bản Base (ô inputs JSON) — CHỈ lấy số người, bỏ lương gross / trọng số commission. Chưa có kịch bản / dữ liệu
 * hỏng → null («Chưa có dữ liệu»; không lấy số giả mặc định).
 */
export function scenarioRoleCounts(raw: unknown): Record<RadarRoleKey, number> | null {
  const r = radarScenarioInputsSchema.safeParse(raw);
  if (!r.success) return null;
  return Object.fromEntries(RADAR_ROLE_KEYS.map((k) => [k, r.data.roles[k].count])) as Record<RadarRoleKey, number>;
}

export type PeopleRoleStatus = { kind: "short"; missing: number } | { kind: "ok" } | { kind: "noData" };

/** Trạng thái theo vai (spec mục 6): Actual < Budget → Thiếu N; Actual ≥ Budget → Ổn; không có Budget → Chưa đủ dữ liệu. */
export function roleStatusOf(actual: number, budget: number | null): PeopleRoleStatus {
  if (budget === null) return { kind: "noData" };
  return actual < budget ? { kind: "short", missing: budget - actual } : { kind: "ok" };
}

// ---------- OT ----------

export interface PeopleOtMonth {
  approvedHours: number;
  pendingHours: number;
  pendingCount: number;
}

const toCents = (h: number) => Math.round(h * 100);

/** Cộng dồn OT các tháng của kỳ (theo phần trăm giờ — không lệch số lẻ như báo cáo OT). */
export function sumOtMonths(months: readonly PeopleOtMonth[]): PeopleOtMonth {
  let approved = 0;
  let pending = 0;
  let count = 0;
  for (const m of months) {
    approved += toCents(m.approvedHours);
    pending += toCents(m.pendingHours);
    count += m.pendingCount;
  }
  return { approvedHours: approved / 100, pendingHours: pending / 100, pendingCount: count };
}

// ---------- Chuyên cần ----------

/** Loại nhân sự Freelancer (danh mục Nhân sự, SEED_EMPLOYEE_TYPES) — không tính ngày công chuẩn của nhân viên toàn thời gian. */
export function isFreelancerType(name: string | null | undefined): boolean {
  const v = (name ?? "").trim().toLowerCase();
  return v === "freelancer" || v === "cộng tác viên"; // i18n-ignore — so khớp tên danh mục
}

/** Người được tính chuyên cần: có tài khoản (mới chấm công được) và không phải Freelancer. */
export function countsForAttendance(emp: { userId: string | null; employeeTypeName: string | null }): boolean {
  return !!emp.userId && !isFreelancerType(emp.employeeTypeName);
}

/** Các tháng "YYYY-MM" của kỳ đã tới (≤ tháng của hôm nay) — tháng chưa tới không có ngày phải có mặt. */
export function attendanceMonths(months: readonly string[], today: string): string[] {
  const cur = today.slice(0, 7);
  return months.filter((m) => m <= cur);
}

/** Công chuẩn của tháng tính tới hết hôm nay (ngày làm việc trong tuần, trừ lễ đã xác nhận) — tháng hiện tại chưa hết. */
export function standardDaysUntil(period: string, today: string, workWeekdays: readonly number[], holidays: ReadonlySet<string>): number {
  return daysOfMonth(Number(period.slice(0, 4)), Number(period.slice(5, 7))).filter((d) => d <= today && isWorkDay(d, workWeekdays, holidays)).length;
}

/** Chuyên cần (%) = Σ công thực tế ÷ Σ công chuẩn. Không có công chuẩn hoặc không có ngày chấm công nào → null («Chưa có dữ liệu»). */
export function attendancePct(cells: readonly { std: number | null; worked: number | null }[]): number | null {
  let std = 0;
  let worked = 0;
  for (const c of cells) {
    if (c.std === null || c.worked === null || !Number.isFinite(c.std) || !Number.isFinite(c.worked)) continue;
    std += c.std;
    worked += c.worked;
  }
  if (std <= 0 || worked <= 0) return null;
  return Math.min((worked / std) * 100, 100);
}

// ---------- Dữ liệu màn ----------

export interface PeopleRoleRow {
  group: PeopleRoleGroup;
  actual: number;
  /** null = kỳ chưa có kịch bản Base («Chưa có dữ liệu»). */
  budget: number | null;
  status: PeopleRoleStatus;
}

/** Số của Tab 6 gửi xuống trình duyệt — chỉ số người / giờ / %, KHÔNG có tiền, tên hay mã nhân viên. */
export interface PeopleView {
  /** Năm của kịch bản Base dùng làm Budget. */
  budgetYear: number;
  hasBudget: boolean;
  headcount: { actual: number; budget: number | null; pct: number | null };
  /** Tổng vị trí còn thiếu so với plan (các vai đã gán); null khi chưa có Budget. */
  shortage: number | null;
  /** Các vai đã gán trong Cài đặt Radar, thứ tự mockup. Rỗng = chưa gán vai nào. */
  roles: PeopleRoleRow[];
  /** Nhóm vai chưa gán Cấp bậc / Chức danh. */
  unmappedGroups: PeopleRoleGroup[];
  /** Nhân viên đang làm không khớp vai nào. */
  unassigned: number;
  ot: PeopleOtMonth & { months: number };
  /** Chuyên cần (%); null = Chưa có dữ liệu. */
  attendancePct: number | null;
}

export interface PeopleViewInput {
  year: number;
  mapping: RadarRoleMapping;
  /** null = kỳ chưa có kịch bản Base. */
  budgetCounts: Record<RadarRoleKey, number> | null;
  /** Nhân viên đang làm (không có tài khoản hệ thống). */
  employees: readonly { levelId: string | null; jobTitleId: string | null }[];
  otMonths: readonly PeopleOtMonth[];
  attendanceCells: readonly { std: number | null; worked: number | null }[];
}

export function buildPeopleView(input: PeopleViewInput): PeopleView {
  const actualBy = new Map<PeopleRoleGroup, number>();
  let unassigned = 0;
  for (const e of input.employees) {
    const k = roleKeyOfEmployee(e, input.mapping);
    if (!k) unassigned++;
    else actualBy.set(peopleGroupOf(k), (actualBy.get(peopleGroupOf(k)) ?? 0) + 1);
  }
  const budgetBy = new Map<PeopleRoleGroup, number>();
  if (input.budgetCounts) for (const k of RADAR_ROLE_KEYS) budgetBy.set(peopleGroupOf(k), (budgetBy.get(peopleGroupOf(k)) ?? 0) + input.budgetCounts[k]);
  const groups = mappedGroups(input.mapping);
  const roles: PeopleRoleRow[] = groups.map((group) => {
    const actual = actualBy.get(group) ?? 0;
    const budget = input.budgetCounts ? (budgetBy.get(group) ?? 0) : null;
    return { group, actual, budget, status: roleStatusOf(actual, budget) };
  });
  // KPI Headcount + banner = tổng cột Actual / tổng cột Budget của bảng (chỉ vai đã gán, chỉ người khớp vai) — spec mục 6, AC8.
  const actual = roles.reduce((s, r) => s + r.actual, 0);
  const budget = input.budgetCounts ? roles.reduce((s, r) => s + (r.budget ?? 0), 0) : null;
  const ot = sumOtMonths(input.otMonths);
  return {
    budgetYear: input.year,
    hasBudget: input.budgetCounts !== null,
    headcount: { actual, budget, pct: budget !== null && budget > 0 ? (actual / budget) * 100 : null },
    shortage: input.budgetCounts ? roles.reduce((s, r) => s + (r.status.kind === "short" ? r.status.missing : 0), 0) : null,
    roles,
    unmappedGroups: PEOPLE_ROLE_GROUPS.filter((g) => !groups.includes(g)),
    unassigned,
    ot: { ...ot, months: input.otMonths.length },
    attendancePct: attendancePct(input.attendanceCells),
  };
}

/** Bề rộng thanh tiến độ (0–100%). */
export const barWidth = (pct: number | null): number => (pct === null || !Number.isFinite(pct) ? 0 : Math.min(Math.max(pct, 0), 100));
