// OGS-171 — hợp đồng API /api/v1 (tên trường snake_case theo spec) ↔ đầu vào hàm lõi (camelCase). THUẦN — test: task-api-model.test.ts.
// Trường lạ → lỗi 400 nói rõ tên trường (không âm thầm bỏ qua). Kiểu / giá trị do hàm lõi kiểm (zod + luật nghiệp vụ).

import { TASK_AREA_MSG, type WorkAreaValue } from "@/lib/tasks/task-area-model";
import { TASK_APPROVAL_MSG } from "@/lib/task-approval-model";
import { TASK_REVIEW_MSG } from "@/lib/task-review-model";
import { COMPLETE_TASK_MSG } from "@/lib/complete-task-model";
import { HR_FIN_MSG } from "@/lib/hr-fin/hr-fin-model";
import { RECURRENCE_MSG } from "@/lib/recurrence/recurrence-model";
import { PRIVATE_AGENT_MSG, PRIVATE_ASSIGNEE_MSG, PRIVATE_OWNER_ONLY_MSG, PRIVATE_REPORTER_MSG } from "@/lib/private-work-model";

export const API_MSG = {
  bodyInvalid: "Dữ liệu gửi lên không hợp lệ",
  unknownField: "Trường không hỗ trợ: {field}",
  serverError: "Lỗi máy chủ, vui lòng thử lại",
  crossSite: "Yêu cầu không cùng nguồn — bị từ chối",
  rateLimited: "Thao tác quá nhanh — thử lại sau ít giây",
  unauthorized: "Bạn cần đăng nhập lại",
} as const;

export type ApiMapResult = { input: Record<string, unknown> } | { error: string };

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** due_at: "YYYY-MM-DD" → hạn ngày; thời điểm ISO → hạn ngày giờ; null → xoá hạn. */
function dueFields(value: unknown): Record<string, unknown> {
  if (value === null) return { deadline: null, deadlineAt: null };
  if (typeof value === "string" && YMD.test(value)) return { deadline: value };
  return { deadlineAt: value };
}

/** collaborator_ids (mảng) hoặc collaborator_id (1 id) → collaboratorIds. */
function collaborators(value: unknown): unknown {
  if (typeof value === "string") return value ? [value] : [];
  return value;
}

const RENAME: Readonly<Record<string, string>> = {
  title: "title",
  description: "description",
  area: "area",
  space_id: "spaceId",
  type_id: "typeId",
  client_id: "customerId",
  brand_id: "brandId",
  project_id: "projectId",
  service_id: "serviceId",
  pic_id: "assigneeId",
  priority: "priority",
  status: "status",
  start_at: "startAt",
  source_of_growth: "sourceOfGrowth",
  group: "group",
  team_id: "teamId",
  is_private: "isPrivate",
  sprint_id: "sprintId",
  // OGS-215 — lặp lại + nhắc trước (chỉ khi tạo), Mã mẫu + sàn (khoá chống trùng theo kỳ của việc tạo từ mẫu).
  recurrence: "recurrence",
  remind_before: "remindBefore",
  template_code: "templateCode",
  platform: "platform",
};

/** Trường chỉ dùng khi tạo việc (PATCH không nhận). */
const CREATE_ONLY_FIELDS: readonly string[] = ["space_id", "type_id", "sprint_id", "recurrence", "remind_before", "template_code", "platform"];

function mapBody(body: Record<string, unknown>, allowed: readonly string[], opts: { dropNullOnCreate: boolean }): ApiMapResult {
  const input: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (!allowed.includes(key)) return { error: API_MSG.unknownField.replace("{field}", key) };
    // workspace luôn tự suy ra từ Không gian (spec mục 6) — nhận để tương thích, bỏ qua giá trị gửi lên.
    if (key === "workspace") continue;
    if (opts.dropNullOnCreate && value === null) continue;
    if (key === "due_at") Object.assign(input, dueFields(value));
    else if (key === "collaborator_ids" || key === "collaborator_id") input.collaboratorIds = collaborators(value);
    else input[RENAME[key]] = value;
  }
  return { input };
}

export const TASK_CREATE_FIELDS: readonly string[] = [
  ...Object.keys(RENAME),
  "due_at",
  "collaborator_ids",
  "collaborator_id",
  "workspace",
];

/** Thân POST /api/v1/tasks → đầu vào createTaskCore. */
export function taskCreateInput(body: Record<string, unknown>): ApiMapResult {
  return mapBody(body, TASK_CREATE_FIELDS, { dropNullOnCreate: true });
}

export const TASK_PATCH_FIELDS: readonly string[] = TASK_CREATE_FIELDS.filter((k) => !CREATE_ONLY_FIELDS.includes(k));

/** Thân PATCH /api/v1/tasks/:id → đầu vào updateTaskCore (null = xoá giá trị). */
export function taskPatchInput(body: Record<string, unknown>): ApiMapResult {
  return mapBody(body, TASK_PATCH_FIELDS, { dropNullOnCreate: false });
}

export const SUBTASK_FIELDS: readonly string[] = ["title", "description", "pic_id", "priority", "status", "due_at"];

/** Thân POST /api/v1/tasks/:id/subtasks → đầu vào createSubtaskCore (việc con chỉ có hạn ngày). */
export function subtaskCreateInput(body: Record<string, unknown>): ApiMapResult {
  const input: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if (!SUBTASK_FIELDS.includes(key)) return { error: API_MSG.unknownField.replace("{field}", key) };
    if (value === null) continue;
    if (key === "pic_id") input.assigneeId = value;
    else if (key === "due_at") input.deadline = typeof value === "string" ? value.slice(0, 10) : value;
    else input[key] = value;
  }
  return { input };
}

// ---------- Mã HTTP theo câu lỗi ----------

const FORBIDDEN_EXACT: ReadonlySet<string> = new Set([
  TASK_AREA_MSG.areaDenied,
  API_MSG.crossSite,
  // OGS-172 — duyệt 2 cấp: không được quyết ở cấp đang chờ / tự duyệt / không được trình / khoá Chờ duyệt → Hoàn thành.
  TASK_APPROVAL_MSG.level1Denied,
  TASK_APPROVAL_MSG.level2Denied,
  TASK_APPROVAL_MSG.selfApprove,
  TASK_APPROVAL_MSG.lockedDone,
  TASK_APPROVAL_MSG.submitDenied,
  TASK_APPROVAL_MSG.agentTask,
  HR_FIN_MSG.ceoOnly,
  HR_FIN_MSG.notHrFinSpace,
  COMPLETE_TASK_MSG.denied,
  // OGS-175 — chỉ người tạo bật / tắt Riêng tư; agent không bật được.
  PRIVATE_OWNER_ONLY_MSG,
  PRIVATE_AGENT_MSG,
]);
/** 409: việc đã đổi trong lúc đang xem (2 người duyệt cùng lúc, đã trình / đã đóng). */
const CONFLICT_EXACT: ReadonlySet<string> = new Set([
  TASK_APPROVAL_MSG.stale,
  TASK_REVIEW_MSG.stale,
  TASK_REVIEW_MSG.alreadyInReview,
  COMPLETE_TASK_MSG.alreadyClosed,
]);
const NOT_FOUND_EXACT: ReadonlySet<string> = new Set([
  TASK_AREA_MSG.customerNotFound,
  TASK_AREA_MSG.brandNotFound,
  "Mục này không tồn tại hoặc đã bị xoá",
]);

/** 422 (OGS-175): việc Riêng tư giao cho người khác / đổi người tạo khi đang Riêng tư — dữ liệu đúng dạng nhưng trái luật. */
const UNPROCESSABLE_EXACT: ReadonlySet<string> = new Set([PRIVATE_ASSIGNEE_MSG, PRIVATE_REPORTER_MSG]);

/** Câu lỗi nghiệp vụ → mã HTTP: 401 hết phiên, 403 thiếu quyền, 404 không thấy, 409 việc đã đổi, 422 trái luật Riêng tư, còn lại 400. */
export function taskApiErrorStatus(message: string): number {
  if (message === "Unauthorized" || message === "Account is locked") return 401;
  if (UNPROCESSABLE_EXACT.has(message)) return 422;
  // OGS-215: tạo từ mẫu trùng khoá kỳ → 409 (câu có kèm mã + link việc có sẵn).
  if (CONFLICT_EXACT.has(message) || message.startsWith(RECURRENCE_MSG.duplicateInPeriod)) return 409;
  if (FORBIDDEN_EXACT.has(message) || /^Bạn (chưa được cấp quyền|không có quyền|chưa có quyền|chỉ )/.test(message)) return 403;
  if (NOT_FOUND_EXACT.has(message) || /^Không tìm thấy|không tồn tại/.test(message)) return 404;
  return 400;
}

/** Cùng nguồn (chống CSRF khi đăng nhập bằng phiên web): có Origin thì phải trùng host của yêu cầu. */
export function isSameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin) return true;
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

// ---------- Dữ liệu trả về (snake_case) ----------

export interface TaskDtoSource {
  id: string;
  code: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  typeName: string | null;
  area: string | null;
  workspace: string | null;
  space: { id: string; name: string; key: string; type: string } | null;
  customer: { id: string; name: string } | null;
  brand: { id: string; name: string; archived: boolean } | null;
  project: { id: string; name: string; code: string | null } | null;
  service: { id: string; name: string } | null;
  pic: { id: string; name: string } | null;
  collaborators: { id: string; name: string }[];
  dueAt: string | null;
  startAt: string | null;
  sourceOfGrowth: string | null;
  group: string | null;
  team: { id: string; name: string } | null;
  isPrivate: boolean;
  subtaskCount: number;
  createdAt: string;
  updatedAt: string;
}

/** 1 việc → JSON của API (tên trường theo spec mục 6 / yêu cầu gốc). */
export function taskDto(v: TaskDtoSource): Record<string, unknown> {
  return {
    id: v.id,
    code: v.code,
    title: v.title,
    description: v.description,
    status: v.status,
    priority: v.priority,
    type: v.typeName,
    area: v.area,
    workspace: v.workspace,
    space: v.space,
    client: v.customer,
    brand: v.brand,
    project: v.project,
    service: v.service,
    pic: v.pic,
    collaborators: v.collaborators,
    due_at: v.dueAt,
    start_at: v.startAt,
    source_of_growth: v.sourceOfGrowth,
    group: v.group,
    team: v.team,
    is_private: v.isPrivate,
    subtask_count: v.subtaskCount,
    created_at: v.createdAt,
    updated_at: v.updatedAt,
  };
}

/** Nhãn hiển thị của Không gian trong API lookups (giống chữ trên form). */
export const AREA_LABEL: Readonly<Record<WorkAreaValue, string>> = {
  CLIENTS: "Clients",
  FINANCE: "Finance",
  PEOPLE: "People",
  // OGS-243: "Nội bộ" đổi tên thành "OS" (mã INTERNAL giữ nguyên).
  INTERNAL: "OS",
  // OGS-355: Không gian General (space GEN).
  GENERAL: "General",
};

// ---------- Trình / duyệt 2 cấp / kết quả / bình luận (OGS-172) ----------

/** Thân POST /api/v1/tasks/:id/submit {reviewer_id?} → đầu vào submitTaskForReview (kết quả phải lưu trước qua /result). */
export function submitInput(body: Record<string, unknown>): ApiMapResult {
  for (const key of Object.keys(body)) if (key !== "reviewer_id") return { error: API_MSG.unknownField.replace("{field}", key) };
  return { input: { reviewerId: body.reviewer_id ?? null } };
}

/** Thân POST /api/v1/tasks/:id/request-changes {reason}. */
export function requestChangesInput(body: Record<string, unknown>): ApiMapResult {
  for (const key of Object.keys(body)) if (key !== "reason" && key !== "level") return { error: API_MSG.unknownField.replace("{field}", key) };
  return { input: { reason: body.reason ?? null, expectedLevel: body.level ?? null } };
}

/** Thân POST /api/v1/tasks/:id/approve {level?} — level = cấp người gọi đang thấy chờ (khác → 409). */
export function approveInput(body: Record<string, unknown>): ApiMapResult {
  for (const key of Object.keys(body)) if (key !== "level") return { error: API_MSG.unknownField.replace("{field}", key) };
  return { input: { expectedLevel: body.level ?? null } };
}

/** Thân POST /api/v1/tasks/:id/result {text?, links?}. */
export function resultInput(body: Record<string, unknown>): ApiMapResult {
  for (const key of Object.keys(body)) if (key !== "text" && key !== "links") return { error: API_MSG.unknownField.replace("{field}", key) };
  return { input: { text: body.text ?? null, links: body.links ?? null } };
}

/** Thân POST /api/v1/tasks/:id/comments {body}. */
export function commentInput(body: Record<string, unknown>): ApiMapResult {
  for (const key of Object.keys(body)) if (key !== "body") return { error: API_MSG.unknownField.replace("{field}", key) };
  return { input: { body: body.body } };
}

export interface CommentDtoSource {
  id: string;
  content: string;
  createdAt: Date;
  author: { id: string; name: string };
}

/** Bình luận trả về (snake_case). `body` = HTML đã lưu (bình luận của màn web là rich text). */
export function commentDto(c: CommentDtoSource) {
  return { id: c.id, body: c.content, created_at: c.createdAt.toISOString(), author: { id: c.author.id, name: c.author.name } };
}
