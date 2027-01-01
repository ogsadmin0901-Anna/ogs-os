import { addDays, type Ymd } from "@/lib/calendar-time";
import { COMPANY_START_MONTH } from "@/lib/company-start";
import { countHeadcount } from "@/lib/hr/org-model";
import { withDescendants, type ContractTypeValue } from "@/lib/hr/hr-model";
import {
  currentContracts,
  daysBetween,
  PEOPLE_HOME_FIELDS,
  peopleHomeApiDto,
  type PeopleContractInput,
  type PeopleHome,
  type PeopleSection,
} from "@/lib/hr/people-home-model";
import {
  buildPnlReport,
  EMPTY_FILTERS,
  parsePeriodKey,
  pnlLineOfExpense,
  type PnlCell,
  type PnlExpenseFact,
  type PnlInvoiceFact,
} from "@/lib/finance/pnl-model";
import { countsAsRevenue } from "@/lib/finance/finance-catalog";

// People Studio V1 · Tab 1 Tổng quan (OGS-417). Luật THUẦN (không db), test: people-studio-model.test.ts. Đọc DB: people-home.ts
// (loadPeopleStudio) và people-payroll.ts (khối Chi phí nhân sự — chỉ người có quyền lương).
//  - Headcount = countHeadcount của tab 4 (chưa nghỉ việc, không Bot, mỗi người 1 lần theo phòng chính). Danh sách vào là
//    loadEmployeeRows (đã bỏ Bot bằng realEmployeeWhere của tab 3) → tổng khớp tab 3 / tab 4.
//  - Active employees = trạng thái "Đang làm" (không tính Thử việc) — đúng bộ lọc Trạng thái "Đang làm" của /hr/employees.
//  - Hợp đồng sắp hết hạn = HĐ hiện hành (latestContract, như cột Loại HĐ) hết hạn trong 30 ngày tới, kể cả hôm nay (G4).
//  - Target / plan headcount, capacity, ngưỡng quá tải, onboarding: CHƯA CÓ NƠI LƯU (G2) → null, màn hình ghi "Chưa có dữ liệu".
//  - Chi phí nhân sự / Doanh thu: đúng dòng của P&L FIN không lọc (buildPnlReport) trong tháng; thiếu 1 trong 2 → null (G1).

/** HĐ "sắp hết hạn": hết trong số ngày này tính từ hôm nay (PO chốt G4). */
export const CONTRACT_EXPIRING_DAYS = 30;
/** Số tháng của biểu đồ Nhân sự mới / nghỉ (kết thúc ở tháng đang lọc). */
export const JOIN_LEAVE_MONTHS = 6;
/** Số tháng cho chọn ở bộ lọc (lùi từ tháng hiện tại, không trước tháng công ty bắt đầu). */
export const MONTH_CHOICES = 24;

/** Bộ lọc trạng thái: tất cả đang làm (Thử việc + Đang làm) / chỉ Thử việc / chỉ Đang làm. Nghỉ việc không phải headcount. */
export const STUDIO_STATUS_FILTERS = ["all", "PROBATION", "ACTIVE"] as const;
export type StudioStatusFilter = (typeof STUDIO_STATUS_FILTERS)[number];

export interface PeopleStudioFilters {
  /** "YYYY-MM" — áp cho biểu đồ Nhân sự mới / nghỉ và khối Chi phí nhân sự. */
  month: string;
  /** Phòng chính (gồm phòng con); null = mọi phòng. */
  departmentId: string | null;
  status: StudioStatusFilter;
}

// ---------- Tháng ----------

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export const monthOfYmd = (ymd: Ymd): string => ymd.slice(0, 7);

/** Cộng / trừ tháng trên "YYYY-MM". */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/** Tháng cho chọn: tháng hiện tại lùi tối đa MONTH_CHOICES tháng, không trước tháng công ty bắt đầu. Mới trước. */
export function monthChoices(today: Ymd): string[] {
  const out: string[] = [];
  for (let month = monthOfYmd(today); out.length < MONTH_CHOICES && month >= COMPANY_START_MONTH; month = shiftMonth(month, -1)) out.push(month);
  return out.length ? out : [monthOfYmd(today)];
}

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? (v[0] ?? "") : (v ?? "")).trim();

/** ?month=&department=&status= → bộ lọc hợp lệ. Lạ / ngoài phạm vi → mặc định (tháng hiện tại, mọi phòng, tất cả). */
export function parsePeopleStudioFilters(
  params: Record<string, string | string[] | undefined>,
  today: Ymd,
  departmentIds: ReadonlySet<string>,
): PeopleStudioFilters {
  const rawMonth = first(params.month);
  const choices = monthChoices(today);
  const month = MONTH_RE.test(rawMonth) && choices.includes(rawMonth) ? rawMonth : choices[0];
  const rawDept = first(params.department);
  const rawStatus = first(params.status);
  return {
    month,
    departmentId: rawDept && departmentIds.has(rawDept) ? rawDept : null,
    status: (STUDIO_STATUS_FILTERS as readonly string[]).includes(rawStatus) ? (rawStatus as StudioStatusFilter) : "all",
  };
}

/** Chuỗi truy vấn của bộ lọc (bỏ giá trị mặc định). */
export function studioQuery(f: PeopleStudioFilters, today: Ymd): string {
  const p = new URLSearchParams();
  if (f.month !== monthOfYmd(today)) p.set("month", f.month);
  if (f.departmentId) p.set("department", f.departmentId);
  if (f.status !== "all") p.set("status", f.status);
  const s = p.toString();
  return s ? `?${s}` : "";
}

// ---------- Dữ liệu vào ----------

export interface StudioEmployeeInput {
  id: string;
  fullName: string;
  status: string;
  /** Phòng chính. */
  departmentId: string | null;
  jobTitleId: string | null;
  jobTitleName: string | null;
  /** Ngày vào làm "YYYY-MM-DD" (trống = ""). */
  startDate: string;
  /** Ngày nghỉ việc "YYYY-MM-DD" — ngày ghi ở nút Nghỉ việc, hồ sơ cũ lấy ngày đổi trạng thái trong lịch sử; null = chưa nghỉ / không rõ. */
  resignedOn: Ymd | null;
}

export interface StudioDepartmentInput {
  id: string;
  name: string;
  parentId: string | null;
  isActive: boolean;
}

export interface StudioOffboardingInput {
  employeeId: string;
  /** Số mục checklist nghỉ việc đã xong / tổng. */
  done: number;
  total: number;
}

export interface PeopleStudioInput {
  /** Hồ sơ người xem thấy ở tab 3 (đã bỏ Bot), gồm cả người nghỉ việc. */
  employees: readonly StudioEmployeeInput[];
  /** HĐ của các hồ sơ trên. */
  contracts: readonly PeopleContractInput[];
  departments: readonly StudioDepartmentInput[];
  /** Checklist nghỉ việc của người nghỉ có ngày nghỉ (luồng Nghỉ việc OGS-419). */
  offboarding: readonly StudioOffboardingInput[];
  filters: PeopleStudioFilters;
  today: Ymd;
  /** Việc chưa xong trong space HR & FIN (G3) — không chia theo phòng. */
  hrTasksOpen: number;
  /** Phiếu OT / đề nghị chỉnh công đang chờ ở mọi cấp (G4), đã lọc theo phòng. */
  pendingOt: number;
  pendingCorrections: number;
  hrefOf: (employeeId: string) => string;
}

// ---------- Kết quả ----------

export interface StudioDepartmentBar {
  /** null = "Chưa có phòng". */
  departmentId: string | null;
  name: string | null;
  actual: number;
  /** Kế hoạch headcount — chưa có nơi lưu (G2). */
  plan: null;
}

export interface StudioJobTitleBar {
  /** null = "Chưa có chức danh". */
  jobTitleId: string | null;
  name: string | null;
  count: number;
}

export interface StudioJoinLeave {
  month: string;
  joined: number;
  left: number;
}

export interface StudioContractAlert {
  employeeId: string;
  name: string;
  type: ContractTypeValue;
  endDate: Ymd;
  inDays: number;
  href: string;
}

export interface StudioOffboardingAlert {
  employeeId: string;
  name: string;
  resignedOn: Ymd | null;
  done: number;
  total: number;
  href: string;
}

export interface PeopleStudio {
  filters: PeopleStudioFilters;
  kpis: {
    headcount: { actual: number; target: null };
    active: number;
    contractsExpiring: number;
    hrTasksOpen: number;
    attendancePending: { total: number; ot: number; corrections: number };
  };
  charts: {
    byDepartment: StudioDepartmentBar[];
    byJobTitle: StudioJobTitleBar[];
    joinLeave: StudioJoinLeave[];
    /** Phân bổ capacity — chưa có nơi lưu (G2). */
    capacity: null;
  };
  alerts: {
    /** Quá tải — chưa có ngưỡng (G2). */
    overload: null;
    /** Thiếu nhân sự: chưa có target (G2) → chỉ nêu phòng đang hoạt động chưa có ai (số thực tế). */
    understaffed: { target: null; emptyDepartments: { id: string; name: string }[] };
    contractsExpiring: StudioContractAlert[];
    /** Onboarding chưa xong — chưa có nơi lưu checklist onboarding (G2). */
    onboarding: null;
    offboarding: StudioOffboardingAlert[];
  };
}

// ---------- Tính ----------

const byName = (a: string | null, b: string | null) => (a ?? "").localeCompare(b ?? "", "vi");

/** Tập phòng của bộ lọc (phòng chọn + phòng con); null = không lọc. */
export function departmentScope(departmentId: string | null, departments: readonly StudioDepartmentInput[]): Set<string> | null {
  if (!departmentId) return null;
  return withDescendants([departmentId], new Map(departments.map((d) => [d.id, d.parentId])));
}

const inScope = (scope: ReadonlySet<string> | null) => (e: { departmentId: string | null }) =>
  !scope || (!!e.departmentId && scope.has(e.departmentId));

const matchesStatus = (status: StudioStatusFilter) => (e: { status: string }) => status === "all" || e.status === status;

/** Biểu đồ headcount theo phòng chính (countHeadcount của tab 4): nhiều người trước, cùng số theo tên; "Chưa có phòng" cuối. */
export function headcountByDepartment(
  people: readonly { status: string; departmentId: string | null }[],
  departments: readonly StudioDepartmentInput[],
): StudioDepartmentBar[] {
  const summary = countHeadcount(people);
  const nameOf = new Map(departments.map((d) => [d.id, d.name]));
  const rows: StudioDepartmentBar[] = [...summary.byDepartment].map(([id, actual]) => ({ departmentId: id, name: nameOf.get(id) ?? null, actual, plan: null }));
  rows.sort((a, b) => b.actual - a.actual || byName(a.name, b.name));
  return summary.noDepartment > 0 ? [...rows, { departmentId: null, name: null, actual: summary.noDepartment, plan: null }] : rows;
}

/** Biểu đồ headcount theo chức danh (Role = Chức danh — G4): nhiều người trước; "Chưa có chức danh" cuối. */
export function headcountByJobTitle(people: readonly StudioEmployeeInput[]): StudioJobTitleBar[] {
  const by = new Map<string, StudioJobTitleBar>();
  let none = 0;
  for (const e of people) {
    if (e.status === "RESIGNED") continue;
    if (!e.jobTitleId) {
      none++;
      continue;
    }
    const cur = by.get(e.jobTitleId) ?? { jobTitleId: e.jobTitleId, name: e.jobTitleName, count: 0 };
    cur.count++;
    by.set(e.jobTitleId, cur);
  }
  const rows = [...by.values()].sort((a, b) => b.count - a.count || byName(a.name, b.name));
  return none > 0 ? [...rows, { jobTitleId: null, name: null, count: none }] : rows;
}

/** Nhân sự mới (ngày vào làm) / nghỉ (ngày nghỉ) theo tháng, JOIN_LEAVE_MONTHS tháng kết thúc ở `month`, cũ trước. */
export function joinLeaveByMonth(people: readonly StudioEmployeeInput[], month: string, months: number = JOIN_LEAVE_MONTHS): StudioJoinLeave[] {
  const keys = Array.from({ length: months }, (_, i) => shiftMonth(month, i - months + 1));
  const rows = new Map(keys.map((k) => [k, { month: k, joined: 0, left: 0 }]));
  for (const e of people) {
    const j = e.startDate ? rows.get(e.startDate.slice(0, 7)) : undefined;
    if (j) j.joined++;
    const l = e.status === "RESIGNED" && e.resignedOn ? rows.get(e.resignedOn.slice(0, 7)) : undefined;
    if (l) l.left++;
  }
  return keys.map((k) => rows.get(k)!);
}

const ymdUtc = (d: Date): Ymd => d.toISOString().slice(0, 10);

/** HĐ hiện hành hết hạn từ hôm nay tới hôm nay + `days` (gồm 2 đầu), gần nhất trước, cùng ngày theo tên. */
export function expiringContracts(
  people: readonly { id: string; fullName: string }[],
  contracts: readonly PeopleContractInput[],
  today: Ymd,
  hrefOf: (id: string) => string,
  days: number = CONTRACT_EXPIRING_DAYS,
): StudioContractAlert[] {
  const last = addDays(today, days);
  const byId = new Map(people.map((p) => [p.id, p]));
  const out: StudioContractAlert[] = [];
  for (const [employeeId, c] of currentContracts(contracts.filter((c) => byId.has(c.employeeId)))) {
    if (!c.endDate) continue;
    const end = ymdUtc(c.endDate);
    if (end < today || end > last) continue;
    out.push({ employeeId, name: byId.get(employeeId)!.fullName, type: c.type, endDate: end, inDays: daysBetween(today, end), href: hrefOf(employeeId) });
  }
  return out.sort((a, b) => a.inDays - b.inDays || a.name.localeCompare(b.name, "vi"));
}

/** Toàn bộ tab Tổng quan (trừ khối Chi phí nhân sự). */
export function buildPeopleStudio(input: PeopleStudioInput): PeopleStudio {
  const { filters, today } = input;
  const scope = departmentScope(filters.departmentId, input.departments);
  const inDept = input.employees.filter(inScope(scope));
  // Headcount: chưa nghỉ việc (countHeadcount bỏ người nghỉ) + lọc trạng thái.
  const counted = inDept.filter((e) => e.status !== "RESIGNED").filter(matchesStatus(filters.status));
  const headcount = countHeadcount(counted).total;
  const contracts = expiringContracts(counted, input.contracts, today, input.hrefOf);

  // Thiếu nhân sự: phòng đang hoạt động (trong phạm vi lọc) chưa có ai ở phòng chính.
  const staffed = countHeadcount(inDept).byDepartment;
  const emptyDepartments = input.departments
    .filter((d) => d.isActive && (!scope || scope.has(d.id)) && !staffed.get(d.id))
    .map((d) => ({ id: d.id, name: d.name }))
    .sort((a, b) => byName(a.name, b.name));

  const people = new Map(inDept.map((e) => [e.id, e]));
  const offboarding = input.offboarding
    .filter((o) => o.done < o.total && people.get(o.employeeId)?.status === "RESIGNED")
    .map((o) => {
      const e = people.get(o.employeeId)!;
      return { employeeId: e.id, name: e.fullName, resignedOn: e.resignedOn, done: o.done, total: o.total, href: input.hrefOf(e.id) };
    })
    .sort((a, b) => (b.resignedOn ?? "").localeCompare(a.resignedOn ?? "") || a.name.localeCompare(b.name, "vi"));

  return {
    filters,
    kpis: {
      headcount: { actual: headcount, target: null },
      active: counted.filter((e) => e.status === "ACTIVE").length,
      contractsExpiring: contracts.length,
      hrTasksOpen: input.hrTasksOpen,
      attendancePending: { total: input.pendingOt + input.pendingCorrections, ot: input.pendingOt, corrections: input.pendingCorrections },
    },
    charts: {
      byDepartment: headcountByDepartment(counted, input.departments),
      byJobTitle: headcountByJobTitle(counted),
      joinLeave: joinLeaveByMonth(inDept, filters.month),
      capacity: null,
    },
    alerts: {
      overload: null,
      understaffed: { target: null, emptyDepartments },
      contractsExpiring: contracts,
      onboarding: null,
      offboarding,
    },
  };
}

// ---------- Link của 5 ô KPI (AC4) ----------

export const STUDIO_ANCHOR = { contracts: "people-alert-contracts", tasks: "people-tasks" } as const;

/** Bấm ô KPI mở danh sách tương ứng. Headcount → tab 4 Tổ chức; Active → tab 3 lọc "Đang làm" (+ phòng); HĐ sắp hết hạn → danh sách ở
 * khối Cảnh báo; Việc HR → khối Việc People; OT → mục Duyệt OT của tab 7. */
export function studioKpiHrefs(f: PeopleStudioFilters): Record<"headcount" | "active" | "contracts" | "tasks" | "attendance", string> {
  const active = new URLSearchParams({ status: "ACTIVE" });
  if (f.departmentId) active.set("departmentId", f.departmentId);
  return {
    headcount: "/hr/org",
    active: `/hr/employees?${active.toString()}`,
    contracts: `#${STUDIO_ANCHOR.contracts}`,
    tasks: `#${STUDIO_ANCHOR.tasks}`,
    attendance: "/hr/attendance?tab=ot-approve",
  };
}

// ---------- Khối Chi phí nhân sự (đọc từ P&L FIN — G1) ----------

export interface PeopleStudioPayroll {
  month: string;
  /** Dòng "Chi phí nhân sự" của P&L trong tháng; null = chưa có số. */
  staffCost: number | null;
  /** Dòng "Doanh thu" của P&L trong tháng; null = chưa có số. */
  revenue: number | null;
  /** Chi phí nhân sự ÷ Doanh thu × 100 (đúng cột "% DT thực tế" của P&L); null khi thiếu 1 trong 2 số / doanh thu 0. */
  ratioPct: number | null;
}

const cellNum = (c: PnlCell | undefined): number | null => (c && c.t === "num" ? c.v : null);

/**
 * Số của khối từ đúng dữ liệu vào P&L không lọc (hóa đơn theo ngày ghi nhận, khoản chi "Ghi P&L") — cùng buildPnlReport nên khớp bảng
 * P&L. Tháng không có hóa đơn doanh thu → Doanh thu null; không có khoản chi nào vào dòng Chi phí nhân sự → Chi phí null.
 */
export function payrollBlockOf(month: string, invoices: readonly PnlInvoiceFact[], expenses: readonly PnlExpenseFact[]): PeopleStudioPayroll {
  const period = parsePeriodKey(month);
  if (!period || period.kind !== "month") return { month, staffCost: null, revenue: null, ratioPct: null };
  const report = buildPnlReport({ period, filters: EMPTY_FILTERS, invoices, expenses, plan: [] });
  const row = (key: "STAFF" | "REVENUE") => report.rows.find((r) => r.key === key);
  const hasRevenue = invoices.some((i) => countsAsRevenue(i.revenueType));
  const hasStaff = expenses.some((e) => pnlLineOfExpense(e) === "STAFF");
  const staffCost = hasStaff ? cellNum(row("STAFF")?.actual) : null;
  const revenue = hasRevenue ? cellNum(row("REVENUE")?.actual) : null;
  const ratioPct = staffCost !== null && revenue !== null ? cellNum(row("STAFF")?.actualPct) : null;
  return { month, staffCost, revenue, ratioPct };
}

// ---------- API (GET /api/v1/people-home) ----------

/** Trang chủ People + phần tab Tổng quan. `payroll` CHỈ có khi người gọi có quyền lương (loader không đọc gì khi không có quyền). */
export interface PeopleTabHome extends PeopleHome {
  studio: PeopleSection<PeopleStudio>;
  /** undefined = không có quyền → API không có trường này. */
  payroll?: PeopleSection<PeopleStudioPayroll>;
}

/** Trường được phép của phần mới (test kiểm). `payroll` không bao giờ có trong phản hồi của người không có quyền lương. */
export const PEOPLE_STUDIO_FIELDS = {
  root: [...PEOPLE_HOME_FIELDS.root, "studio"],
  rootWithPayroll: [...PEOPLE_HOME_FIELDS.root, "studio", "payroll"],
  studio: ["filters", "kpis", "charts", "alerts"],
  filters: ["month", "department_id", "status"],
  kpis: ["headcount", "headcount_target", "active", "contracts_expiring", "hr_tasks_open", "attendance_pending", "ot_pending", "corrections_pending"],
  charts: ["by_department", "by_job_title", "join_leave", "capacity"],
  department: ["department_id", "name", "actual", "plan"],
  jobTitle: ["job_title_id", "name", "count"],
  joinLeave: ["month", "joined", "left"],
  alerts: ["overload", "understaffed_target", "empty_departments", "contracts_expiring", "onboarding", "offboarding"],
  emptyDepartment: ["id", "name"],
  contract: ["employee_id", "name", "type", "end_date", "in_days", "href"],
  offboarding: ["employee_id", "name", "resigned_on", "done", "total", "href"],
  payroll: ["month", "staff_cost", "revenue", "ratio_pct"],
} as const;

const mapOk = <T, U>(s: PeopleSection<T>, f: (data: T) => U): { status: "ok"; data: U } | { status: "error" } =>
  s.status === "ok" ? { status: "ok", data: f(s.data) } : { status: "error" };

function studioDto(s: PeopleStudio) {
  return {
    filters: { month: s.filters.month, department_id: s.filters.departmentId, status: s.filters.status },
    kpis: {
      headcount: s.kpis.headcount.actual,
      headcount_target: null,
      active: s.kpis.active,
      contracts_expiring: s.kpis.contractsExpiring,
      hr_tasks_open: s.kpis.hrTasksOpen,
      attendance_pending: s.kpis.attendancePending.total,
      ot_pending: s.kpis.attendancePending.ot,
      corrections_pending: s.kpis.attendancePending.corrections,
    },
    charts: {
      by_department: s.charts.byDepartment.map((d) => ({ department_id: d.departmentId, name: d.name, actual: d.actual, plan: null })),
      by_job_title: s.charts.byJobTitle.map((j) => ({ job_title_id: j.jobTitleId, name: j.name, count: j.count })),
      join_leave: s.charts.joinLeave.map((m) => ({ month: m.month, joined: m.joined, left: m.left })),
      capacity: null,
    },
    alerts: {
      overload: null,
      understaffed_target: null,
      empty_departments: s.alerts.understaffed.emptyDepartments.map((d) => ({ id: d.id, name: d.name })),
      contracts_expiring: s.alerts.contractsExpiring.map((c) => ({
        employee_id: c.employeeId,
        name: c.name,
        type: c.type,
        end_date: c.endDate,
        in_days: c.inDays,
        href: c.href,
      })),
      onboarding: null,
      offboarding: s.alerts.offboarding.map((o) => ({
        employee_id: o.employeeId,
        name: o.name,
        resigned_on: o.resignedOn,
        done: o.done,
        total: o.total,
        href: o.href,
      })),
    },
  };
}

/** Phản hồi GET /api/v1/people-home: phần cũ (peopleHomeApiDto) + studio; + payroll CHỈ khi loader đã trả (người có quyền lương). */
export function peopleTabApiDto(home: PeopleTabHome) {
  const base = { ...peopleHomeApiDto(home), studio: mapOk(home.studio, studioDto) };
  if (home.payroll === undefined) return base;
  return {
    ...base,
    payroll: mapOk(home.payroll, (p) => ({ month: p.month, staff_cost: p.staffCost, revenue: p.revenue, ratio_pct: p.ratioPct })),
  };
}

/**
 * Chỉ gọi `load` khi `allowed` — không có quyền thì trả undefined mà KHÔNG đọc gì (dùng cho khối lương ở API). Lỗi đọc → { status:
 * "error" } (chỉ khối này báo lỗi).
 */
export async function payrollSectionIf(
  allowed: boolean,
  load: () => Promise<PeopleStudioPayroll>,
): Promise<PeopleSection<PeopleStudioPayroll> | undefined> {
  if (!allowed) return undefined;
  try {
    return { status: "ok", data: await load() };
  } catch {
    return { status: "error" };
  }
}
