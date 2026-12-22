import { addDays, type Ymd } from "@/lib/calendar-time";
import { hasPermission, type UserGrants } from "@/lib/rbac/permission-model";
import { canEnterPeopleArea, canManageHr, PEOPLE_VIEW_PERMISSION } from "@/lib/hr/people-nav-model";
import {
  CONTRACT_TYPES,
  EMPLOYEE_FIELD_LABEL,
  EMPLOYEE_STATUS_LABEL,
  latestContract,
  type ContractTypeValue,
  type EmployeeStatusValue,
} from "@/lib/hr/hr-model";

// Trang chủ People (W35 — OGS-198). Luật THUẦN (không db), test: people-home-model.test.ts.
//  - Ai vào: vai V6.3 CEO / People + Admin hệ thống (people.view + vào được khu People + hr.manage). Vai khác, kể cả CEO / HR cũ (không
//    có people.view) và bot → 403 ở trang và API (GET /api/v1/people-home).
//  - Số đếm cùng luật danh sách /hr/employees (loadEmployeeRows): "đang làm" = Thử việc + Đang làm; phòng = phòng chính; HĐ hiện hành =
//    latestContract (như cột Loại HĐ).
//  - KHÔNG có lương, KHÔNG trả giá trị CCCD / SĐT / liên hệ khẩn cấp — chỉ cờ có / trống (máy chủ lọc bằng điều kiện, không đọc giá trị).
//    Sinh nhật chỉ trả ngày / tháng (không năm). API chỉ trả các trường ở PEOPLE_HOME_FIELDS (test kiểm).

/** Số ngày tới của thẻ Sắp tới (PO chốt Q4 — đổi ở đây). */
export const PEOPLE_UPCOMING_DAYS = 30;
/** Số việc tối đa của thẻ Việc People. */
export const PEOPLE_TASK_LIMIT = 10;
/** Cửa sổ ô "Nghỉ việc 12 tháng". */
export const RESIGNED_WINDOW_MONTHS = 12;

/** Các bước phễu tuyển dụng theo Mockup V6.3 (Anna chốt Q1) — chưa có dữ liệu, chỉ hiện tên bước. */
export const RECRUIT_FUNNEL_STEPS = ["newCv", "screening", "interview", "offer", "hired"] as const;
export type RecruitFunnelStep = (typeof RECRUIT_FUNNEL_STEPS)[number];

/** Dòng lịch sử "đổi trạng thái sang Nghỉ việc" (ghi bằng chữ hiển thị — saveEmployee / diffSnapshots). */
export const RESIGNED_HISTORY = { field: EMPLOYEE_FIELD_LABEL.status, newValue: EMPLOYEE_STATUS_LABEL.RESIGNED } as const;

export const ACTIVE_STATUSES: readonly EmployeeStatusValue[] = ["PROBATION", "ACTIVE"];

export function isActiveStatus(status: string): boolean {
  return (ACTIVE_STATUSES as readonly string[]).includes(status);
}

// ---------- Quyền ----------

/**
 * Mở được Trang chủ People (trang + API): có people.view (V6.3 CEO / People; Admin qua bypass), vào được khu People, có hr.manage
 * (cần để thấy người nghỉ việc / ngày sinh / hợp đồng như trang Nhân sự). Bot → không.
 */
export function canOpenPeopleHome(grants: UserGrants): boolean {
  if (grants.isSystem) return false;
  return hasPermission(grants, PEOPLE_VIEW_PERMISSION) && canEnterPeopleArea(grants) && canManageHr(grants);
}

// ---------- Ngày ----------

const pad = (n: number) => String(n).padStart(2, "0");
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
const daysInMonth = (y: number, m: number) => (m === 2 ? (isLeap(y) ? 29 : 28) : [4, 6, 9, 11].includes(m) ? 30 : 31);
const ymdOf = (y: number, m: number, d: number): Ymd => `${y}-${pad(m)}-${pad(d)}`;
const DAY_MS = 86_400_000;

/** Số ngày từ `from` tới `to` (cùng là "YYYY-MM-DD"). */
export function daysBetween(from: Ymd, to: Ymd): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** Ngày đầu của cửa sổ `months` tháng tính lùi từ hôm nay, kể cả hôm nay (23/12/2026, 12 tháng → 24/12/2025). */
export function windowStart(today: Ymd, months: number = RESIGNED_WINDOW_MONTHS): Ymd {
  const [y, m, d] = today.split("-").map(Number);
  const total = y * 12 + (m - 1) - months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  return addDays(ymdOf(year, month, Math.min(d, daysInMonth(year, month))), 1);
}

/**
 * Sinh nhật kế tiếp (từ hôm nay trở đi) theo ngày / tháng của ngày sinh. 29/02 ở năm không nhuận → 28/02 (spec mục 9).
 */
export function nextBirthday(birthDate: Ymd, today: Ymd): Ymd {
  const [, bm, bd] = birthDate.split("-").map(Number);
  const year = Number(today.slice(0, 4));
  for (const y of [year, year + 1]) {
    const date = ymdOf(y, bm, Math.min(bd, daysInMonth(y, bm)));
    if (date >= today) return date;
  }
  return ymdOf(year + 1, bm, Math.min(bd, daysInMonth(year + 1, bm)));
}

// ---------- Dữ liệu vào ----------

/** 1 nhân viên người xem thấy (dòng của loadEmployeeRows — chỉ các trường cần). */
export interface PeopleEmployeeInput {
  id: string;
  fullName: string;
  status: string;
  departmentId: string | null;
  departmentName: string | null;
  /** "YYYY-MM-DD" — chỉ dùng để tính sinh nhật; không bao giờ ra API (chỉ ngày / tháng). */
  birthDate: string | null;
}

export interface PeopleContractInput {
  employeeId: string;
  type: ContractTypeValue;
  startDate: Date;
  endDate: Date | null;
  createdAt: Date;
}

/** Dòng lịch sử đổi sang Nghỉ việc. */
export interface ResignedHistoryInput {
  employeeId: string;
  createdAt: Date;
}

// ---------- Kết quả ----------

export interface DepartmentSlice {
  /** null = "Chưa có phòng". */
  departmentId: string | null;
  name: string | null;
  count: number;
}

export interface ContractTypeSlice {
  /** null = "Chưa có hợp đồng". */
  type: ContractTypeValue | null;
  count: number;
}

export type UpcomingKind = "birthday" | "probationEnd" | "contractEnd";

export interface UpcomingItem {
  employeeId: string;
  name: string;
  kind: UpcomingKind;
  /** Ngày / tháng của mốc — KHÔNG có năm (sinh nhật không lộ năm sinh). */
  day: number;
  month: number;
  /** Còn bao nhiêu ngày (0 = hôm nay). */
  inDays: number;
  href: string;
}

export interface PeopleTask {
  id: string;
  code: string | null;
  title: string;
  /** Hạn "YYYY-MM-DD"; null = chưa có hạn. */
  deadline: Ymd | null;
  href: string;
}

export interface PeopleStats {
  activeCount: number;
  /** Chưa có dữ liệu tuyển dụng (Q1) — luôn null lần này. */
  openPositions: null;
  resigned12m: number;
  missingProfiles: number;
}

export interface PeopleOverview {
  stats: PeopleStats;
  byDepartment: DepartmentSlice[];
  byContractType: ContractTypeSlice[];
  upcoming: UpcomingItem[];
}

export type PeopleSection<T> = { status: "ok"; data: T } | { status: "error" };
export const peopleOk = <T>(data: T): PeopleSection<T> => ({ status: "ok", data });
export const PEOPLE_SECTION_ERROR: PeopleSection<never> = { status: "error" };

export interface PeopleHome {
  today: Ymd;
  overview: PeopleSection<PeopleOverview>;
  tasks: PeopleSection<PeopleTask[]>;
}

// ---------- Luật đếm ----------

/** Nhân sự đang làm (Thử việc + Đang làm) trong danh sách người xem thấy. */
export function activeEmployees<T extends { status: string }>(rows: readonly T[]): T[] {
  return rows.filter((r) => isActiveStatus(r.status));
}

/** HĐ hiện hành của từng nhân viên (cùng luật cột Loại HĐ của /hr/employees: ngày bắt đầu mới nhất). */
export function currentContracts<T extends PeopleContractInput>(contracts: readonly T[]): Map<string, T> {
  const by = new Map<string, T[]>();
  for (const c of contracts) by.set(c.employeeId, [...(by.get(c.employeeId) ?? []), c]);
  const out = new Map<string, T>();
  for (const [id, list] of by) {
    const cur = latestContract(list);
    if (cur) out.set(id, cur);
  }
  return out;
}

/**
 * Nghỉ việc 12 tháng: số người có dòng lịch sử đổi sang Nghỉ việc từ `from` (00:00 giờ VN, gồm) tới `until` (gồm) — mỗi người 1 lần.
 * Người nghỉ trước khi có lịch sử không được đếm (chú thích trên ô).
 */
export function countResigned(entries: readonly ResignedHistoryInput[], from: Date, until: Date): number {
  const ids = new Set<string>();
  for (const e of entries) {
    const t = e.createdAt.getTime();
    if (t >= from.getTime() && t <= until.getTime()) ids.add(e.employeeId);
  }
  return ids.size;
}

/** Cờ có / trống của 6 mục hồ sơ (không mang giá trị). */
export interface ProfileFlags {
  hasBirthDate: boolean;
  hasIdNumber: boolean;
  hasPersonalPhone: boolean;
  /** Liên hệ khẩn cấp: có cả tên và SĐT. */
  hasEmergencyContact: boolean;
  hasDepartment: boolean;
  hasCurrentContract: boolean;
}

export function isProfileMissing(f: ProfileFlags): boolean {
  return !(f.hasBirthDate && f.hasIdNumber && f.hasPersonalPhone && f.hasEmergencyContact && f.hasDepartment && f.hasCurrentContract);
}

/** Đếm nhân sự đang làm bị trống ít nhất 1 trong 6 mục. */
export function countMissingProfiles(flags: readonly ProfileFlags[]): number {
  return flags.filter(isProfileMissing).length;
}

/** Biểu đồ theo phòng chính: nhiều người trước, cùng số theo tên; "Chưa có phòng" cuối. */
export function departmentBreakdown(active: readonly PeopleEmployeeInput[]): DepartmentSlice[] {
  const by = new Map<string, DepartmentSlice>();
  let none = 0;
  for (const e of active) {
    if (!e.departmentId) {
      none++;
      continue;
    }
    const cur = by.get(e.departmentId) ?? { departmentId: e.departmentId, name: e.departmentName, count: 0 };
    cur.count++;
    by.set(e.departmentId, cur);
  }
  const rows = [...by.values()].sort((a, b) => b.count - a.count || (a.name ?? "").localeCompare(b.name ?? "", "vi"));
  return none > 0 ? [...rows, { departmentId: null, name: null, count: none }] : rows;
}

/** Biểu đồ theo loại HĐ hiện hành (thứ tự danh mục), bỏ loại 0 người; "Chưa có hợp đồng" cuối. */
export function contractTypeBreakdown(activeIds: readonly string[], current: ReadonlyMap<string, { type: ContractTypeValue }>): ContractTypeSlice[] {
  const counts = new Map<ContractTypeValue | null, number>();
  for (const id of activeIds) {
    const type = current.get(id)?.type ?? null;
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return [...CONTRACT_TYPES, null].flatMap((type) => {
    const count = counts.get(type) ?? 0;
    return count > 0 ? [{ type, count }] : [];
  });
}

const ymdUtc = (d: Date): Ymd => d.toISOString().slice(0, 10);

/**
 * Thẻ Sắp tới: mốc trong `days` ngày tới (hôm nay … hôm nay + days), gần nhất trước, cùng ngày theo tên.
 *  - Sinh nhật: ngày / tháng của ngày sinh.
 *  - Hết thử việc: ngày hết của HĐ Thử việc.
 *  - Hết hợp đồng: ngày hết của HĐ hiện hành (không phải Thử việc — HĐ thử việc đã tính ở dòng trên).
 * Chỉ nhân sự đang làm. `contracts` = HĐ của họ (@db.Date → ngày theo UTC).
 */
export function upcomingMilestones(input: {
  active: readonly PeopleEmployeeInput[];
  contracts: readonly PeopleContractInput[];
  today: Ymd;
  days?: number;
  hrefOf: (employeeId: string) => string;
}): UpcomingItem[] {
  const { active, today, hrefOf } = input;
  const last = addDays(today, input.days ?? PEOPLE_UPCOMING_DAYS);
  const people = new Map(active.map((e) => [e.id, e]));
  const out: UpcomingItem[] = [];
  const seen = new Set<string>();
  const push = (employeeId: string, kind: UpcomingKind, date: Ymd) => {
    const person = people.get(employeeId);
    if (!person || date < today || date > last) return;
    const key = `${employeeId}|${kind}|${date}`;
    if (seen.has(key)) return;
    seen.add(key);
    const [, m, d] = date.split("-").map(Number);
    out.push({ employeeId, name: person.fullName, kind, day: d, month: m, inDays: daysBetween(today, date), href: hrefOf(employeeId) });
  };
  for (const e of active) if (e.birthDate) push(e.id, "birthday", nextBirthday(e.birthDate, today));
  const mine = input.contracts.filter((c) => people.has(c.employeeId));
  for (const c of mine) if (c.type === "PROBATION" && c.endDate) push(c.employeeId, "probationEnd", ymdUtc(c.endDate));
  for (const [employeeId, c] of currentContracts(mine)) {
    if (c.type !== "PROBATION" && c.endDate) push(employeeId, "contractEnd", ymdUtc(c.endDate));
  }
  return out.sort((a, b) => a.inDays - b.inDays || a.name.localeCompare(b.name, "vi"));
}

// ---------- API ----------

/** Trường được phép trong phản hồi GET /api/v1/people-home (test kiểm: không lương, không CCCD, không năm sinh). */
export const PEOPLE_HOME_FIELDS = {
  root: ["today", "overview", "recruitment", "tasks"],
  overview: ["stats", "by_department", "by_contract_type", "upcoming"],
  recruitment: ["open_positions", "funnel"],
  stats: ["active_count", "open_positions", "resigned_12m", "missing_profiles"],
  department: ["department_id", "name", "count"],
  contractType: ["type", "count"],
  upcoming: ["employee_id", "name", "kind", "day", "month", "in_days", "href"],
  task: ["id", "code", "title", "deadline", "href"],
  funnelStep: ["step", "count"],
} as const;

type ApiSection<U> = { status: "ok"; data: U } | { status: "error" };
const mapSection = <T, U>(s: PeopleSection<T>, f: (data: T) => U): ApiSection<U> =>
  s.status === "ok" ? { status: "ok", data: f(s.data) } : { status: "error" };

/** Dữ liệu GET /api/v1/people-home (snake_case như các API v1 khác) — dựng lại từng trường, không trả nguyên bản ghi. */
export function peopleHomeApiDto(home: PeopleHome) {
  return {
    today: home.today,
    overview: mapSection(home.overview, (o) => ({
      stats: {
        active_count: o.stats.activeCount,
        open_positions: null,
        resigned_12m: o.stats.resigned12m,
        missing_profiles: o.stats.missingProfiles,
      },
      by_department: o.byDepartment.map((d) => ({ department_id: d.departmentId, name: d.name, count: d.count })),
      by_contract_type: o.byContractType.map((c) => ({ type: c.type, count: c.count })),
      upcoming: o.upcoming.map((u) => ({
        employee_id: u.employeeId,
        name: u.name,
        kind: u.kind,
        day: u.day,
        month: u.month,
        in_days: u.inDays,
        href: u.href,
      })),
    })),
    // Chưa có dữ liệu tuyển dụng (Q1): số = null, giao diện hiện "Chưa có dữ liệu tuyển dụng".
    recruitment: { open_positions: null, funnel: RECRUIT_FUNNEL_STEPS.map((step) => ({ step, count: null })) },
    tasks: mapSection(home.tasks, (rows) =>
      rows.map((t) => ({ id: t.id, code: t.code, title: t.title, deadline: t.deadline, href: t.href })),
    ),
  };
}
