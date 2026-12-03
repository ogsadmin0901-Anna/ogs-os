import { z } from "zod";

// Hồ sơ cá nhân (/profile) — dùng chung client + server: schema form, chuẩn hoá số điện thoại VN, giới hạn ảnh đại diện.

// ---------- Ảnh đại diện ----------

/** Cạnh ảnh đại diện sau khi cắt vuông (px). */
export const AVATAR_SIZE_PX = 512;
/** Chất lượng nén WebP / JPEG trên canvas. */
export const AVATAR_QUALITY = 0.85;
/** File gửi lên server (sau khi nén) tối đa 2MB — route /api/upload-avatar chặn lại (413). */
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
/** Ảnh gốc người dùng chọn tối đa 10MB (chặn trước khi giải mã trên trình duyệt). */
export const AVATAR_SOURCE_MAX_BYTES = 10 * 1024 * 1024;
/** Định dạng ảnh gốc được chọn. */
export const AVATAR_SOURCE_TYPES: readonly string[] = ["image/jpeg", "image/png", "image/webp"];
const AVATAR_SOURCE_EXTENSIONS: readonly string[] = ["jpg", "jpeg", "png", "webp"];
/** Thuộc tính `accept` của input file. */
export const AVATAR_ACCEPT = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";

export const AVATAR_TYPE_ERROR = "Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP";
export const AVATAR_SOURCE_SIZE_ERROR = "Ảnh quá lớn — tối đa 10MB";

/** Lỗi khi ảnh gốc không hợp lệ (sai định dạng / quá 10MB), null nếu dùng được. */
export function avatarSourceError(file: { name: string; type: string; size: number }): string | null {
  const ext = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase() : "";
  // file.type có thể rỗng (một số hệ điều hành) → xét thêm đuôi; có type thì type phải đúng.
  const typeOk = file.type ? AVATAR_SOURCE_TYPES.includes(file.type) : AVATAR_SOURCE_EXTENSIONS.includes(ext);
  if (!typeOk) return AVATAR_TYPE_ERROR;
  if (file.size > AVATAR_SOURCE_MAX_BYTES) return AVATAR_SOURCE_SIZE_ERROR;
  return null;
}

// ---------- Số điện thoại ----------

export const PHONE_ERROR = "Số điện thoại không hợp lệ — nhập dạng 0912 345 678 hoặc +84 912 345 678";
export const EMAIL_ERROR = "Email không hợp lệ";

/** Ký tự phân cách người dùng hay gõ: khoảng trắng, dấu chấm, gạch ngang, ngoặc. */
const PHONE_SEPARATORS = /[\s.\-()]/g;
/** Phần sau số 0 đầu: di động 9 số (đầu 3/5/7/8/9) hoặc cố định 10 số (đầu 2). */
const VN_NATIONAL_NUMBER = /^(?:[35789]\d{8}|2\d{9})$/;
const PHONE_INPUT_MAX = 30;

/**
 * Chuẩn hoá số điện thoại Việt Nam. Nhận `0xxxxxxxxx` hoặc `+84xxxxxxxxx` (cả `84…`, `0084…`, `+84 0…`), có thể có
 * khoảng trắng / dấu chấm / gạch ngang. Giữ kiểu người dùng chọn: `+84…` (quốc tế) hoặc `0…` (trong nước).
 * Không hợp lệ → null.
 */
export function normalizeVnPhone(raw: string): string | null {
  const compact = raw.trim().replace(PHONE_SEPARATORS, "");
  let national: string;
  let international = true;
  if (compact.startsWith("+84")) national = compact.slice(3);
  else if (compact.startsWith("0084")) national = compact.slice(4);
  else if (compact.startsWith("84")) national = compact.slice(2);
  else if (compact.startsWith("0")) {
    national = compact.slice(1);
    international = false;
  } else return null;
  // "+84 0912…" — thói quen gõ thừa số 0 sau mã quốc gia.
  if (international && national.startsWith("0")) national = national.slice(1);
  if (!VN_NATIONAL_NUMBER.test(national)) return null;
  return international ? `+84${national}` : `0${national}`;
}

// ---------- Form hồ sơ ----------

/** Chuỗi tuỳ chọn: cắt khoảng trắng, rỗng → null. */
const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} tối đa ${max} ký tự`)
    .transform((value) => value || null);

const phoneField = z
  .string()
  .trim()
  .max(PHONE_INPUT_MAX, PHONE_ERROR)
  .transform((value, ctx) => {
    if (!value) return null;
    const phone = normalizeVnPhone(value);
    if (!phone) {
      ctx.addIssue({ code: "custom", message: PHONE_ERROR });
      return z.NEVER;
    }
    return phone;
  });

const emailField = z
  .string()
  .trim()
  .max(255, "Email tối đa 255 ký tự")
  .transform((value, ctx) => {
    if (!value) return null;
    if (!z.email().safeParse(value).success) {
      ctx.addIssue({ code: "custom", message: EMAIL_ERROR });
      return z.NEVER;
    }
    return value.toLowerCase();
  });

/** Whitelist cập nhật hồ sơ (strict: field lạ như role / avatarUrl / username → lỗi). Ảnh đại diện đổi qua /api/upload-avatar. */
export const profileUpdateSchema = z.strictObject({
  name: z.string().trim().min(1, "Họ tên không được để trống").max(100, "Họ tên tối đa 100 ký tự"),
  jobTitle: optionalText(100, "Chức danh"),
  phone: phoneField,
  contactEmail: emailField,
});

export type ProfileUpdateInput = z.input<typeof profileUpdateSchema>;
export type ProfileUpdateValues = z.output<typeof profileUpdateSchema>;
export type ProfileField = keyof ProfileUpdateInput;

/** Lỗi đầu tiên của từng field (hiện dưới ô nhập). */
export function profileFieldErrors(error: z.ZodError): Partial<Record<ProfileField, string>> {
  const errors: Partial<Record<ProfileField, string>> = {};
  for (const issue of error.issues) {
    const field = issue.path[0] as ProfileField | undefined;
    if (field && !errors[field]) errors[field] = issue.message;
  }
  return errors;
}
