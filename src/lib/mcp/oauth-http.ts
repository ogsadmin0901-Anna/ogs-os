import "server-only";
import { rateLimit } from "@/lib/rate-limit";

// Phần chung của các điểm OAuth công khai (/.well-known/*, /api/oauth/register, /api/oauth/token): không cookie, không bí mật trong
// phản hồi ngoài token trả cho đúng người giữ mã + PKCE → CORS mở (MCP Inspector trong trình duyệt gọi được), no-store.

export const OAUTH_CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, authorization, mcp-protocol-version",
};

export function oauthJson(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", Pragma: "no-cache", ...OAUTH_CORS, ...extra },
  });
}

export const oauthError = (error: string, description: string, status = 400): Response => oauthJson({ error, error_description: description }, status);

export const oauthOptions = (): Response => new Response(null, { status: 204, headers: OAUTH_CORS });

/**
 * IP người gọi: X-Real-IP (nginx đặt = địa chỉ kết nối thật), không có thì mục CUỐI của X-Forwarded-For (mục do proxy của mình thêm).
 * Mục đầu của X-Forwarded-For do người gọi tự gửi → không dùng (né được giới hạn, hoặc làm đầy lượt của người khác).
 */
export function clientIp(request: Request): string {
  return request.headers.get("x-real-ip")?.trim() || request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
}

/** Content-Length khai lớn hơn `max` → từ chối trước khi đọc body. */
export function declaresTooLarge(request: Request, max: number): boolean {
  const declared = Number(request.headers.get("content-length") ?? "");
  return Number.isFinite(declared) && declared > max;
}

/** true = còn lượt. Giới hạn theo IP (đăng ký / đổi token không có người dùng để tính). */
export async function oauthRateLimit(request: Request, bucket: string, perMinute: number): Promise<boolean> {
  return (await rateLimit(`ratelimit:oauth:${bucket}:${clientIp(request)}`, perMinute, 60)).success;
}
