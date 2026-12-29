"use server";

import { z } from "zod";
import { requireAuth } from "@/lib/require-auth";
import { parseInput } from "@/lib/validations/goal";
import { vnToday } from "@/lib/calendar-time";
import { PLAN_VIEWS } from "@/lib/my-work-plan-model";
import { KANBAN_COLUMNS } from "@/lib/my-work-v3-model";
import { cleanClientWorkAnchor } from "@/lib/crm/clients-work-model";
import { clientWorkScope, loadClientWork, moveClientWorkTaskFor, type ClientWorkLoad } from "@/lib/crm/clients-work-server";

// OGS-360 — thao tác của Tab 4 "Công việc" (Client Studio V3). Mọi lượt kiểm lại ở máy chủ (giao diện chỉ ẩn nút) — luật ở
// src/lib/crm/clients-work-server.ts (clientWorkScope / moveClientWorkTaskFor, dùng chung với API /api/v1/clients/:id/work/status):
//  - Vai không vào được màn → lỗi quyền; khách ngoài phạm vi → lỗi, không lộ dữ liệu.
//  - Số đếm + danh sách luôn theo khối việc của vai (Tài chính chỉ khối FIN, CEO mọi khối).
//  - Đổi trạng thái: mọi vai vào được màn (kể cả Tài chính — Anna 29/12), bot chỉ xem → bị chặn; việc phải thuộc khách + khối của người xem; luật Kanban V3.

const idSchema = z.string().min(1).max(40);
const loadSchema = z.object({ spaceId: idSchema, customerId: idSchema.nullable(), view: z.enum(PLAN_VIEWS), anchor: z.string().max(10) });
const moveSchema = z.object({
  spaceId: idSchema,
  customerId: idSchema.nullable(),
  kind: z.enum(["item", "subtask"]),
  id: idSchema,
  status: z.enum(KANBAN_COLUMNS),
  blockedReason: z.string().max(2000).nullish(),
});

/** Tải lại dữ liệu tab (đổi kỳ, sau khi tick / kéo / tạo việc) — số đếm luôn tính lại ở máy chủ. */
export async function getClientWork(input: { spaceId: string; customerId: string | null; view: string; anchor: string }): Promise<ClientWorkLoad> {
  const session = await requireAuth();
  const q = parseInput(loadSchema, input);
  const { viewer, rows, ids } = await clientWorkScope(session, q.spaceId, q.customerId);
  return loadClientWork(session, rows, ids, { areas: viewer.workAreas, view: q.view, anchor: cleanClientWorkAnchor(q.anchor, vnToday()) });
}

/** Kéo card / menu đổi trạng thái ở Kanban của tab. */
export async function moveClientWorkTask(input: {
  spaceId: string;
  customerId: string | null;
  kind: "item" | "subtask";
  id: string;
  status: string;
  blockedReason?: string | null;
}) {
  const session = await requireAuth();
  const m = parseInput(moveSchema, input);
  return moveClientWorkTaskFor(session, { ...m, blockedReason: m.blockedReason ?? null });
}
