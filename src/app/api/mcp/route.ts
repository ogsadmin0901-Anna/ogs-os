import { handleMcpPost, mcpMethodNotAllowed, mcpOptions } from "@/lib/mcp/route";

// Cổng MCP cho connector Claude Team — src/lib/mcp/route.ts, docs/MCP.md.
export const dynamic = "force-dynamic";

export const POST = handleMcpPost;
export const GET = mcpMethodNotAllowed;
export const DELETE = mcpMethodNotAllowed;
export const OPTIONS = mcpOptions;
