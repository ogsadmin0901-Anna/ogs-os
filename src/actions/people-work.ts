"use server";

import { z } from "zod";
import { parseInput } from "@/lib/validations/goal";
import { vnToday } from "@/lib/calendar-time";
import { PLAN_VIEWS } from "@/lib/my-work-plan-model";
import { KANBAN_COLUMNS } from "@/lib/my-work-v3-model";
import { requireHrDirectory } from "@/lib/hr/access";
import { cleanPeopleWorkAnchor } from "@/lib/hr/people-work-model";
import { loadPeopleWork, movePeopleWorkTaskFor, type PeopleWorkLoad } from "@/lib/hr/people-work-server";

// OGS-418 — thao tác của tab "Công việc" của People (/hr/work). Mọi lượt qua cổng People ở máy chủ (requireHrDirectory — như trang), phạm vi
// việc: khối PEOPLE + quyền đọc việc (people-work-server.ts). Tick Done đi đúng luồng tick có sẵn (TaskTick → complete-task), tạo việc qua hộp
// Tạo việc chung (QuickCreateDialog → luật Không gian của vai) — không có action ghi riêng cho 2 việc đó. Kéo Kanban: movePeopleWorkTask.

const loadSchema = z.object({ view: z.enum(PLAN_VIEWS), anchor: z.string().max(10) });
const moveSchema = z.object({
  id: z.string().min(1).max(40),
  status: z.enum(KANBAN_COLUMNS),
  blockedReason: z.string().max(2000).nullish(),
});

/** Tải lại tab (đổi kỳ, sau khi tick / kéo / tạo việc) — số đếm luôn tính lại ở máy chủ. */
export async function getPeopleWork(input: { view: string; anchor: string }): Promise<PeopleWorkLoad> {
  const { session } = await requireHrDirectory();
  const q = parseInput(loadSchema, input);
  return loadPeopleWork(session, { view: q.view, anchor: cleanPeopleWorkAnchor(q.anchor, vnToday()) });
}

/** Kéo card / menu đổi trạng thái ở Kanban của tab. */
export async function movePeopleWorkTask(input: { id: string; status: string; blockedReason?: string | null }) {
  const { session } = await requireHrDirectory();
  const m = parseInput(moveSchema, input);
  return movePeopleWorkTaskFor(session, { id: m.id, status: m.status, blockedReason: m.blockedReason ?? null });
}
