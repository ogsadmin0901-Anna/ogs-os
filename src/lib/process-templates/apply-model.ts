// Áp mẫu quy trình vào dự án (OGS-67) — luật thuần dùng chung cho server (src/actions/process-templates.ts) và hộp thoại
// (src/components/projects/apply-template-dialog.tsx): hạn theo ngày lịch giờ VN, PIC theo vai trò, bước chưa có, chữ trên nút / dòng báo trùng.

import { addDays, isYmd, type Ymd } from "@/lib/calendar-time";
import { escapeHtml } from "@/lib/plain-html";
import { customerHref } from "@/lib/search/global-search-model";

/** Vai trò PIC duy nhất hiện có: "Phụ trách" — mặc định người phụ trách khách (OGS-131), sửa được từng việc. */
export const PIC_ROLE_PROJECT_LEAD = "PROJECT_LEAD";
export const PIC_ROLE_LABEL: Readonly<Record<string, string>> = { [PIC_ROLE_PROJECT_LEAD]: "Phụ trách dự án" };
/** Chữ khi bước không có người làm. */
export const PIC_EMPTY_LABEL = "Chưa giao";
/** Giá trị "Tất cả" của ô lọc Service Category. */
export const ALL_CATEGORIES = "all";

export const MSG = {
  templateNotFound: "Mẫu quy trình không tồn tại hoặc đã ngừng dùng",
  projectNotFound: "Dự án không tồn tại hoặc bạn không xem được",
  noEpic: "Dự án chưa có Epic. Tạo Epic ở trang dự án trước",
  epicRequired: "Chọn nhóm việc (Epic) của dự án",
  epicNotInProject: "Nhóm việc (Epic) không thuộc dự án đã chọn",
  noSteps: "Chọn ít nhất 1 việc để tạo",
  stepUnknown: "Việc đã chọn không thuộc mẫu này — tải lại xem trước",
  conflict: "Mẫu vừa được áp, tải lại xem trước",
  startDateInvalid: "Ngày bắt đầu không hợp lệ",
  noTaskType: "Space của dự án không có loại Task — không tạo được việc",
  createDenied: "Bạn không có quyền tạo việc trong space của dự án này",
  customerNotFound: "Khách hàng không tồn tại hoặc bạn không xem được",
  customerNotLinked: "Khách đã chọn chưa gắn dự án này",
  noTemplates: "Chưa có mẫu cho loại dịch vụ này",
  noProjects: "Khách này chưa có dự án bạn được xem",
  noProjectsAtAll: "Chưa có dự án bạn được xem",
  picRequired: "Còn việc chưa có PIC — chọn PIC cho các việc trước khi tạo",
  picNotMember: "PIC phải là thành viên space của dự án",
  customerRequired: "Chọn khách hàng",
  notCustomerProject: "Chỉ áp mẫu vào dự án của khách trong space Clients — chọn dự án của khách",
  noEpicType: "Space của dự án không có loại Epic — không tạo được nhóm việc mới",
  groupsFull: "Dự án đã đủ số nhóm việc tối đa — chọn nhóm có sẵn",
} as const;

/** Tab "Dự án & Việc" của hồ sơ khách (?tab= — customer-profile-model.ts). */
export const CUSTOMER_PROJECTS_TAB = "work";

/** Chữ của khách ở ô Khách hàng (OGS-114): "Tên · CUSxxx"; khách chưa có mã → chỉ tên. Ô tìm lọc theo chữ này (tên hoặc mã). */
export function customerOptionLabel(c: { name: string; code: string | null }): string {
  return c.code ? `${c.name} · ${c.code}` : c.name;
}

/** Link "Tạo dự án cho khách này" (OGS-114): hồ sơ khách ở CRM, mở sẵn tab Dự án & Việc để gắn / tạo dự án rồi quay lại áp mẫu. */
export function customerProjectsHref(c: { id: string; spaceId: string }): string {
  return `${customerHref(c.spaceId, c.id)}?tab=${CUSTOMER_PROJECTS_TAB}`;
}

/** Hạn của bước: Ngày bắt đầu + offsetDays (ngày lịch, không bỏ cuối tuần). */
export function stepDueDate(start: Ymd, offsetDays: number): Ymd {
  return addDays(start, Math.max(0, Math.trunc(offsetDays)));
}

/**
 * PIC mặc định của các bước "Phụ trách" (OGS-131, góp ý 11/12): người phụ trách KHÁCH; khách chưa có (hoặc người đó không giao việc
 * được trong space của dự án) → NGƯỜI ĐANG ÁP MẪU; cả hai không giao được → để trống (người áp mẫu phải chọn). Không bao giờ lấy
 * người phụ trách dự án / người khác làm mặc định.
 */
export function defaultPicId(input: { customerOwnerId: string | null | undefined; applierId: string | null | undefined }): string | null {
  return input.customerOwnerId || input.applierId || null;
}

/** Bước cần PIC (vai trò "Phụ trách") đang tích mà chưa có PIC → phải chọn trước khi tạo (OGS-131 mục 9). Trả id các bước thiếu. */
export function stepsMissingPic(
  steps: readonly { id: string; picRole: string | null | undefined }[],
  selectedIds: Iterable<string>,
  assignees: Readonly<Record<string, string | null | undefined>>,
): string[] {
  const selected = new Set(selectedIds);
  return steps.filter((s) => selected.has(s.id) && s.picRole === PIC_ROLE_PROJECT_LEAD && !assignees[s.id]).map((s) => s.id);
}

/** PIC ban đầu của từng bước chưa có việc (sửa được từng dòng): bước "Phụ trách" → PIC mặc định, bước khác → "" (Chưa giao). */
export function initialAssignees(
  steps: readonly { id: string; picRole: string | null | undefined; existing?: unknown }[],
  leadId: string | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of steps) if (!s.existing) out[s.id] = stepAssigneeId(s.picRole, leadId) ?? "";
  return out;
}

/** Đổi PIC hàng loạt (bước 3): gán `picId` ("" = Chưa giao) cho các bước `stepIds`, giữ nguyên các bước khác. */
export function applyBulkPic(assignees: Readonly<Record<string, string>>, stepIds: Iterable<string>, picId: string): Record<string, string> {
  const out = { ...assignees };
  for (const id of stepIds) out[id] = picId;
  return out;
}

/**
 * PIC của 1 bước khi tạo (server): người áp mẫu chọn cho dòng đó (kể cả "Chưa giao") → ô PIC chung cũ (`picId`) → PIC mặc định theo
 * vai trò. Chuỗi rỗng = Chưa giao.
 */
export function resolveStepAssignee(input: {
  stepId: string;
  picRole: string | null | undefined;
  assignees?: Readonly<Record<string, string | null>> | null;
  picId?: string | null;
  defaultLeadId: string | null | undefined;
}): string | null {
  const own = input.assignees && Object.prototype.hasOwnProperty.call(input.assignees, input.stepId) ? input.assignees[input.stepId] : undefined;
  if (own !== undefined) return own || null;
  if (input.picId !== undefined) return stepAssigneeId(input.picRole, input.picId);
  return stepAssigneeId(input.picRole, input.defaultLeadId);
}

/** Số nhóm việc (Epic) tối đa của 1 dự án — dùng chung với trang dự án (src/actions/projects.ts). */
export const PROJECT_GROUPS_MAX = 30;

/** Giá trị "Tạo nhóm việc mới" ở ô Nhóm việc (tên nhóm = tên mẫu). */
export const NEW_EPIC = "__new__";

/**
 * Nhóm việc mặc định (góp ý 11/12): nhóm của dự án trùng tên mẫu (áp lại cùng mẫu) → nhóm đó; không có → "Tạo nhóm việc mới" theo tên
 * mẫu (khi space có loại Epic); không tạo được → nhóm đầu của dự án; không có gì → "".
 */
export function defaultEpicChoice(epics: readonly { id: string; title: string }[], templateName: string, canCreateEpic: boolean): string {
  const name = templateName.trim().toLocaleLowerCase("vi");
  const same = epics.find((e) => e.title.trim().toLocaleLowerCase("vi") === name);
  if (same) return same.id;
  if (canCreateEpic) return NEW_EPIC;
  return epics[0]?.id ?? "";
}

/** Người làm của bước: PROJECT_LEAD → PIC "Phụ trách" (người phụ trách khách / dự án — defaultPicId, hoặc người áp mẫu chọn). */
export function stepAssigneeId(picRole: string | null | undefined, projectLeadId: string | null | undefined): string | null {
  return picRole === PIC_ROLE_PROJECT_LEAD ? (projectLeadId ?? null) : null;
}

export interface StepGroup<T> {
  name: string;
  steps: T[];
}

/** Gom bước theo nhóm của mẫu, giữ thứ tự `order` (nhóm theo lần xuất hiện đầu tiên). */
export function groupSteps<T extends { groupName: string; order: number }>(steps: readonly T[]): StepGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const step of [...steps].sort((a, b) => a.order - b.order)) {
    const list = groups.get(step.groupName);
    if (list) list.push(step);
    else groups.set(step.groupName, [step]);
  }
  return [...groups].map(([name, list]) => ({ name, steps: list }));
}

/** Id các bước chưa có việc trong dự án (mặc định tích hết các bước này). */
export function pendingStepIds(steps: readonly { id: string }[], existingStepIds: Iterable<string>): string[] {
  const existing = new Set(existingStepIds);
  return steps.map((s) => s.id).filter((id) => !existing.has(id));
}

export type StepSelection = { ok: true; stepIds: string[] } | { ok: false; error: string };

/**
 * Kiểm các bước người dùng tích (server): không rỗng, đều thuộc phiên bản, chưa có việc. Bước đã có = có người vừa áp cùng lúc
 * (hoặc bấm 2 lần) → báo tải lại, không tạo gì. Trả id theo thứ tự của mẫu, bỏ trùng.
 */
export function selectStepsToCreate(
  versionStepIds: readonly string[],
  existingStepIds: Iterable<string>,
  requested: readonly string[],
): StepSelection {
  const wanted = new Set(requested);
  if (wanted.size === 0) return { ok: false, error: MSG.noSteps };
  const known = new Set(versionStepIds);
  for (const id of wanted) if (!known.has(id)) return { ok: false, error: MSG.stepUnknown };
  const existing = new Set(existingStepIds);
  for (const id of wanted) if (existing.has(id)) return { ok: false, error: MSG.conflict };
  return { ok: true, stepIds: versionStepIds.filter((id) => wanted.has(id)) };
}

/** Dòng báo trùng: "Dự án này đã áp UGC Booking v1 (đã có 4/6 việc)"; chưa áp → null. */
export function appliedNotice(templateName: string, version: number, existingCount: number, total: number): string | null {
  if (existingCount <= 0) return null;
  return `Dự án này đã áp ${templateName} v${version} (đã có ${existingCount}/${total} việc)`;
}

/** Chữ trên nút xác nhận: đủ việc rồi → "Đã đủ việc"; còn lại "Tạo n việc". */
export function submitLabel(selectedCount: number, pendingCount: number, submitting: boolean): string {
  if (pendingCount === 0) return "Đã đủ việc";
  if (submitting) return "Đang tạo…";
  return `Tạo ${selectedCount} việc`;
}

/** Nút xác nhận bấm được: có Epic, có ít nhất 1 việc tích, không bị chặn, không đang gửi. */
export function canSubmitApply(input: {
  epicId: string;
  selectedCount: number;
  pendingCount: number;
  startDate: string;
  blocked: boolean;
  submitting: boolean;
}): boolean {
  return (
    !!input.epicId &&
    input.pendingCount > 0 &&
    input.selectedCount > 0 &&
    isYmd(input.startDate) &&
    !input.blocked &&
    !input.submitting
  );
}

/** Mô tả việc tạo ra (HTML của trình soạn thảo): mô tả bước + dòng "Tạo từ mẫu <tên> v<phiên bản>". */
export function stepDescriptionHtml(stepDescription: string | null | undefined, templateName: string, version: number): string {
  const origin = `<p>${escapeHtml(`Tạo từ mẫu ${templateName} v${version}`)}</p>`;
  const body = stepDescription?.trim();
  return body ? `<p>${escapeHtml(body)}</p>${origin}` : origin;
}

/** Lọc mẫu theo Service Category: "Tất cả" → mọi mẫu; giá trị cụ thể → chỉ mẫu gắn đúng giá trị (mẫu chưa gắn không hiện). */
export function filterTemplatesByCategory<T extends { serviceCategoryId: string | null }>(templates: readonly T[], categoryId: string): T[] {
  if (!categoryId || categoryId === ALL_CATEGORIES) return [...templates];
  return templates.filter((t) => t.serviceCategoryId === categoryId);
}

/** Epic mặc định: Epic đầu tiên theo thứ tự của dự án (danh sách đã xếp theo sortOrder). */
export function defaultEpicId(epics: readonly { id: string }[]): string {
  return epics[0]?.id ?? "";
}

/**
 * Lỗi trùng khoá (P2002) có phải do unique (projectId, stepId) của bảng việc đã áp không — tức có người vừa áp cùng bước.
 * `target` của Prisma là danh sách cột hoặc tên ràng buộc; trùng khoá khác (vd mã việc) KHÔNG tính là "mẫu vừa được áp".
 */
export function isTemplateApplyConflict(meta: unknown): boolean {
  const target = meta && typeof meta === "object" ? (meta as { target?: unknown }).target : undefined;
  const parts = Array.isArray(target) ? target.map(String) : typeof target === "string" ? [target] : [];
  const has = (name: string) => parts.some((p) => p.toLowerCase().includes(name.toLowerCase()));
  return has("projectId") && has("stepId");
}

/** "YYYY-MM-DD" → "dd/mm/yyyy". */
export function formatYmd(ymd: Ymd): string {
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}
