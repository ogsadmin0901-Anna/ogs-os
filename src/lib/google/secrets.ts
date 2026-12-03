import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";

// Bí mật của luồng Google (THUẦN, chỉ chạy trên server — test: secrets.test.ts):
//  - Token Google (refresh / access) lưu DB dạng mã hoá AES-256-GCM "v1.<iv>.<tag>.<data>" (base64url).
//  - `state` OAuth ký HMAC-SHA256 (chống giả callback / CSRF), kèm hạn dùng.
// Khoá suy từ AUTH_SECRET bằng HKDF, mỗi mục đích 1 khoá. Đổi AUTH_SECRET → token cũ không giải được → người dùng kết nối lại.

const VERSION = "v1";

function deriveKey(secret: string, purpose: string): Buffer {
  if (!secret) throw new Error("Thiếu AUTH_SECRET");
  return Buffer.from(hkdfSync("sha256", secret, "arena-qms", `google-${purpose}`, 32));
}

function authSecret(): string {
  return process.env.AUTH_SECRET ?? "";
}

export function encryptToken(plain: string, secret = authSecret()): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret, "token"), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), data].map((part) => (typeof part === "string" ? part : part.toString("base64url"))).join(".");
}

/** null = sai định dạng / sai khoá / bị sửa (GCM tag không khớp). */
export function decryptToken(sealed: string, secret = authSecret()): string | null {
  const [version, iv, tag, data] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || data === undefined) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", deriveKey(secret, "token"), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Nội dung `state`: ai bắt đầu kết nối, quay về đâu (khi không mở dạng popup), nonce (khớp cookie), hết hạn (ms). */
export interface OAuthState {
  userId: string;
  returnTo: string;
  nonce: string;
  expiresAt: number;
}

function hmac(payload: string, secret: string): string {
  return createHmac("sha256", deriveKey(secret, "state")).update(payload).digest("base64url");
}

export function signState(state: OAuthState, secret = authSecret()): string {
  const payload = Buffer.from(JSON.stringify(state)).toString("base64url");
  return `${payload}.${hmac(payload, secret)}`;
}

/** null = chữ ký sai / hết hạn / sai cấu trúc. */
export function verifyState(raw: string, now = Date.now(), secret = authSecret()): OAuthState | null {
  const [payload, signature, extra] = raw.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(hmac(payload, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const state = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<OAuthState>;
    if (
      typeof state.userId !== "string" ||
      typeof state.returnTo !== "string" ||
      typeof state.nonce !== "string" ||
      typeof state.expiresAt !== "number" ||
      state.expiresAt < now
    ) {
      return null;
    }
    return state as OAuthState;
  } catch {
    return null;
  }
}

export function randomNonce(): string {
  return randomBytes(16).toString("base64url");
}

const RETURN_BASE = "http://qms.local";

/**
 * Chỉ cho quay về đường dẫn NỘI BỘ ("/calendar?…") — chặn open redirect ("//evil.com", "https://…", "/\\evil", và
 * "/\t/evil.com": trình duyệt bỏ tab / xuống dòng trong URL → thành "//evil.com"). Trả lại pathname + search đã chuẩn hoá.
 */
export function safeReturnTo(raw: string | null | undefined, fallback = "/calendar"): string {
  if (!raw || raw.length > 500 || !raw.startsWith("/") || raw.startsWith("//") || /[\u0000-\u0020\\]/.test(raw)) return fallback;
  try {
    const url = new URL(raw, RETURN_BASE);
    return url.origin === RETURN_BASE ? `${url.pathname}${url.search}` : fallback;
  } catch {
    return fallback;
  }
}
