"use server";

import { z } from "zod";
import { requireAuth } from "@/lib/require-auth";
import { parseInput } from "@/lib/validations/goal";
import { isYmd } from "@/lib/calendar-time";
import { loadWorkload, loadWorkloadList } from "@/lib/workload-server";
import type { WorkloadData, WorkloadList } from "@/lib/workload-model";
import { workloadPeriodOf } from "@/lib/workload-period-model";

// OGS-316 — Workload theo PIC (Việc của tôi → chế độ Workload): bảng 4 số + danh sách việc của 1 số. Quyền phạm vi (Team = Trưởng phòng,
// Toàn công ty = CEO / Admin) kiểm ở server (src/lib/workload-server.ts) — không được phép → ActionError. Luật: src/lib/workload-model.ts.
// (Khác tab Workload cũ của space — src/actions/workload.ts, đã ẩn ở OGS-282.)

const periodSchema = {
  scope: z.enum(["team", "company"], { message: "Phạm vi xem không hợp lệ" }),
  kind: z.enum(["week", "month"], { message: "Chế độ xem không hợp lệ" }),
  date: z.string().refine(isYmd, { message: "Ngày không hợp lệ" }),
};

const workloadSchema = z.object(periodSchema);

export async function getMyWorkload(input: { scope: string; kind: string; date: string }): Promise<WorkloadData> {
  const session = await requireAuth();
  const { scope, kind, date } = parseInput(workloadSchema, input);
  return loadWorkload(session, scope, workloadPeriodOf(kind, date));
}

const listSchema = z.object({
  ...periodSchema,
  picId: z.string().regex(/^[a-z0-9]{1,30}$/i, { message: "Không tìm thấy người dùng" }),
  metric: z.enum(["open", "overdue", "review", "onTime"], { message: "Dữ liệu không hợp lệ" }),
});

export async function getMyWorkloadList(input: { scope: string; kind: string; date: string; picId: string; metric: string }): Promise<WorkloadList> {
  const session = await requireAuth();
  const { scope, kind, date, picId, metric } = parseInput(listSchema, input);
  return loadWorkloadList(session, { scope, period: workloadPeriodOf(kind, date), picId, metric });
}
