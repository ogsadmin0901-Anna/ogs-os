import "server-only";
import { getCalendarTaskDetail, setCalendarTaskStatus } from "@/actions/calendar-tasks";
import { validateRequiredFields } from "@/actions/work-items";
import { setTaskProgress } from "@/actions/work-week";
import { db } from "@/lib/db";
import { MobileApiError } from "@/lib/mobile/api";
import {
  CALENDAR_TASK_GONE,
  parseCalendarTaskRef,
  toMobileCalendarTask,
  type MobileCalendarTask,
  type MobileCalendarTaskRef,
} from "@/lib/mobile/calendar-task-model";
import { doneBlockedMessage } from "@/lib/mobile/work-item-model";
import type { AuthSession } from "@/lib/require-auth";
import { TASK_READ_ONLY } from "@/lib/calendar-task-detail";

// Chi tiết việc trên Lịch cho Ogs OS App. Chạy TRONG runAsMobileUser; mọi ghi đi qua server action của Web
// (setCalendarTaskStatus / setTaskProgress) — mobile không tự ghi DB. Chi tiết: docs/MOBILE-API.md "Chi tiết việc trên Lịch".

const PERCENT_ERROR = "% hoàn thành phải là số từ 0 đến 100";
const STATUSES = ["TODO", "IN_PROGRESS", "DONE"] as const;
type Status = (typeof STATUSES)[number];

/** Việc không xem được / đã xoá → 404 (cùng câu). Câu khác giữ nguyên để errors.ts map. */
async function loadDetail(ref: MobileCalendarTaskRef) {
  try {
    return await getCalendarTaskDetail({ task: ref });
  } catch (err) {
    if (err instanceof Error && err.name === "ActionError") throw new MobileApiError(404, CALENDAR_TASK_GONE);
    throw err;
  }
}

export async function getMobileCalendarTask(_session: AuthSession, kind: string, id: string): Promise<MobileCalendarTask> {
  return buildTask(await loadDetail(parseCalendarTaskRef(kind, id)));
}

async function buildTask(detail: Awaited<ReturnType<typeof getCalendarTaskDetail>>): Promise<MobileCalendarTask> {
  const [row, required] = await Promise.all([
    db.workItem.findUnique({
      where: { id: detail.workItemId },
      select: { space: { select: { id: true, name: true, type: true } } },
    }),
    detail.ref.kind === "item" ? validateRequiredFields(detail.workItemId) : Promise.resolve({ ok: true, missing: [] as string[] }),
  ]);
  const space = row?.space ?? null;
  return toMobileCalendarTask(detail, {
    space: space ? { id: space.id, name: space.name, type: space.type } : null,
    // CRM / deal đã bỏ khỏi OS — giữ 2 trường cho khớp hợp đồng API của app.
    isDeal: false,
    stageName: null,
    missingRequiredFields: required.missing,
  });
}

function parseView(view: unknown): MobileCalendarTaskRef | undefined {
  if (view === undefined || view === null) return undefined;
  if (typeof view !== "object") throw new MobileApiError(400, "Thiếu công việc");
  const { kind, id } = view as Record<string, unknown>;
  if (typeof kind !== "string" || typeof id !== "string") throw new MobileApiError(400, "Thiếu công việc");
  return parseCalendarTaskRef(kind, id);
}

export async function setMobileCalendarTaskStatus(
  _session: AuthSession,
  kind: string,
  id: string,
  body: Record<string, unknown>,
): Promise<MobileCalendarTask> {
  const task = parseCalendarTaskRef(kind, id);
  const status = body.status;
  if (typeof status !== "string" || !STATUSES.includes(status as Status)) throw new MobileApiError(400, "Trạng thái không hợp lệ");
  const view = parseView(body.view);
  if (task.kind === "item" && status === "DONE") {
    // Quyền trước, trường bắt buộc sau — người không có quyền không thấy tên trường bắt buộc.
    const detail = await loadDetail(task);
    if (!detail.canEdit) throw new MobileApiError(403, detail.readOnlyReason ?? TASK_READ_ONLY);
    const blocked = doneBlockedMessage((await validateRequiredFields(task.id)).missing);
    if (blocked) throw new MobileApiError(400, blocked);
  }
  const updated = await setCalendarTaskStatus({ task, status: status as Status, view });
  return buildTask(updated);
}

export async function setMobileSubtaskProgress(_session: AuthSession, id: string, body: Record<string, unknown>): Promise<{ ok: true }> {
  const percent = body.percent;
  if (typeof percent !== "number" || !Number.isFinite(percent)) throw new MobileApiError(400, PERCENT_ERROR);
  await setTaskProgress({ kind: "subtask", id, percent });
  return { ok: true };
}
