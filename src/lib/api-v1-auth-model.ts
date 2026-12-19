// Luật thuần của POST /api/v1/auth/login | logout (OGS-166) — test: api-v1-auth-model.test.ts.

/** Mã lỗi trả về (không kèm tên tài khoản / lý do chi tiết để không dò được tài khoản). */
export type LoginFailure = "invalid_credentials" | "account_locked" | "too_many_attempts";

/** Mã lỗi của Auth.js (CredentialsSignin.code — src/lib/auth.ts) → mã lỗi + HTTP status của API. */
export function loginFailureOf(code: string | undefined): { error: LoginFailure; status: number } {
  if (code === "too_many_attempts") return { error: "too_many_attempts", status: 429 };
  if (code === "account_locked") return { error: "account_locked", status: 403 };
  return { error: "invalid_credentials", status: 401 };
}

/** Đọc username / password từ thân JSON (sai kiểu → chuỗi rỗng → đăng nhập sai như thường, cùng thời gian). */
export function loginInputOf(body: unknown): { username: string; password: string } {
  const b = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  return {
    username: typeof b.username === "string" ? b.username.trim() : "",
    password: typeof b.password === "string" ? b.password : "",
  };
}

/**
 * Chặn gọi chéo nguồn từ trình duyệt (đăng nhập hộ / đăng xuất hộ bằng trang lạ): có header Origin mà khác host → từ chối. Không có
 * Origin (app, curl) → cho qua.
 */
export function isCrossSite(origin: string | null, host: string | null): boolean {
  if (!origin) return false;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}
