"use server";

import { Prisma } from "@prisma/client";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { vnToday } from "@/lib/calendar-time";
import { parseInput } from "@/lib/validations/goal";
import { accessibleSpaceIds, requireCalendarAccess, visibleWorkItemIds } from "@/lib/time-block-access";
import { itemKey, SPACE_KEY } from "@/lib/time-block-queries";
import {
  checkInDenial,
  LIVE_SHIFT_GONE,
  LIVE_SHIFT_LIST_CAP,
  LIVE_SHIFT_NOT_YOURS,
  LIVE_SHIFT_NOTE_MAX,
  liveShiftListRange,
  normalizeCheckInNote,
} from "@/lib/live-shift/live-shift-model";
import type { LiveShiftCheckInResult, LiveShiftItem, LiveShiftList } from "@/lib/live-shift/live-shift-types";

// Ca live của tôi + Check-in (OGS-64). Ca live = sự kiện Lịch có cờ isLiveShift và gắn việc; người được giao = người làm của sự
// kiện (TimeBlock.userId). Chỉ chính người đó xem danh sách / check-in được — người khác bị chặn bằng ActionError. Khung giờ:
// src/lib/live-shift/live-shift-model.ts. Thời điểm check-in = giờ máy chủ. Bấm lại / thử lại sau rớt mạng → trả bản ghi đã có
// (khoá (timeBlockId, userId)), không báo lỗi, không tạo bản ghi thứ 2. Màn hình: src/components/live-shift/.

const NAMED = { select: { id: true, name: true } } as const;
const PROJECT_OF = { select: { project: NAMED } } as const;

const SHIFT_SELECT = {
  id: true,
  title: true,
  startAt: true,
  endAt: true,
  spaceId: true,
  workItem: {
    select: {
      id: true,
      title: true,
      taskNumber: true,
      spaceId: true,
      securityLevelId: true,
      space: SPACE_KEY,
      projectGroup: PROJECT_OF,
      parent: { select: { projectGroup: PROJECT_OF } },
    },
  },
  subtask: { select: { id: true, title: true, taskNumber: true } },
} satisfies Prisma.TimeBlockSelect;

type ShiftRow = Prisma.TimeBlockGetPayload<{ select: typeof SHIFT_SELECT }>;

const CHECK_IN_SELECT = { checkedInAt: true, note: true } as const;

const checkInSchema = z.object(
  {
    timeBlockId: z.string("Ca không hợp lệ").min(1, "Ca không hợp lệ").max(40, "Ca không hợp lệ"),
    note: z
      .string("Ghi chú không hợp lệ")
      .trim()
      .max(LIVE_SHIFT_NOTE_MAX, `Ghi chú tối đa ${LIVE_SHIFT_NOTE_MAX} ký tự`)
      .nullish(),
  },
  "Thiếu thông tin check-in",
);

function toItem(
  row: ShiftRow,
  checkIn: { checkedInAt: Date; note: string | null } | null,
  canSee: boolean,
): LiveShiftItem {
  const item = row.workItem;
  const project = item ? (item.projectGroup?.project ?? item.parent?.projectGroup?.project ?? null) : null;
  return {
    id: row.id,
    title: canSee ? row.title : "Ca live",
    startAt: row.startAt.toISOString(),
    endAt: row.endAt.toISOString(),
    task:
      item && canSee
        ? row.subtask
          ? {
              kind: "subtask",
              id: row.subtask.id,
              key: itemKey({ taskNumber: row.subtask.taskNumber, space: item.space }),
              title: row.subtask.title,
              workItemId: item.id,
              spaceId: item.spaceId,
            }
          : { kind: "item", id: item.id, key: itemKey(item), title: item.title, workItemId: item.id, spaceId: item.spaceId }
        : null,
    project: canSee && project ? { id: project.id, name: project.name } : null,
    checkIn: checkIn ? { checkedInAt: checkIn.checkedInAt.toISOString(), note: checkIn.note } : null,
  };
}

/** Ca live của người đăng nhập: ca hôm nay (kể cả đã qua) + ca trong 7 ngày tới, kèm lần check-in của mình. */
export async function listMyLiveShifts(): Promise<LiveShiftList> {
  const access = await requireCalendarAccess();
  const now = new Date();
  const today = vnToday(now);
  const { from, to } = liveShiftListRange(today);
  const rows = await db.timeBlock.findMany({
    where: { userId: access.actorId, isLiveShift: true, workItemId: { not: null }, endAt: { gt: from }, startAt: { lt: to } },
    select: { ...SHIFT_SELECT, liveCheckIns: { where: { userId: access.actorId }, select: CHECK_IN_SELECT, take: 1 } },
    orderBy: [{ startAt: "asc" }, { id: "asc" }],
    take: LIVE_SHIFT_LIST_CAP,
  });
  const [visible, spaces] = await Promise.all([
    visibleWorkItemIds(rows.flatMap((row) => (row.workItem ? [row.workItem] : [])), access.actorId),
    accessibleSpaceIds(access),
  ]);
  const shifts = rows.map((row) => {
    const canSee = !!row.workItem && visible.has(row.workItem.id) && (spaces === null || row.spaceId === null || spaces.has(row.spaceId));
    return toItem(row, row.liveCheckIns[0] ?? null, canSee);
  });
  return { now: now.toISOString(), today, shifts };
}

const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/**
 * Check-in 1 ca live: chỉ người làm của sự kiện; ca phải còn là ca live gắn việc; trong khung [bắt đầu − 30 phút, hết ca] theo
 * giờ máy chủ. Đã check-in (bấm 2 lần / thử lại sau rớt mạng, kể cả khi 2 lần gửi chạy song song) → trả bản ghi cũ.
 */
export async function checkInLiveShift(input: { timeBlockId: string; note?: string | null }): Promise<LiveShiftCheckInResult> {
  const { timeBlockId, note } = parseInput(checkInSchema, input);
  const access = await requireCalendarAccess();
  const userId = access.actorId;
  const block = await db.timeBlock.findUnique({
    where: { id: timeBlockId },
    select: { id: true, userId: true, isLiveShift: true, workItemId: true, startAt: true, endAt: true },
  });
  if (!block || !block.isLiveShift || !block.workItemId) throw new ActionError(LIVE_SHIFT_GONE);
  if (block.userId !== userId) throw new ActionError(LIVE_SHIFT_NOT_YOURS);

  const key = { timeBlockId_userId: { timeBlockId: block.id, userId } };
  const existing = await db.liveShiftCheckIn.findUnique({ where: key, select: CHECK_IN_SELECT });
  if (existing) return { timeBlockId: block.id, checkIn: shapeCheckIn(existing), existed: true };

  const now = new Date();
  const denial = checkInDenial(block, now);
  if (denial) throw new ActionError(denial);

  try {
    const created = await db.liveShiftCheckIn.create({
      data: { timeBlockId: block.id, userId, checkedInAt: now, note: normalizeCheckInNote(note) },
      select: CHECK_IN_SELECT,
    });
    return { timeBlockId: block.id, checkIn: shapeCheckIn(created), existed: false };
  } catch (err) {
    if (isUniqueViolation(err)) {
      // 2 lần gửi chạy song song: lần kia đã lưu → đọc lại bản ghi đó.
      const saved = await db.liveShiftCheckIn.findUnique({ where: key, select: CHECK_IN_SELECT });
      if (saved) return { timeBlockId: block.id, checkIn: shapeCheckIn(saved), existed: true };
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") throw new ActionError(LIVE_SHIFT_GONE);
    console.error("[live-shifts] lưu check-in thất bại", err);
    throw new ActionError("Không lưu được check-in, vui lòng thử lại");
  }
}

function shapeCheckIn(row: { checkedInAt: Date; note: string | null }) {
  return { checkedInAt: row.checkedInAt.toISOString(), note: row.note };
}
