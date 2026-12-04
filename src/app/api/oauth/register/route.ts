import { declaresTooLarge, oauthError, oauthJson, oauthOptions, oauthRateLimit } from "@/lib/mcp/oauth-http";
import { OAuthError, allowLocalhostRedirect, allowedRedirectUris, registerClient } from "@/lib/mcp/oauth";
import { parseRegisterBody } from "@/lib/mcp/oauth-model";

// Đăng ký ứng dụng (OAuth Dynamic Client Registration, RFC 7591) — Claude tự gọi khi người dùng thêm connector. Công khai theo chuẩn;
// chỉ nhận ĐÚNG địa chỉ quay về của Claude (MCP_REDIRECT_URIS) nên ứng dụng lạ không lấy được mã. docs/MCP.md.
export const dynamic = "force-dynamic";

const BODY_MAX = 20_000;

export async function POST(request: Request): Promise<Response> {
  if (!(await oauthRateLimit(request, "register", 30))) return oauthError("temporarily_unavailable", "Quá nhiều lượt đăng ký — thử lại sau", 429);
  if (declaresTooLarge(request, BODY_MAX)) return oauthError("invalid_client_metadata", "Body quá lớn", 413);
  const text = await request.text();
  if (text.length > BODY_MAX) return oauthError("invalid_client_metadata", "Body quá lớn", 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return oauthError("invalid_client_metadata", "Body phải là JSON");
  }
  const parsed = parseRegisterBody(body, allowedRedirectUris(), allowLocalhostRedirect());
  if (!parsed.ok) {
    // Ghi lại lý do từ chối (địa chỉ quay về + kiểu xác thực — không có bí mật) để biết ứng dụng nào đăng ký sai cấu hình.
    const meta = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    console.warn("[oauth] từ chối đăng ký ứng dụng", JSON.stringify({
      error: parsed.error,
      redirect_uris: Array.isArray(meta.redirect_uris) ? meta.redirect_uris.slice(0, 5).map((u) => String(u).slice(0, 200)) : meta.redirect_uris,
      token_endpoint_auth_method: meta.token_endpoint_auth_method,
      grant_types: meta.grant_types,
      client_name: typeof meta.client_name === "string" ? meta.client_name.slice(0, 80) : undefined,
    }));
    return oauthError(parsed.error, parsed.description);
  }
  let client: Awaited<ReturnType<typeof registerClient>>;
  try {
    client = await registerClient(parsed.value);
  } catch (err) {
    if (err instanceof OAuthError) return oauthError(err.code, err.message, 503);
    console.error("[oauth] lỗi đăng ký ứng dụng", err);
    return oauthError("server_error", "Lỗi máy chủ, thử lại sau", 500);
  }
  return oauthJson(
    {
      client_id: client.id,
      client_name: client.name,
      redirect_uris: client.redirectUris,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
    },
    201,
  );
}

export const OPTIONS = oauthOptions;
