import { LOGIN_ERROR_CODE } from "@/lib/auth.config";

/** Auth.js đặt ?error=CredentialsSignin cho mọi lỗi authorize() (sai thông tin / bị khoá / quá số lần thử). */
const CREDENTIALS_SIGNIN_ERROR = "CredentialsSignin";

/** Lỗi không phải do thông tin đăng nhập: server lỗi (Configuration), CSRF hết hạn, mất mạng… */
export const LOGIN_UNAVAILABLE_MESSAGE = "Không thể đăng nhập lúc này. Vui lòng thử lại sau.";

/**
 * Thông báo cho kết quả signIn("credentials", { redirect: false }). Sai mật khẩu và username không tồn tại CỐ Ý dùng
 * chung một câu (server cũng trả chung mã "credentials") → không lộ username nào tồn tại.
 */
export function loginErrorMessage(error: string | undefined, code: string | undefined): string {
  if (error !== CREDENTIALS_SIGNIN_ERROR) return LOGIN_UNAVAILABLE_MESSAGE;
  switch (code) {
    case LOGIN_ERROR_CODE.ACCOUNT_LOCKED:
      return "Tài khoản đã bị khoá. Vui lòng liên hệ quản trị viên.";
    case LOGIN_ERROR_CODE.TOO_MANY_ATTEMPTS:
      // Cửa sổ rate-limit cố định 60 giây (rateLimitLogin — src/lib/rate-limit.ts).
      return "Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau 1 phút.";
    default:
      return "Tên đăng nhập hoặc mật khẩu không đúng.";
  }
}
