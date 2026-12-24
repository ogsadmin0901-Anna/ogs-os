// Đặt lại mật khẩu (Admin / CEO) + buộc đổi mật khẩu + Quên mật khẩu (OGS-236) — THUẦN, test ở password-reset-model.test.ts.
// Đọc / ghi DB: src/actions/users.ts (resetUserPassword), src/actions/profile.ts (changePassword tắt cờ),
// src/actions/password-reset.ts (requestPasswordReset), src/lib/require-auth.ts (cắt phiên cũ, chặn trang khi phải đổi).
//
//   mustChangePassword: tắt ──Admin / CEO đặt lại──▶ bật ──chính người dùng đổi mật khẩu thành công──▶ tắt
//
// Không bao giờ ghi / trả mật khẩu ra log, thông báo, phản hồi — chỉ lưu mã băm.

/** Độ dài mật khẩu — cùng luật với đổi mật khẩu ở /profile (changePasswordSchema) và ô mật khẩu ở /users. */
export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 200;

/** Màn buộc đổi mật khẩu (web). */
export const CHANGE_PASSWORD_PATH = "/change-password";
/** Trang gửi yêu cầu Quên mật khẩu (chưa đăng nhập). */
export const FORGOT_PASSWORD_PATH = "/forgot-password";

/** Giới hạn gửi Quên mật khẩu: tối đa 3 lần / 15 phút cho mỗi tài khoản và cho mỗi IP (PO chọn để chống spam thông báo). */
export const FORGOT_LIMIT = { count: 3, windowSeconds: 15 * 60 } as const;
/** Ô "Tên đăng nhập hoặc email công việc" — dài nhất = cột Employee.workEmail. */
export const FORGOT_IDENTIFIER_MAX = 255;

/** Loại thông báo gửi Admin / CEO khi có yêu cầu Quên mật khẩu (nhóm "system" — luôn bật). */
export const PASSWORD_RESET_NOTIFICATION_TYPE = "password_reset_request";
/** Bấm thông báo → trang Người dùng để đặt mật khẩu tạm. */
export const PASSWORD_RESET_NOTIFICATION_LINK = "/users";

// Câu lỗi (tiếng Việt) — có bản dịch ở src/i18n/server-error-sources.ts + messages serverErrors.
export const PASSWORD_MSG = {
  tooShort: "Mật khẩu tạm tối thiểu 6 ký tự",
  tooLong: "Mật khẩu tạm tối đa 200 ký tự",
  sameAsTemp: "Mật khẩu mới phải khác mật khẩu tạm",
  systemAccount: "Tài khoản hệ thống (bot) không đặt lại mật khẩu",
} as const;

/**
 * Phiên đăng nhập lúc `loginAtMs` đã bị cắt vì Admin / CEO đặt lại mật khẩu SAU đó. Phiên cũ (trước bản này) không có mốc đăng nhập
 * → truyền 0 → bị cắt nếu tài khoản đã từng được đặt lại. Chưa đặt lại lần nào → không cắt.
 */
export function isSessionRevoked(loginAtMs: number | null | undefined, passwordResetAt: Date | null | undefined): boolean {
  if (!passwordResetAt) return false;
  const loginAt = typeof loginAtMs === "number" && Number.isFinite(loginAtMs) ? loginAtMs : 0;
  return loginAt < passwordResetAt.getTime();
}

/**
 * Mốc đăng nhập (ms) của token app — token chỉ ghi lúc cấp theo GIÂY. Lấy cuối giây đó để người vừa đăng nhập ngay sau khi Admin đặt
 * lại (cùng 1 giây) không bị cắt nhầm; token cấp trước đó ≥ 1 giây vẫn bị cắt.
 */
export function mobileLoginAtMs(issuedAtSeconds: number): number {
  return issuedAtSeconds * 1000 + 999;
}

/** Mật khẩu tạm Admin gõ: lỗi (câu gốc PASSWORD_MSG) hoặc null = hợp lệ. Không cắt khoảng trắng (như đổi mật khẩu ở /profile). */
export function tempPasswordError(password: unknown): string | null {
  if (typeof password !== "string" || password.length < PASSWORD_MIN) return PASSWORD_MSG.tooShort;
  if (password.length > PASSWORD_MAX) return PASSWORD_MSG.tooLong;
  return null;
}

/**
 * Ô Quên mật khẩu → điều kiện tìm tài khoản: tên đăng nhập (đúng như gõ, đã cắt khoảng trắng) hoặc email công việc (chữ thường — cột
 * Employee.workEmail lưu chữ thường). Rỗng / quá dài / không phải chuỗi → null (không tìm, vẫn hiện cùng câu báo).
 */
export function forgotLookupOf(raw: unknown): { username: string; workEmail: string | null } | null {
  if (typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value || value.length > FORGOT_IDENTIFIER_MAX) return null;
  return { username: value, workEmail: value.includes("@") ? value.toLowerCase() : null };
}

/** Khoá đếm lượt gửi Quên mật khẩu (Redis). */
export const forgotRateKey = {
  ip: (ip: string) => `ratelimit:pwreset:ip:${ip}`,
  account: (userId: string) => `ratelimit:pwreset:user:${userId}`,
};

/**
 * IP người gửi — cùng luật với clientIp ở src/lib/mcp/oauth-http.ts: X-Real-IP (nginx đặt = địa chỉ kết nối thật), không có thì mục
 * CUỐI của X-Forwarded-For (mục do proxy của mình thêm). Mục đầu do người gửi tự đặt → không dùng (né giới hạn / làm đầy lượt của
 * người khác). Không đọc được → "unknown" (vẫn bị đếm chung). Cắt còn 64 ký tự để khoá Redis không phình.
 */
export function clientIpOf(forwardedFor: string | null | undefined, realIp: string | null | undefined): string {
  const ip = realIp?.trim() || forwardedFor?.split(",").at(-1)?.trim() || "unknown";
  return ip.slice(0, 64);
}

/** Câu thông báo cho Admin / CEO — KHÔNG có mật khẩu. */
export function resetRequestMessage(fullName: string, username: string): string {
  return `${fullName.trim() || username} (${username}) yêu cầu đặt lại mật khẩu`;
}

/** Tiêu đề thông báo cho Admin / CEO. */
export const RESET_REQUEST_TITLE = "Yêu cầu đặt lại mật khẩu";
