import { z } from "zod";
import { GOAL_NOTE_BODY_MAX, GOAL_NOTE_TITLE_MAX, GOAL_UPDATE_MAX_CHARS } from "@/lib/goal-status";
import { ActionError } from "@/lib/action-error";
import { KR_METRIC_MAX_ABS, KR_METRIC_MAX_DECIMALS } from "@/lib/kr-metric";

export { GOAL_UPDATE_MAX_CHARS };

// Goal/KR NHẬP TAY (kiểu Jira). Ngày gửi dạng "YYYY-MM-DD" → coerce ra UTC-midnight (đúng quy ước @db.Date).

const optionalId = z.string().min(1).nullish();

/** Ngày của goal / KR / update / meeting: trong năm 2000–2100 (gõ nhầm năm như 2206 làm kẹt timeline / lịch). */
const GOAL_DATE_MIN = new Date("2000-01-01T00:00:00.000Z");
const GOAL_DATE_MAX = new Date("2100-12-31T23:59:59.999Z");
const GOAL_DATE_RANGE_ERROR = "Ngày phải trong khoảng năm 2000–2100";
const goalDate = z.coerce.date().min(GOAL_DATE_MIN, GOAL_DATE_RANGE_ERROR).max(GOAL_DATE_MAX, GOAL_DATE_RANGE_ERROR);
const optionalDate = goalDate.nullish();
const indicatorTypeEnum = z.enum(["LAGGING", "LEADING"]);
const difficultyEnum = z.enum(["EASY", "MEDIUM", "HARD", "STRETCH"]);

const endNotBeforeStart = (d: { startDate?: Date | null; endDate?: Date | null }) =>
  !d.startDate || !d.endDate || d.endDate >= d.startDate;
const DATE_ORDER_ERROR = { message: "Ngày mục tiêu phải sau ngày bắt đầu", path: ["endDate"] };

/**
 * Target / Current của KR: số hữu hạn (zod v4 đã chặn NaN/Infinity), |x| ≤ 1e15, tối đa 2 số lẻ (khớp ô nhập; hiển thị
 * làm tròn 2 số lẻ nên số lẻ hơn sẽ hiện sai, VD "Current: 1 → 1" cho 1,001 → 1,004).
 */
const krMetric = z
  .number({ error: "Target / Current phải là số" })
  .min(-KR_METRIC_MAX_ABS, "Số quá lớn")
  .max(KR_METRIC_MAX_ABS, "Số quá lớn")
  .refine((v) => Number(v.toFixed(KR_METRIC_MAX_DECIMALS)) === v, `Tối đa ${KR_METRIC_MAX_DECIMALS} số lẻ`);

/** Câu mặc định (tiếng Anh) của Zod — không nói trường nào sai. */
const ZOD_DEFAULT_MESSAGE = /^(Invalid|Expected|Too (small|big)|Unrecognized)|expected .+ received/i;

/** 1 lỗi Zod → câu đọc được; câu mặc định của Zod thì kèm tên trường (vd "trường items.0.skuId") để biết sửa chỗ nào. THUẦN. */
export function issueMessage(issue: { message?: string; path?: readonly PropertyKey[] } | undefined): string {
  if (!issue?.message) return "Dữ liệu không hợp lệ";
  const path = (issue.path ?? []).map(String).join(".");
  const where = path && ZOD_DEFAULT_MESSAGE.test(issue.message) ? ` (trường ${path})` : "";
  return `Dữ liệu không hợp lệ${where}: ${issue.message}`;
}

/** Parse input của server action → lỗi validation thành câu dễ đọc (thay vì JSON của Zod). */
export function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new ActionError(issueMessage(result.error.issues[0]));
  return result.data;
}

// ==================== Goal ====================
export const createGoalSchema = z
  .object({
    title: z.string().trim().min(1, "Tên goal bắt buộc").max(200),
    description: z.string().nullish(),
    ownerId: optionalId,
    parentId: optionalId,
    productId: optionalId,
    startDate: optionalDate,
    endDate: optionalDate,
    /** OGS-78: trường "Mục tiêu kinh doanh" (kiểm riêng ở src/lib/ceo/goal-business-model.ts resolveBizWrite + quyền CEO). */
    business: z.unknown().optional(),
  })
  .refine(endNotBeforeStart, DATE_ORDER_ERROR);

/** Whitelist field được sửa trực tiếp. status / điểm / NGÀY MỤC TIÊU không ở đây — chỉ đổi qua update. */
export const updateGoalSchema = z
  .object({
    title: z.string().trim().min(1, "Tên goal bắt buộc").max(200),
    description: z.string().nullable(),
    // Goal luôn có người phụ trách (không cho bỏ trống → tránh goal mồ côi chỉ Admin sửa được).
    ownerId: z.string().min(1, "Chọn người phụ trách"),
    parentId: z.string().min(1).nullable(),
    productId: z.string().min(1).nullable(),
    startDate: goalDate.nullable(),
    indicatorType: indicatorTypeEnum.nullable(),
    difficulty: difficultyEnum.nullable(),
  })
  .partial();

// ==================== Key Result ====================
export const createKeyResultSchema = z
  .object({
    goalId: z.string().min(1),
    title: z.string().trim().min(1, "Tên KR bắt buộc").max(200),
    description: z.string().nullish(),
    ownerId: optionalId,
    startDate: optionalDate,
    endDate: optionalDate,
    targetValue: krMetric.nullish(),
    /** Current ban đầu — sau đó chỉ đổi qua update. */
    currentValue: krMetric.nullish(),
  })
  .refine(endNotBeforeStart, DATE_ORDER_ERROR);

// Ngày mục tiêu + Current của KR đổi qua update (có lịch sử) → không có ở đây. Target sửa trực tiếp.
export const updateKeyResultSchema = z
  .object({
    title: z.string().trim().min(1, "Tên KR bắt buộc").max(200),
    description: z.string().nullable(),
    ownerId: z.string().min(1).nullable(),
    startDate: goalDate.nullable(),
    targetValue: krMetric.nullable(),
  })
  .partial();

// ==================== Update kiểu Jira (Goal / KR) ====================
// PENDING = "chưa có update nào" → một update không thể đặt lại PENDING.
const updateStatusEnum = z.enum(["ON_TRACK", "AT_RISK", "OFF_TRACK", "DONE", "PAUSED", "CANCELLED"]);
const updateBody = z
  .string()
  .trim()
  .min(1, "Hãy viết vài dòng cập nhật")
  .max(GOAL_UPDATE_MAX_CHARS, `Tối đa ${GOAL_UPDATE_MAX_CHARS} ký tự`);

export const createGoalUpdateSchema = z
  .object({
    goalId: z.string().min(1).optional(),
    keyResultId: z.string().min(1).optional(),
    status: updateStatusEnum,
    score: z.number().int().min(0).max(10).nullish(),
    /** undefined = giữ ngày mục tiêu hiện tại; null = bỏ ngày. */
    targetDate: goalDate.nullable().optional(),
    /** Chỉ KR. undefined = giữ Current hiện tại; null = bỏ số; number = đặt số mới. */
    currentValue: krMetric.nullable().optional(),
    body: updateBody,
  })
  .refine((d) => Boolean(d.goalId) !== Boolean(d.keyResultId), {
    message: "Update phải gắn với đúng 1 goal hoặc 1 Key Result",
  })
  .refine((d) => d.currentValue === undefined || Boolean(d.keyResultId), {
    message: "Chỉ Key Result mới có số Current",
    path: ["currentValue"],
  });

export const editGoalUpdateSchema = z.object({ body: updateBody });

// ==================== Learnings / Risks / Decisions ====================
export const goalNoteKindEnum = z.enum(["LEARNING", "RISK", "DECISION"]);
const noteTitle = z.string().trim().min(1, "Nhập tiêu đề").max(GOAL_NOTE_TITLE_MAX);
const noteBody = z.string().max(GOAL_NOTE_BODY_MAX, `Tối đa ${GOAL_NOTE_BODY_MAX} ký tự`);

/** OGS-78: trường riêng của Decision — người quyết, hạn, lý do, trạng thái (Chờ quyết / Đã quyết / Hủy). Mục khác bỏ qua. */
const decisionReason = z.string().max(GOAL_NOTE_BODY_MAX, `Tối đa ${GOAL_NOTE_BODY_MAX} ký tự`);
export const decisionStatusEnum = z.enum(["OPEN", "DECIDED", "CANCELLED"]);

export const createGoalNoteSchema = z.object({
  goalId: z.string().min(1),
  kind: goalNoteKindEnum,
  title: noteTitle,
  body: noteBody.nullish(),
  deciderId: z.string().min(1).max(40).nullish(),
  dueDate: optionalDate,
  reason: decisionReason.nullish(),
});

export const updateGoalNoteSchema = z
  .object({
    title: noteTitle,
    body: noteBody.nullable(),
    resolved: z.boolean(),
    deciderId: z.string().min(1).max(40).nullable(),
    dueDate: goalDate.nullable(),
    reason: decisionReason.nullable(),
    status: decisionStatusEnum,
  })
  .partial();

// ==================== Meeting + action item ====================
export const meetingSchema = z.object({
  goalId: z.string(),
  title: z.string().min(1).max(200),
  scheduledAt: goalDate,
  slippageReason: z.string().optional(),
  blockers: z.string().optional(),
  notes: z.string().optional(),
  attendeeIds: z.array(z.string()).default([]),
  meetingUrl: z
    .string()
    .max(500)
    .refine((v) => !v || /^https?:\/\//i.test(v), { message: "Link phải bắt đầu bằng http(s)://" })
    .optional(),
});

export const setMeetingStatusSchema = z.object({
  meetingId: z.string(),
  status: z.enum(["SCHEDULED", "COMPLETED", "CANCELLED"]),
  conclusion: z.string().optional(),
});

export const actionItemSchema = z.object({
  goalId: z.string(),
  meetingId: z.string().optional(),
  title: z.string().min(1).max(300),
  description: z.string().optional(),
  assigneeId: z.string().optional().nullable(),
  dueDate: goalDate.optional(),
});

export const setActionStatusSchema = z.object({
  id: z.string(),
  status: z.enum(["OPEN", "IN_PROGRESS", "DONE", "CANCELLED"]),
});

// ==================== Inferred types ====================
export type CreateGoalInput = z.infer<typeof createGoalSchema>;
export type UpdateGoalInput = z.infer<typeof updateGoalSchema>;
export type CreateKeyResultInput = z.infer<typeof createKeyResultSchema>;
export type UpdateKeyResultInput = z.infer<typeof updateKeyResultSchema>;
export type MeetingInput = z.infer<typeof meetingSchema>;
export type ActionItemInput = z.infer<typeof actionItemSchema>;
