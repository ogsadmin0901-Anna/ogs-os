"use server";

import { z } from "zod";
import { parseInput } from "@/lib/validations/goal";
import { isMonthKey } from "@/lib/calendar-periods";
import { requireCalendarAccess, resolveCalendarPerson } from "@/lib/time-block-access";
import { loadTimeInsight } from "@/lib/time-insight/load";
import type { TimeInsightView } from "@/lib/time-insight/types";

// Calendar → tab "Phân bổ thời gian" (?view=time&person=<id>&month=YYYY-MM): 1 người, 1 tháng — thời gian cho việc gì,
// hiệu quả, thời gian trống. Server action = endpoint POST public → tự validate (zod) + kiểm quyền như Calendar: đăng nhập,
// chỉ xem lịch của người cùng space (Admin: mọi người); nội dung khối theo luật xem của lưới Lịch (src/lib/time-insight/load.ts).

const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

const timeInsightSchema = z.object({
  /** Bỏ trống / "me" = mình. */
  person: z.string().trim().max(40, "Mã người không hợp lệ").optional().nullable(),
  month: z
    .string()
    .refine(isMonthKey, "Tháng không hợp lệ")
    .refine((value) => {
      const year = Number(value.slice(0, 4));
      return year >= MIN_YEAR && year <= MAX_YEAR;
    }, `Chỉ hỗ trợ từ năm ${MIN_YEAR} đến ${MAX_YEAR}`),
});

export async function getTimeInsight(input: { person?: string | null; month: string }): Promise<TimeInsightView> {
  const parsed = parseInput(timeInsightSchema, input);
  const access = await requireCalendarAccess();
  const personId = await resolveCalendarPerson(access, parsed.person);
  return loadTimeInsight(access, personId, parsed.month);
}
