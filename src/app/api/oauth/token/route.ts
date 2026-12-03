import { declaresTooLarge, oauthError, oauthJson, oauthOptions, oauthRateLimit } from "@/lib/mcp/oauth-http";
import { OAuthError, exchangeToken } from "@/lib/mcp/oauth";
import { parseTokenBody } from "@/lib/mcp/oauth-model";

// Đổi mã đăng nhập (PKCE) / token gia hạn lấy token truy cập — OAuth 2.1, client công khai (không client_secret). docs/MCP.md.
export const dynamic = "force-dynamic";

const BODY_MAX = 20_000;

async function readParams(request: Request): Promise<((name: string) => string | null) | null> {
  const text = await request.text();
  if (text.length > BODY_MAX) return null;
  if ((request.headers.get("content-type") ?? "").includes("application/json")) {
    try {
      const body: unknown = JSON.parse(text);
      if (typeof body !== "object" || body === null) return null;
      const record = body as Record<string, unknown>;
      return (name) => (typeof record[name] === "string" ? (record[name] as string) : null);
    } catch {
      return null;
    }
  }
  const form = new URLSearchParams(text);
  return (name) => form.get(name);
}

export async function POST(request: Request): Promise<Response> {
  if (!(await oauthRateLimit(request, "token", 120))) return oauthError("temporarily_unavailable", "Quá nhiều lượt gọi — thử lại sau", 429);
  if (declaresTooLarge(request, BODY_MAX)) return oauthError("invalid_request", "Body quá lớn", 413);
  const get = await readParams(request);
  if (!get) return oauthError("invalid_request", "Body không hợp lệ");
  const parsed = parseTokenBody(get);
  if (!parsed.ok) return oauthError(parsed.error, parsed.description);
  try {
    return oauthJson(await exchangeToken(parsed.value));
  } catch (err) {
    if (err instanceof OAuthError) return oauthError(err.code, err.message);
    console.error("[oauth] lỗi đổi token", err);
    return oauthError("server_error", "Lỗi máy chủ, thử lại sau", 500);
  }
}

export const OPTIONS = oauthOptions;
