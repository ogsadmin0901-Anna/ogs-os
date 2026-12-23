import "server-only";
import { Prisma, type WorkItem } from "@prisma/client";
import { db } from "@/lib/db";
import { vnToday, type Ymd } from "@/lib/calendar-time";
import { nextTaskNumber } from "@/lib/work-item-create";
import { syncWorkReminders } from "@/lib/work-reminder";
import { holidaySetOf, type HolidaySet } from "@/lib/recurrence/work-calendar-model";
import {
  anchorOf,
  copyDates,
  dedupeKey,
  occurrenceOn,
  periodKeyFor,
  recurrenceCode,
  recurrenceEnded,
  remindAtFor,
  remindReference,
  type CustomUnit,
  type EndKind,
  type RecurrenceRule,
  type RemindBefore,
} from "@/lib/recurrence/recurrence-model";

// OGS-215 — lặp lại việc theo kỳ (phần máy chủ). Luật thuần: recurrence-model.ts + work-calendar-model.ts. Server-only, KHÔNG "use server".
//  - saveTaskRecurrence: lúc tạo việc gốc (createTaskCore, cùng giao dịch) — lưu quy tắc + khoá kỳ của chính việc gốc (lần 1).
//  - generateRecurringTasks: hàm sinh kỳ hiện tại, chạy cùng nhịp quét nhắc việc (src/lib/work-item-reminder.ts) — mỗi kỳ chép việc gốc thành
//    việc mới có khoá "Nhãn|-|R:<id gốc>|Kỳ". UNIQUE dedupe_key chặn trùng: lỗi trùng (P2002) = kỳ đã có → bỏ qua im lặng, không báo ai.
//  - insertGeneratedTask: ghi 1 việc tự sinh (dùng chung với mẫu E-com — src/lib/ecom-ops/ecom-ops-server.ts).

type Tx = Prisma.TransactionClient;

export const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/** Ngày lễ của năm nay + năm sau (đủ cho dời ngày làm việc qua cuối năm). */
export async function loadHolidays(today: Ymd = vnToday()): Promise<HolidaySet> {
  const year = Number(today.slice(0, 4));
  const rows = await db.holiday.findMany({ where: { year: { in: [year - 1, year, year + 1] } }, select: { date: true } });
  return holidaySetOf(rows);
}

const ymdOfDate = (d: Date | null | undefined): Ymd | null => (d ? d.toISOString().slice(0, 10) : null);

/**
 * Lưu quy tắc lặp của việc gốc vừa tạo (trong giao dịch tạo việc): khoá kỳ của chính việc gốc (lần 1 — tạo tay hôm nay thì hàm sinh không
 * ra thêm việc cùng kỳ) + đếm 1. Không lặp lại → không ghi gì.
 */
export async function saveTaskRecurrence(tx: Tx, item: Pick<WorkItem, "id" | "brandId" | "startDate" | "deadline" | "createdAt">, rule: RecurrenceRule, remindBefore: RemindBefore): Promise<void> {
  const anchor = anchorOf({ startDate: ymdOfDate(item.startDate), deadline: ymdOfDate(item.deadline), createdAt: item.createdAt });
  const period = periodKeyFor(rule, anchor);
  await tx.taskRecurrence.create({
    data: {
      workItemId: item.id,
      kind: rule.kind,
      weekdays: rule.weekdays.length ? rule.weekdays : [1],
      monthDay: rule.monthDay,
      customEvery: rule.customEvery,
      customUnit: rule.customUnit,
      endKind: rule.endKind,
      endDate: rule.endDate ? new Date(`${rule.endDate}T00:00:00Z`) : null,
      endCount: rule.endCount,
      remindBefore,
      lastPeriodKey: period,
      generatedCount: 1,
    },
  });
  await tx.workItem.update({
    where: { id: item.id },
    data: { dedupeKey: dedupeKey({ brandId: item.brandId, platform: null, code: recurrenceCode(item.id), period }) },
  });
}

/** Lúc nhắc theo "Nhắc trước" cho 1 việc (hạn có giờ → hạn ngày 17:00 → ngày bắt đầu 17:00). */
export function remindAtOf(remindBefore: RemindBefore | string | null | undefined, dates: { deadlineAt?: Date | null; deadline?: Ymd | null; startDate?: Ymd | null }): Date | null {
  return remindAtFor(remindReference(dates), remindBefore);
}

// ---------- Ghi 1 việc tự sinh ----------

export interface GeneratedTaskData {
  spaceId: string;
  typeId: string | null;
  title: string;
  description: string | null;
  reporterId: string | null;
  assigneeId: string | null;
  managerId?: string | null;
  priority?: WorkItem["priority"];
  area: WorkItem["area"];
  workspace: WorkItem["workspace"];
  brandId: string | null;
  parentId: string | null;
  productId?: string | null;
  serviceId?: string | null;
  teamId?: string | null;
  taskGroup?: string | null;
  sourceOfGrowth?: string | null;
  collaboratorIds?: string[];
  reviewerId?: string | null;
  isPrivate?: boolean;
  opsGroup?: WorkItem["opsGroup"];
  securityLevelId?: string | null;
  startDate: Ymd | null;
  deadline: Ymd | null;
  deadlineAt: Date | null;
  remindAt: Date | null;
  remindUserIds: string[];
  dedupeKey: string;
}

/**
 * Ghi 1 việc tự sinh trong giao dịch của nơi gọi: số KEY-n (khoá theo space), mã TASK (trigger DB), gắn khách, việc con (checklist), nhắc
 * hạn 09:00. Khoá trùng → P2002 (nơi gọi bỏ qua). Không thông báo / revalidate (chạy trong lần quét nền).
 */
export async function insertGeneratedTask(
  tx: Tx,
  data: GeneratedTaskData,
  extra: { customerIds: string[]; subtasks: { title: string; assigneeId: string | null; managerId?: string | null; deadline: Ymd | null }[] },
): Promise<WorkItem> {
  const taskNumber = await nextTaskNumber(tx, data.spaceId);
  const maxOrder = await tx.workItem.aggregate({ _max: { backlogOrder: true } });
  const day = (ymd: Ymd | null) => (ymd ? new Date(`${ymd}T00:00:00Z`) : null);
  const item = await tx.workItem.create({
    data: {
      spaceId: data.spaceId,
      typeId: data.typeId,
      title: data.title.slice(0, 200),
      description: data.description,
      reporterId: data.reporterId,
      assigneeId: data.assigneeId,
      managerId: data.managerId ?? null,
      priority: data.priority ?? "MEDIUM",
      status: "TODO",
      intake: "ACCEPTED",
      area: data.area,
      workspace: data.workspace,
      brandId: data.brandId,
      parentId: data.parentId,
      productId: data.productId ?? null,
      serviceId: data.serviceId ?? null,
      teamId: data.teamId ?? null,
      taskGroup: data.taskGroup ?? null,
      sourceOfGrowth: data.sourceOfGrowth ?? null,
      collaboratorIds: data.collaboratorIds ?? [],
      reviewerId: data.reviewerId ?? null,
      isPrivate: data.isPrivate ?? false,
      ...(data.opsGroup ? { opsGroup: data.opsGroup } : {}),
      securityLevelId: data.securityLevelId ?? null,
      startDate: day(data.startDate),
      deadline: day(data.deadline),
      deadlineAt: data.deadlineAt,
      remindAt: data.remindAt,
      remindUserIds: data.remindAt ? data.remindUserIds : [],
      dedupeKey: data.dedupeKey,
      taskNumber,
      backlogOrder: (maxOrder._max.backlogOrder ?? 0) + 1,
    },
  });
  for (const customerId of extra.customerIds) {
    await tx.crmCustomerWorkItem.create({ data: { customerId, workItemId: item.id, createdById: data.reporterId } });
  }
  let order = 0;
  for (const s of extra.subtasks) {
    const n = await nextTaskNumber(tx, data.spaceId);
    await tx.subtask.create({
      data: {
        title: s.title.slice(0, 200),
        workItemId: item.id,
        assigneeId: s.assigneeId,
        managerId: s.managerId ?? null,
        reporterId: data.reporterId,
        deadline: day(s.deadline),
        taskNumber: n,
        order: order++,
      },
    });
  }
  if (item.assigneeId && (item.deadline || item.deadlineAt)) await syncWorkReminders(tx, item.id);
  return item;
}

// ---------- Hàm sinh kỳ của việc lặp ----------

const ORIGIN_SELECT = {
  id: true,
  title: true,
  description: true,
  spaceId: true,
  typeId: true,
  status: true,
  priority: true,
  reporterId: true,
  assigneeId: true,
  managerId: true,
  collaboratorIds: true,
  reviewerId: true,
  area: true,
  workspace: true,
  brandId: true,
  parentId: true,
  productId: true,
  serviceId: true,
  teamId: true,
  taskGroup: true,
  sourceOfGrowth: true,
  isPrivate: true,
  opsGroup: true,
  securityLevelId: true,
  startDate: true,
  deadline: true,
  deadlineAt: true,
  createdAt: true,
  assignee: { select: { locked: true, accountStatus: true } },
  crmCustomerLinks: { select: { customerId: true } },
  subtasks: { orderBy: { order: "asc" }, select: { title: true, assigneeId: true, managerId: true } },
} satisfies Prisma.WorkItemSelect;

/** Tối đa số quy tắc xét mỗi lần quét. */
const RECURRENCE_BATCH = 500;

export interface GenerateResult {
  created: number;
  skipped: number;
}

/** Quy tắc trong DB → kiểu thuần. */
export function ruleOf(row: {
  kind: string;
  weekdays: number[];
  monthDay: string | null;
  customEvery: number | null;
  customUnit: string | null;
  endKind: string;
  endDate: Date | null;
  endCount: number | null;
}): RecurrenceRule | null {
  if (row.kind === "none") return null;
  return {
    kind: row.kind as RecurrenceRule["kind"],
    weekdays: row.weekdays,
    monthDay: row.monthDay,
    customEvery: row.customEvery,
    customUnit: (row.customUnit as CustomUnit | null) ?? null,
    endKind: (row.endKind as EndKind) ?? "never",
    endDate: ymdOfDate(row.endDate),
    endCount: row.endCount,
  };
}

/**
 * Sinh kỳ hiện tại cho mọi việc lặp (hoặc 1 việc gốc — `originId`). Chạy lại nhiều lần / nhiều tiến trình cùng lúc vẫn không ra trùng
 * (UNIQUE dedupe_key, lỗi trùng bỏ qua). Người làm của việc gốc bị khoá tài khoản (đã nghỉ việc) → dừng sinh (nghỉ phép không dừng).
 */
export async function generateRecurringTasks(now: Date = new Date(), opts: { originId?: string; brandId?: string; holidays?: HolidaySet } = {}): Promise<GenerateResult> {
  const today = vnToday(now);
  const holidays = opts.holidays ?? (await loadHolidays(today));
  const rows = await db.taskRecurrence.findMany({
    where: {
      kind: { not: "none" },
      ...(opts.originId ? { workItemId: opts.originId } : {}),
      ...(opts.brandId ? { workItem: { brandId: opts.brandId } } : {}),
    },
    take: RECURRENCE_BATCH,
    orderBy: { updatedAt: "asc" },
    select: {
      id: true,
      kind: true,
      weekdays: true,
      monthDay: true,
      customEvery: true,
      customUnit: true,
      endKind: true,
      endDate: true,
      endCount: true,
      remindBefore: true,
      lastPeriodKey: true,
      generatedCount: true,
      workItem: { select: ORIGIN_SELECT },
    },
  });
  const result: GenerateResult = { created: 0, skipped: 0 };
  for (const row of rows) {
    const rule = ruleOf(row);
    const origin = row.workItem;
    if (!rule || !origin?.spaceId) continue;
    if (origin.assignee && (origin.assignee.locked || origin.assignee.accountStatus === "LOCKED")) continue;
    const anchor = anchorOf({ startDate: ymdOfDate(origin.startDate), deadline: ymdOfDate(origin.deadline), createdAt: origin.createdAt });
    const occ = occurrenceOn(rule, today, anchor, holidays);
    if (!occ || occ.periodKey === row.lastPeriodKey) continue;
    if (recurrenceEnded(rule, { day: occ.day, generatedCount: row.generatedCount })) continue;
    const dates = copyDates({ anchor, deadline: ymdOfDate(origin.deadline), deadlineAt: origin.deadlineAt }, occ.day);
    const remindAt = remindAtOf(row.remindBefore, dates);
    const remindTo = origin.assigneeId ?? origin.reporterId;
    try {
      await db.$transaction(async (tx) => {
        await insertGeneratedTask(
          tx,
          {
            spaceId: origin.spaceId!,
            typeId: origin.typeId,
            title: origin.title,
            description: origin.description,
            reporterId: origin.reporterId,
            assigneeId: origin.assigneeId,
            managerId: origin.managerId,
            priority: origin.priority,
            area: origin.area,
            workspace: origin.workspace,
            brandId: origin.brandId,
            parentId: origin.parentId,
            productId: origin.productId,
            serviceId: origin.serviceId,
            teamId: origin.teamId,
            taskGroup: origin.taskGroup,
            sourceOfGrowth: origin.sourceOfGrowth,
            collaboratorIds: origin.collaboratorIds,
            reviewerId: origin.reviewerId,
            isPrivate: origin.isPrivate,
            opsGroup: origin.opsGroup,
            securityLevelId: origin.securityLevelId,
            startDate: dates.startDate,
            deadline: dates.deadline,
            deadlineAt: dates.deadlineAt,
            remindAt,
            remindUserIds: remindTo ? [remindTo] : [],
            dedupeKey: dedupeKey({ brandId: origin.brandId, platform: null, code: recurrenceCode(origin.id), period: occ.periodKey }),
          },
          {
            customerIds: origin.crmCustomerLinks.map((l) => l.customerId),
            subtasks: origin.subtasks.map((s) => ({ title: s.title, assigneeId: s.assigneeId, managerId: s.managerId, deadline: dates.deadline })),
          },
        );
        await tx.taskRecurrence.update({ where: { id: row.id }, data: { lastPeriodKey: occ.periodKey, generatedCount: { increment: 1 } } });
      });
      result.created++;
    } catch (err) {
      if (!isUniqueViolation(err)) throw err;
      // Kỳ này đã có việc (lần quét khác vừa sinh / tạo tay cùng kỳ) → ghi nhận kỳ, không báo lỗi.
      await db.taskRecurrence.updateMany({ where: { id: row.id, generatedCount: row.generatedCount }, data: { lastPeriodKey: occ.periodKey } });
      result.skipped++;
    }
  }
  return result;
}
