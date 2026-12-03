import "server-only";
import { GOOGLE_SCOPES, type GoogleConfig } from "./config";

// Gọi Google OAuth 2.0 (web server flow) bằng fetch — không cần thư viện googleapis.
// https://developers.google.com/identity/protocols/oauth2/web-server

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const TIMEOUT_MS = 10_000;

/** Refresh token bị thu hồi / hết hạn (người dùng gỡ quyền ở Google, đổi mật khẩu…) → phải kết nối lại. */
export class GoogleGrantError extends Error {}

export interface TokenSet {
  accessToken: string;
  expiresAt: Date;
  refreshToken: string | null;
  scope: string;
  idToken: string | null;
}

export function googleAuthUrl(config: GoogleConfig, state: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    // offline + consent → luôn nhận refresh token (kể cả lần kết nối lại).
    access_type: "offline",
    prompt: "consent select_account",
    include_granted_scopes: "true",
    state,
  });
  return `${AUTH_URL}?${params}`;
}

async function postToken(body: Record<string, string>): Promise<TokenSet> {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (json.error === "invalid_grant") throw new GoogleGrantError("Google đã thu hồi quyền");
    throw new Error(`Google token ${res.status}: ${String(json.error ?? "")} ${String(json.error_description ?? "")}`.trim());
  }
  if (typeof json.access_token !== "string") throw new Error("Google không trả access token");
  const expiresIn = typeof json.expires_in === "number" ? json.expires_in : 3600;
  return {
    accessToken: json.access_token,
    expiresAt: new Date(Date.now() + expiresIn * 1000),
    refreshToken: typeof json.refresh_token === "string" ? json.refresh_token : null,
    scope: typeof json.scope === "string" ? json.scope : "",
    idToken: typeof json.id_token === "string" ? json.id_token : null,
  };
}

export function exchangeCode(config: GoogleConfig, code: string): Promise<TokenSet> {
  return postToken({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
    grant_type: "authorization_code",
  });
}

export function refreshAccessToken(config: GoogleConfig, refreshToken: string): Promise<TokenSet> {
  return postToken({
    refresh_token: refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    grant_type: "refresh_token",
  });
}

/** Gỡ quyền phía Google (ngắt kết nối). Lỗi mạng → bỏ qua: token ở QMS đã xoá, người dùng gỡ thêm ở myaccount.google.com. */
export async function revokeToken(token: string): Promise<void> {
  try {
    await fetch(REVOKE_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    console.error("[google] thu hồi token thất bại", err);
  }
}
