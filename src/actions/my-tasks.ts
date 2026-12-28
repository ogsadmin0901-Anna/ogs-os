"use server";

import { z } from "zod";
import { requireAuth } from "@/lib/require-auth";
import { parseInput } from "@/lib/validations/goal";
import { isYmd, vnToday } from "@/lib/calendar-time";
import { loadTaskPlanData } from "@/lib/tasks/task-plan";
import { loadDayMarksForScope } from "@/lib/my-work-scope";
import type { MyTaskDayMarks, MyWorkData } from "@/lib/my-work-types";
import { parseCeoLink } from "@/lib/ceo/ceo-tasks-model";
import { loadCeoLinkedWork, type CeoLinkedWork } from "@/lib/tasks/ceo-link-work";

// Tab My Tasks (Calendar ?view=tasks, OGS-56): tải lại danh sách theo phạm vi xem (Của tôi / Team / Toàn công ty). Quyền phạm vi kiểm
// ở server (src/lib/my-work-scope.ts) — phạm vi không được phép → ActionError.
// OGS-173: + chế độ Ngày / Tuần / Tháng và ngày mốc — gọi CÙNG hàm lấy việc với GET /api/v1/tasks (src/lib/tasks/task-plan.ts).

const myTasksSchema = z.object({
  scope: z.enum(["mine", "team", "company"], { message: "Phạm vi xem không hợp lệ" }),
  view: z.enum(["day", "week", "month"], { message: "Chế độ xem không hợp lệ" }).optional(),
  from: z.string().refine(isYmd, { message: "Ngày không hợp lệ" }).optional(),
});

export async function getMyTasks(input: { scope: string; view?: string; from?: string }): Promise<MyWorkData> {
  const session = await requireAuth();
  const { scope, view, from } = parseInput(myTasksSchema, input);
  return loadTaskPlanData(session, { scope, view: view ?? "day", from: from ?? vnToday() });
}

const dayMarksSchema = z.object({
  scope: z.enum(["mine", "team", "company"], { message: "Phạm vi xem không hợp lệ" }),
  month: z.string().refine(isYmd, { message: "Ngày không hợp lệ" }),
});

/** OGS-187: chấm lịch nhỏ của tháng chứa `month` (ngày có việc người xem thấy, theo phạm vi — server kiểm quyền). */
export async function getMyTaskDayMarks(input: { scope: string; month: string }): Promise<MyTaskDayMarks> {
  const session = await requireAuth();
  const { scope, month } = parseInput(dayMarksSchema, input);
  return loadDayMarksForScope(session, scope, month);
}

/**
 * OGS-342: tải lại danh sách "Lọc từ CEO" (sau khi đổi trạng thái / tạo việc trong lúc đang lọc). `query` = chuỗi tham số của trang
 * (?view=tasks&from=&to=&pic=…). Không còn tham số CEO hợp lệ → null (màn về bộ lọc thường).
 */
export async function getCeoLinkedTasks(input: { query: string }): Promise<CeoLinkedWork | null> {
  const session = await requireAuth();
  const raw = input && typeof input.query === "string" ? input.query.slice(0, 2000) : "";
  const params = new URLSearchParams(raw);
  const filter = parseCeoLink((name) => params.get(name));
  return filter ? loadCeoLinkedWork(session, filter) : null;
}
