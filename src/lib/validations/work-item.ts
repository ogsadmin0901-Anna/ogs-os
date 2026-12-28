import { z } from "zod";
import { isYmd } from "@/lib/calendar-time";
import { vnDateFromYMD } from "@/lib/vn-time";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import {
  cleanText,
  DEAL_CHANNELS,
  isValidQuoteUrl,
  LOSS_REASON_MAX,
  NEXT_ACTION_MAX,
  QUOTE_URL_ERROR,
  QUOTE_URL_MAX,
  QUOTE_VERSION_MAX,
} from "@/lib/crm/deal-model";

// Whitelist input của server action work item / subtask / field layout (src/actions/work-items.ts, field-layout.ts).
// Server action là endpoint public: KHÔNG spread input client vào Prisma. Mọi schema là strictObject (key lạ → lỗi),
// giá trị chỉ là số / chuỗi / null — không có object lồng nhau (chặn nested write kiểu { assignee: { update: … } }).
// Parse bằng parseInput (@/lib/validations/goal) → ActionError("Dữ liệu không hợp lệ: …").

/** Như ID_MAX_LENGTH của @/lib/ids (module đó server-only; file này không). */
const ID_MAX_LENGTH = 40;
const DATE_YEAR_MIN = 2000;
const DATE_YEAR_MAX = 2100;
/** Mô tả / rich text (HTML của editor) — cột TEXT, chặn payload khổng lồ. */
const RICH_TEXT_MAX = 1_000_000;
/** Spec HTML tương tác (cùng giới hạn 2 MB với client). */
export const SPEC_HTML_MAX = 2 * 1024 * 1024;
const NUMBER_MAX = 1_000_000;
const MONEY_MAX = 1e15;

/** 6 trạng thái việc (OGS-35, lib/work-item-status.ts); checklist (subtask) chỉ 3 trạng thái gốc. */
const statusEnum = z.enum(["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED", "CANCELLED"]);
const subtaskStatusEnum = z.enum(["TODO", "IN_PROGRESS", "DONE"]);
const priorityEnum = z.enum(["HIGH", "MEDIUM", "LOW", "CRITICAL"]);
const severityEnum = z.enum(["CRITICAL", "MAJOR", "MINOR"]);
const environmentEnum = z.enum(["BETA", "PRODUCTION"]);

/** OGS-148 — trường việc HR & FIN (kiểm định dạng + chỉ ở space HR_FIN: lib/hr-fin/hr-fin-server.ts hrFinFieldsData). */
const hrFinFieldShape = {
  periodType: z.enum(["MONTH", "QUARTER", "YEAR"]).nullable(),
  periodKey: z.string().max(20).nullable(),
  opsGroup: z.enum(["HR", "FIN"]).nullable(),
  docUrl: z.string().max(2100).nullable(),
};

/** Id FK do client gửi: chuỗi 1–40 ký tự; null / "" = gỡ liên kết. Việc kiểm cùng space làm ở action. */
const fkId = z
  .union([z.string().max(ID_MAX_LENGTH), z.null()])
  .transform((v) => (v ? v : null));
const requiredId = z.string().min(1).max(ID_MAX_LENGTH);

const inYearRange = (d: Date) => {
  const year = d.getUTCFullYear();
  return year >= DATE_YEAR_MIN && year <= DATE_YEAR_MAX;
};
const DATE_RANGE_MESSAGE = `Ngày phải có dạng YYYY-MM-DD, trong khoảng năm ${DATE_YEAR_MIN}–${DATE_YEAR_MAX}`;

/** Cột @db.Date: chỉ nhận "YYYY-MM-DD" (ngày có thật, năm 2000–2100) → UTC-midnight; null / "" → null (xoá ngày). */
const ymdDate = z
  .union([z.literal(""), z.null(), z.string().refine((v) => isYmd(v) && inYearRange(vnDateFromYMD(v)), DATE_RANGE_MESSAGE)])
  .transform((v) => (v ? vnDateFromYMD(v) : null));

/** Cột timestamptz (expectedSolveDate): Date hoặc chuỗi ngày ("YYYY-MM-DD" / ISO), năm 2000–2100; null / "" → null. */
const instantDate = z
  .union([z.literal(""), z.null(), z.date(), z.string().max(40)])
  .transform((v) => (v === "" || v === null ? null : v instanceof Date ? v : new Date(v)))
  .refine((d) => d === null || (!Number.isNaN(d.getTime()) && inYearRange(d)), DATE_RANGE_MESSAGE);

/** Severity / environment của Bug (cột VarChar): "" / null → null (xoá). */
const bugSeverity = z.union([severityEnum, z.literal(""), z.null()]).transform((v) => v || null);
const bugEnvironment = z.union([environmentEnum, z.literal(""), z.null()]).transform((v) => v || null);

const nonNegative = z.number().min(0).max(NUMBER_MAX);
/** Số nguyên không âm; null → 0 (cột NOT NULL default 0, vd points khi ô trống). */
const intOrZero = z
  .union([z.number().int().min(0).max(NUMBER_MAX), z.null()])
  .transform((v) => v ?? 0);
const numberOrZero = z.union([nonNegative, z.null()]).transform((v) => v ?? 0);
const optionalText = (max: number) => z.string().max(max).nullable();

/** Tiêu đề: chuẩn hoá (trim, 1–200) bằng normalizeWorkItemTitle ở action — ở đây chỉ chặn kiểu / độ dài thô. */
const rawTitle = z.string().max(WORK_ITEM_TITLE_MAX * 4);

/** Danh sách link (đầu vào / kết quả — OGS-35): http(s), tối đa 20 link × 2000 ký tự; dòng trống bị bỏ, link trùng gộp. */
export const WORK_LINKS_MAX = 20;
const workLinks = z
  .array(z.string().max(2000))
  .max(WORK_LINKS_MAX * 2)
  .transform((links) => [...new Set(links.map((l) => l.trim()).filter(Boolean))])
  .refine((links) => links.length <= WORK_LINKS_MAX, `Tối đa ${WORK_LINKS_MAX} link`)
  .refine((links) => links.every(isHttpUrl), "Link phải bắt đầu bằng http:// hoặc https://");

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/** Danh sách người (người phối hợp / nhắc ai): id, tối đa 30 người, trùng gộp. Kiểm thành viên space ở action. */
const userIdList = z
  .array(z.string().min(1).max(ID_MAX_LENGTH))
  .max(30, "Tối đa 30 người")
  .transform((ids) => [...new Set(ids)]);

/** Freelancer làm Người phối hợp (OGS-145): id trong danh bạ, tối đa 30, trùng gộp. Kiểm có trong danh bạ / chưa ẩn ở action. */
const freelancerIdList = z
  .array(z.string().min(1).max(ID_MAX_LENGTH))
  .max(30, "Tối đa 30 người")
  .transform((ids) => [...new Set(ids)]);

/** Lý do bị chặn — luật bắt buộc khi Bị chặn ở lib/work-item-status-model.ts. */
const blockedReasonText = z.string().max(2000, "Lý do bị chặn tối đa 2000 ký tự").nullable();

/** Gross Profit (dự kiến) của deal — được âm (bán lỗ). */
const grossProfit = z.number().min(-MONEY_MAX).max(MONEY_MAX).nullable();

// ---------- Deal (OGS-60) ----------

/** Chữ tự do của deal: cắt khoảng trắng, rỗng → null. */
const dealText = (max: number, label: string) =>
  z.string().max(max, `${label} tối đa ${max} ký tự`).nullable().transform((v) => cleanText(v));

/**
 * Trường riêng của Deal (spec OGS-60 mục 6) — nhận ở createWorkItem / updateWorkItem; action chặn khi item không phải Deal.
 * Luật cần dữ liệu khác (lý do mất khi stage Lost, kỳ đo Đến ≥ Từ, Service Category cùng space) kiểm ở action.
 */
const dealFieldShape = {
  serviceCategoryId: fkId,
  channel: z.union([z.enum(DEAL_CHANNELS), z.literal(""), z.null()]).transform((v) => v || null),
  expectedCloseDate: ymdDate,
  followUpDate: ymdDate,
  nextAction: dealText(NEXT_ACTION_MAX, "Việc tiếp theo"),
  quoteUrl: dealText(QUOTE_URL_MAX, "Link báo giá").refine((v) => v === null || isValidQuoteUrl(v), QUOTE_URL_ERROR),
  quoteVersion: dealText(QUOTE_VERSION_MAX, "Phiên bản báo giá"),
  lossReason: dealText(LOSS_REASON_MAX, "Lý do mất / tạm dừng"),
  nmvTarget: z.number().min(0).max(MONEY_MAX).nullable(),
  approvedBudget: z.number().min(0).max(MONEY_MAX).nullable(),
  measureFrom: ymdDate,
  measureTo: ymdDate,
};

/** Lý do mất gửi kèm khi kéo deal sang stage Lost (moveWorkItemToStage) — thiếu = dùng lý do deal đang có. */
export const moveLossReasonSchema = z
  .string()
  .max(LOSS_REASON_MAX, `Lý do mất / tạm dừng tối đa ${LOSS_REASON_MAX} ký tự`)
  .nullable()
  .optional();

/**
 * OGS-142 — dự án tự tạo khi deal chuyển sang Thắng: PIC dự án (null = để trống) + Ngày bắt đầu. Thiếu → người phụ trách khách / hôm
 * nay. Chỉ dùng khi lần lưu làm deal vào nhóm Thắng lần đầu (lib/crm/deal-server.ts planWonDealProject); lần khác bỏ qua.
 */
export const wonProjectSchema = z
  .strictObject({
    ownerId: fkId.optional(),
    startDate: ymdDate.optional(),
  })
  .optional();

/** Tên các trường riêng của Deal (để chặn khi item không phải Deal). */
export const DEAL_FIELD_KEYS = Object.keys(dealFieldShape) as (keyof typeof dealFieldShape)[];

// ---------- Work item ----------

/**
 * updateWorkItem: mọi key tuỳ chọn, KHÔNG nhận spaceId, securityLevelId, goalId (setEpicGoal), taskNumber, ownerId,
 * qualifiedAt / lostAt (hệ thống ghi theo stage; wonAt = "Ngày cọc" chỉ sửa tay khi deal đã ở stage Won — kiểm ở action), resolvedAt / resolvedById, reopenCount, specHtml (updateWorkItemSpec), backlogOrder, ideaId, id, createdAt,
 * updatedAt hay bất kỳ key quan hệ nào.
 */
export const updateWorkItemSchema = z
  .strictObject({
    title: rawTitle,
    description: optionalText(RICH_TEXT_MAX),
    status: statusEnum,
    priority: priorityEnum,
    points: intOrZero,
    estimate: nonNegative.nullable(),
    timeSpent: numberOrZero,
    timeRemaining: nonNegative.nullable(),
    deadline: ymdDate,
    startDate: ymdDate,
    endDate: ymdDate,
    typeId: fkId,
    parentId: fkId,
    sprintId: fkId,
    releaseId: fkId,
    affectsVersionId: fkId,
    assigneeId: fkId,
    reporterId: fkId,
    managerId: fkId,
    stageId: fkId,
    customerId: fkId,
    productId: fkId,
    /** Cờ rủi ro người tự gắn (EXC-1553) — chỉ Story / Task, kiểm loại ở action. */
    atRisk: z.boolean(),
    /** Mô tả rủi ro (EXC-1786) — luật 1–500 ký tự / gỡ cờ thì null ở lib/work-item-risk-model.ts (riskFlagPatch); đây chỉ chặn payload lớn. */
    riskNote: z.string().max(10_000).nullable(),
    dealValue: z.number().min(0).max(MONEY_MAX).nullable(),
    quantity: z.number().int().min(0).max(1_000_000_000).nullable(),
    currency: optionalText(10),
    probability: z.number().int().min(0).max(100).nullable(),
    paymentDate: ymdDate,
    installDate: ymdDate,
    // Khai thác lead (Deal) — docs/specs/CRM-lead-dashboard.md
    profit: grossProfit,
    leadById: fkId,
    referrerName: optionalText(200),
    leadDate: ymdDate,
    leadSourceId: fkId,
    // "Ngày cọc" của Deal = mốc Won (timestamptz) — lưu 12:00 giờ VN của ngày chọn (như import lịch sử).
    wonAt: z
      .string()
      .refine((v) => isYmd(v) && inYearRange(vnDateFromYMD(v)), DATE_RANGE_MESSAGE)
      .transform((v) => new Date(`${v}T12:00:00+07:00`)),
    severity: bugSeverity,
    environment: bugEnvironment,
    stepsToReproduce: optionalText(RICH_TEXT_MAX),
    rootCause: optionalText(RICH_TEXT_MAX),
    solution: optionalText(RICH_TEXT_MAX),
    expectedSolveDate: instantDate,
    // OGS-35: trường task mới
    collaboratorIds: userIdList,
    freelancerIds: freelancerIdList,
    reviewerId: fkId,
    inputLinks: workLinks,
    resultLinks: workLinks,
    blockedReason: blockedReasonText,
    remindUserIds: userIdList,
    remindAt: instantDate,
    epicOutput: optionalText(5000),
    deliveryDate: ymdDate,
    ...dealFieldShape,
    wonProject: wonProjectSchema,
    /** Hạn (ngày giờ) — OGS-61. Action ghi luôn ô `deadline` theo ngày GMT+7 (src/lib/crm/customer-work-model.ts deadlineWrite). */
    deadlineAt: instantDate,
    ...hrFinFieldShape,
    /** Việc Riêng tư (OGS-175) — chỉ người tạo bật / tắt (kiểm ở action, src/lib/private-work-model.ts privateWriteError). */
    isPrivate: z.boolean(),
  })
  .partial();
export type UpdateWorkItemInput = z.infer<typeof updateWorkItemSchema>;

/** createWorkItem: spaceId bắt buộc; reporter luôn là người gọi (không nhận reporterId). */
export const createWorkItemSchema = z.strictObject({
  title: rawTitle,
  spaceId: requiredId,
  description: optionalText(RICH_TEXT_MAX).optional(),
  typeId: fkId.optional(),
  status: statusEnum.optional(),
  priority: priorityEnum.optional(),
  points: intOrZero.optional(),
  parentId: fkId.optional(),
  assigneeId: fkId.optional(),
  /** Người phụ trách: không gửi → server tự điền; null → để trống. */
  managerId: fkId.optional(),
  sprintId: fkId.optional(),
  estimate: nonNegative.nullable().optional(),
  deadline: ymdDate.optional(),
  /** Hạn (ngày giờ) — OGS-61; có thì ô `deadline` lấy theo ngày GMT+7 của nó. */
  deadlineAt: instantDate.optional(),
  startDate: ymdDate.optional(),
  endDate: ymdDate.optional(),
  stageId: fkId.optional(),
  customerId: fkId.optional(),
  productId: fkId.optional(),
  dealValue: z.number().min(0).max(MONEY_MAX).nullable().optional(),
  currency: optionalText(10).optional(),
  probability: z.number().int().min(0).max(100).nullable().optional(),
  profit: grossProfit.optional(),
  leadById: fkId.optional(),
  referrerName: optionalText(200).optional(),
  leadDate: ymdDate.optional(),
  leadSourceId: fkId.optional(),
  // OGS-35: trường task mới
  collaboratorIds: userIdList.optional(),
  freelancerIds: freelancerIdList.optional(),
  reviewerId: fkId.optional(),
  inputLinks: workLinks.optional(),
  resultLinks: workLinks.optional(),
  blockedReason: blockedReasonText.optional(),
  remindUserIds: userIdList.optional(),
  remindAt: instantDate.optional(),
  epicOutput: optionalText(5000).optional(),
  deliveryDate: ymdDate.optional(),
  ...z.object(dealFieldShape).partial().shape,
  ...z.object(hrFinFieldShape).partial().shape,
  /** Việc Riêng tư (OGS-175): chỉ người tạo thấy; người làm phải là người tạo hoặc trống. */
  isPrivate: z.boolean().optional(),
});
export type CreateWorkItemInput = z.input<typeof createWorkItemSchema>;

export const specHtmlSchema = z.string().max(SPEC_HTML_MAX, "Spec tối đa 2 MB").nullable();

// ---------- Subtask ----------

export const createSubtaskSchema = z.strictObject({
  title: rawTitle,
  workItemId: requiredId,
  assigneeId: fkId.optional(),
  managerId: fkId.optional(),
});

/** updateSubtask: KHÔNG nhận workItemId (đổi cha), taskNumber, order, id, createdAt, updatedAt, key quan hệ. */
export const updateSubtaskSchema = z
  .strictObject({
    title: rawTitle,
    description: optionalText(RICH_TEXT_MAX),
    status: subtaskStatusEnum,
    priority: priorityEnum,
    estimate: nonNegative.nullable(),
    timeSpent: numberOrZero,
    timeRemaining: nonNegative.nullable(),
    points: intOrZero,
    startDate: ymdDate,
    deadline: ymdDate,
    assigneeId: fkId,
    reporterId: fkId,
    managerId: fkId,
  })
  .partial();

export const bulkStatusSchema = statusEnum;

/** OGS-349: kéo card / menu đổi trạng thái của Kanban (trang Công việc V3) — 5 cột, không có Hủy. */
export const kanbanMoveSchema = z.strictObject({
  kind: z.enum(["item", "subtask"]),
  id: requiredId,
  status: z.enum(["TODO", "IN_PROGRESS", "BLOCKED", "IN_REVIEW", "DONE"]),
  blockedReason: blockedReasonText.optional(),
});

/** Nút ở tab Phê duyệt của space HR & FIN (OGS-148). */
export const hrFinDecisionSchema = z.enum(["approve", "return"]);

// ---------- Field layout ----------

export const FIELD_LAYOUT_SECTIONS = ["description", "details", "hidden"] as const;
export const FIELD_LAYOUT_MAX_ITEMS = 200;

export const fieldLayoutItemsSchema = z
  .array(
    z.strictObject({
      fieldKey: z.string().min(1).max(80),
      section: z.enum(FIELD_LAYOUT_SECTIONS),
      sortOrder: z.number().int().min(0).max(10_000),
      width: z.enum(["full", "half"]),
    }),
  )
  .max(FIELD_LAYOUT_MAX_ITEMS, `Tối đa ${FIELD_LAYOUT_MAX_ITEMS} trường`);
