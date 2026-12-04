import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  canViewEmployee,
  canViewSensitive,
  CONTRACT_TYPE_LABEL,
  filterSensitive,
  latestContract,
  toYmd,
  type AssignmentRoleValue,
  type CatalogKind,
  type ContractTypeValue,
  type EmployeeStatusValue,
  type HrViewer,
  type PersonalField,
} from "@/lib/hr/hr-model";

// Đọc dữ liệu Nhân sự cho trang / action (OGS-13). Server-only. Hàm nhận `viewer` (đã kiểm ở lib/hr/access) và CHỈ trả trường
// người đó được xem: NV nghỉ việc / loại HĐ chỉ hr.manage; Cá nhân / Hợp đồng / Lịch sử qua filterSensitive (hr-model).

// ---------- Danh mục ----------

export interface CatalogOption {
  id: string;
  name: string;
  isActive: boolean;
  sortOrder: number;
  /** Phòng ban: phòng cha. */
  parentId: string | null;
  /** Cấp bậc: thứ hạng. */
  rank: number | null;
}

export type CatalogOptions = Record<CatalogKind, CatalogOption[]>;

const CATALOG_SELECT = { id: true, name: true, isActive: true, sortOrder: true } as const;
const byOrder = { orderBy: [{ sortOrder: "asc" as const }, { name: "asc" as const }] };

/** Mọi mục của 6 danh mục (kể cả đã ngừng — ô chọn tự bỏ mục ngừng trừ giá trị đang dùng). */
export async function loadCatalogOptions(): Promise<CatalogOptions> {
  const [department, jobTitle, level, industry, channel, scope] = await Promise.all([
    db.hrDepartment.findMany({ select: { ...CATALOG_SELECT, parentId: true }, ...byOrder }),
    db.hrJobTitle.findMany({ select: CATALOG_SELECT, ...byOrder }),
    db.hrJobLevel.findMany({ select: { ...CATALOG_SELECT, rank: true }, orderBy: [{ rank: "asc" }, { sortOrder: "asc" }, { name: "asc" }] }),
    db.hrIndustry.findMany({ select: CATALOG_SELECT, ...byOrder }),
    db.hrChannel.findMany({ select: CATALOG_SELECT, ...byOrder }),
    db.hrScope.findMany({ select: CATALOG_SELECT, ...byOrder }),
  ]);
  type Raw = Omit<CatalogOption, "parentId" | "rank"> & { parentId?: string | null; rank?: number | null };
  const plain = (rows: Raw[]): CatalogOption[] => rows.map((r) => ({ ...r, parentId: r.parentId ?? null, rank: r.rank ?? null }));
  return {
    department: plain(department),
    jobTitle: plain(jobTitle),
    level: plain(level),
    industry: plain(industry),
    channel: plain(channel),
    scope: plain(scope),
  };
}

/** Số chỗ đang dùng từng mục (để khoá nút Xoá ở S6). Phòng ban: NV + phòng con. */
export async function loadCatalogUsage(): Promise<Record<CatalogKind, Record<string, number>>> {
  const [dept, deptChildren, title, level, channel, industry, scope] = await Promise.all([
    db.employee.groupBy({ by: ["departmentId"], _count: { _all: true }, where: { departmentId: { not: null } } }),
    db.hrDepartment.groupBy({ by: ["parentId"], _count: { _all: true }, where: { parentId: { not: null } } }),
    db.employee.groupBy({ by: ["jobTitleId"], _count: { _all: true }, where: { jobTitleId: { not: null } } }),
    db.employee.groupBy({ by: ["levelId"], _count: { _all: true }, where: { levelId: { not: null } } }),
    db.hrChannelAssignment.groupBy({ by: ["channelId"], _count: { _all: true } }),
    db.hrChannelAssignment.groupBy({ by: ["industryId"], _count: { _all: true } }),
    db.hrChannelAssignment.groupBy({ by: ["scopeId"], _count: { _all: true }, where: { scopeId: { not: null } } }),
  ]);
  const toMap = <K extends string>(rows: ({ _count: { _all: number } } & Record<K, string | null>)[], key: K) => {
    const out: Record<string, number> = {};
    for (const r of rows) {
      const id = r[key];
      if (id) out[id] = (out[id] ?? 0) + r._count._all;
    }
    return out;
  };
  const department = toMap(dept, "departmentId");
  for (const [id, n] of Object.entries(toMap(deptChildren, "parentId"))) department[id] = (department[id] ?? 0) + n;
  return {
    department,
    jobTitle: toMap(title, "jobTitleId"),
    level: toMap(level, "levelId"),
    channel: toMap(channel, "channelId"),
    industry: toMap(industry, "industryId"),
    scope: toMap(scope, "scopeId"),
  };
}

// ---------- Danh sách (S1) ----------

export interface EmployeeRow {
  id: string;
  code: string | null;
  fullName: string;
  workEmail: string | null;
  avatarUrl: string | null;
  status: EmployeeStatusValue;
  startDate: string;
  departmentId: string | null;
  departmentName: string | null;
  jobTitleId: string | null;
  jobTitleName: string | null;
  levelId: string | null;
  levelName: string | null;
  managerId: string | null;
  managerName: string | null;
  assignments: { channelId: string; channelName: string; industryId: string; industryName: string; role: AssignmentRoleValue }[];
  /** Loại HĐ (hợp đồng mới nhất) — chỉ hr.manage; người khác luôn null. */
  contractType: ContractTypeValue | null;
}

const ROW_SELECT = {
  id: true,
  code: true,
  fullName: true,
  workEmail: true,
  status: true,
  startDate: true,
  userId: true,
  departmentId: true,
  jobTitleId: true,
  levelId: true,
  managerId: true,
  user: { select: { avatarUrl: true } },
  department: { select: { name: true } },
  jobTitle: { select: { name: true } },
  level: { select: { name: true } },
  manager: { select: { fullName: true } },
  assignments: {
    select: { channelId: true, industryId: true, role: true, channel: { select: { name: true, sortOrder: true } }, industry: { select: { name: true } } },
  },
} satisfies Prisma.EmployeeSelect;

/** Mọi NV người xem được (NV nghỉ việc chỉ hr.manage), sắp theo tên. Lọc / phân trang: filterEmployees (hr-model). */
export async function loadEmployeeRows(viewer: HrViewer): Promise<EmployeeRow[]> {
  const where: Prisma.EmployeeWhereInput = viewer.canManage
    ? {}
    : { OR: [{ status: { not: "RESIGNED" } }, { userId: viewer.userId }] };
  const [rows, contracts] = await Promise.all([
    db.employee.findMany({ where, select: ROW_SELECT, orderBy: { fullName: "asc" } }),
    viewer.canManage
      ? db.employeeContract.findMany({ select: { employeeId: true, type: true, startDate: true, createdAt: true } })
      : Promise.resolve([]),
  ]);
  const contractsBy = new Map<string, typeof contracts>();
  for (const c of contracts) contractsBy.set(c.employeeId, [...(contractsBy.get(c.employeeId) ?? []), c]);
  return rows
    .filter((r) => canViewEmployee(viewer, r))
    .map((r) => ({
      id: r.id,
      code: r.code,
      fullName: r.fullName,
      workEmail: r.workEmail,
      avatarUrl: r.user?.avatarUrl ?? null,
      status: r.status,
      startDate: toYmd(r.startDate),
      departmentId: r.departmentId,
      departmentName: r.department?.name ?? null,
      jobTitleId: r.jobTitleId,
      jobTitleName: r.jobTitle?.name ?? null,
      levelId: r.levelId,
      levelName: r.level?.name ?? null,
      managerId: r.managerId,
      managerName: r.manager?.fullName ?? null,
      assignments: [...r.assignments]
        .sort((a, b) => a.channel.sortOrder - b.channel.sortOrder)
        .map((a) => ({
          channelId: a.channelId,
          channelName: a.channel.name,
          industryId: a.industryId,
          industryName: a.industry.name,
          role: a.role,
        })),
      contractType: viewer.canManage ? (latestContract(contractsBy.get(r.id) ?? [])?.type ?? null) : null,
    }));
}

/** Phòng cha của mọi phòng (lọc theo phòng gồm phòng con). */
export async function loadDepartmentParents(): Promise<Map<string, string | null>> {
  const rows = await db.hrDepartment.findMany({ select: { id: true, parentId: true } });
  return new Map(rows.map((r) => [r.id, r.parentId]));
}

// ---------- Hồ sơ (S2) ----------

export interface PersonRef {
  id: string;
  fullName: string;
  code: string | null;
  status: EmployeeStatusValue;
  jobTitleName: string | null;
  avatarUrl: string | null;
}

export type PersonalView = Record<PersonalField, string | null>;

export interface ContractView {
  id: string;
  type: ContractTypeValue;
  typeLabel: string;
  number: string | null;
  startDate: string;
  endDate: string | null;
  note: string | null;
  fileName: string | null;
  hasFile: boolean;
}

export interface HistoryView {
  id: string;
  createdAt: string;
  actorName: string | null;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  isSensitive: boolean;
}

export interface EmployeeDetailBase {
  id: string;
  code: string | null;
  fullName: string;
  workEmail: string | null;
  status: EmployeeStatusValue;
  startDate: string;
  avatarUrl: string | null;
  hasAccount: boolean;
  isSelf: boolean;
  department: { id: string; name: string; path: string } | null;
  jobTitle: { id: string; name: string } | null;
  level: { id: string; name: string } | null;
  manager: PersonRef | null;
  secondaryManagers: PersonRef[];
  reports: PersonRef[];
  assignments: { id: string; channelName: string; industryName: string; role: AssignmentRoleValue; scopeName: string | null }[];
}

export interface EmployeeDetail extends EmployeeDetailBase {
  personal?: PersonalView;
  contracts?: ContractView[];
  history?: HistoryView[];
}

const PERSON_SELECT = {
  id: true,
  fullName: true,
  code: true,
  status: true,
  jobTitle: { select: { name: true } },
  user: { select: { avatarUrl: true } },
} satisfies Prisma.EmployeeSelect;
type PersonRow = Prisma.EmployeeGetPayload<{ select: typeof PERSON_SELECT }>;
const personRef = (p: PersonRow): PersonRef => ({
  id: p.id,
  fullName: p.fullName,
  code: p.code,
  status: p.status,
  jobTitleName: p.jobTitle?.name ?? null,
  avatarUrl: p.user?.avatarUrl ?? null,
});

/** Đường dẫn phòng ban "Cha / Con" (dừng khi gặp vòng lặp cũ). */
async function departmentPath(id: string, name: string): Promise<string> {
  const parents = await loadDepartmentParents();
  const names = new Map((await db.hrDepartment.findMany({ select: { id: true, name: true } })).map((d) => [d.id, d.name]));
  const parts = [name];
  const seen = new Set([id]);
  let current = parents.get(id) ?? null;
  while (current && !seen.has(current)) {
    seen.add(current);
    parts.unshift(names.get(current) ?? "?");
    current = parents.get(current) ?? null;
  }
  return parts.join(" / ");
}

/**
 * Hồ sơ NV cho người xem: null = không có / không được xem (NV nghỉ việc với người không có hr.manage). Cá nhân / Hợp đồng /
 * Lịch sử chỉ được đọc từ DB khi canViewSensitive, và kết quả luôn qua filterSensitive — người không có quyền không nhận các trường đó.
 */
export async function loadEmployeeDetail(viewer: HrViewer, id: string): Promise<EmployeeDetail | null> {
  const emp = await db.employee.findUnique({
    where: { id },
    select: {
      id: true,
      code: true,
      fullName: true,
      workEmail: true,
      status: true,
      startDate: true,
      userId: true,
      user: { select: { avatarUrl: true } },
      department: { select: { id: true, name: true } },
      jobTitle: { select: { id: true, name: true } },
      level: { select: { id: true, name: true } },
      manager: { select: PERSON_SELECT },
      secondaryManagers: { select: { manager: { select: PERSON_SELECT } } },
      reports: { select: PERSON_SELECT, orderBy: { fullName: "asc" } },
      assignments: {
        select: {
          id: true,
          role: true,
          channel: { select: { name: true, sortOrder: true } },
          industry: { select: { name: true, sortOrder: true } },
          scope: { select: { name: true } },
        },
      },
    },
  });
  if (!emp || !canViewEmployee(viewer, emp)) return null;
  const sensitive = canViewSensitive(viewer, emp);

  const base: EmployeeDetailBase = {
    id: emp.id,
    code: emp.code,
    fullName: emp.fullName,
    workEmail: emp.workEmail,
    status: emp.status,
    startDate: toYmd(emp.startDate),
    avatarUrl: emp.user?.avatarUrl ?? null,
    hasAccount: !!emp.userId,
    isSelf: !!emp.userId && emp.userId === viewer.userId,
    department: emp.department ? { ...emp.department, path: await departmentPath(emp.department.id, emp.department.name) } : null,
    jobTitle: emp.jobTitle,
    level: emp.level,
    manager: emp.manager ? personRef(emp.manager) : null,
    secondaryManagers: emp.secondaryManagers.map((s) => personRef(s.manager)),
    // Cấp dưới nghỉ việc: chỉ hr.manage thấy (như S1).
    reports: emp.reports.filter((r) => viewer.canManage || r.status !== "RESIGNED").map(personRef),
    assignments: [...emp.assignments]
      .sort((a, b) => a.channel.sortOrder - b.channel.sortOrder || a.industry.sortOrder - b.industry.sortOrder)
      .map((a) => ({
        id: a.id,
        channelName: a.channel.name,
        industryName: a.industry.name,
        role: a.role,
        scopeName: a.scope?.name ?? null,
      })),
  };
  if (!sensitive) return filterSensitive(base as EmployeeDetail, false);

  const [personal, contracts, history] = await Promise.all([
    db.employeePersonal.findUnique({ where: { employeeId: emp.id } }),
    db.employeeContract.findMany({ where: { employeeId: emp.id }, orderBy: [{ startDate: "desc" }, { createdAt: "desc" }] }),
    db.employeeHistory.findMany({
      where: { employeeId: emp.id },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: { id: true, createdAt: true, field: true, oldValue: true, newValue: true, isSensitive: true, actor: { select: { name: true } } },
    }),
  ]);
  const detail: EmployeeDetail = {
    ...base,
    personal: personalView(personal),
    contracts: contracts.map((c) => ({
      id: c.id,
      type: c.type,
      typeLabel: CONTRACT_TYPE_LABEL[c.type],
      number: c.number,
      startDate: toYmd(c.startDate),
      endDate: c.endDate ? toYmd(c.endDate) : null,
      note: c.note,
      fileName: c.fileName,
      hasFile: !!c.fileKey,
    })),
    history: history.map((h) => ({
      id: h.id,
      createdAt: h.createdAt.toISOString(),
      actorName: h.actor?.name ?? null,
      field: h.field,
      oldValue: h.oldValue,
      newValue: h.newValue,
      isSensitive: h.isSensitive,
    })),
  };
  return filterSensitive(detail, true);
}

type PersonalRow = Prisma.EmployeePersonalGetPayload<object>;

export function personalView(row: PersonalRow | null): PersonalView {
  return {
    birthDate: row?.birthDate ? toYmd(row.birthDate) : null,
    gender: row?.gender ?? null,
    idNumber: row?.idNumber ?? null,
    idIssuedDate: row?.idIssuedDate ? toYmd(row.idIssuedDate) : null,
    idIssuedPlace: row?.idIssuedPlace ?? null,
    address: row?.address ?? null,
    personalPhone: row?.personalPhone ?? null,
    personalEmail: row?.personalEmail ?? null,
    emergencyName: row?.emergencyName ?? null,
    emergencyRelation: row?.emergencyRelation ?? null,
    emergencyPhone: row?.emergencyPhone ?? null,
    bankName: row?.bankName ?? null,
    bankAccount: row?.bankAccount ?? null,
    bankHolder: row?.bankHolder ?? null,
  };
}

// ---------- Form thêm / sửa (S3) — chỉ hr.manage ----------

export interface EmployeeFormValues {
  id: string | null;
  code: string;
  fullName: string;
  workEmail: string;
  status: EmployeeStatusValue;
  startDate: string;
  departmentId: string;
  jobTitleId: string;
  levelId: string;
  managerId: string;
  secondaryManagerIds: string[];
  assignments: { channelId: string; industryId: string; role: AssignmentRoleValue; scopeId: string }[];
  personal: PersonalView;
  /** Đã gắn tài khoản: tên đăng nhập (bước 5 chỉ hiện, không tạo thêm). */
  accountUsername: string | null;
}

export interface EmployeePickOption {
  id: string;
  fullName: string;
  code: string | null;
  status: EmployeeStatusValue;
  avatarUrl: string | null;
}

/** Danh sách NV cho ô chọn quản lý / báo cáo phụ (gồm cả NV nghỉ việc — form tự bỏ trừ giá trị đang chọn). */
export async function loadEmployeePickOptions(): Promise<EmployeePickOption[]> {
  const rows = await db.employee.findMany({
    select: { id: true, fullName: true, code: true, status: true, user: { select: { avatarUrl: true } } },
    orderBy: { fullName: "asc" },
  });
  return rows.map((r) => ({ id: r.id, fullName: r.fullName, code: r.code, status: r.status, avatarUrl: r.user?.avatarUrl ?? null }));
}

/** Chủ hiện tại của từng ô (kênh, ngành) — form báo ngay ô đã có owner. */
export async function loadCellOwners(): Promise<{ channelId: string; industryId: string; employeeId: string; fullName: string }[]> {
  const rows = await db.hrChannelAssignment.findMany({
    where: { role: "OWNER" },
    select: { channelId: true, industryId: true, employeeId: true, employee: { select: { fullName: true } } },
  });
  return rows.map((r) => ({ channelId: r.channelId, industryId: r.industryId, employeeId: r.employeeId, fullName: r.employee.fullName }));
}

export async function loadEmployeeFormValues(id: string): Promise<EmployeeFormValues | null> {
  const emp = await db.employee.findUnique({
    where: { id },
    select: {
      id: true,
      code: true,
      fullName: true,
      workEmail: true,
      status: true,
      startDate: true,
      departmentId: true,
      jobTitleId: true,
      levelId: true,
      managerId: true,
      user: { select: { username: true } },
      secondaryManagers: { select: { managerId: true } },
      assignments: { select: { channelId: true, industryId: true, role: true, scopeId: true }, orderBy: { createdAt: "asc" } },
      personal: true,
    },
  });
  if (!emp) return null;
  return {
    id: emp.id,
    code: emp.code ?? "",
    fullName: emp.fullName,
    workEmail: emp.workEmail ?? "",
    status: emp.status,
    startDate: toYmd(emp.startDate),
    departmentId: emp.departmentId ?? "",
    jobTitleId: emp.jobTitleId ?? "",
    levelId: emp.levelId ?? "",
    managerId: emp.managerId ?? "",
    secondaryManagerIds: emp.secondaryManagers.map((s) => s.managerId),
    assignments: emp.assignments.map((a) => ({ ...a, scopeId: a.scopeId ?? "" })),
    personal: personalView(emp.personal),
    accountUsername: emp.user?.username ?? null,
  };
}
