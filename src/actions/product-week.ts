"use server";

import { z } from "zod";
import { parseInput } from "@/lib/validations/goal";
import { calendarWeekStart, isYmd, vnToday, type Ymd } from "@/lib/calendar-time";
import { requireCalendarAccess } from "@/lib/time-block-access";
import { loadProductWeek } from "@/lib/product-week/load";
import type { ProductWeekView } from "@/lib/product-week/types";
import { requireAuth } from "@/lib/require-auth";
import { canAccessSpace } from "@/lib/authz";

// Calendar → tab "Theo sản phẩm" (?view=product&product=<id>&date=<ngày>): mọi việc của 1 sản phẩm trong 1 tuần — ai làm,
// tiến độ, khối lịch. Server action = endpoint POST public → tự validate (zod) + kiểm quyền như Calendar (đăng nhập, chỉ
// việc thuộc space người xem truy cập được + xem được theo security level — src/lib/product-week/load.ts).

const MIN_YEAR = 2000;
const MAX_YEAR = 2100;

const ymdSchema = z
  .string()
  .refine(isYmd, "Ngày không hợp lệ")
  .refine((value) => {
    const year = Number(value.slice(0, 4));
    return year >= MIN_YEAR && year <= MAX_YEAR;
  }, `Chỉ hỗ trợ từ năm ${MIN_YEAR} đến ${MAX_YEAR}`);

const productWeekSchema = z.object({
  /** Bỏ trống / không tồn tại → sản phẩm nhiều việc nhất tuần · "all" → mọi sản phẩm. */
  productId: z.string().trim().max(40).optional().nullable(),
  weekStart: ymdSchema,
});

/** Tuần (chứa `weekStart`, chuẩn hoá về T2) của 1 sản phẩm — hoặc ALL_PRODUCTS ("all") = mọi sản phẩm. */
export async function getProductWeek(input: { productId?: string | null; weekStart: Ymd }): Promise<ProductWeekView> {
  const parsed = parseInput(productWeekSchema, input);
  const access = await requireCalendarAccess();
  const view = await loadProductWeek(access, parsed.productId || null, calendarWeekStart(parsed.weekStart), vnToday());
  return { ...view, sprintGoals: await withGoalEditRights(view.sprintGoals) };
}

/** Goal sprint sửa được tại chỗ khi người xem có "sprint.manage" ở space của sprint (như Edit Sprint). */
async function withGoalEditRights(goals: ProductWeekView["sprintGoals"]): Promise<ProductWeekView["sprintGoals"]> {
  if (goals.length === 0) return goals;
  const session = await requireAuth();
  const spaceIds = [...new Set(goals.map((goal) => goal.spaceId))];
  const allowed = await Promise.all(spaceIds.map((spaceId) => canAccessSpace(session, spaceId, "sprint.manage")));
  const editable = new Set(spaceIds.filter((_, i) => allowed[i]));
  return goals.map((goal) => ({ ...goal, canEdit: editable.has(goal.spaceId) }));
}
