import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

// Token đăng nhập của Ogs OS App (EXC-1436). THUẦN (node:crypto) — test: token-format.test.ts.
// Dạng `qmsm_<payload>.<chữ ký>`: payload = base64url(JSON { u: userId, i: lúc cấp (giây), e: hết hạn (giây) }), ký HMAC-SHA256 bằng
// khoá suy từ AUTH_SECRET (HKDF, mục đích riêng — không dùng lại khoá của Google / NextAuth). Không lưu DB: hạn 30 ngày như phiên Web;
// mỗi lần gọi API vẫn đọc lại user từ DB (src/lib/require-auth.ts) → tài khoản bị khoá / xoá bị từ chối ngay.
// Đổi AUTH_SECRET → mọi token app cũ hết hiệu lực (người dùng đăng nhập lại).

export const MOBILE_TOKEN_PREFIX = "qmsm_";
/** 30 ngày — bằng phiên Web (auth.config.ts session.maxAge). */
export const MOBILE_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
const TOKEN_MAX_LENGTH = 400;

export interface MobileTokenPayload {
  userId: string;
  issuedAt: number;
  /** Giây (Unix). */
  expiresAt: number;
}

function deriveKey(secret: string): Buffer {
  if (!secret) throw new Error("Thiếu AUTH_SECRET");
  return Buffer.from(hkdfSync("sha256", secret, "arena-qms", "mobile-token", 32));
}

function authSecret(): string {
  return process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET ?? "";
}

function sign(payload: string, secret: string): string {
  return createHmac("sha256", deriveKey(secret)).update(payload).digest("base64url");
}

/** Cấp token mới cho `userId`. `now` = ms. */
export function signMobileToken(
  userId: string,
  now = Date.now(),
  secret = authSecret(),
): { token: string; expiresAt: Date } {
  const issuedAt = Math.floor(now / 1000);
  const expiresAt = issuedAt + MOBILE_TOKEN_TTL_SECONDS;
  const payload = Buffer.from(JSON.stringify({ u: userId, i: issuedAt, e: expiresAt })).toString("base64url");
  return { token: `${MOBILE_TOKEN_PREFIX}${payload}.${sign(payload, secret)}`, expiresAt: new Date(expiresAt * 1000) };
}

/** Token hợp lệ (đúng chữ ký, chưa hết hạn) → nội dung; ngược lại null (không nói sai ở đâu). */
export function verifyMobileToken(token: string, now = Date.now(), secret = authSecret()): MobileTokenPayload | null {
  if (!token.startsWith(MOBILE_TOKEN_PREFIX) || token.length > TOKEN_MAX_LENGTH) return null;
  const [payload, signature, extra] = token.slice(MOBILE_TOKEN_PREFIX.length).split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(sign(payload, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const raw = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { u?: unknown; i?: unknown; e?: unknown };
    if (typeof raw.u !== "string" || !raw.u || typeof raw.i !== "number" || typeof raw.e !== "number") return null;
    if (raw.e * 1000 <= now) return null;
    return { userId: raw.u, issuedAt: raw.i, expiresAt: raw.e };
  } catch {
    return null;
  }
}

/** Token app từ header `Authorization: Bearer qmsm_…`; không phải token app → null (để rơi về cookie / token bot). */
export function mobileBearerToken(header: string | null | undefined): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(header?.trim() ?? "");
  const token = m?.[1];
  return token && token.startsWith(MOBILE_TOKEN_PREFIX) && token.length <= TOKEN_MAX_LENGTH ? token : null;
}
