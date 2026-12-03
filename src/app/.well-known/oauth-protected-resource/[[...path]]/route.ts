import { oauthJson, oauthOptions } from "@/lib/mcp/oauth-http";
import { publicOrigin } from "@/lib/mcp/oauth";
import { protectedResourceMetadata } from "@/lib/mcp/oauth-model";

// RFC 9728 — Claude đọc để biết máy chủ đăng nhập của /api/mcp (cả /.well-known/oauth-protected-resource và …/api/mcp). docs/MCP.md.
export const dynamic = "force-dynamic";

export const GET = (): Response => oauthJson(protectedResourceMetadata(publicOrigin()));
export const OPTIONS = oauthOptions;
