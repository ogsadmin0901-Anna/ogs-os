import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { AuthSession } from "@/lib/require-auth";
import { vnInstant, vnToday, type Ymd } from "@/lib/calendar-time";
import { getUserGrants } from "@/lib/rbac/can";
import { readableWorkItemWhere } from "@/lib/work-item-access";
import { OPEN_STATUS } from "@/lib/work-item-status";
import { workItemHref } from "@/lib/search/global-search-model";
import { HR_FIN_SPACE_TYPE } from "@/lib/hr-fin/hr-fin-model";
import { ensureHrSeeded, viewerOf } from "@/lib/hr/access";
import { loadEmployeeRows } from "@/lib/hr/queries";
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
  type PeopleHome,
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
export async function loadPeopleTasks(session: AuthSession): Promise<PeopleTask[]> {
  const items = await db.workItem.findMany({
    where: { AND: [readableWorkItemWhere(session), { space: { type: HR_FIN_SPACE_TYPE } }, { status: OPEN_STATUS }] },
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
            code: w.taskCode ?? (w.space && w.taskNumber ? `${w.space.key}-${w.taskNumber}` : null),
            title: w.title,
            deadline: w.deadline ? w.deadline.toISOString().slice(0, 10) : null,
            href: workItemHref(w.spaceId, w.id),
          },
        ]
      : [],
  );
}

/** Cả trang (API) — người gọi đã kiểm canOpenPeopleHomeFor. Mỗi phần lỗi riêng. */
export async function loadPeopleHome(session: AuthSession, now: Date = new Date()): Promise<PeopleHome> {
  const today = vnToday(now);
  const [overview, tasks] = await Promise.all([
    withSection("overview", () => loadPeopleOverview(session, today, now)),
    withSection("tasks", () => loadPeopleTasks(session)),
  ]);
  return { today, overview, tasks };
}

export { withSection as withPeopleSection };
