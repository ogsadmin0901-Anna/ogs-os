import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getUserGrants } from "@/lib/rbac/can";
import { hasPermission } from "@/lib/rbac/permission-model";
import { parseV63Roles, v63UserRoleWhere } from "@/lib/rbac/v63-model";
import { departmentPathOf } from "@/lib/hr/org-model";
import { countLateCheckIns, currentVnMonth, monthKey } from "@/lib/attendance/attendance-model";
import { humanUserWhere } from "@/lib/system-users";
import { attendanceLateConfig, loadAttendanceSettings } from "@/lib/attendance/attendance-config";
import {
  confirmedHolidaySet,
  hasUnconfirmedHoliday,
  standardDaysOfPeriod,
  workedDaysOf,
  type HolidayLike,
} from "@/lib/attendance/attendance-rules-model";
import {
  OT_MSG,
  OtError,
  approveLevelOf,
  buildReportRows,
  canLockOtPeriod,
  canSubmitOt,
  canViewOtReport,
  checkOtBatch,
  clockToDate,
  dateToClock,
  departmentSubtree,
  mostCommonValue,
  otCodeOf,
  otMsg,
  overlappingCodes,
  parseDecideInput,
  parsePeriod,
  pendingCountByUser,
  pendingHoursOf,
  pendingStatusOf,
  periodBounds,
  periodOfDate,
  statusAfterApprove,
  sumApprovedHours,
  toOtRequestApi,
  validateOtInput,
  type OtActorFacts,
  type OtDaySums,
  type OtHourSums,
  type OtLevel,
  type OtReportApi,
  type OtReportData,
  type OtReportEmployee,
  type OtRequestApi,
} from "@/lib/attendance/ot-model";

// Phiếu OT V6.3 (OGS-195) — phần máy chủ: quyền theo vai V6.3 + khoá quyền + team, ghi / đọc 3 bảng ot_requests, ot_approvals,
// attendance_periods. Luật thuần: ot-model.ts. Mọi hàm nhận `actor` dựng từ phiên / token ở route — KHÔNG nhận người dùng từ client.
// Khoá tư vấn (như Finance chốt kỳ): ghi phiếu / duyệt lấy khoá CHUNG của kỳ, Khoá kỳ lấy khoá RIÊNG → không có phiếu nào lọt vào kỳ
// đúng lúc đang chốt. Gửi phiếu còn khoá theo người (chống 2 phiếu giao giờ gửi cùng lúc) và khoá cấp mã OT.

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];
type Client = typeof db | Tx;

export interface OtActor extends OtActorFacts {
  userId: string;
}

export async function otActorOf(userId: string): Promise<OtActor> {
  const grants = await getUserGrants(userId);
  return { userId, role: parseV63Roles(grants.v63Roles ?? []), has: (p) => hasPermission(grants, p) };
}

const forbidden = () => new OtError(403, "forbidden", "forbidden");
const bad = (message: string) => new OtError(400, "ot_invalid", message);

const REQUEST_SELECT = {
  id: true,
  code: true,
  otDate: true,
  fromTime: true,
  toTime: true,
  hours: true,
  otType: true,
  description: true,
  status: true,
  returnReason: true,
  department: true,
  createdAt: true,
  updatedAt: true,
} as const;

// ---------- Khoá ----------

async function lockPeriodsShared(tx: Tx, periods: readonly string[]) {
  for (const p of [...new Set(periods)].sort()) await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock_shared(hashtext(${`ot-period:${p}`}))`;
}

async function lockKey(tx: Tx, key: string) {
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${key}))`;
}

async function lockedPeriodsOf(client: Client, periods: readonly string[]): Promise<Set<string>> {
  if (periods.length === 0) return new Set();
  const rows = await client.attendancePeriod.findMany({ where: { period: { in: [...new Set(periods)] } }, select: { period: true }, distinct: ["period"] });
  return new Set(rows.map((r) => r.period));
}

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

// ---------- Team / Manager ----------

/** Team V6.3 Manager được duyệt: team mình quản lý (chưa lưu trữ) + team mình là thành viên. */
async function managerTeamIdsOf(userId: string): Promise<Set<string>> {
  const me = await db.user.findUnique({
    where: { id: userId },
    select: { team: { select: { id: true, archivedAt: true } }, managedTeams: { where: { archivedAt: null }, select: { id: true } } },
  });
  const ids = new Set((me?.managedTeams ?? []).map((t) => t.id));
  if (me?.team && !me.team.archivedAt) ids.add(me.team.id);
  return ids;
}

/** Người gửi có Commercial Manager trong team V6.3 không (người quản lý team hoặc Manager cùng team, chưa khoá). */
async function assertHasManager(userId: string): Promise<void> {
  const me = await db.user.findUnique({ where: { id: userId }, select: { team: { select: { id: true, archivedAt: true, managerId: true } } } });
  const team = me?.team && !me.team.archivedAt ? me.team : null;
  if (team) {
    const count = await db.user.count({
      where: {
        id: { not: userId },
        // OGS-272: gồm mã cũ salesops (đã bỏ, tính như Manager) khi chưa chạy SQL đổi vai.
        // OGS-329: tính cả người giữ vai Quản lý trong danh sách nhiều vai (v63_roles).
        AND: [v63UserRoleWhere("mgr"), { OR: [{ teamId: team.id }, ...(team.managerId ? [{ id: team.managerId }] : [])] }],
        locked: false,
      },
    });
    if (count > 0) return;
  }
  throw new OtError(409, "ot_no_manager", OT_MSG.noManager);
}

/** Tên Bộ phận (Sơ đồ tổ chức, dạng "Cha / Con") của người gửi lúc gửi; chưa có hồ sơ / bộ phận → null. */
async function departmentNameOf(client: Client, userId: string): Promise<string | null> {
  const emp = await client.employee.findUnique({ where: { userId }, select: { departmentId: true } });
  if (!emp?.departmentId) return null;
  const all = await client.hrDepartment.findMany({ select: { id: true, name: true, parentId: true } });
  return departmentPathOf(emp.departmentId, new Map(all.map((d) => [d.id, d]))) || null;
}

async function nextOtCode(tx: Tx): Promise<string> {
  await lockKey(tx, "ot-code");
  const rows = await tx.$queryRaw<{ n: number | null }[]>`
    SELECT MAX(CAST(substring("code" FROM 4) AS integer)) AS n FROM "ot_requests" WHERE "code" ~ '^OT-[0-9]+$'`;
  return otCodeOf(Number(rows[0]?.n ?? 0) + 1);
}

async function assertNoOverlap(tx: Tx, userId: string, otDate: Date, fromMin: number, toMin: number, exceptId?: string) {
  const others = await tx.otRequest.findMany({
    where: { userId, otDate, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { code: true, fromTime: true, toTime: true },
  });
  const codes = overlappingCodes(
    others.map((o) => ({ code: o.code, fromMin: dateToClock(o.fromTime), toMin: dateToClock(o.toTime) })),
    fromMin,
    toMin,
  );
  if (codes.length) throw new OtError(409, "ot_overlap", otMsg(OT_MSG.overlap, { codes: codes.join(", ") }));
}

// ---------- Gửi / sửa và gửi lại ----------

/** Gửi phiếu OT (AC1): phiếu ở Chờ Manager duyệt, giờ do máy chủ tính (hours client gửi bị bỏ qua). */
export async function submitOt(actor: OtActor, body: unknown): Promise<OtRequestApi> {
  if (!canSubmitOt(actor)) throw forbidden();
  const input = validateOtInput(body);
  if (!input.ok) throw bad(input.message);
  const { otDate, fromMin, toMin, otType, description } = input.value;
  const period = periodOfDate(otDate);
  await assertHasManager(actor.userId);
  try {
    return await db.$transaction(async (tx) => {
      await lockPeriodsShared(tx, [period]);
      if ((await lockedPeriodsOf(tx, [period])).size) throw new OtError(409, "ot_period_locked", otMsg(OT_MSG.periodLocked, { period }));
      await lockKey(tx, `ot-user:${actor.userId}`);
      await assertNoOverlap(tx, actor.userId, otDate, fromMin, toMin);
      const department = await departmentNameOf(tx, actor.userId);
      const code = await nextOtCode(tx);
      const row = await tx.otRequest.create({
        data: {
          code,
          userId: actor.userId,
          department,
          otDate,
          fromTime: clockToDate(fromMin),
          toTime: clockToDate(toMin),
          hours: new Prisma.Decimal(input.hours.toFixed(2)),
          otType,
          description,
          status: "pending_mgr",
        },
        select: REQUEST_SELECT,
      });
      return toOtRequestApi(row);
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new OtError(409, "ot_overlap", otMsg(OT_MSG.overlap, { codes: "?" }));
    throw err;
  }
}

/** Sửa và gửi lại phiếu Trả sửa của chính mình (AC6): phiếu về Chờ Manager duyệt, xoá lý do trả sửa cũ (lịch sử giữ ở ot_approvals). */
export async function resubmitOt(actor: OtActor, id: string, body: unknown): Promise<OtRequestApi> {
  if (!canSubmitOt(actor)) throw forbidden();
  const input = validateOtInput(body);
  if (!input.ok) throw bad(input.message);
  const { otDate, fromMin, toMin, otType, description } = input.value;
  const current = await db.otRequest.findFirst({ where: { id, userId: actor.userId }, select: { otDate: true } });
  if (!current) throw new OtError(404, "ot_not_found", OT_MSG.notFound);
  const periods = [periodOfDate(current.otDate), periodOfDate(otDate)];
  await assertHasManager(actor.userId);
  try {
    return await db.$transaction(async (tx) => {
      await lockPeriodsShared(tx, periods);
      const locked = await lockedPeriodsOf(tx, periods);
      if (locked.size) throw new OtError(409, "ot_period_locked", otMsg(OT_MSG.periodLocked, { period: [...locked].sort().join(", ") }));
      await lockKey(tx, `ot-user:${actor.userId}`);
      const row = await tx.otRequest.findFirst({ where: { id, userId: actor.userId }, select: { status: true, otDate: true } });
      if (!row) throw new OtError(404, "ot_not_found", OT_MSG.notFound);
      if (row.status !== "returned") throw new OtError(409, "ot_not_returned", OT_MSG.notReturned);
      if (periodOfDate(row.otDate) !== periods[0]) throw new OtError(409, "ot_changed", OT_MSG.notReturned);
      await assertNoOverlap(tx, actor.userId, otDate, fromMin, toMin, id);
      const department = await departmentNameOf(tx, actor.userId);
      const { count } = await tx.otRequest.updateMany({
        where: { id, userId: actor.userId, status: "returned" },
        data: {
          department,
          otDate,
          fromTime: clockToDate(fromMin),
          toTime: clockToDate(toMin),
          hours: new Prisma.Decimal(input.hours.toFixed(2)),
          otType,
          description,
          status: "pending_mgr",
          returnReason: null,
        },
      });
      if (count !== 1) throw new OtError(409, "ot_not_returned", OT_MSG.notReturned);
      return toOtRequestApi(await tx.otRequest.findUniqueOrThrow({ where: { id }, select: REQUEST_SELECT }));
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw new OtError(409, "ot_overlap", otMsg(OT_MSG.overlap, { codes: "?" }));
    throw err;
  }
}

/** Phiếu của chính người gọi (tab OT của tôi), mới nhất trước. */
export async function listMyOt(actor: OtActor): Promise<OtRequestApi[]> {
  if (!canSubmitOt(actor)) throw forbidden();
  const rows = await db.otRequest.findMany({
    where: { userId: actor.userId },
    orderBy: [{ otDate: "desc" }, { fromTime: "desc" }],
    select: REQUEST_SELECT,
    take: 500,
  });
  return rows.map(toOtRequestApi);
}

// ---------- Duyệt ----------

/** Phiếu đang chờ ĐÚNG cấp của người gọi (Manager: chỉ người gửi thuộc team mình). Cũ nhất trước. */
export async function listPendingOt(actor: OtActor): Promise<{ level: OtLevel; items: OtRequestApi[] }> {
  const level = approveLevelOf(actor);
  if (!level) throw forbidden();
  let userWhere: Prisma.OtRequestWhereInput = {};
  if (level === "mgr") {
    const teams = await managerTeamIdsOf(actor.userId);
    if (teams.size === 0) return { level, items: [] };
    userWhere = { user: { teamId: { in: [...teams] } } };
  }
  const rows = await db.otRequest.findMany({
    where: { status: pendingStatusOf(level), ...userWhere },
    orderBy: [{ otDate: "asc" }, { code: "asc" }],
    select: { ...REQUEST_SELECT, user: { select: { name: true } } },
    take: 500,
  });
  return { level, items: rows.map(toOtRequestApi) };
}

/**
 * Duyệt / trả sửa nhiều phiếu trong 1 transaction (AC4, AC5, AC11) — tất cả hoặc không gì: 1 dòng sai cấp / đã đổi trạng thái / thuộc
 * kỳ khoá → cả lô bị chặn, thông báo nêu mã dòng lỗi. Mỗi phiếu ghi 1 dòng ot_approvals (không ghi đè lịch sử).
 */
export async function decideOt(actor: OtActor, body: unknown): Promise<{ count: number; status: string }> {
  const level = approveLevelOf(actor);
  if (!level) throw forbidden();
  const parsed = parseDecideInput(body);
  if (!parsed.ok) throw bad(parsed.message);
  const { ids, decision, reason } = parsed.value;
  const managerTeamIds = level === "mgr" ? await managerTeamIdsOf(actor.userId) : undefined;
  const pre = await db.otRequest.findMany({ where: { id: { in: ids } }, select: { otDate: true } });
  const nextStatus = decision === "approved" ? statusAfterApprove(level) : "returned";
  return db.$transaction(async (tx) => {
    await lockPeriodsShared(tx, pre.map((r) => periodOfDate(r.otDate)));
    const rows = await tx.otRequest.findMany({
      where: { id: { in: ids } },
      select: { id: true, code: true, status: true, otDate: true, user: { select: { teamId: true } } },
    });
    const batch = rows.map((r) => ({ id: r.id, code: r.code, status: r.status, period: periodOfDate(r.otDate), userTeamId: r.user.teamId }));
    const check = checkOtBatch({ ids, rows: batch, level, lockedPeriods: await lockedPeriodsOf(tx, batch.map((r) => r.period)), managerTeamIds });
    if (!check.ok) throw new OtError(check.status, check.code, check.message);
    const expected = pendingStatusOf(level);
    for (const id of ids) {
      const { count } = await tx.otRequest.updateMany({
        where: { id, status: expected },
        data: { status: nextStatus, returnReason: decision === "returned" ? reason : undefined },
      });
      if (count !== 1) {
        const code = batch.find((r) => r.id === id)?.code ?? id;
        throw new OtError(409, "ot_changed", otMsg(OT_MSG.batchChanged, { codes: code }));
      }
    }
    await tx.otApproval.createMany({ data: ids.map((otId) => ({ otId, level, approverId: actor.userId, decision, reason })) });
    return { count: ids.length, status: nextStatus };
  });
}

// ---------- Báo cáo / khoá kỳ ----------

export interface OtDepartmentOption {
  id: string;
  label: string;
}

/** Bộ phận để lọc (Sơ đồ tổ chức, đang dùng), nhãn "Cha / Con", xếp theo nhãn. */
export async function loadOtDepartmentOptions(): Promise<OtDepartmentOption[]> {
  const all = await db.hrDepartment.findMany({ select: { id: true, name: true, parentId: true, isActive: true } });
  const nodes = new Map(all.map((d) => [d.id, d]));
  return all
    .filter((d) => d.isActive)
    .map((d) => ({ id: d.id, label: departmentPathOf(d.id, nodes) }))
    .sort((a, b) => a.label.localeCompare(b.label, "vi"));
}

/** ?department= → "all" hoặc id bộ phận có thật; sai → lỗi 400. */
async function parseDepartment(client: Client, raw: string | null | undefined): Promise<string> {
  const v = (raw ?? "").trim();
  if (!v || v === "all") return "all";
  const found = v.length <= 40 ? await client.hrDepartment.findUnique({ where: { id: v }, select: { id: true } }) : null;
  if (!found) throw bad(OT_MSG.departmentInvalid);
  return found.id;
}

const num = (d: Prisma.Decimal | number | null) => (d === null ? 0 : Number(String(d)));
const numOrNull = (d: Prisma.Decimal | null) => (d === null ? null : Number(String(d)));

/**
 * Hồ sơ nhân viên KHÔNG phải tài khoản hệ thống (OGS-246 AC1): bỏ hồ sơ gắn bot (User.role SYSTEM — Agent Dev, PO, Review, Tester,
 * UI/UX) và tài khoản hệ thống khác (SYSTEM_USERNAMES, vd admin). Hồ sơ chưa gắn tài khoản vẫn giữ.
 */
const humanEmployeeWhere = (): Prisma.EmployeeWhereInput => ({ OR: [{ userId: null }, { user: { is: humanUserWhere() } }] });

/** Ngày lễ của năm kỳ (cả dòng Chưa xác nhận / chưa có ngày — để ghi chú). */
async function holidaysOfYear(client: Client, year: number): Promise<HolidayLike[]> {
  const rows = await client.holiday.findMany({ where: { year }, select: { date: true, status: true, year: true } });
  return rows.map((r) => ({ date: r.date ? r.date.toISOString().slice(0, 10) : null, status: r.status, year: r.year }));
}

/**
 * Số công kỳ đang mở theo Quy tắc tính công (OGS-246): Công chuẩn cả tháng như nhau cho mọi người (vào / nghỉ giữa kỳ vẫn cả tháng);
 * Công thực tế = Ngày PC cơm = số ngày làm việc (không phải lễ đã xác nhận) có Check IN. Khoá theo userId; người chưa có tài khoản → computeReport truyền missingDays (công chuẩn, 0, 0).
 */
async function computeDays(client: Client, period: string, userIds: readonly string[]) {
  const [{ settings }, holidays, logs] = await Promise.all([
    loadAttendanceSettings(client),
    holidaysOfYear(client, Number(period.slice(0, 4))),
    userIds.length
      ? client.attendanceLog.findMany({ where: { workDate: periodBounds(period), userId: { in: [...userIds] } }, select: { userId: true, workDate: true } })
      : Promise.resolve([]),
  ]);
  const confirmed = confirmedHolidaySet(holidays);
  const std = standardDaysOfPeriod(period, settings.workWeekdays, confirmed);
  const datesByUser = new Map<string, string[]>();
  for (const l of logs) datesByUser.set(l.userId, [...(datesByUser.get(l.userId) ?? []), l.workDate.toISOString().slice(0, 10)]);
  const days = new Map<string, OtDaySums>();
  for (const id of userIds) {
    const { worked, meal } = workedDaysOf(datesByUser.get(id) ?? [], period, settings.workWeekdays, confirmed);
    days.set(id, { std, worked, meal });
  }
  return { std, days, unconfirmed: hasUnconfirmedHoliday(period, holidays) };
}

/**
 * Số liệu báo cáo 1 kỳ. Kỳ đã khoá: nhân viên + giờ OT + số công đọc từ bản chốt (đổi quy tắc sau đó không tính lại). Kỳ đang mở: mọi
 * nhân viên đang làm (Thử việc / Đang làm) + người đã nghỉ nhưng có phiếu trong kỳ; giờ OT chỉ tính phiếu Đã duyệt; số công theo Quy tắc
 * tính công (computeDays). Phiếu đang chờ luôn đếm trực tiếp. Lọc Bộ phận theo bộ phận HIỆN TẠI của nhân viên (gồm bộ phận con).
 * Không bao giờ có tài khoản hệ thống / bot (humanEmployeeWhere — cả kỳ đã khoá).
 */
async function computeReport(
  client: Client,
  period: string,
  department: string,
): Promise<{ report: OtReportData; userIds: string[]; pendingHours: number }> {
  const bounds = periodBounds(period);
  const [snapshot, requests, departments] = await Promise.all([
    client.attendancePeriod.findMany({
      where: { period },
      select: { empId: true, otWeekdayH: true, otWeekendH: true, otHolidayH: true, stdDays: true, workedDays: true, mealDays: true },
    }),
    client.otRequest.findMany({ where: { otDate: bounds }, select: { userId: true, otType: true, hours: true, status: true } }),
    client.hrDepartment.findMany({ select: { id: true, name: true, parentId: true } }),
  ]);
  const locked = snapshot.length > 0;
  const deptNodes = new Map(departments.map((d) => [d.id, d]));
  const inDept = department === "all" ? null : departmentSubtree(department, new Map(departments.map((d) => [d.id, d.parentId])));
  const otUserIds = [...new Set(requests.map((r) => r.userId))];
  const employees = await client.employee.findMany({
    where: {
      AND: [
        humanEmployeeWhere(),
        locked
          ? { id: { in: snapshot.map((s) => s.empId) } }
          : { OR: [{ status: { not: "RESIGNED" } }, ...(otUserIds.length ? [{ userId: { in: otUserIds } }] : [])] },
      ],
    },
    select: { id: true, code: true, fullName: true, userId: true, departmentId: true },
  });
  const list: OtReportEmployee[] = employees
    .filter((e) => !inDept || (e.departmentId !== null && inDept.has(e.departmentId)))
    .map((e) => ({
      id: e.id,
      code: e.code,
      fullName: e.fullName,
      userId: e.userId,
      departmentName: e.departmentId ? departmentPathOf(e.departmentId, deptNodes) || null : null,
    }));
  const reqs = requests.map((r) => ({ userId: r.userId, otType: r.otType, hours: num(r.hours), status: r.status }));
  const pending = pendingCountByUser(reqs);
  const sums: Map<string, OtHourSums> = locked
    ? new Map(snapshot.map((s) => [s.empId, { weekday: num(s.otWeekdayH), weekend: num(s.otWeekendH), holiday: num(s.otHolidayH) }]))
    : sumApprovedHours(reqs);
  const userIds = list.flatMap((e) => (e.userId ? [e.userId] : []));
  const open = locked ? null : await computeDays(client, period, userIds);
  const days: Map<string, OtDaySums> = open
    ? open.days
    : new Map(snapshot.map((s) => [s.empId, { std: numOrNull(s.stdDays), worked: numOrNull(s.workedDays), meal: numOrNull(s.mealDays) }]));
  // Kỳ mở: hồ sơ chưa gắn tài khoản (không có lượt chấm công) vẫn có công chuẩn cả tháng, công thực tế / PC cơm = 0.
  const missingDays: OtDaySums | undefined = open ? { std: open.std, worked: 0, meal: 0 } : undefined;
  const rows = buildReportRows({ employees: list, sums, sumsBy: locked ? "employee" : "user", pending, days, missingDays });
  return {
    report: {
      period,
      locked,
      department,
      rows,
      pending_total: rows.reduce((n, r) => n + r.pending_count, 0),
      std_days: open ? open.std : mostCommonValue(rows.map((r) => r.std_days)),
      holiday_unconfirmed: open ? open.unconfirmed : false,
    },
    userIds,
    // OGS-343: giờ phiếu đang chờ của đúng những người có dòng trong báo cáo (cùng tập với pending_total).
    pendingHours: pendingHoursOf(reqs, new Set(list.flatMap((e) => (e.userId ? [e.userId] : [])))),
  };
}

/**
 * Số lần vào trễ trong kỳ (OGS-193) từ attendance_logs, cùng luật isLateCheckIn với lịch sử chấm công. "Tất cả bộ phận" → mọi người có
 * chấm công trong kỳ (kể cả người chưa có hồ sơ nhân viên) trừ tài khoản hệ thống / bot (OGS-246); 1 bộ phận → chỉ nhân viên đang lọc
 * (chưa có hồ sơ / bộ phận thì không vào). Giờ vào ca + phút trễ theo Cài đặt chấm công. Đọc thẳng DB mỗi lần (không cache).
 */
async function countLateInPeriod(period: string, department: string, userIds: readonly string[]): Promise<number> {
  if (department !== "all" && userIds.length === 0) return 0;
  const logs = await db.attendanceLog.findMany({
    where: { workDate: periodBounds(period), ...(department === "all" ? { user: humanUserWhere() } : { userId: { in: [...userIds] } }) },
    select: { checkInAt: true },
  });
  return countLateCheckIns(logs, await attendanceLateConfig());
}

async function reportOf(actor: OtActor, rawPeriod: string | null, rawDepartment: string | null, now: Date) {
  if (!canViewOtReport(actor)) throw forbidden();
  const period = rawPeriod?.trim() ? parsePeriod(rawPeriod) : monthKey(currentVnMonth(now));
  if (!period) throw bad(OT_MSG.periodInvalid);
  return computeReport(db, period, await parseDepartment(db, rawDepartment));
}

/** Số 1 tháng của báo cáo «Tất cả bộ phận» + tổng giờ phiếu đang chờ (OGS-343). */
export interface OtMonthReport {
  report: OtReportData;
  pendingHours: number;
}

/**
 * OGS-343 — Tab 6 «Nhân sự & Năng lực» của CEO Command Center: báo cáo Chấm công & OT «Tất cả bộ phận» của từng tháng trong kỳ — ĐÚNG
 * computeReport của trang /attendance (giờ OT đã duyệt / bản chốt kỳ đã khoá, phiếu đang chờ, Công chuẩn / Công thực tế theo Quy tắc tính
 * công) để số 2 trang luôn khớp. KHÔNG kiểm quyền OT: nơi gọi phải qua cổng CEO Radar trước (people-server.ts). Chỉ đọc, không có cột tiền.
 * Đọc lần lượt từng tháng (kỳ Năm = 12 tháng) để không chiếm hết kết nối DB.
 */
export async function otMonthReports(periods: readonly string[]): Promise<OtMonthReport[]> {
  const out: OtMonthReport[] = [];
  for (const raw of periods) {
    const period = parsePeriod(raw);
    if (!period) throw bad(OT_MSG.periodInvalid);
    const { report, pendingHours } = await computeReport(db, period, "all");
    out.push({ report, pendingHours });
  }
  return out;
}

/** Báo cáo Chấm công & OT (AC7, AC9): chỉ People / CEO. period trống → tháng hiện tại (giờ VN). Kèm số lần vào trễ (OGS-193). */
export async function otReport(actor: OtActor, rawPeriod: string | null, rawDepartment: string | null, now: Date): Promise<OtReportApi> {
  const { report, userIds } = await reportOf(actor, rawPeriod, rawDepartment, now);
  return { ...report, late_count: await countLateInPeriod(report.period, report.department, userIds) };
}

/** Số liệu cho file Excel — cùng quyền + bộ lọc với otReport, không đếm vào trễ (Excel giữ đúng 12 cột). */
export async function otReportForExport(actor: OtActor, rawPeriod: string | null, rawDepartment: string | null, now: Date): Promise<OtReportData> {
  return (await reportOf(actor, rawPeriod, rawDepartment, now)).report;
}

/**
 * Khoá kỳ (chỉ People): ghi bản chốt attendance_periods cho MỌI nhân viên của kỳ (không có bot): giờ OT 3 loại từ phiếu Đã duyệt + Công
 * chuẩn, Công thực tế, Ngày PC cơm theo Quy tắc tính công lúc khoá (OGS-246); Nghỉ phép, Nghỉ không phép để trống. Kỳ đã khoá / chưa tới /
 * không có nhân viên → 409. Không mở lại được (ngoài phạm vi).
 */
export async function lockOtPeriod(actor: OtActor, body: unknown, now: Date): Promise<{ period: string; employees: number; pending: number }> {
  if (!canLockOtPeriod(actor)) throw forbidden();
  const raw = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>).period : null;
  const period = parsePeriod(raw);
  if (!period) throw bad(OT_MSG.periodInvalid);
  if (period > monthKey(currentVnMonth(now))) throw new OtError(409, "ot_period_future", otMsg(OT_MSG.periodFuture, { period }));
  try {
    return await db.$transaction(
      async (tx) => {
        await lockKey(tx, `ot-period:${period}`);
        if ((await lockedPeriodsOf(tx, [period])).size) throw new OtError(409, "ot_period_already_locked", otMsg(OT_MSG.periodAlreadyLocked, { period }));
        const { report } = await computeReport(tx, period, "all");
        if (report.rows.length === 0) throw new OtError(409, "ot_period_empty", otMsg(OT_MSG.periodEmpty, { period }));
        await tx.attendancePeriod.createMany({
          data: report.rows.map((r) => ({
            period,
            empId: r.emp_key,
            otWeekdayH: new Prisma.Decimal(r.ot_weekday_h.toFixed(2)),
            otWeekendH: new Prisma.Decimal(r.ot_weekend_h.toFixed(2)),
            otHolidayH: new Prisma.Decimal(r.ot_holiday_h.toFixed(2)),
            stdDays: r.std_days === null ? null : new Prisma.Decimal(r.std_days.toFixed(2)),
            workedDays: r.worked_days === null ? null : new Prisma.Decimal(r.worked_days.toFixed(2)),
            mealDays: r.meal_days === null ? null : new Prisma.Decimal(r.meal_days.toFixed(2)),
          })),
        });
        return { period, employees: report.rows.length, pending: report.pending_total };
      },
      { timeout: 20_000, maxWait: 10_000 },
    );
  } catch (err) {
    if (isUniqueViolation(err)) throw new OtError(409, "ot_period_already_locked", otMsg(OT_MSG.periodAlreadyLocked, { period }));
    throw err;
  }
}
