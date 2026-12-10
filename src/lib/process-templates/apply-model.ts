// Áp mẫu quy trình vào dự án (OGS-67) — luật thuần dùng chung cho server (src/actions/process-templates.ts) và hộp thoại
// (src/components/projects/apply-template-dialog.tsx): hạn theo ngày lịch giờ VN, PIC theo vai trò, bước chưa có, chữ trên nút / dòng báo trùng.

import { addDays, isYmd, type Ymd } from "@/lib/calendar-time";
import { escapeHtml } from "@/lib/plain-html";
import { customerHref } from "@/lib/search/global-search-model";

/** Vai trò PIC duy nhất hiện có: người phụ trách dự án (SpaceProject.ownerId). */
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

/** Người làm của bước: PROJECT_LEAD → người phụ trách dự án (null khi dự án chưa có / không còn là thành viên space). */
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
