"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { assertWorkItemAccess } from "@/lib/authz";
import { WORK_ITEM_NOT_FOUND, workItemDeniedReason } from "@/lib/work-item-access";
import { vnToday, type Ymd } from "@/lib/calendar-time";
import {
  RECURRENCE_MSG,
  REMIND_BEFORE,
  anchorOf,
  dedupeSourceOf,
  isRemindBefore,
  normalizeRecurrence,
  recurrenceExhausted,
  recurrenceInputSchema,
  type RecurrenceRule,
  type RemindBefore,
} from "@/lib/recurrence/recurrence-model";
import { ruleOf, updateTaskRecurrence } from "@/lib/recurrence/recurrence-server";

// OGS-215 — ô "Lặp lại" ở khung chi tiết việc (work-item-recurrence-row.tsx): xem quy tắc lặp, sửa, "Dừng lặp". Quyền = quyền sửa việc
// hiện có (assertWorkItemAccess "edit" — spec mục 8: người được tạo / sửa việc đó). Việc sinh tự động (từ việc lặp khác / từ mẫu) không đặt
// lặp riêng: sửa ở việc gốc / bảng bật tắt của nhãn. Luật: src/lib/recurrence/recurrence-model.ts, ghi: recurrence-server.ts.

export interface TaskRecurrenceView {
  /** Quy tắc đang chạy; null = không lặp (chưa đặt / đã dừng). */
  rule: RecurrenceRule | null;
  remindBefore: RemindBefore;
  /** Số việc đã có theo quy tắc (việc gốc tính 1 khi trùng 1 lần sinh). */
  generatedCount: number;
  /** Có quy tắc nhưng đã dừng / đã hết lặp (Đến ngày đã qua, đủ số lần). */
  ended: boolean;
  /** Ngày bắt đầu của việc gốc (kiểm "Đến ngày" ≥ ngày này ở form). */
  anchor: Ymd;
  /** own = sửa được ở đây; recurrence = việc sinh từ việc lặp khác; template = việc theo mẫu. */
  source: "own" | "recurrence" | "template";
  /** Việc gốc khi source = recurrence (tên để hiện "Sinh tự động từ …"). */
  originTitle: string | null;
  canEdit: boolean;
}

const ymdOf = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export async function getTaskRecurrence(workItemId: string): Promise<TaskRecurrenceView> {
  const session = await requireAuth();
  const target = await assertWorkItemAccess(session, workItemId, "read");
  const item = await db.workItem.findUnique({
    where: { id: target.id },
    select: { id: true, dedupeKey: true, startDate: true, deadline: true, createdAt: true, recurrence: true },
  });
  if (!item) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const source = dedupeSourceOf(item.id, item.dedupeKey);
  const originTitle =
    source.kind === "recurrence" ? ((await db.workItem.findUnique({ where: { id: source.originId }, select: { title: true } }))?.title ?? null) : null;
  const row = item.recurrence;
  const rule = row ? ruleOf(row) : null;
  const generatedCount = row?.generatedCount ?? 0;
  const ended = !!row && (!rule || recurrenceExhausted(rule, { today: vnToday(), generatedCount }));
  return {
    rule,
    remindBefore: isRemindBefore(row?.remindBefore) ? row.remindBefore : "none",
    generatedCount,
    ended,
    anchor: anchorOf({ startDate: ymdOf(item.startDate), deadline: ymdOf(item.deadline), createdAt: item.createdAt }),
    source: source.kind,
    originTitle,
    canEdit: source.kind === "own" && !(await workItemDeniedReason(session, target, "edit")),
  };
}

const updateSchema = z.strictObject({
  /** null / kind "none" = Dừng lặp. */
  recurrence: recurrenceInputSchema.nullable(),
  remindBefore: z.enum(REMIND_BEFORE).optional(),
});

/** Sửa quy tắc lặp / Dừng lặp (recurrence null). Việc đã sinh giữ nguyên; kỳ sau theo quy tắc mới. Trả trạng thái mới cho khung chi tiết. */
export async function setTaskRecurrence(workItemId: string, raw: unknown): Promise<TaskRecurrenceView> {
  const session = await requireAuth();
  const parsed = updateSchema.safeParse(raw);
  if (!parsed.success) throw new ActionError("Dữ liệu lặp lại không hợp lệ");
  const target = await assertWorkItemAccess(session, workItemId, "edit");
  const item = await db.workItem.findUnique({
    where: { id: target.id },
    select: { id: true, brandId: true, dedupeKey: true, startDate: true, deadline: true, createdAt: true, recurrence: { select: { remindBefore: true } } },
  });
  if (!item) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const source = dedupeSourceOf(item.id, item.dedupeKey);
  if (source.kind === "recurrence") throw new ActionError(RECURRENCE_MSG.generatedCopy);
  if (source.kind === "template") throw new ActionError(RECURRENCE_MSG.fromTemplate);
  const anchor = anchorOf({ startDate: ymdOf(item.startDate), deadline: ymdOf(item.deadline), createdAt: item.createdAt });
  const normalized = normalizeRecurrence(parsed.data.recurrence, anchor);
  if (!normalized.ok) throw new ActionError(normalized.error);
  const current = item.recurrence?.remindBefore;
  const remindBefore: RemindBefore = parsed.data.remindBefore ?? (isRemindBefore(current) ? current : "none");
  await db.$transaction((tx) => updateTaskRecurrence(tx, item, normalized.rule, remindBefore));
  return getTaskRecurrence(item.id);
}
