"use server";

import { z } from "zod";
import { requireAuth } from "@/lib/require-auth";
import { parseInput } from "@/lib/validations/goal";
import { loadMyWorkForScope } from "@/lib/my-work-scope";
import type { MyWorkData } from "@/lib/my-work-types";

// Tab My Tasks (Calendar ?view=tasks, OGS-56): tải lại danh sách theo phạm vi xem (Của tôi / Team / Toàn công ty). Quyền phạm vi kiểm
// ở server (src/lib/my-work-scope.ts) — phạm vi không được phép → ActionError.

const myTasksSchema = z.object({ scope: z.enum(["mine", "team", "company"], { message: "Phạm vi xem không hợp lệ" }) });

export async function getMyTasks(input: { scope: string }): Promise<MyWorkData> {
  const session = await requireAuth();
  const { scope } = parseInput(myTasksSchema, input);
  return loadMyWorkForScope(session, scope);
}
