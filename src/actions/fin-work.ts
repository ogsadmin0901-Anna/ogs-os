"use server";

import { z } from "zod";
import { parseInput } from "@/lib/validations/goal";
import { vnToday } from "@/lib/calendar-time";
import { PLAN_VIEWS } from "@/lib/my-work-plan-model";
import { requireFinanceView } from "@/lib/finance/finance-access";
import { cleanFinWorkAnchor } from "@/lib/finance/fin-work-model";
import { loadFinWork, type FinWorkLoad } from "@/lib/finance/fin-work-server";

// OGS-396 — tải lại tab "Công việc" của Tài chính (đổi kỳ, sau khi tick / tạo việc). Kiểm finance.view ở máy chủ mỗi lượt (như trang /finance);
// phạm vi việc: khối FINANCE + quyền đọc việc (fin-work-server.ts). Tick Done đi đúng luồng tick có sẵn (TaskTick → complete-task), không
// có action ghi riêng ở đây.

const loadSchema = z.object({ view: z.enum(PLAN_VIEWS), anchor: z.string().max(10) });

export async function getFinWork(input: { view: string; anchor: string }): Promise<FinWorkLoad> {
  const { session } = await requireFinanceView();
  const q = parseInput(loadSchema, input);
  return loadFinWork(session, { view: q.view, anchor: cleanFinWorkAnchor(q.anchor, vnToday()) });
}
