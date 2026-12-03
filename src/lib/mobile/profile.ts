import "server-only";
import { changePassword, getProfile, removeAvatar, updateProfile } from "@/actions/profile";
import { MobileApiError } from "@/lib/mobile/api";
import { rateLimit } from "@/lib/rate-limit";
import { requireAuth } from "@/lib/require-auth";
import { profileFieldErrorBody } from "@/lib/mobile/profile-model";
import { profileUpdateSchema, type ProfileUpdateInput } from "@/lib/user-profile";

// Hồ sơ của chính người giữ token — gọi lại server action của trang /profile (Web) để cùng luật kiểm tra. EXC-1436.

export type MobileProfile = NonNullable<Awaited<ReturnType<typeof getProfile>>>;

/** Chống dò mật khẩu hiện tại: 5 lần / 15 phút / người dùng. */
const PASSWORD_ATTEMPTS = 5;
const PASSWORD_WINDOW_SECONDS = 900;

const EDITABLE_FIELDS = ["name", "jobTitle", "phone", "contactEmail"] as const;

export async function getMobileProfile(): Promise<MobileProfile> {
  const profile = await getProfile();
  if (!profile) throw new MobileApiError(404, "Tài khoản không tồn tại");
  return profile;
}

/** PATCH: trường không gửi giữ nguyên giá trị hiện tại; trường lạ (role, username…) bị schema strict từ chối. */
export async function patchMobileProfile(body: Record<string, unknown>): Promise<MobileProfile> {
  const current = await getMobileProfile();
  const merged: Record<string, unknown> = {
    name: current.name,
    jobTitle: current.jobTitle ?? "",
    phone: current.phone ?? "",
    contactEmail: current.contactEmail ?? "",
  };
  for (const field of EDITABLE_FIELDS) {
    if (field in body) merged[field] = body[field] ?? "";
  }
  const parsed = profileUpdateSchema.safeParse({ ...body, ...merged });
  if (!parsed.success) {
    const { error, fields } = profileFieldErrorBody(parsed.error);
    throw new MobileApiError(400, error, "invalid", fields);
  }
  return updateProfile(merged as ProfileUpdateInput);
}

export async function removeMobileAvatar(): Promise<MobileProfile> {
  await removeAvatar();
  return getMobileProfile();
}

export async function changeMobilePassword(body: Record<string, unknown>): Promise<{ ok: true }> {
  const { currentPassword, newPassword } = body;
  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    throw new MobileApiError(400, "Dữ liệu gửi lên không hợp lệ");
  }
  const session = await requireAuth();
  const { success } = await rateLimit(`ratelimit:mobile:password:${session.user.id}`, PASSWORD_ATTEMPTS, PASSWORD_WINDOW_SECONDS);
  if (!success) throw new MobileApiError(429, "Thử đổi mật khẩu quá nhiều lần — thử lại sau 15 phút");
  await changePassword({ currentPassword, newPassword });
  return { ok: true };
}
