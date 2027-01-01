import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import {
  canViewEmployee,
  canViewSensitive,
  CONTRACT_TYPE_LABEL,
  filterSensitive,
  groupAssignmentRows,
  HIDDEN_HISTORY_FIELDS,
  latestContract,
  toYmd,
  type AssignmentRoleValue,
  type AssignmentRowInput,
  type CatalogKind,
  type ContractTypeValue,
  type EmployeeStatusValue,
  type HrViewer,
  type PersonalField,
} from "@/lib/hr/hr-model";
import { countHeadcount, departmentPathOf } from "@/lib/hr/org-model";
import { offboardingChecklist, realEmployeeWhere, type OffboardingItemView } from "@/lib/hr/offboarding-model";
import { humanUserWhere, isSystemUsername } from "@/lib/system-users";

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
  /** Phòng ban: Trưởng phòng (OGS-21). */
  headEmployeeId: string | null;
  /** Chức danh: phòng ban của chức danh (OGS-89), null = chưa gắn phòng. */
  departmentId: string | null;
}

export type CatalogOptions = Record<CatalogKind, CatalogOption[]>;

const CATALOG_SELECT = { id: true, name: true, isActive: true, sortOrder: true } as const;
const byOrder = { orderBy: [{ sortOrder: "asc" as const }, { name: "asc" as const }] };

/** Mọi mục của 7 danh mục (kể cả đã ngừng — ô chọn tự bỏ mục ngừng trừ giá trị đang dùng). */
export async function loadCatalogOptions(): Promise<CatalogOptions> {
  const [department, jobTitle, level, employeeType, industry, channel, scope] = await Promise.all([
    db.hrDepartment.findMany({ select: { ...CATALOG_SELECT, parentId: true, headEmployeeId: true }, ...byOrder }),
    db.hrJobTitle.findMany({ select: { ...CATALOG_SELECT, departmentId: true }, ...byOrder }),
    db.hrJobLevel.findMany({ select: { ...CATALOG_SELECT, rank: true }, orderBy: [{ rank: "asc" }, { sortOrder: "asc" }, { name: "asc" }] }),
    db.hrEmployeeType.findMany({ select: CATALOG_SELECT, ...byOrder }),
    db.hrIndustry.findMany({ select: CATALOG_SELECT, ...byOrder }),
    db.hrChannel.findMany({ select: CATALOG_SELECT, ...byOrder }),
    db.hrScope.findMany({ select: CATALOG_SELECT, ...byOrder }),
  ]);
  type Raw = Omit<CatalogOption, "parentId" | "rank" | "headEmployeeId" | "departmentId"> & {
    parentId?: string | null;
    rank?: number | null;
    headEmployeeId?: string | null;
    departmentId?: string | null;
  };
  const plain = (rows: Raw[]): CatalogOption[] =>
    rows.map((r) => ({
      ...r,
      parentId: r.parentId ?? null,
      rank: r.rank ?? null,
      headEmployeeId: r.headEmployeeId ?? null,
      departmentId: r.departmentId ?? null,
    }));
  return {
    department: plain(department),
    jobTitle: plain(jobTitle),
    level: plain(level),
    employeeType: plain(employeeType),
    industry: plain(industry),
    channel: plain(channel),
    scope: plain(scope),
  };
}

/** Số chỗ đang dùng từng mục (để khoá nút Xoá ở S6). Phòng ban: NV (chính + kiêm nhiệm) + phòng con. */
export async function loadCatalogUsage(): Promise<Record<CatalogKind, Record<string, number>>> {
  const [dept, deptSecondary, deptChildren, title, level, employeeType, channel, industry, scope] = await Promise.all([
    db.employee.groupBy({ by: ["departmentId"], _count: { _all: true }, where: { departmentId: { not: null } } }),
    db.employeeDepartment.groupBy({ by: ["departmentId"], _count: { _all: true } }),
    db.hrDepartment.groupBy({ by: ["parentId"], _count: { _all: true }, where: { parentId: { not: null } } }),
    db.employee.groupBy({ by: ["jobTitleId"], _count: { _all: true }, where: { jobTitleId: { not: null } } }),
    db.employee.groupBy({ by: ["levelId"], _count: { _all: true }, where: { levelId: { not: null } } }),
    db.employee.groupBy({ by: ["employeeTypeId"], _count: { _all: true }, where: { employeeTypeId: { not: null } } }),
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
  for (const [id, n] of Object.entries(toMap(deptSecondary, "departmentId"))) department[id] = (department[id] ?? 0) + n;
  for (const [id, n] of Object.entries(toMap(deptChildren, "parentId"))) department[id] = (department[id] ?? 0) + n;
  return {
    department,
    jobTitle: toMap(title, "jobTitleId"),
    level: toMap(level, "levelId"),
    employeeType: toMap(employeeType, "employeeTypeId"),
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
  /** Ngày onboard. */
  startDate: string;
  /** Ngày sinh (YYYY-MM-DD) — dữ liệu nhạy cảm: CHỈ hr.manage; người khác luôn null (máy chủ không đọc — OGS-204). */
  birthDate: string | null;
  /** Phòng chính. */
  departmentId: string | null;
  departmentName: string | null;
  /** Phòng kiêm nhiệm (OGS-21) — tên sắp theo ABC. */
  secondaryDepartmentIds: string[];
  secondaryDepartmentNames: string[];
  jobTitleId: string | null;
  jobTitleName: string | null;
  levelId: string | null;
  levelName: string | null;
  managerId: string | null;
  managerName: string | null;
  /** industryId / industryName null = phụ trách cả kênh ("Tất cả ngành", OGS-140). */
  assignments: { channelId: string; channelName: string; industryId: string | null; industryName: string | null; role: AssignmentRoleValue }[];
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
  secondaryDepartments: { select: { departmentId: true, department: { select: { name: true } } } },
  jobTitle: { select: { name: true } },
  level: { select: { name: true } },
  manager: { select: { fullName: true } },
  assignments: {
    select: { channelId: true, industryId: true, role: true, channel: { select: { name: true, sortOrder: true } }, industry: { select: { name: true } } },
  },
} satisfies Prisma.EmployeeSelect;

/**
 * Mọi NV người xem được (NV nghỉ việc chỉ hr.manage), sắp theo tên. Lọc / phân trang: filterEmployees (hr-model). Dùng chung cho danh
 * sách, tìm kiếm và xuất Excel. OGS-419: bỏ hồ sơ gắn tài khoản hệ thống / Bot ngay ở truy vấn (realEmployeeWhere — chỉ ẩn, không xoá).
 */
export async function loadEmployeeRows(viewer: HrViewer): Promise<EmployeeRow[]> {
  const where: Prisma.EmployeeWhereInput = viewer.canManage
    ? realEmployeeWhere()
    : { AND: [realEmployeeWhere(), { OR: [{ status: { not: "RESIGNED" } }, { userId: viewer.userId }] }] };
  const [rows, contracts, births] = await Promise.all([
    db.employee.findMany({ where, select: ROW_SELECT, orderBy: { fullName: "asc" } }),
    viewer.canManage
      ? db.employeeContract.findMany({ select: { employeeId: true, type: true, startDate: true, createdAt: true } })
      : Promise.resolve([]),
    // Ngày sinh (OGS-204): chỉ đọc khi người xem có hr.manage — người khác không có trường này trong dữ liệu trả về.
    viewer.canManage
      ? db.employeePersonal.findMany({ where: { birthDate: { not: null } }, select: { employeeId: true, birthDate: true } })
      : Promise.resolve([]),
  ]);
  const birthBy = new Map(births.map((b) => [b.employeeId, b.birthDate]));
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
      birthDate: viewer.canManage ? birthDateOf(birthBy.get(r.id)) : null,
      departmentId: r.departmentId,
      departmentName: r.department?.name ?? null,
      ...secondaryDepartmentsOf(r.secondaryDepartments),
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
          industryName: a.industry?.name ?? null,
          role: a.role,
        })),
      contractType: viewer.canManage ? (latestContract(contractsBy.get(r.id) ?? [])?.type ?? null) : null,
    }));
}

function birthDateOf(value: Date | null | undefined): string | null {
  return value ? toYmd(value) : null;
}

function secondaryDepartmentsOf(rows: { departmentId: string; department: { name: string } }[]) {
  const sorted = [...rows].sort((a, b) => a.department.name.localeCompare(b.department.name, "vi"));
  return { secondaryDepartmentIds: sorted.map((d) => d.departmentId), secondaryDepartmentNames: sorted.map((d) => d.department.name) };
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
  /** Phòng chính. */
  department: { id: string; name: string; path: string } | null;
  /** Phòng kiêm nhiệm (OGS-21). */
  secondaryDepartments: { id: string; name: string; path: string }[];
  /** Các phòng NV đang là Trưởng phòng. */
  headOf: { id: string; name: string }[];
  jobTitle: { id: string; name: string } | null;
  level: { id: string; name: string } | null;
  /** Loại nhân sự (OGS-89). */
  employeeType: { id: string; name: string } | null;
  manager: PersonRef | null;
  secondaryManagers: PersonRef[];
  reports: PersonRef[];
  /** industryName null = phụ trách cả kênh ("Tất cả ngành", OGS-140). */
  assignments: { id: string; channelName: string; industryName: string | null; role: AssignmentRoleValue }[];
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

/** Mọi phòng (tên + phòng cha) để dựng đường dẫn "Cha / Con" (departmentPathOf). */
async function loadDepartmentNodes(): Promise<Map<string, { name: string; parentId: string | null }>> {
  const rows = await db.hrDepartment.findMany({ select: { id: true, name: true, parentId: true } });
  return new Map(rows.map((r) => [r.id, { name: r.name, parentId: r.parentId }]));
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
      secondaryDepartments: { select: { department: { select: { id: true, name: true } } } },
      headOfDepartments: { select: { id: true, name: true }, orderBy: { name: "asc" } },
      jobTitle: { select: { id: true, name: true } },
      level: { select: { id: true, name: true } },
      employeeType: { select: { id: true, name: true } },
      manager: { select: PERSON_SELECT },
      secondaryManagers: { select: { manager: { select: PERSON_SELECT } } },
      reports: { select: PERSON_SELECT, orderBy: { fullName: "asc" } },
      assignments: {
        select: {
          id: true,
          role: true,
          channel: { select: { name: true, sortOrder: true } },
          industry: { select: { name: true, sortOrder: true } },
        },
      },
    },
  });
  if (!emp || !canViewEmployee(viewer, emp)) return null;
  const sensitive = canViewSensitive(viewer, emp);
  const deptNodes = await loadDepartmentNodes();
  const withPath = (d: { id: string; name: string }) => ({ ...d, path: departmentPathOf(d.id, deptNodes) || d.name });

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
    department: emp.department ? withPath(emp.department) : null,
    secondaryDepartments: emp.secondaryDepartments
      .map((s) => withPath(s.department))
      .sort((a, b) => a.path.localeCompare(b.path, "vi")),
    headOf: emp.headOfDepartments,
    jobTitle: emp.jobTitle,
    level: emp.level,
    employeeType: emp.employeeType,
    manager: emp.manager ? personRef(emp.manager) : null,
    secondaryManagers: emp.secondaryManagers.map((s) => personRef(s.manager)),
    // Cấp dưới nghỉ việc: chỉ hr.manage thấy (như S1).
    reports: emp.reports.filter((r) => viewer.canManage || r.status !== "RESIGNED").map(personRef),
    assignments: [...emp.assignments]
      // Cả kênh (không ngành) đứng đầu kênh đó.
      .sort((a, b) => a.channel.sortOrder - b.channel.sortOrder || (a.industry?.sortOrder ?? -1) - (b.industry?.sortOrder ?? -1))
      .map((a) => ({
        id: a.id,
        channelName: a.channel.name,
        industryName: a.industry?.name ?? null,
        role: a.role,
      })),
  };
  if (!sensitive) return filterSensitive(base as EmployeeDetail, false);

  const [personal, contracts, history] = await Promise.all([
    db.employeePersonal.findUnique({ where: { employeeId: emp.id } }),
    db.employeeContract.findMany({ where: { employeeId: emp.id }, orderBy: [{ startDate: "desc" }, { createdAt: "desc" }] }),
    db.employeeHistory.findMany({
      where: { employeeId: emp.id, field: { notIn: [...HIDDEN_HISTORY_FIELDS] } },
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

// ---------- Drawer tab Nhân viên (OGS-419) ----------

export interface EmployeeDrawerData {
  detail: EmployeeDetail;
  /** Loại HĐ hiện tại (hợp đồng mới nhất) — chỉ khi người xem được xem Hợp đồng (hr.manage / chính chủ); còn lại không có khoá. */
  contractType?: ContractTypeValue | null;
  /** Ngày nghỉ việc (YYYY-MM-DD) — chỉ có khi đang Nghỉ việc. */
  resignedAt: string | null;
  /** Lý do nghỉ — dữ liệu nhạy cảm: chỉ hr.manage / chính chủ (không có quyền → không có khoá). */
  resignReason?: string | null;
  /** Checklist nghỉ việc — chỉ hr.manage, chỉ khi đang Nghỉ việc. */
  offboarding?: OffboardingItemView[];
}

/**
 * Dữ liệu drawer: hồ sơ (loadEmployeeDetail — đã lọc nhạy cảm) + loại HĐ + nghỉ việc + checklist. null = không có / không được xem /
 * hồ sơ gắn tài khoản hệ thống, Bot (không hiện ở tab Nhân viên). Lương KHÔNG có ở đây (giữ ở trang hồ sơ, tải riêng có kiểm quyền).
 */
export async function loadEmployeeDrawer(viewer: HrViewer, id: string): Promise<EmployeeDrawerData | null> {
  const extra = await db.employee.findFirst({
    where: { AND: [{ id }, realEmployeeWhere()] },
    select: { status: true, resignedAt: true, resignReason: true },
  });
  if (!extra) return null;
  const detail = await loadEmployeeDetail(viewer, id);
  if (!detail) return null;
  const resigned = extra.status === "RESIGNED";
  const sensitive = !!detail.contracts;
  const out: EmployeeDrawerData = { detail, resignedAt: resigned && extra.resignedAt ? toYmd(extra.resignedAt) : null };
  if (sensitive) {
    const rows = await db.employeeContract.findMany({ where: { employeeId: id }, select: { type: true, startDate: true, createdAt: true } });
    out.contractType = latestContract(rows)?.type ?? null;
    out.resignReason = resigned ? extra.resignReason : null;
  }
  if (viewer.canManage && resigned) {
    const items = await db.employeeOffboardingItem.findMany({
      where: { employeeId: id },
      select: { itemCode: true, done: true, doneAt: true, doneBy: { select: { name: true } } },
    });
    out.offboarding = offboardingChecklist(items.map((i) => ({ ...i, doneByName: i.doneBy?.name ?? null })));
  }
  return out;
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
  secondaryDepartmentIds: string[];
  jobTitleId: string;
  levelId: string;
  /** Loại nhân sự (OGS-89), "" = chưa chọn. */
  employeeTypeId: string;
  managerId: string;
  secondaryManagerIds: string[];
  /** Bước 3 (OGS-94): mỗi dòng = 1 kênh + nhiều ngành + vai trò (gộp từ các cặp kênh × ngành cùng kênh + vai trò). */
  assignments: AssignmentRowInput[];
  personal: PersonalView;
  /** Đã gắn tài khoản: tên đăng nhập (bước 5 chỉ hiện, không tạo thêm). */
  accountUsername: string | null;
  /** Mã tài khoản đã gắn — nút "Đặt lại mật khẩu" ở bước 5 (OGS-236). */
  accountUserId: string | null;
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

/** Chủ hiện tại của từng ô (kênh, ngành; industryId null = owner cả kênh) — form báo ngay ô đã có owner. */
export async function loadCellOwners(): Promise<{ channelId: string; industryId: string | null; employeeId: string; fullName: string }[]> {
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
      secondaryDepartments: { select: { departmentId: true }, orderBy: { createdAt: "asc" } },
      jobTitleId: true,
      levelId: true,
      employeeTypeId: true,
      managerId: true,
      user: { select: { id: true, username: true } },
      secondaryManagers: { select: { managerId: true } },
      assignments: {
        select: { channelId: true, industryId: true, role: true },
        orderBy: [{ createdAt: "asc" }, { channel: { sortOrder: "asc" } }, { industry: { sortOrder: "asc" } }, { id: "asc" }],
      },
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
    secondaryDepartmentIds: emp.secondaryDepartments.map((d) => d.departmentId),
    jobTitleId: emp.jobTitleId ?? "",
    levelId: emp.levelId ?? "",
    employeeTypeId: emp.employeeTypeId ?? "",
    managerId: emp.managerId ?? "",
    secondaryManagerIds: emp.secondaryManagers.map((s) => s.managerId),
    assignments: groupAssignmentRows(emp.assignments),
    personal: personalView(emp.personal),
    accountUsername: emp.user?.username ?? null,
    accountUserId: emp.user?.id ?? null,
  };
}

// ---------- Sơ đồ tổ chức (OGS-21) ----------

export interface OrgDepartment {
  id: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
  /** Trưởng phòng (Bot / tài khoản hệ thống → null). */
  head: { id: string; fullName: string; status: EmployeeStatusValue } | null;
  /** Headcount (OGS-420): hồ sơ chưa nghỉ việc, không Bot, chỉ phòng chính, không cộng phòng con — countHeadcount (org-model). */
  memberCount: number;
}

/** Phạm vi phụ trách trong phân công của hồ sơ (kênh × ngành hàng, vai trò, scope) — trường có sẵn, không thêm trường mới. */
export interface OrgAssignment {
  id: string;
  channelName: string;
  /** null = cả kênh (Tất cả ngành). */
  industryName: string | null;
  role: AssignmentRoleValue;
  scopeName: string | null;
}

export interface OrgMember {
  id: string;
  fullName: string;
  code: string | null;
  status: EmployeeStatusValue;
  jobTitleName: string | null;
  avatarUrl: string | null;
  departmentId: string | null;
  secondaryDepartmentIds: string[];
  /** Quản lý trực tiếp ghi trong hồ sơ (có thể là người đã nghỉ / Bot — sơ đồ coi như chưa có: resolveReportingLines). */
  managerId: string | null;
  assignments: OrgAssignment[];
}

/** Điều kiện Prisma: hồ sơ không gắn tài khoản Bot / tài khoản hệ thống (chưa gắn tài khoản vẫn tính). */
const HUMAN_EMPLOYEE_WHERE = { OR: [{ userId: null }, { user: { is: humanUserWhere() } }] } satisfies Prisma.EmployeeWhereInput;

const isBotUser = (user: { username: string; role: string } | null | undefined) =>
  !!user && (user.role === "SYSTEM" || isSystemUsername(user.username));

/**
 * Dữ liệu tab Tổ chức — ai vào được Nhân sự cũng xem. Chỉ trả hồ sơ tính headcount (chưa nghỉ việc, không Bot — OGS-420); không có
 * lương / thông tin cá nhân. Trưởng phòng đã nghỉ chỉ hiện tên kèm "(đã nghỉ)".
 */
export async function loadOrgChart(): Promise<{ departments: OrgDepartment[]; members: OrgMember[] }> {
  const [departments, employees] = await Promise.all([
    db.hrDepartment.findMany({
      select: {
        id: true,
        name: true,
        parentId: true,
        sortOrder: true,
        isActive: true,
        head: { select: { id: true, fullName: true, status: true, user: { select: { username: true, role: true } } } },
      },
      ...byOrder,
    }),
    db.employee.findMany({
      where: { status: { not: "RESIGNED" }, ...HUMAN_EMPLOYEE_WHERE },
      select: {
        id: true,
        fullName: true,
        code: true,
        status: true,
        departmentId: true,
        managerId: true,
        jobTitle: { select: { name: true } },
        user: { select: { avatarUrl: true } },
        secondaryDepartments: { select: { departmentId: true } },
        assignments: {
          select: {
            id: true,
            role: true,
            channel: { select: { name: true, sortOrder: true } },
            industry: { select: { name: true } },
            scope: { select: { name: true } },
          },
        },
      },
      orderBy: { fullName: "asc" },
    }),
  ]);
  const members: OrgMember[] = employees.map((e) => ({
    id: e.id,
    fullName: e.fullName,
    code: e.code,
    status: e.status,
    jobTitleName: e.jobTitle?.name ?? null,
    avatarUrl: e.user?.avatarUrl ?? null,
    departmentId: e.departmentId,
    secondaryDepartmentIds: e.secondaryDepartments.map((d) => d.departmentId),
    managerId: e.managerId,
    assignments: [...e.assignments]
      .sort((a, b) => a.channel.sortOrder - b.channel.sortOrder || a.channel.name.localeCompare(b.channel.name, "vi"))
      .map((a) => ({
        id: a.id,
        channelName: a.channel.name,
        industryName: a.industry?.name ?? null,
        role: a.role,
        scopeName: a.scope?.name ?? null,
      })),
  }));
  const counts = countHeadcount(members);
  return {
    departments: departments.map(({ head, ...d }) => ({
      ...d,
      head: head && !isBotUser(head.user) ? { id: head.id, fullName: head.fullName, status: head.status } : null,
      memberCount: counts.byDepartment.get(d.id) ?? 0,
    })),
    members,
  };
}
