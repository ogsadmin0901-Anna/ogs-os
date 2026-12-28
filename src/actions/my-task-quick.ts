"use server";

import { z } from "zod";
import { db } from "@/lib/db";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { ActionError } from "@/lib/action-error";
import { readableWorkItemWhere, WORK_ITEM_NOT_FOUND } from "@/lib/authz";
import { parseInput } from "@/lib/validations/goal";
import { isYmd, vnToday, type Ymd } from "@/lib/calendar-time";
import { dueValueOf } from "@/lib/work-item-deadline-model";
import { createTaskCore, listAreaSpaces, loadAreaActor } from "@/lib/tasks/create-task-core";
import { WORK_AREAS, allowedAreas, formAreaSpaces, type AreaActor } from "@/lib/tasks/task-area-model";
import { ceoOpensAreaFor } from "@/lib/tasks/ceo-creator-server";
import { customerViewWhere } from "@/lib/tasks/work-view-model";
import { REMIND_BEFORE, recurrenceInputSchema } from "@/lib/recurrence/recurrence-model";
import { updateSubItem, updateWorkItem } from "@/actions/work-items";
import {
  MY_TASK_QUICK_MSG,
  QUICK_NOTE_MAX,
  postponeDue,
  postponePatch,
  quickDueInput,
  quickNoteHtml,
  splitQuickNote,
  type QuickClient,
} from "@/lib/my-task-quick-model";

// OGS-189 / OGS-313 — thao tác nhanh trên màn Việc của tôi (luật thuần: src/lib/my-task-quick-model.ts). KHÔNG có luật mới: đổi hạn qua
// updateWorkItem / updateSubItem (quyền sửa việc của space, lịch sử, thông báo); tạo việc qua hàm tạo lõi createTaskCore (Không gian theo
// vai trò, khoá chống trùng — OGS-171). Ô tick dùng nút Hoàn thành 1 chạm (src/actions/complete-task.ts). Lưu ở tấm ⋯ gọi thẳng
// updateWorkItem / updateSubItem từ client.

const idSchema = z.string().min(1).max(40);
const refSchema = z.object({ kind: z.enum(["item", "subtask"]), id: idSchema });

/** Bấm "Dời sang ngày mai" ở tấm ⋯: hạn mới = max(hạn cũ, hôm nay giờ VN) + 1 ngày, giữ giờ. Trả hạn mới. */
export async function postponeMyTask(input: { kind: "item" | "subtask"; id: string }): Promise<{ deadline: Ymd; time: string | null }> {
  const session = await requireAuth();
  const ref = parseInput(refSchema, input);
  const readable = readableWorkItemWhere(session);
  const today = vnToday();
  if (ref.kind === "item") {
    const item = await db.workItem.findFirst({ where: { AND: [{ id: ref.id }, readable] }, select: { id: true, deadline: true, deadlineAt: true } });
    if (!item) throw new ActionError(WORK_ITEM_NOT_FOUND);
    const due = dueValueOf(item);
    const current = { deadline: due.date || null, time: due.time || null };
    await updateWorkItem(item.id, { ...postponePatch(current, today) });
    return postponeDue(current, today);
  }
  const subtask = await db.subtask.findFirst({
    where: { id: ref.id, workItem: readable },
    select: { id: true, deadline: true, workItem: { select: { deadline: true, deadlineAt: true } } },
  });
  if (!subtask) throw new ActionError(WORK_ITEM_NOT_FOUND);
  // Việc con chưa đặt hạn riêng → hạn đang hiện là của việc cha. Việc con chỉ có ngày (không giờ).
  const own = dueValueOf({ deadline: subtask.deadline }).date;
  const current = { deadline: own || dueValueOf(subtask.workItem).date || null, time: null };
  const next = postponeDue(current, today);
  await updateSubItem(subtask.id, { deadline: next.deadline });
  return next;
}

const quickCreateSchema = z.strictObject({
  /** OGS-313: mọi Không gian của vai trò, kể cả Khách hàng (cần Khách; Nhãn tuỳ chọn — OGS-354; hàm lõi kiểm Khách → Nhãn + quyền space Clients). */
  area: z.enum(WORK_AREAS),
  spaceId: idSchema.optional(),
  customerId: idSchema.optional(),
  brandId: idSchema.optional(),
  /** PIC — bỏ trống = người tạo. Hàm lõi kiểm PIC là thành viên space của nơi lưu. */
  assigneeId: idSchema.optional(),
  title: z.string().trim().min(1, MY_TASK_QUICK_MSG.titleRequired).max(500),
  /** Ghi chú / link review: bắt đầu bằng http(s):// → "Link kết quả", còn lại → mô tả (splitQuickNote). */
  note: z.string().max(QUICK_NOTE_MAX).optional(),
  priority: z.enum(["CRITICAL", "HIGH", "MEDIUM"]),
  deadline: z.string().max(10).optional(),
  /** OGS-354 — ô Giờ cạnh ô Ngày ("HH:mm", GMT+7, tuỳ chọn): có giờ → giờ hạn. Giờ sai dạng / chưa có ngày (không lặp) → bỏ qua. */
  time: z.string().max(5).optional(),
  /** OGS-350: "Ngày làm" "YYYY-MM-DD" (form mở từ ô ngày của Lịch). Không đụng Hạn / Deadline gốc. */
  startDate: z.string().refine(isYmd, MY_TASK_QUICK_MSG.startDateInvalid).optional(),
  /** OGS-335 — ô Lặp lại (cùng khối của form "+ Tạo nhanh" đầy đủ). Có lặp mà chưa chọn ngày → hạn hôm nay 17:00. */
  recurrence: recurrenceInputSchema.optional(),
  remindBefore: z.enum(REMIND_BEFORE).optional(),
  idempotencyKey: z.string().max(100),
});

export interface QuickCreatedTask {
  id: string;
  spaceId: string;
  code: string;
  /** PIC của việc (để báo "Đã tạo, giao cho X"). */
  assignee: { id: string; name: string } | null;
  /** true = PIC là người tạo. */
  mine: boolean;
}

/**
 * Quick Add của Việc của tôi (OGS-313 — ô 1 dòng trên máy tính, form gọn trên điện thoại; trang mới OGS-318 dùng lại). Lưu qua hàm tạo
 * lõi: Không gian theo vai trò, Khách → Nhãn + quyền Không gian Khách hàng (người không thuộc bị chặn ở đây dù gọi thẳng), PIC là thành
 * viên nơi lưu, việc cần duyệt đi theo luồng duyệt hiện có, chống trùng theo khoá của lần gửi (bấm 2 lần / mạng chậm chỉ ra 1 việc).
 */
export async function quickCreateMyTask(input: unknown): Promise<QuickCreatedTask> {
  const session = await requireAuth();
  const { idempotencyKey, note, assigneeId, customerId, brandId, recurrence, remindBefore, ...data } = parseInput(quickCreateSchema, input);
  const split = splitQuickNote(note);
  const picId = assigneeId || session.user.id;
  // OGS-335: việc lặp luôn có hạn (ngày đã chọn / hôm nay; giờ đã chọn, để trống = 17:00 — OGS-354) để hiện ở ô ngày trên Lịch tuần ngay
  // từ lần tạo. Không lặp: có giờ → giờ hạn (lên Google thành sự kiện 30 phút), để trống → chỉ ngày như cũ.
  const repeating = !!recurrence && recurrence.kind !== "none";
  // OGS-350: việc lặp chưa chọn hạn mà mở từ ô ngày → bắt đầu lặp từ Ngày làm (thay vì hôm nay).
  const due = quickDueInput({ date: data.deadline || (repeating ? data.startDate : undefined), time: data.time, repeating, today: vnToday() });
  const created = await createTaskCore(
    session,
    {
      area: data.area,
      spaceId: data.spaceId,
      title: data.title,
      description: quickNoteHtml(split.text),
      ...(split.links.length ? { resultLinks: split.links } : {}),
      ...(customerId ? { customerId } : {}),
      ...(brandId ? { brandId } : {}),
      priority: data.priority,
      ...(data.startDate ? { startDate: data.startDate } : {}),
      ...due,
      ...(repeating ? { recurrence, ...(remindBefore ? { remindBefore } : {}) } : {}),
      assigneeId: picId,
    },
    { idempotencyKey },
  );
  // Việc trả lại theo khoá chống trùng → đọc PIC thật của việc (lần gửi đầu có thể đã chọn người khác).
  const row = await db.workItem.findUnique({ where: { id: created.id }, select: { assignee: { select: { id: true, name: true } } } });
  const assignee = row?.assignee ?? null;
  return { id: created.id, spaceId: created.spaceId, code: created.code, assignee, mine: !assignee || assignee.id === session.user.id };
}

/**
 * Ô Khách · Nhãn của Quick Add: khách người tạo xem được (OGS-174) ở space Khách hàng người tạo tạo được việc + nhãn chưa ẩn. Người không có
 * Không gian Khách hàng (vai trò) / không có space Clients tạo được việc → danh sách trống (không hiện ô). Máy chủ vẫn kiểm lại khi lưu.
 * OGS-330: vai CEO có space Clients (CRM) dù không là thành viên (listAreaSpaces).
 */
export async function listQuickClients(): Promise<QuickClient[]> {
  const session = await requireAuth();
  return quickClientsOf(session, await loadAreaActor(session));
}

export interface QuickClientsSetup {
  clients: QuickClient[];
  /** OGS-330: vai CEO — chưa có khách nào vẫn hiện ô Khách hàng (kèm "Chưa có khách hàng — tạo khách trước"). Vai khác giữ luật cũ (ẩn ô). */
  keepWhenEmpty: boolean;
}

/** OGS-330: như listQuickClients + cờ giữ ô Khách hàng khi chưa có khách (Quick Add của Việc của tôi). */
export async function listQuickClientsSetup(): Promise<QuickClientsSetup> {
  const session = await requireAuth();
  const actor = await loadAreaActor(session);
  return { clients: await quickClientsOf(session, actor), keepWhenEmpty: ceoOpensAreaFor(session, actor, "CLIENTS") };
}

async function quickClientsOf(session: AuthSession, actor: AreaActor): Promise<QuickClient[]> {
  if (!allowedAreas(actor).includes("CLIENTS")) return [];
  const spaces = formAreaSpaces("CLIENTS", await listAreaSpaces(session, "CLIENTS", actor));
  if (spaces.length === 0) return [];
  const rows = await db.crmCustomer.findMany({
    where: { AND: [{ spaceId: { in: spaces.map((s) => s.id) } }, customerViewWhere(session.user.workScope)] },
    select: {
      id: true,
      name: true,
      code: true,
      spaceId: true,
      brands: { where: { archivedAt: null }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }], take: CLIENT_BRAND_LIMIT },
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: CLIENT_LIST_LIMIT,
  });
  return rows;
}

/** Đủ cho ô Khách · Nhãn (có tìm kiếm) — như ô Khách hàng của form Tạo việc. */
const CLIENT_LIST_LIMIT = 2000;
const CLIENT_BRAND_LIMIT = 200;
