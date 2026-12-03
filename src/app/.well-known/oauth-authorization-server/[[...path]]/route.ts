import { oauthJson, oauthOptions } from "@/lib/mcp/oauth-http";
import { publicOrigin } from "@/lib/mcp/oauth";
import { authServerMetadata } from "@/lib/mcp/oauth-model";

// RFC 8414 — địa chỉ trang Cho phép / đổi token / đăng ký ứng dụng của connector MCP. docs/MCP.md.
export const dynamic = "force-dynamic";

export const GET = (): Response => oauthJson(authServerMetadata(publicOrigin()));
export const OPTIONS = oauthOptions;
