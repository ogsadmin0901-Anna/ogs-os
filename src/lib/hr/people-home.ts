import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { vnInstant, vnToday, vnYmd, type Ymd } from "@/lib/calendar-time";
import { getUserGrants } from "@/lib/rbac/can";
import { readableWorkItemWhere } from "@/lib/work-item-access";
import { OPEN_STATUS } from "@/lib/work-item-status";
import { workItemHref } from "@/lib/search/global-search-model";
import { HR_FIN_SPACE_TYPE } from "@/lib/hr-fin/hr-fin-model";
import { ensureHrSeeded, viewerOf } from "@/lib/hr/access";
import { loadEmployeeRows } from "@/lib/hr/queries";
import { flattenTree, toYmd } from "@/lib/hr/hr-model";
import { OFFBOARDING_ITEMS } from "@/lib/hr/offboarding-model";
import { OT_PENDING_STATUSES } from "@/lib/attendance/ot-model";
import { CORRECTION_PENDING } from "@/lib/attendance/attendance-correction-model";
import { loadPeoplePayroll, canSeePeoplePayroll } from "@/lib/hr/people-payroll";
import {
  buildPeopleStudio,
  departmentScope,
  monthChoices,
  parsePeopleStudioFilters,
  payrollSectionIf,
  type PeopleStudio,
  type PeopleTabHome,
} from "@/lib/hr/people-studio-model";
import {
  ACTIVE_STATUSES,
  PEOPLE_SECTION_ERROR,
  PEOPLE_TASK_LIMIT,
  RESIGNED_HISTORY,
  activeEmployees,
  canOpenPeopleHome,
  contractTypeBreakdown,
  countMissingProfiles,
  countResigned,
  currentContracts,
  departmentBreakdown,
  peopleOk,
  upcomingMilestones,
  windowStart,
  type PeopleOverview,
  type PeopleSection,
  type PeopleTask,
} from "@/lib/hr/people-home-model";

// Đọc dữ liệu Trang chủ People (W35 — OGS-198). Server-only, KHÔNG "use server". Trang /overview/people và GET /api/v1/people-home gọi
// canOpenPeopleHomeFor TRƯỚC khi đọc gì (thiếu quyền → 403). Luật thuần: people-home-model.ts.
//  - Danh sách nhân sự = loadEmployeeRows (cùng luật lọc trang /hr/employees) → số Nhân sự đang làm / theo phòng khớp trang Nhân sự.
//  - Mọi truy vấn select tường minh. KHÔNG đọc bảng / trường lương nào. Hồ sơ còn thiếu kiểm CCCD / SĐT / liên hệ
//    khẩn cấp bằng ĐIỀU KIỆN của truy vấn (chỉ lấy id người đủ) — không đọc giá trị các trường đó.

const EMPLOYEE_HREF = (id: string) => `/hr/employees/${encodeURIComponent(id)}`;

/** Người gọi mở được Trang chủ People không (V6.3 CEO / People, Admin). */
export async function canOpenPeopleHomeFor(session: AuthSession): Promise<boolean> {
  return canOpenPeopleHome(await getUserGrants(session.user.id));
}

async function withSection<T>(what: string, load: () => Promise<T>): Promise<PeopleSection<T>> {
  try {
    return peopleOk(await load());
  } catch (err) {
    console.error(`[people-home] tải ${what} lỗi`, err);
    return PEOPLE_SECTION_ERROR;
  }
}

/** Có chữ (khác rỗng) — điều kiện Prisma, không đọc giá trị. */
const filled = (field: "idNumber" | "personalPhone" | "emergencyName" | "emergencyPhone"): Prisma.EmployeePersonalWhereInput => ({
  AND: [{ [field]: { not: null } }, { NOT: { [field]: "" } }],
});

/** 4 ô số + 2 biểu đồ + Sắp tới. */
export async function loadPeopleOverview(session: AuthSession, today: Ymd, now: Date): Promise<PeopleOverview> {
  await ensureHrSeeded();
  const viewer = await viewerOf(session);
  const rows = await loadEmployeeRows(viewer);
  const active = activeEmployees(rows);
  const activeIds = active.map((e) => e.id);
  const activeWhere: Prisma.EmployeeWhereInput = { status: { in: [...ACTIVE_STATUSES] } };
  const from = vnInstant(windowStart(today), 0);

  const [contracts, personalComplete, resigned] = await Promise.all([
    db.employeeContract.findMany({
      where: { employee: activeWhere },
      select: { employeeId: true, type: true, startDate: true, endDate: true, createdAt: true },
    }),
    // Người có đủ ngày sinh, CCCD, SĐT cá nhân, liên hệ khẩn cấp (tên + SĐT) — chỉ lấy id.
    db.employeePersonal.findMany({
      where: {
        employee: activeWhere,
        AND: [{ birthDate: { not: null } }, filled("idNumber"), filled("personalPhone"), filled("emergencyName"), filled("emergencyPhone")],
      },
      select: { employeeId: true },
    }),
    // Lịch sử đổi trạng thái sang Nghỉ việc trong 12 tháng gần nhất (giờ VN, kể cả hôm nay).
    db.employeeHistory.findMany({
      where: { field: RESIGNED_HISTORY.field, newValue: RESIGNED_HISTORY.newValue, createdAt: { gte: from, lte: now } },
      select: { employeeId: true, createdAt: true },
    }),
  ]);

  // Người nghỉ việc chỉ đếm khi người xem thấy họ ở trang Nhân sự (hr.manage — đã kiểm ở cổng trang).
  const visibleIds = new Set(rows.map((r) => r.id));
  const current = currentContracts(contracts);
  const complete = new Set(personalComplete.map((p) => p.employeeId));

  return {
    stats: {
      activeCount: active.length,
      openPositions: null,
      resigned12m: countResigned(
        resigned.filter((h) => visibleIds.has(h.employeeId)),
        from,
        now,
      ),
      missingProfiles: countMissingProfiles(
        active.map((e) => {
          const personal = complete.has(e.id);
          return {
            hasBirthDate: personal,
            hasIdNumber: personal,
            hasPersonalPhone: personal,
            hasEmergencyContact: personal,
            hasDepartment: !!e.departmentId,
            hasCurrentContract: current.has(e.id),
          };
        }),
      ),
    },
    byDepartment: departmentBreakdown(active),
    byContractType: contractTypeBreakdown(activeIds, current),
    upcoming: upcomingMilestones({ active, contracts, today, hrefOf: EMPLOYEE_HREF }),
  };
}

/** Việc chưa xong trong space HR & FIN mà người xem thấy (cùng luật màn Công việc), hạn gần trước, tối đa 10. */
/** Việc chưa xong trong space HR & FIN mà người xem thấy — dùng chung cho thẻ Việc People và ô "Việc HR chờ xử lý" (G3). */
const hrTaskWhere = (session: AuthSession): Prisma.WorkItemWhereInput => ({
  AND: [readableWorkItemWhere(session), { space: { type: HR_FIN_SPACE_TYPE } }, { status: OPEN_STATUS }],
});

export async function loadPeopleTasks(session: AuthSession): Promise<PeopleTask[]> {
  const items = await db.workItem.findMany({
    where: hrTaskWhere(session),
    select: {
      id: true,
      title: true,
      deadline: true,
      taskCode: true,
      taskNumber: true,
      spaceId: true,
      space: { select: { key: true } },
    },
    orderBy: [{ deadline: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }, { id: "asc" }],
    take: PEOPLE_TASK_LIMIT,
  });
  return items.flatMap((w) =>
    w.spaceId
      ? [
          {
            id: w.id,
            code: w.taskCode ?? null,
            title: w.title,
            deadline: w.deadline ? w.deadline.toISOString().slice(0, 10) : null,
            href: workItemHref(w.spaceId, w.id),
          },
        ]
      : [],
  );
}

// ---------- Tab Tổng quan People Studio (OGS-417) ----------

export type SearchParamsRecord = Record<string, string | string[] | undefined>;

/** Lựa chọn của thanh lọc (máy chủ dựng — phòng theo cây như ô chọn phòng của tab 3). */
export interface PeopleStudioOptions {
  months: string[];
  departments: { id: string; name: string; depth: number }[];
}

export interface PeopleStudioData {
  studio: PeopleStudio;
  options: PeopleStudioOptions;
}

const RESIGNED_STATUS = "RESIGNED" as const;

/**
 * 5 ô KPI, biểu đồ, cảnh báo theo bộ lọc ?month=&department=&status= (luật: people-studio-model.ts). Người gọi đã kiểm
 * canOpenPeopleHomeFor. Danh sách nhân sự = loadEmployeeRows (cùng tab 3, đã bỏ Bot) → đếm bằng countHeadcount của tab 4. Phiếu OT / chỉnh
 * công chờ duyệt: mọi phiếu đang ở trạng thái chờ (mọi cấp — G4), cùng hằng trạng thái của tab 7. KHÔNG đọc lương.
 */
export async function loadPeopleStudio(session: AuthSession, params: SearchParamsRecord, today: Ymd): Promise<PeopleStudioData> {
  await ensureHrSeeded();
  const viewer = await viewerOf(session);
  const [rows, departments] = await Promise.all([
    loadEmployeeRows(viewer),
    db.hrDepartment.findMany({ select: { id: true, name: true, parentId: true, isActive: true, sortOrder: true } }),
  ]);
  const filters = parsePeopleStudioFilters(params, today, new Set(departments.map((d) => d.id)));
  const scope = departmentScope(filters.departmentId, departments);
  const userInScope = scope ? { user: { is: { employee: { is: { departmentId: { in: [...scope] } } } } } } : {};

  const [resigned, resignedHistory, contracts, hrTasksOpen, pendingOt, pendingCorrections] = await Promise.all([
    // Người nghỉ việc: ngày nghỉ (nút Nghỉ việc — OGS-419) + checklist nghỉ việc (chỉ mã + đã xong).
    db.employee.findMany({
      where: { status: RESIGNED_STATUS },
      select: { id: true, resignedAt: true, offboardingItems: { select: { itemCode: true, done: true } } },
    }),
    // Hồ sơ nghỉ trước khi có ngày nghỉ: lấy ngày đổi trạng thái sang Nghỉ việc trong lịch sử.
    db.employeeHistory.findMany({
      where: { field: RESIGNED_HISTORY.field, newValue: RESIGNED_HISTORY.newValue },
      select: { employeeId: true, createdAt: true },
    }),
    db.employeeContract.findMany({
      where: { employee: { status: { in: [...ACTIVE_STATUSES] } } },
      select: { employeeId: true, type: true, startDate: true, endDate: true, createdAt: true },
    }),
    db.workItem.count({ where: hrTaskWhere(session) }),
    db.otRequest.count({ where: { status: { in: [...OT_PENDING_STATUSES] }, ...userInScope } }),
    db.attendanceCorrection.count({ where: { status: { in: [...CORRECTION_PENDING] }, ...userInScope } }),
  ]);

  const resignedAt = new Map(resigned.map((r) => [r.id, r.resignedAt]));
  const historyDate = new Map<string, Date>();
  for (const h of resignedHistory) {
    const cur = historyDate.get(h.employeeId);
    if (!cur || h.createdAt > cur) historyDate.set(h.employeeId, h.createdAt);
  }
  const resignedOn = (id: string): Ymd | null => {
    const at = resignedAt.get(id);
    if (at) return toYmd(at);
    const h = historyDate.get(id);
    return h ? vnYmd(h) : null;
  };

  const studio = buildPeopleStudio({
    employees: rows.map((r) => ({
      id: r.id,
      fullName: r.fullName,
      status: r.status,
      departmentId: r.departmentId,
      jobTitleId: r.jobTitleId,
      jobTitleName: r.jobTitleName,
      startDate: r.startDate,
      resignedOn: r.status === RESIGNED_STATUS ? resignedOn(r.id) : null,
    })),
    contracts,
    departments,
    // Checklist chỉ có ở luồng Nghỉ việc mới (có ngày nghỉ) — hồ sơ nghỉ cũ không bị báo "chưa xong".
    offboarding: resigned
      .filter((r) => r.resignedAt)
      .map((r) => ({
        employeeId: r.id,
        done: OFFBOARDING_ITEMS.filter((code) => r.offboardingItems.some((i) => i.itemCode === code && i.done)).length,
        total: OFFBOARDING_ITEMS.length,
      })),
    filters,
    today,
    hrTasksOpen,
    pendingOt,
    pendingCorrections,
    hrefOf: EMPLOYEE_HREF,
  });
  return {
    studio,
    options: {
      months: monthChoices(today),
      departments: flattenTree(departments).map((d) => ({ id: d.id, name: d.name, depth: d.depth })),
    },
  };
}

/** Cả trang (API) — người gọi đã kiểm canOpenPeopleHomeFor. Mỗi phần lỗi riêng. Khối lương chỉ đọc khi có quyền lương. */
export async function loadPeopleHome(session: AuthSession, params: SearchParamsRecord = {}, now: Date = new Date()): Promise<PeopleTabHome> {
  const today = vnToday(now);
  const [overview, tasks, studio, allowed] = await Promise.all([
    withSection("overview", () => loadPeopleOverview(session, today, now)),
    withSection("tasks", () => loadPeopleTasks(session)),
    withSection("studio", () => loadPeopleStudio(session, params, today)),
    canSeePeoplePayroll(session),
  ]);
  const month = studio.status === "ok" ? studio.data.studio.filters.month : monthChoices(today)[0];
  const payroll = await payrollSectionIf(allowed, async () => {
    const data = await loadPeoplePayroll(session, month).catch((err: unknown) => {
      console.error("[people-home] tải khối chi phí nhân sự lỗi", err instanceof Error ? err.message : "lỗi");
      throw err;
    });
    if (!data) throw new Error("payroll_forbidden");
    return data;
  });
  return {
    today,
    overview,
    tasks,
    studio: studio.status === "ok" ? { status: "ok", data: studio.data.studio } : studio,
    ...(payroll ? { payroll } : {}),
  };
}

export { withSection as withPeopleSection };
