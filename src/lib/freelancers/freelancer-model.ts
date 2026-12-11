import { z } from "zod";

// Danh bạ Freelancer bên ngoài (OGS-145) — THUẦN (client + server), test: freelancer-model.test.ts.
//  - Freelancer KHÔNG có tài khoản: không nhận thông báo, không thấy dữ liệu, không làm Người làm — chỉ gắn vào ô Người phối hợp của việc
//    (WorkItem.freelancerIds, để riêng với collaboratorIds = người dùng thật).
//  - Danh bạ dùng chung toàn công ty. Ai sửa được việc thì thêm được freelancer; sửa / ẩn: người tạo freelancer + Admin.
//  - Xoá = ẩn (archivedAt): không chọn mới được, việc cũ vẫn giữ và hiện tên.
//  - Không lưu CCCD / số tài khoản (form chỉ có Tên, SĐT, Email, Chuyên môn / ghi chú).

export const FREELANCER_NAME_MAX = 120;
export const FREELANCER_PHONE_MAX = 30;
export const FREELANCER_EMAIL_MAX = 200;
export const FREELANCER_NOTE_MAX = 500;
/** Trần số freelancer trên 1 việc. */
export const FREELANCERS_PER_ITEM_MAX = 30;

// i18n-ignore — câu lỗi gốc (dịch qua src/i18n/server-error-sources.ts)
export const FREELANCER_NAME_REQUIRED = "Nhập tên freelancer";
export const FREELANCER_EMAIL_INVALID = "Email chưa đúng định dạng";
export const FREELANCER_PHONE_INVALID = "Số điện thoại chỉ gồm số, dấu cách, + - . ( )";
export const FREELANCER_NOT_FOUND = "Không tìm thấy freelancer — tải lại trang";
export const FREELANCER_MANAGE_DENIED = "Chỉ người tạo freelancer hoặc Admin được sửa / ẩn";
export const FREELANCER_ARCHIVED = "Có freelancer đã bị ẩn — bỏ chọn rồi lưu lại";
export const FREELANCER_TOO_LONG = "Thông tin freelancer quá dài — rút gọn rồi lưu lại";

const PHONE_RE = /^[0-9+\-.() ]+$/;
// Đủ chặt cho danh bạ (có @, có tên miền có dấu chấm, không khoảng trắng) — không gửi thư tới địa chỉ này.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Chuỗi tuỳ chọn: cắt khoảng trắng, rỗng → null. */
const optionalTrimmed = (max: number) =>
  z
    .string()
    .max(max * 2, FREELANCER_TOO_LONG)
    .optional()
    .nullable()
    .transform((v) => (v ?? "").trim() || null)
    .refine((v) => v === null || v.length <= max, FREELANCER_TOO_LONG);

/** Dữ liệu form thêm / sửa freelancer. */
export const freelancerInputSchema = z.strictObject({
  name: z.string().trim().min(1, FREELANCER_NAME_REQUIRED).max(FREELANCER_NAME_MAX, FREELANCER_TOO_LONG),
  phone: optionalTrimmed(FREELANCER_PHONE_MAX).refine((v) => v === null || PHONE_RE.test(v), FREELANCER_PHONE_INVALID),
  email: optionalTrimmed(FREELANCER_EMAIL_MAX).refine((v) => v === null || EMAIL_RE.test(v), FREELANCER_EMAIL_INVALID),
  note: optionalTrimmed(FREELANCER_NOTE_MAX),
});
export type FreelancerInput = z.input<typeof freelancerInputSchema>;
export type FreelancerData = z.output<typeof freelancerInputSchema>;

/** Kiểm ở form (trước khi gọi máy chủ): câu lỗi đầu tiên hoặc null. Máy chủ kiểm lại cùng luật. */
export function freelancerInputProblem(input: FreelancerInput): string | null {
  const result = freelancerInputSchema.safeParse(input);
  return result.success ? null : (result.error.issues[0]?.message ?? FREELANCER_NAME_REQUIRED);
}

/** Freelancer gửi xuống giao diện. */
export interface FreelancerView {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  note: string | null;
  /** Đã ẩn: chỉ hiện trên việc cũ, không chọn mới được. */
  archived: boolean;
  /** Người xem sửa / ẩn được (người tạo hoặc Admin). */
  canManage: boolean;
}

/** Sửa / ẩn freelancer: người tạo hoặc Admin hệ thống. */
export function canManageFreelancer(viewer: { userId: string; isAdmin: boolean }, freelancer: { createdById: string | null }): boolean {
  return viewer.isAdmin || (!!freelancer.createdById && freelancer.createdById === viewer.userId);
}

export function toFreelancerView(
  row: { id: string; name: string; phone: string | null; email: string | null; note: string | null; archivedAt: Date | null; createdById: string | null },
  viewer: { userId: string; isAdmin: boolean },
): FreelancerView {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    note: row.note,
    archived: row.archivedAt !== null,
    canManage: canManageFreelancer(viewer, row),
  };
}

/** Bỏ trùng, giữ thứ tự. */
export function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

/**
 * Freelancer KHÔNG được chọn khi lưu việc: id mới (chưa có trên việc) mà không thuộc danh bạ đang dùng (`activeIds`). Id đã có trên việc
 * (kể cả freelancer đã ẩn) thì giữ được — ẩn không làm mất tên trên việc cũ.
 */
export function rejectedFreelancerIds(next: readonly string[], current: readonly string[], activeIds: ReadonlySet<string>): string[] {
  const kept = new Set(current);
  return uniqueIds(next).filter((id) => !kept.has(id) && !activeIds.has(id));
}

/** Lựa chọn của ô chọn: freelancer đang dùng + freelancer đã ẩn nhưng đang gắn trên việc (để còn hiện / gỡ được). Xếp theo tên. */
export function freelancerChoices<T extends { id: string; name: string; archived: boolean }>(directory: readonly T[], selected: readonly string[]): T[] {
  const chosen = new Set(selected);
  return directory
    .filter((f) => !f.archived || chosen.has(f.id))
    .sort((a, b) => a.name.localeCompare(b.name, "vi"));
}

/** Dòng phụ khi rê chuột: SĐT · Email (có gì hiện nấy). */
export function freelancerContactLine(f: { phone: string | null; email: string | null }): string {
  return [f.phone, f.email].filter(Boolean).join(" · ");
}

/** Danh bạ sau khi thêm / sửa 1 freelancer (thay đúng dòng cùng id, chưa có thì thêm). */
export function upsertFreelancer<T extends { id: string }>(directory: readonly T[], next: T): T[] {
  return directory.some((f) => f.id === next.id) ? directory.map((f) => (f.id === next.id ? next : f)) : [...directory, next];
}
