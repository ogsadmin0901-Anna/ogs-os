// OAuth 2.1 cho connector MCP (Claude Team → OS, docs/MCP.md). THUẦN — có test (oauth-model.test.ts). DB: oauth.ts.
//
// Luồng: Claude đăng ký ứng dụng (POST /api/oauth/register, RFC 7591) → mở /oauth/authorize (người đăng nhập OS + bấm "Cho phép",
// PKCE S256) → đổi mã lấy token (POST /api/oauth/token) → gọi /api/mcp với `Authorization: Bearer qmso_…`. Token gia hạn dùng 1 lần.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const ACCESS_TOKEN_TTL_MS = 60 * 60_000;
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60_000;
export const AUTH_CODE_TTL_MS = 5 * 60_000;

export const ACCESS_PREFIX = "qmso_";
export const REFRESH_PREFIX = "qmsr_";
const CODE_PREFIX = "qmsc_";
const CLIENT_PREFIX = "mcpc_";

/** Phạm vi duy nhất — quyền thật là quyền của người dùng trong OS. */
export const MCP_SCOPE = "os";

const CLIENT_NAME_MAX = 200;
const REDIRECT_URI_MAX = 500;
const REDIRECT_URIS_MAX = 5;
const STATE_MAX = 500;

export const randomToken = (prefix: string): string => `${prefix}${randomBytes(32).toString("base64url")}`;
export const newAccessToken = () => randomToken(ACCESS_PREFIX);
export const newRefreshToken = () => randomToken(REFRESH_PREFIX);
export const newAuthCode = () => randomToken(CODE_PREFIX);
export const newClientId = () => `${CLIENT_PREFIX}${randomBytes(16).toString("base64url")}`;

export const hashSecret = (secret: string): string => createHash("sha256").update(secret).digest("hex");

/** PKCE S256: base64url(sha256(verifier)) === challenge. Verifier 43..128 ký tự [A-Za-z0-9-._~] (RFC 7636). */
export function verifyPkce(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  const expected = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const got = Buffer.from(challenge);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

/** Địa chỉ quay về chính thức của Claude (support.claude.com — "Building custom connectors via remote MCP servers"). */
export const DEFAULT_REDIRECT_URIS: readonly string[] = ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"];

function parseRedirect(uri: string): URL | null {
  if (uri.length > REDIRECT_URI_MAX) return null;
  try {
    const url = new URL(uri);
    return url.username || url.password || url.hash ? null : url;
  } catch {
    return null;
  }
}

const isLocalhost = (url: URL): boolean => (url.protocol === "http:" || url.protocol === "https:") && (url.hostname === "localhost" || url.hostname === "127.0.0.1");

/**
 * Chỉ nhận ĐÚNG các địa chỉ quay về trong `allowed` (so nguyên chuỗi — mặc định 2 địa chỉ của Claude, env MCP_REDIRECT_URIS): ứng dụng lạ,
 * hay trang khác trên cùng host, không nhận được mã dù người dùng lỡ bấm "Cho phép". `allowLocalhost` (chỉ khi thử trên máy dev) cho
 * thêm http(s)://localhost / 127.0.0.1.
 */
export function isAllowedRedirectUri(uri: string, allowed: readonly string[], allowLocalhost: boolean): boolean {
  const url = parseRedirect(uri);
  if (!url) return false;
  if (allowLocalhost && isLocalhost(url)) return true;
  return url.protocol === "https:" && allowed.includes(uri);
}

/** MCP_REDIRECT_URIS (phân tách dấu phẩy, chỉ nhận https hợp lệ); trống / sai hết → 2 địa chỉ của Claude. */
export function redirectUrisFromEnv(raw: string | undefined): string[] {
  const list = (raw ?? "")
    .split(",")
    .map((u) => u.trim())
    .filter((u) => parseRedirect(u)?.protocol === "https:");
  return list.length > 0 ? list : [...DEFAULT_REDIRECT_URIS];
}

/** Origin (https://host) của các địa chỉ quay về — origin trình duyệt được gọi /api/mcp. */
export function originsOf(uris: readonly string[]): string[] {
  return [...new Set(uris.map((u) => parseRedirect(u)?.origin).filter((o): o is string => !!o))];
}

/** Tên ứng dụng do bên đăng ký tự khai → bỏ ký tự điều khiển / đảo chiều chữ, cắt theo ký tự (không cắt đôi emoji). */
export function cleanClientName(raw: string): string {
  const cleaned = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").replace(/\s+/g, " ").trim();
  return [...cleaned].slice(0, CLIENT_NAME_MAX).join("");
}

/**
 * Tên hiện trên trang Cho phép. Tên tự khai KHÔNG đáng tin (ai cũng đăng ký được) → địa chỉ quay về của Claude thì hiện "Claude"; còn
 * lại (chỉ có khi thử trên máy dev) ghi rõ là ứng dụng tự đăng ký.
 */
export function clientLabel(redirectUri: string, name: string): { label: string; host: string; selfDeclared: boolean } {
  const host = parseRedirect(redirectUri)?.hostname ?? "";
  if (DEFAULT_REDIRECT_URIS.includes(redirectUri)) return { label: "Claude", host, selfDeclared: false };
  return { label: `Ứng dụng tự đăng ký “${cleanClientName(name) || "không tên"}”`, host, selfDeclared: true };
}

// ---------- POST /api/oauth/register ----------

export interface RegisterInput {
  name: string;
  redirectUris: string[];
}

export type OAuthErrorCode =
  | "invalid_request"
  | "invalid_client"
  | "invalid_grant"
  | "unsupported_grant_type"
  | "invalid_redirect_uri"
  | "invalid_client_metadata"
  | "temporarily_unavailable";
export type Parsed<T> = { ok: true; value: T } | { ok: false; error: OAuthErrorCode; description: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseRegisterBody(body: unknown, allowed: readonly string[], allowLocalhost: boolean): Parsed<RegisterInput> {
  if (!isRecord(body)) return { ok: false, error: "invalid_client_metadata", description: "Body phải là JSON object" };
  const uris = body.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > REDIRECT_URIS_MAX || uris.some((u) => typeof u !== "string")) {
    return { ok: false, error: "invalid_redirect_uri", description: `redirect_uris phải là 1..${REDIRECT_URIS_MAX} địa chỉ` };
  }
  const bad = (uris as string[]).find((u) => !isAllowedRedirectUri(u, allowed, allowLocalhost));
  if (bad !== undefined) return { ok: false, error: "invalid_redirect_uri", description: `redirect_uri không được phép: ${bad.slice(0, 100)}` };
  const method = body.token_endpoint_auth_method;
  if (method !== undefined && method !== "none") {
    return { ok: false, error: "invalid_client_metadata", description: 'Chỉ hỗ trợ token_endpoint_auth_method "none" (PKCE)' };
  }
  const name = (typeof body.client_name === "string" ? cleanClientName(body.client_name) : "") || "Ứng dụng không tên";
  return { ok: true, value: { name, redirectUris: [...new Set(uris as string[])] } };
}

// ---------- /oauth/authorize ----------

export interface AuthorizeRequest {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
}

/**
 * Kiểm tham số trang Cho phép. `fatal` = client_id / redirect_uri sai → hiện lỗi, KHÔNG chuyển hướng (chống chuyển về địa chỉ lạ);
 * lỗi khác → chuyển về redirect_uri kèm ?error=.
 */
export type AuthorizeCheck =
  | { ok: true; value: AuthorizeRequest }
  | { ok: false; fatal: true; message: string }
  | { ok: false; fatal: false; redirectUri: string; state: string | null; error: string; description: string };

export function checkAuthorizeParams(
  get: (name: string) => string | null | undefined,
  client: { id: string; redirectUris: readonly string[] } | null,
  /** Kiểm lại theo cấu hình HIỆN TẠI (isAllowedRedirectUri): ứng dụng đăng ký lúc cấu hình còn rộng không dùng được địa chỉ cũ. */
  isAllowed: (redirectUri: string) => boolean,
): AuthorizeCheck {
  const clientId = get("client_id") ?? "";
  const redirectUri = get("redirect_uri") ?? "";
  if (!client || client.id !== clientId) return { ok: false, fatal: true, message: "Ứng dụng chưa đăng ký hoặc mã ứng dụng sai." };
  if (!client.redirectUris.includes(redirectUri)) return { ok: false, fatal: true, message: "Địa chỉ quay về không khớp ứng dụng đã đăng ký." };
  if (!isAllowed(redirectUri)) return { ok: false, fatal: true, message: "Địa chỉ quay về của ứng dụng không còn được phép." };
  const rawState = get("state");
  const state = rawState ? rawState.slice(0, STATE_MAX) : null;
  const fail = (error: string, description: string) => ({ ok: false as const, fatal: false as const, redirectUri, state, error, description });
  if (get("response_type") !== "code") return fail("unsupported_response_type", "Chỉ hỗ trợ response_type=code");
  const challenge = get("code_challenge") ?? "";
  if (get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9\-_]{43,128}$/.test(challenge)) {
    return fail("invalid_request", "Cần PKCE code_challenge (S256)");
  }
  return { ok: true, value: { clientId, redirectUri, codeChallenge: challenge, state } };
}

/** redirect_uri?code=…&state=… (hoặc ?error=…). Giữ query sẵn có của redirect_uri. */
export function redirectWith(redirectUri: string, params: Record<string, string | null>): string {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== null) url.searchParams.set(k, v);
  return url.toString();
}

// ---------- POST /api/oauth/token ----------

export type TokenRequest =
  | { grant: "authorization_code"; code: string; codeVerifier: string; redirectUri: string; clientId: string }
  | { grant: "refresh_token"; refreshToken: string; clientId: string };

export function parseTokenBody(get: (name: string) => string | null): Parsed<TokenRequest> {
  const clientId = get("client_id") ?? "";
  if (!clientId) return { ok: false, error: "invalid_client", description: "Thiếu client_id" };
  const grant = get("grant_type");
  if (grant === "authorization_code") {
    const code = get("code") ?? "";
    const codeVerifier = get("code_verifier") ?? "";
    const redirectUri = get("redirect_uri") ?? "";
    if (!code || !codeVerifier || !redirectUri) return { ok: false, error: "invalid_request", description: "Thiếu code / code_verifier / redirect_uri" };
    return { ok: true, value: { grant, code, codeVerifier, redirectUri, clientId } };
  }
  if (grant === "refresh_token") {
    const refreshToken = get("refresh_token") ?? "";
    if (!refreshToken) return { ok: false, error: "invalid_request", description: "Thiếu refresh_token" };
    return { ok: true, value: { grant, refreshToken, clientId } };
  }
  return { ok: false, error: "unsupported_grant_type", description: "Chỉ hỗ trợ authorization_code / refresh_token" };
}

// ---------- Metadata (.well-known) ----------

export const MCP_PATH = "/api/mcp";

export function authServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [MCP_SCOPE],
  };
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: `${origin}${MCP_PATH}`,
    authorization_servers: [origin],
    scopes_supported: [MCP_SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "Ogs OS",
  };
}

/** Header 401 của /api/mcp — Claude đọc resource_metadata để tìm máy chủ đăng nhập (RFC 9728). */
export const wwwAuthenticate = (origin: string, error?: "invalid_token") =>
  `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource${MCP_PATH}"${error ? `, error="${error}"` : ""}`;
