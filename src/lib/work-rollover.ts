import { Prisma, type PrismaClient } from "@prisma/client";
import type { Ymd } from "@/lib/calendar-time";
import { CLOSED_STATUSES } from "@/lib/work-item-status";
import { ROLLOVER_SKIP_TYPE_NAMES } from "@/lib/work-rollover-model";

// OGS-312 — câu TỰ DỜI Ngày làm (lớp DB). Luật + điều kiện: work-rollover-model.ts (rollsOverItem / rollsOverSubtask — giữ 2 nơi khớp nhau).
// Không "server-only" để bài test trên Postgres thật (work-rollover.db.test.ts) gọi được; chỉ gọi từ máy chủ (work-item-reminder.ts).
//  - UPDATE có điều kiện "startDate" < hôm nay → chạy lại trong ngày (nhiều tab / nhiều tiến trình) không cộng 2 lần: dòng đã dời có
//    Ngày làm = hôm nay nên không khớp nữa (2 lệnh chạy cùng lúc: lệnh sau chờ khoá dòng rồi xét lại điều kiện → bỏ qua).
//  - Câu SQL thô: không đụng "updatedAt" (việc không nhảy lên đầu "mới cập nhật", ngày hoàn thành ước theo updatedAt không đổi), không
//    ghi Lịch sử, không đụng Deadline.

type RawClient = Pick<PrismaClient, "$executeRaw">;

export interface RolloverResult {
  items: number;
  subtasks: number;
}

/** Dời Ngày làm < `today` (giờ VN) của việc / việc con hợp lệ về `today`, +1 số lần dời. Trả số dòng đã dời. */
export async function rollOverWorkDates(client: RawClient, today: Ymd): Promise<RolloverResult> {
  const closed = Prisma.join([...CLOSED_STATUSES]);
  const skipTypes = Prisma.join([...ROLLOVER_SKIP_TYPE_NAMES]);
  const items = await client.$executeRaw`
    UPDATE "work_item" AS w
    SET "startDate" = ${today}::date, "rollover_count" = w."rollover_count" + 1
    WHERE w."startDate" < ${today}::date
      AND w."status"::text NOT IN (${closed})
      AND w."intake"::text = 'ACCEPTED'
      AND w."deleted_at" IS NULL
      AND NOT EXISTS (SELECT 1 FROM "work_item_type" AS t WHERE t."id" = w."typeId" AND t."name" IN (${skipTypes}))
      AND NOT EXISTS (SELECT 1 FROM "task_recurrence" AS r WHERE r."work_item_id" = w."id")`;
  const subtasks = await client.$executeRaw`
    UPDATE "subtask" AS s
    SET "startDate" = ${today}::date, "rollover_count" = s."rollover_count" + 1
    WHERE s."startDate" < ${today}::date
      AND s."status"::text NOT IN (${closed})
      AND NOT EXISTS (SELECT 1 FROM "work_item" AS pw WHERE pw."id" = s."workItemId" AND pw."deleted_at" IS NOT NULL)`;
  return { items, subtasks };
}
