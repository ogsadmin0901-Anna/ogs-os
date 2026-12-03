import { oauthJson, oauthOptions } from "@/lib/mcp/oauth-http";
import { publicOrigin } from "@/lib/mcp/oauth";
import { authServerMetadata } from "@/lib/mcp/oauth-model";

// Một số client tìm metadata ở đây trước — trả cùng nội dung với /.well-known/oauth-authorization-server. docs/MCP.md.
export const dynamic = "force-dynamic";

export const GET = (): Response => oauthJson(authServerMetadata(publicOrigin()));
export const OPTIONS = oauthOptions;
