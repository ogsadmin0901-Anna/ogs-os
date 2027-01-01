"use server";

import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { assertId } from "@/lib/ids";
import { parseInput } from "@/lib/validations/goal";
import { requireHrDirectory, requireHrManage } from "@/lib/hr/access";
import { createLoginAccount, hashAccountPassword, PASSWORD_MIN, USERNAME_MAX } from "@/lib/hr/account";
import { deleteContractObject } from "@/lib/hr/contract-files";
import {
  ALL_INDUSTRIES_LABEL,
  assignmentRowIssues,
  assignmentText,
  cellKey,
  cellsWithKeptScope,
  clampPage,
  contractText,
  diffSnapshots,
  EMPLOYEE_FIELD_LABEL,
  EMPLOYEE_PAGE_SIZE,
  EMPLOYEE_STATUS_LABEL,
  filterEmployees,
  formatDay,
  GENDER_LABEL,
  HR_MSG,
  normalizeCode,
  normalizeEmail,
  PERSONAL_DATE_FIELDS,
  PERSONAL_FIELD_LABEL,
  PERSONAL_FIELDS,
  splitAssignmentRows,
  withDescendants,
  wouldCreateCycle,
  type EmployeeListFilters,
  type GenderValue,
  type HistoryEntry,
  type Snapshot,
} from "@/lib/hr/hr-model";
import {
  contractSaveSchema,
  employeeSaveSchema,
  type ContractSaveInput,
  type EmployeeSaveData,
  type EmployeeSaveInput,
  type PersonalInput,
} from "@/lib/hr/hr-schema";
import { loadDepartmentParents, loadEmployeeDrawer, loadEmployeeRows, type EmployeeDrawerData, type EmployeeRow } from "@/lib/hr/queries";
import {
  blocksDirectResign,
  canResign,
  CHECKLIST_DONE_TEXT,
  CHECKLIST_TODO_TEXT,
  isOffboardingItem,
  OFFBOARD_MSG,
  OFFBOARDING_ITEM_LABEL,
  OFFBOARDING_ITEMS,
  parseResignInput,
  RESIGN_HISTORY_FIELD,
  type OffboardingItemCode,
} from "@/lib/hr/offboarding-model";
import { departmentNamesText, normalizeSecondaryDepartments } from "@/lib/hr/org-model";
import { syncEmployeeDepartments } from "@/lib/hr/org-server";
import { canAccessSalary, loadSalaryExport, logHrAccess } from "@/lib/hr/salary-server";
import type { SalaryExportColumns } from "@/lib/hr/salary-model";

// Nhân sự (OGS-13): danh sách S1, xuất Excel, thêm / sửa NV (S3), hợp đồng. Mỗi hàm tự kiểm quyền (lib/hr/access):
// xem danh sách = mọi người đăng nhập (NV nghỉ việc / loại HĐ chỉ hr.manage); còn lại cần hr.manage.
// Mọi lần lưu ghi EmployeeHistory trong CÙNG transaction (1 dòng / trường đổi giá trị). Phòng chính + phòng kiêm nhiệm: OGS-21.

type Tx = Prisma.TransactionClient;

const FILTER_KEYS = ["q", "departmentId", "jobTitleId", "levelId", "channelId", "industryId", "status", "contractType"] as const;

function cleanFilters(input: unknown): EmployeeListFilters {
  const out: EmployeeListFilters = {};
  if (!input || typeof input !== "object") return out;
  const raw = input as Record<string, unknown>;
  for (const key of FILTER_KEYS) {
    const v = raw[key];
    if (typeof v === "string" && v.trim() && v.length <= 200) out[key] = v.trim();
  }
  return out;
}

async function filteredRows(filters: EmployeeListFilters, viewer: { userId: string; canManage: boolean }): Promise<EmployeeRow[]> {
  const rows = await loadEmployeeRows(viewer);
  const departmentIds = filters.departmentId ? withDescendants([filters.departmentId], await loadDepartmentParents()) : null;
  return filterEmployees(rows, filters, { canManage: viewer.canManage, departmentIds });
}

/** S1: 1 trang danh sách theo bộ lọc. Người không có hr.manage: không có NV nghỉ việc, bỏ qua lọc loại HĐ. */
export async function listEmployees(input: { filters?: EmployeeListFilters; page?: number }): Promise<{
  rows: EmployeeRow[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const { viewer } = await requireHrDirectory();
  const all = await filteredRows(cleanFilters(input?.filters), viewer);
  const page = clampPage(Number(input?.page ?? 1), all.length, EMPLOYEE_PAGE_SIZE);
  return {
    rows: all.slice((page - 1) * EMPLOYEE_PAGE_SIZE, page * EMPLOYEE_PAGE_SIZE),
    total: all.length,
    page,
    pageSize: EMPLOYEE_PAGE_SIZE,
  };
}

/**
 * Xuất Excel (hr.manage, hoặc quyền lương hr.salary): ĐÚNG các dòng đang lọc (mọi trang). Client ghi file .xlsx.
 * `salary` (lương hiện hành + thuế / BH — OGS-68) CHỈ có khi người xuất có quyền lương, kèm 1 dòng log XUẤT (số dòng, không số tiền).
 * Không có quyền lương: không có khoá `salary` → file không có cột lương.
 */
export async function exportEmployees(
  filters: EmployeeListFilters,
): Promise<{ rows: EmployeeRow[]; salary?: Record<string, SalaryExportColumns> }> {
  const { session, viewer } = await requireHrDirectory();
  const withSalary = await canAccessSalary(session.user.id);
  if (!viewer.canManage && !withSalary) throw new ActionError(HR_MSG.forbidden);
  const rows = await filteredRows(cleanFilters(filters), viewer);
  if (!withSalary) return { rows };
  const salary = await loadSalaryExport(rows.map((r) => r.id));
  await logHrAccess({ actorUserId: session.user.id, action: "EXPORT", section: "EMPLOYEE_LIST", rowCount: rows.length, result: "ALLOWED" });
  return { rows, salary };
}

/** Kiểm trùng khi rời ô (bước 1 của form): mã NV / email công việc đã có ở hồ sơ khác → câu lỗi, không trùng → null. */
export async function checkEmployeeDuplicate(input: {
  field: "code" | "workEmail";
  value: string;
  employeeId?: string | null;
}): Promise<{ error: string | null }> {
  await requireHrManage();
  const exclude = input?.employeeId ? { id: { not: assertId(input.employeeId, "Mã nhân viên") } } : {};
  if (input?.field === "code") {
    const code = normalizeCode(typeof input.value === "string" ? input.value.slice(0, 60) : "");
    if (!code) return { error: null };
    const hit = await db.employee.findFirst({ where: { code: { equals: code, mode: "insensitive" }, ...exclude }, select: { id: true } });
    return { error: hit ? HR_MSG.codeTaken : null };
  }
  if (input?.field === "workEmail") {
    const email = normalizeEmail(typeof input.value === "string" ? input.value.slice(0, 300) : "");
    if (!email) return { error: null };
    const hit = await db.employee.findFirst({ where: { workEmail: { equals: email, mode: "insensitive" }, ...exclude }, select: { id: true } });
    return { error: hit ? HR_MSG.emailTaken : null };
  }
  throw new ActionError("Trường kiểm tra không hợp lệ");
}

// ---------- Lưu hồ sơ ----------

/** 2 người cùng lưu phụ trách chính cả kênh (OGS-140) — index hr_channel_assignment_channel_owner_uq chặn người sau. */
const CHANNEL_OWNER_RACE = "Kênh này vừa có phụ trách chính cả kênh khác. Tải lại trang rồi thử lại";

/** Lỗi unique của Postgres → câu nghiệp vụ (2 lượt lưu cùng lúc lọt qua bước kiểm). */
function uniqueErrorMessage(err: unknown): string | null {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") return null;
  const target = String((err.meta as { target?: unknown } | undefined)?.target ?? "");
  if (target.includes("channel_owner")) return CHANNEL_OWNER_RACE;
  if (target.includes("owner")) return "Ô kênh × ngành hàng vừa có owner khác. Tải lại trang rồi thử lại";
  if (target.includes("code")) return HR_MSG.codeTaken;
  if (target.includes("workEmail")) return HR_MSG.emailTaken;
  if (target.includes("username")) return "Email này đã là tên đăng nhập của tài khoản khác";
  if (target.includes("userId")) return "Tài khoản đăng nhập này đã gắn với hồ sơ khác";
  return "Dữ liệu bị trùng, vui lòng tải lại trang rồi thử lại";
}

async function inTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await db.$transaction(fn, { timeout: 20_000, maxWait: 10_000 });
  } catch (err) {
    const message = uniqueErrorMessage(err);
    if (message) throw new ActionError(message);
    throw err;
  }
}

const CURRENT_SELECT = {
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
  employeeTypeId: true,
  managerId: true,
  personal: true,
  secondaryManagers: { select: { managerId: true } },
  secondaryDepartments: { select: { departmentId: true } },
  assignments: { select: { channelId: true, industryId: true, role: true, scopeId: true } },
} satisfies Prisma.EmployeeSelect;
type CurrentEmployee = Prisma.EmployeeGetPayload<{ select: typeof CURRENT_SELECT }>;

interface NamedItem {
  id: string;
  name: string;
  isActive: boolean;
}

async function loadCatalogMaps(tx: Tx) {
  const sel = { select: { id: true, name: true, isActive: true } };
  const [department, jobTitle, level, employeeType, channel, industry] = await Promise.all([
    tx.hrDepartment.findMany(sel),
    tx.hrJobTitle.findMany(sel),
    tx.hrJobLevel.findMany(sel),
    tx.hrEmployeeType.findMany(sel),
    tx.hrChannel.findMany(sel),
    tx.hrIndustry.findMany(sel),
  ]);
  const toMap = (rows: NamedItem[]) => new Map(rows.map((r) => [r.id, r]));
  return {
    department: toMap(department),
    jobTitle: toMap(jobTitle),
    level: toMap(level),
    employeeType: toMap(employeeType),
    channel: toMap(channel),
    industry: toMap(industry),
  };
}

/** Mục danh mục được chọn: phải tồn tại; mục đã ngừng chỉ được giữ nếu hồ sơ đang dùng sẵn. */
function assertCatalogPick(map: Map<string, NamedItem>, id: string | null, keepId: string | null | undefined, label: string): void {
  if (!id) return;
  const item = map.get(id);
  if (!item) throw new ActionError(`${label} không tồn tại`);
  if (!item.isActive && id !== keepId) throw new ActionError(`${label} "${item.name}": ${HR_MSG.inactiveItem}`);
}

function personalSnapshot(p: Partial<Record<(typeof PERSONAL_FIELDS)[number], unknown>> | null | undefined): Snapshot {
  const out: Snapshot = {};
  for (const key of PERSONAL_FIELDS) {
    const v = p?.[key];
    if (v == null || v === "") out[key] = null;
    else if (PERSONAL_DATE_FIELDS.has(key)) out[key] = formatDay(v as Date);
    else if (key === "gender") out[key] = GENDER_LABEL[v as GenderValue] ?? String(v);
    else out[key] = String(v);
  }
  return out;
}

interface SnapshotInput {
  code: string | null;
  fullName: string;
  workEmail: string | null;
  status: keyof typeof EMPLOYEE_STATUS_LABEL;
  startDate: Date | null;
  departmentId: string | null;
  secondaryDepartmentIds: string[];
  jobTitleId: string | null;
  levelId: string | null;
  employeeTypeId: string | null;
  managerId: string | null;
  secondaryManagerIds: string[];
}

function mainSnapshot(
  e: SnapshotInput | null,
  maps: Awaited<ReturnType<typeof loadCatalogMaps>>,
  people: Map<string, { fullName: string }>,
): Snapshot {
  if (!e) return {};
  const name = (map: Map<string, { name: string }>, id: string | null) => (id ? (map.get(id)?.name ?? null) : null);
  return {
    code: e.code,
    fullName: e.fullName,
    workEmail: e.workEmail,
    status: EMPLOYEE_STATUS_LABEL[e.status],
    startDate: e.startDate ? formatDay(e.startDate) : null,
    department: name(maps.department, e.departmentId),
    secondaryDepartments: departmentNamesText(e.secondaryDepartmentIds, (id) => maps.department.get(id)?.name),
    jobTitle: name(maps.jobTitle, e.jobTitleId),
    level: name(maps.level, e.levelId),
    employeeType: name(maps.employeeType, e.employeeTypeId),
    manager: e.managerId ? (people.get(e.managerId)?.fullName ?? null) : null,
    secondaryManagers:
      e.secondaryManagerIds
        .map((id) => people.get(id)?.fullName ?? "?")
        .sort((a, b) => a.localeCompare(b, "vi"))
        .join(", ") || null,
  };
}

function assignmentSnapshot(
  rows: { channelId: string; industryId: string | null; role: "OWNER" | "SUPPORT" }[],
  maps: Awaited<ReturnType<typeof loadCatalogMaps>>,
): { values: Snapshot; labels: Record<string, string> } {
  const values: Snapshot = {};
  const labels: Record<string, string> = {};
  for (const a of rows) {
    const key = cellKey(a.channelId, a.industryId);
    const industry = a.industryId === null ? ALL_INDUSTRIES_LABEL : (maps.industry.get(a.industryId)?.name ?? "?");
    labels[key] = `Phân công ${maps.channel.get(a.channelId)?.name ?? "?"} × ${industry}`;
    values[key] = assignmentText(a.role);
  }
  return { values, labels };
}

async function validateAndSave(tx: Tx, data: EmployeeSaveData, actorId: string, passwordHash: string | null): Promise<string> {
  const current: CurrentEmployee | null = data.id
    ? await tx.employee.findUnique({ where: { id: data.id }, select: CURRENT_SELECT })
    : null;
  if (data.id && !current) throw new ActionError(HR_MSG.employeeNotFound);
  // OGS-419: chuyển sang Nghỉ việc chỉ qua nút "Nghỉ việc" (bắt buộc ngày nghỉ + mở checklist), không qua form.
  if (blocksDirectResign(current?.status ?? null, data.status)) throw new ActionError(OFFBOARD_MSG.useResignButton);
  const selfId = current?.id ?? null;
  const notSelf = selfId ? { id: { not: selfId } } : {};

  // Trùng mã / email (spec mục 9) — báo tại ô ở bước 1.
  if (await tx.employee.findFirst({ where: { code: { equals: data.code, mode: "insensitive" }, ...notSelf }, select: { id: true } })) {
    throw new ActionError(HR_MSG.codeTaken);
  }
  if (await tx.employee.findFirst({ where: { workEmail: { equals: data.workEmail, mode: "insensitive" }, ...notSelf }, select: { id: true } })) {
    throw new ActionError(HR_MSG.emailTaken);
  }

  const maps = await loadCatalogMaps(tx);
  assertCatalogPick(maps.department, data.departmentId, current?.departmentId, "Phòng ban");
  // Phòng kiêm nhiệm: bỏ trùng + bỏ phòng chính; phòng đã ngừng chỉ giữ được nếu NV đang kiêm nhiệm sẵn.
  const currentSecondaryDepts = current?.secondaryDepartments.map((d) => d.departmentId) ?? [];
  const secondaryDeptIds = normalizeSecondaryDepartments(data.departmentId, data.secondaryDepartmentIds);
  for (const deptId of secondaryDeptIds) {
    const keep = currentSecondaryDepts.includes(deptId) || deptId === current?.departmentId ? deptId : null;
    assertCatalogPick(maps.department, deptId, keep, "Phòng kiêm nhiệm");
  }
  assertCatalogPick(maps.jobTitle, data.jobTitleId, current?.jobTitleId, "Chức danh");
  assertCatalogPick(maps.level, data.levelId, current?.levelId, "Cấp bậc");
  assertCatalogPick(maps.employeeType, data.employeeTypeId, current?.employeeTypeId, "Loại nhân sự");

  // Quản lý: không phải chính mình, không vòng lặp, NV nghỉ việc không được chọn mới.
  const people = await tx.employee.findMany({ select: { id: true, fullName: true, status: true, managerId: true } });
  const peopleById = new Map(people.map((p) => [p.id, p]));
  if (data.managerId) {
    if (data.managerId === selfId) throw new ActionError(HR_MSG.managerSelf);
    const manager = peopleById.get(data.managerId);
    if (!manager) throw new ActionError("Quản lý trực tiếp không tồn tại");
    if (manager.status === "RESIGNED" && data.managerId !== current?.managerId) throw new ActionError(HR_MSG.managerResigned);
    const parentOf = new Map(people.map((p) => [p.id, p.managerId]));
    if (selfId && wouldCreateCycle(selfId, data.managerId, parentOf)) throw new ActionError(HR_MSG.managerCycle);
  }
  const secondaryIds = [...new Set(data.secondaryManagerIds)];
  const currentSecondary = new Set(current?.secondaryManagers.map((s) => s.managerId) ?? []);
  for (const id of secondaryIds) {
    if (id === selfId) throw new ActionError("Không thể chọn chính nhân viên này làm báo cáo phụ");
    if (id === data.managerId) throw new ActionError(HR_MSG.secondaryIsPrimary);
    const person = peopleById.get(id);
    if (!person) throw new ActionError("Người báo cáo phụ không tồn tại");
    if (person.status === "RESIGNED" && !currentSecondary.has(id)) {
      throw new ActionError(`${person.fullName} đã nghỉ việc, không được chọn làm báo cáo phụ`);
    }
  }

  // Phân công kênh × ngành (OGS-94): form gửi theo dòng (1 kênh + nhiều ngành + vai trò) → tách thành từng cặp. Kiểm từng cặp,
  // gom ĐỦ lỗi (cặp lặp giữa các dòng, mọi ngành đã có owner khác, kênh đã có owner cả kênh khác) rồi chặn lần lưu — form đã báo
  // dưới đúng dòng trước khi gửi. OGS-140: dòng không ngành = cả kênh (industryId null), dòng chưa chọn kênh bị bỏ. Scope không kiểm.
  const cells = splitAssignmentRows(data.assignments);
  const currentCells = new Map((current?.assignments ?? []).map((a) => [cellKey(a.channelId, a.industryId), a]));
  for (const a of cells) {
    const channel = maps.channel.get(a.channelId);
    const industry = a.industryId === null ? null : maps.industry.get(a.industryId);
    if (!channel) throw new ActionError("Kênh không tồn tại");
    if (industry === undefined) throw new ActionError("Ngành hàng không tồn tại");
    const before = currentCells.get(cellKey(a.channelId, a.industryId));
    const isNew = !before || before.role !== a.role;
    if (isNew && data.status === "RESIGNED") throw new ActionError(HR_MSG.resignedAssignment);
    if (!before && !channel.isActive) throw new ActionError(`Kênh "${channel.name}": ${HR_MSG.inactiveItem}`);
    if (!before && industry && !industry.isActive) throw new ActionError(`Ngành hàng "${industry.name}": ${HR_MSG.inactiveItem}`);
  }
  const ownerCells = cells.filter((a) => a.role === "OWNER");
  const owners = ownerCells.length
    ? await tx.hrChannelAssignment.findMany({
        where: { role: "OWNER", OR: ownerCells.map((a) => ({ channelId: a.channelId, industryId: a.industryId })) },
        select: { channelId: true, industryId: true, employeeId: true, employee: { select: { fullName: true } } },
      })
    : [];
  const rowIssues = assignmentRowIssues(
    data.assignments,
    owners.map((o) => ({ channelId: o.channelId, industryId: o.industryId, employeeId: o.employeeId, fullName: o.employee.fullName })),
    selfId,
    { channel: (id) => maps.channel.get(id)?.name ?? "?", industry: (id) => maps.industry.get(id)?.name ?? "?" },
  );
  const issueText = [...new Set(rowIssues.flat())].join("; ");
  if (issueText) throw new ActionError(issueText);
  // Giữ scope cũ theo cặp kênh + ngành (kể cả khi đổi vai trò); cặp mới → null.
  const assignments = cellsWithKeptScope(cells, current?.assignments ?? []);

  // Tài khoản đăng nhập (bước 5, tuỳ chọn): email đã có tài khoản → gắn; chưa có → tạo như trang quản trị người dùng.
  let linkUserId: string | null = null;
  let accountText: string | null = null;
  if (data.account.create && !current?.userId) {
    const existing = await tx.user.findFirst({
      where: {
        OR: [
          { username: { equals: data.workEmail, mode: "insensitive" } },
          { contactEmail: { equals: data.workEmail, mode: "insensitive" } },
        ],
      },
      select: { id: true, username: true, role: true, employee: { select: { id: true, fullName: true } } },
    });
    if (existing) {
      if (existing.role === "SYSTEM") throw new ActionError("Email này thuộc tài khoản hệ thống, không gắn vào hồ sơ được");
      if (existing.employee && existing.employee.id !== selfId) {
        throw new ActionError(`Tài khoản ${existing.username} đã gắn với hồ sơ ${existing.employee.fullName}`);
      }
      linkUserId = existing.id;
      accountText = `Gắn tài khoản có sẵn: ${existing.username}`;
    } else {
      if (!passwordHash) throw new ActionError(`Mật khẩu tối thiểu ${PASSWORD_MIN} ký tự`);
      if (data.workEmail.length > USERNAME_MAX) {
        throw new ActionError(`Email công việc dài quá ${USERNAME_MAX} ký tự, không dùng làm tên đăng nhập được`);
      }
      const user = await createLoginAccount(tx, {
        actorId,
        name: data.fullName,
        username: data.workEmail,
        passwordHash,
        contactEmail: data.workEmail,
      });
      linkUserId = user.id;
      accountText = `Tạo tài khoản mới: ${user.username}`;
    }
  }

  // Ghi.
  const fields = {
    code: data.code,
    fullName: data.fullName,
    workEmail: data.workEmail,
    status: data.status,
    startDate: data.startDate,
    departmentId: data.departmentId,
    jobTitleId: data.jobTitleId,
    levelId: data.levelId,
    employeeTypeId: data.employeeTypeId,
    managerId: data.managerId,
  };
  let id: string;
  if (current) {
    id = current.id;
    await tx.employee.update({ where: { id }, data: { ...fields, ...(linkUserId ? { userId: linkUserId } : {}) } });
  } else {
    id = (await tx.employee.create({ data: { ...fields, userId: linkUserId }, select: { id: true } })).id;
  }

  await tx.employeeSecondaryManager.deleteMany({ where: { employeeId: id, managerId: { notIn: secondaryIds } } });
  if (secondaryIds.length) {
    await tx.employeeSecondaryManager.createMany({
      data: secondaryIds.map((managerId) => ({ employeeId: id, managerId })),
      skipDuplicates: true,
    });
  }

  const headEntries = await syncEmployeeDepartments(
    tx,
    id,
    current ? { departmentId: current.departmentId, secondaryIds: currentSecondaryDepts } : null,
    { departmentId: data.departmentId, secondaryIds: secondaryDeptIds },
  );

  const personal: PersonalInput = data.personal;
  const hasPersonal = PERSONAL_FIELDS.some((k) => personal[k] != null);
  if (current?.personal || hasPersonal) {
    await tx.employeePersonal.upsert({ where: { employeeId: id }, create: { employeeId: id, ...personal }, update: personal });
  }

  await tx.hrChannelAssignment.deleteMany({ where: { employeeId: id } });
  if (assignments.length) {
    await tx.hrChannelAssignment.createMany({ data: assignments.map((a) => ({ employeeId: id, ...a })) });
  }

  // Lịch sử: 1 dòng / trường đổi giá trị (kể cả Cá nhân + Phân công).
  const before = mainSnapshot(
    current ? { ...current, secondaryManagerIds: [...currentSecondary], secondaryDepartmentIds: currentSecondaryDepts } : null,
    maps,
    peopleById,
  );
  const after = mainSnapshot({ ...fields, secondaryManagerIds: secondaryIds, secondaryDepartmentIds: secondaryDeptIds }, maps, peopleById);
  const assignBefore = assignmentSnapshot(current?.assignments ?? [], maps);
  const assignAfter = assignmentSnapshot(assignments, maps);
  const entries: HistoryEntry[] = [
    ...diffSnapshots(before, after, EMPLOYEE_FIELD_LABEL),
    ...diffSnapshots(personalSnapshot(current?.personal), personalSnapshot(personal), PERSONAL_FIELD_LABEL, new Set(PERSONAL_FIELDS)),
    ...diffSnapshots(assignBefore.values, assignAfter.values, { ...assignBefore.labels, ...assignAfter.labels }),
    ...headEntries,
  ];
  if (accountText) entries.push({ field: EMPLOYEE_FIELD_LABEL.account, oldValue: null, newValue: accountText, isSensitive: false });
  if (!current) entries.unshift({ field: "Tạo hồ sơ", oldValue: null, newValue: `${data.fullName} (${data.code})`, isSensitive: false });
  if (entries.length) {
    await tx.employeeHistory.createMany({ data: entries.map((e) => ({ ...e, employeeId: id, actorUserId: actorId })) });
  }
  return id;
}

/** S3: thêm (không có id) / sửa hồ sơ NV — chỉ ghi khi bấm "Lưu" ở bước cuối. Trả id hồ sơ. */
export async function saveEmployee(input: EmployeeSaveInput): Promise<{ id: string }> {
  const { session } = await requireHrManage();
  const data = parseInput(employeeSaveSchema, input);
  const password = data.account.create ? (data.account.password ?? "") : "";
  if (password && password.length < PASSWORD_MIN) throw new ActionError(`Mật khẩu tối thiểu ${PASSWORD_MIN} ký tự`);
  const passwordHash = password ? await hashAccountPassword(password) : null;
  const id = await inTransaction((tx) => validateAndSave(tx, data, session.user.id, passwordHash));
  revalidatePath("/hr/employees");
  revalidatePath(`/hr/employees/${id}`);
  revalidatePath("/hr/org");
  if (data.account.create) revalidatePath("/users");
  return { id };
}

// ---------- Drawer + Nghỉ việc (OGS-419) ----------

/** Drawer tab Nhân viên: hồ sơ đã lọc theo quyền (Lương không có; Cá nhân / Hợp đồng / Lịch sử / lý do nghỉ chỉ hr.manage + chính chủ). */
export async function getEmployeeDrawer(employeeId: string): Promise<EmployeeDrawerData> {
  const { viewer } = await requireHrDirectory();
  const data = await loadEmployeeDrawer(viewer, assertId(employeeId, "Mã nhân viên"));
  if (!data) throw new ActionError(HR_MSG.employeeNotFound);
  return data;
}

/**
 * Nghỉ việc (hr.manage): Thử việc / Đang làm → Nghỉ việc, ghi ngày nghỉ (bắt buộc) + lý do (tuỳ chọn), tạo 5 mục checklist, ghi lịch sử —
 * cùng 1 transaction. Không xoá hồ sơ / lịch sử / phân công, không khoá tài khoản đăng nhập (G4).
 */
export async function resignEmployee(input: { employeeId: string; resignedOn: string; reason?: string | null }): Promise<void> {
  const { session } = await requireHrManage();
  const id = assertId(input?.employeeId, "Mã nhân viên");
  await inTransaction(async (tx) => {
    const emp = await tx.employee.findUnique({ where: { id }, select: { id: true, status: true, startDate: true } });
    if (!emp) throw new ActionError(HR_MSG.employeeNotFound);
    if (!canResign(emp.status)) throw new ActionError(OFFBOARD_MSG.notResignable);
    const parsed = parseResignInput({ resignedOn: input?.resignedOn, reason: input?.reason }, emp.startDate);
    if (!parsed.ok) throw new ActionError(parsed.error);
    // Chặn 2 người bấm cùng lúc: chỉ đổi khi vẫn còn Thử việc / Đang làm.
    const res = await tx.employee.updateMany({
      where: { id, status: { in: ["PROBATION", "ACTIVE"] } },
      data: { status: "RESIGNED", resignedAt: parsed.resignedAt, resignReason: parsed.reason },
    });
    if (res.count === 0) throw new ActionError(OFFBOARD_MSG.notResignable);
    await tx.employeeOffboardingItem.createMany({
      data: OFFBOARDING_ITEMS.map((itemCode) => ({ employeeId: id, itemCode })),
      skipDuplicates: true,
    });
    const entries: HistoryEntry[] = [
      { field: EMPLOYEE_FIELD_LABEL.status, oldValue: EMPLOYEE_STATUS_LABEL[emp.status], newValue: EMPLOYEE_STATUS_LABEL.RESIGNED, isSensitive: false },
      { field: RESIGN_HISTORY_FIELD.resignedAt, oldValue: null, newValue: formatDay(parsed.resignedAt), isSensitive: false },
    ];
    if (parsed.reason) entries.push({ field: RESIGN_HISTORY_FIELD.resignReason, oldValue: null, newValue: parsed.reason, isSensitive: true });
    await tx.employeeHistory.createMany({ data: entries.map((e) => ({ ...e, employeeId: id, actorUserId: session.user.id })) });
  });
  revalidatePath("/hr/employees");
  revalidatePath(`/hr/employees/${id}`);
  revalidatePath("/hr/org");
}

/** Tick / bỏ tick 1 mục checklist nghỉ việc (hr.manage, NV đang Nghỉ việc) — mỗi lần đổi ghi 1 dòng lịch sử. */
export async function setOffboardingItem(input: { employeeId: string; itemCode: string; done: boolean }): Promise<void> {
  const { session } = await requireHrManage();
  const id = assertId(input?.employeeId, "Mã nhân viên");
  if (!isOffboardingItem(input?.itemCode)) throw new ActionError(OFFBOARD_MSG.itemInvalid);
  const itemCode: OffboardingItemCode = input.itemCode;
  const done = input?.done === true;
  await inTransaction(async (tx) => {
    const emp = await tx.employee.findUnique({ where: { id }, select: { status: true } });
    if (!emp) throw new ActionError(HR_MSG.employeeNotFound);
    if (emp.status !== "RESIGNED") throw new ActionError(OFFBOARD_MSG.notResigned);
    const current = await tx.employeeOffboardingItem.findUnique({
      where: { employeeId_itemCode: { employeeId: id, itemCode } },
      select: { done: true },
    });
    if ((current?.done ?? false) === done) return;
    const values = { done, doneByUserId: done ? session.user.id : null, doneAt: done ? new Date() : null };
    await tx.employeeOffboardingItem.upsert({
      where: { employeeId_itemCode: { employeeId: id, itemCode } },
      create: { employeeId: id, itemCode, ...values },
      update: values,
    });
    await tx.employeeHistory.create({
      data: {
        employeeId: id,
        actorUserId: session.user.id,
        field: `${RESIGN_HISTORY_FIELD.checklistPrefix}: ${OFFBOARDING_ITEM_LABEL[itemCode]}`,
        oldValue: done ? CHECKLIST_TODO_TEXT : CHECKLIST_DONE_TEXT,
        newValue: done ? CHECKLIST_DONE_TEXT : CHECKLIST_TODO_TEXT,
        isSensitive: false,
      },
    });
  });
  revalidatePath(`/hr/employees/${id}`);
}

// ---------- Hợp đồng ----------

const CONTRACT_SELECT = {
  id: true,
  employeeId: true,
  type: true,
  number: true,
  startDate: true,
  endDate: true,
  note: true,
  fileName: true,
  fileKey: true,
} satisfies Prisma.EmployeeContractSelect;

/** Thêm / sửa hợp đồng (hr.manage) — ghi 1 dòng lịch sử "Hợp đồng" (cũ → mới). */
export async function saveContract(input: ContractSaveInput): Promise<{ id: string }> {
  const { session } = await requireHrManage();
  const data = parseInput(contractSaveSchema, input);
  const values = {
    type: data.type,
    number: data.number,
    startDate: data.startDate!,
    endDate: data.endDate,
    note: data.note,
  };
  const id = await inTransaction(async (tx) => {
    const employee = await tx.employee.findUnique({ where: { id: data.employeeId }, select: { id: true } });
    if (!employee) throw new ActionError(HR_MSG.employeeNotFound);
    const current = data.id
      ? await tx.employeeContract.findFirst({ where: { id: data.id, employeeId: employee.id }, select: CONTRACT_SELECT })
      : null;
    if (data.id && !current) throw new ActionError("Không tìm thấy hợp đồng");
    const saved = current
      ? await tx.employeeContract.update({ where: { id: current.id }, data: values, select: CONTRACT_SELECT })
      : await tx.employeeContract.create({ data: { employeeId: employee.id, ...values }, select: CONTRACT_SELECT });
    const oldValue = current ? contractText(current) : null;
    const newValue = contractText(saved);
    if (oldValue !== newValue) {
      await tx.employeeHistory.create({
        data: { employeeId: employee.id, actorUserId: session.user.id, field: "Hợp đồng", oldValue, newValue, isSensitive: true },
      });
    }
    return saved.id;
  });
  revalidatePath(`/hr/employees/${data.employeeId}`);
  return { id };
}

/** Xoá hợp đồng (hr.manage) + file đính kèm — ghi lịch sử. */
export async function deleteContract(contractId: string): Promise<void> {
  const { session } = await requireHrManage();
  const id = assertId(contractId, "Mã hợp đồng");
  const removed = await inTransaction(async (tx) => {
    const current = await tx.employeeContract.findUnique({ where: { id }, select: CONTRACT_SELECT });
    if (!current) throw new ActionError("Không tìm thấy hợp đồng");
    await tx.employeeContract.delete({ where: { id } });
    await tx.employeeHistory.create({
      data: {
        employeeId: current.employeeId,
        actorUserId: session.user.id,
        field: "Hợp đồng",
        oldValue: contractText(current),
        newValue: null,
        isSensitive: true,
      },
    });
    return current;
  });
  await deleteContractObject(removed.fileKey);
  revalidatePath(`/hr/employees/${removed.employeeId}`);
}
