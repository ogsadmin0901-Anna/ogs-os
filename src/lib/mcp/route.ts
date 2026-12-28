import "server-only";
import type { NextRequest } from "next/server";
import { rateLimit } from "@/lib/rate-limit";
import { requireAuth, type AuthSession } from "@/lib/require-auth";
import { runAsMcpUser } from "@/lib/mcp/context";
import { allowLocalhostRedirect, allowedBrowserOrigins, publicOrigin, verifyAccessToken } from "@/lib/mcp/oauth";
import { declaresTooLarge, oauthRateLimit } from "@/lib/mcp/oauth-http";
import { wwwAuthenticate } from "@/lib/mcp/oauth-model";
import { RPC, initializeResult, isAllowedOrigin, parseMessage, rpcError, rpcResult, toolResult, type RpcResponse } from "@/lib/mcp/rpc-model";
import { TOOL_DEFS } from "@/lib/mcp/tool-defs";
import { callTool, hasTool } from "@/lib/mcp/tools";

// Cổng MCP cho connector Claude (docs/MCP.md): POST /api/mcp, JSON-RPC, không phiên, trả JSON (không SSE). Middleware mở đường (không
// cookie); route tự xác thực token OAuth (`Authorization: Bearer qmso_…`), giới hạn tần suất, rồi bọc trong runAsMcpUser để các công cụ
// gọi lại server action có sẵn với ĐÚNG kiểm quyền như Web. Chưa có / sai token → 401 kèm WWW-Authenticate (Claude tự mở đăng nhập).

/** Lượt gọi / phút / người dùng. */
const REQUESTS_PER_MINUTE = 120;
const BODY_MAX_BYTES = 200_000;
/** Gộp nhiều lệnh trong 1 request (bản giao thức cũ) — nhỏ để giới hạn lượt / phút còn ý nghĩa. */
const BATCH_MAX = 5;
/** Token sai / hết hạn từ cùng 1 IP trong 1 phút — quá thì 429 (chặn dò token, đỡ tra DB vô ích). */
const BAD_TOKENS_PER_MINUTE = 300;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function originAllowed(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  if (allowLocalhostRedirect() && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  return isAllowedOrigin(origin, publicOrigin(), allowedBrowserOrigins());
}

/** CORS cho client chạy trong trình duyệt (MCP Inspector khi thử) — chỉ origin được phép; Claude gọi từ máy chủ nên không cần. */
export function mcpCorsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin");
  if (!origin || !originAllowed(request)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    Vary: "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version, mcp-session-id",
    "Access-Control-Expose-Headers": "WWW-Authenticate",
  };
}

function json(request: Request, body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...mcpCorsHeaders(request), ...extra },
  });
}

function unauthorized(request: Request, invalid: boolean): Response {
  return json(request, { error: invalid ? "invalid_token" : "unauthorized" }, 401, {
    "WWW-Authenticate": wwwAuthenticate(publicOrigin(), invalid ? "invalid_token" : undefined),
  });
}

async function handleMessage(session: AuthSession, raw: unknown): Promise<RpcResponse | null> {
  const parsed = parseMessage(raw);
  if (!parsed.ok) return parsed.response;
  const { id, method, params } = parsed.value;
  // Thông báo (không id): notifications/initialized… — không trả lời.
  if (id === undefined) return null;
  switch (method) {
    case "initialize":
      return rpcResult(id, initializeResult(params));
    case "ping":
      return rpcResult(id, {});
    case "tools/list":
      return rpcResult(id, { tools: TOOL_DEFS });
    case "tools/call": {
      const name = typeof params?.name === "string" ? params.name : "";
      if (!hasTool(name)) return rpcError(id, RPC.INVALID_PARAMS, `Unknown tool: ${name.slice(0, 60)}`);
      const rawArgs = params?.arguments;
      if (rawArgs !== undefined && rawArgs !== null && !isRecord(rawArgs)) return rpcError(id, RPC.INVALID_PARAMS, "arguments phải là object");
      const outcome = await callTool(session, name, isRecord(rawArgs) ? rawArgs : {});
      return rpcResult(id, outcome.ok ? toolResult(outcome.data) : toolResult(outcome.message, true));
    }
    default:
      return rpcError(id, RPC.METHOD_NOT_FOUND, `Method not found: ${method.slice(0, 60)}`);
  }
}

export async function handleMcpPost(request: NextRequest): Promise<Response> {
  if (!originAllowed(request)) return new Response("Forbidden", { status: 403 });
  const bearer = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!bearer) return unauthorized(request, false);
  const verified = await verifyAccessToken(bearer);
  if (!verified) {
    if (!(await oauthRateLimit(request, "mcp-bad-token", BAD_TOKENS_PER_MINUTE))) return json(request, { error: "Quá nhiều lượt gọi" }, 429, { "Retry-After": "60" });
    return unauthorized(request, true);
  }

  const limit = await rateLimit(`ratelimit:mcp:${verified.userId}`, REQUESTS_PER_MINUTE, 60);
  if (!limit.success) return json(request, { error: "Quá nhiều lượt gọi — thử lại sau 1 phút" }, 429, { "Retry-After": "60" });

  if (declaresTooLarge(request, BODY_MAX_BYTES)) return json(request, rpcError(null, RPC.INVALID_REQUEST, "Body quá lớn"), 413);
  const text = await request.text();
  if (text.length > BODY_MAX_BYTES) return json(request, rpcError(null, RPC.INVALID_REQUEST, "Body quá lớn"), 413);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json(request, rpcError(null, RPC.PARSE_ERROR, "Parse error"), 400);
  }
  const batch = Array.isArray(body);
  const messages: unknown[] = batch ? (body as unknown[]) : [body];
  if (messages.length === 0 || messages.length > BATCH_MAX) return json(request, rpcError(null, RPC.INVALID_REQUEST, "Invalid Request"), 400);

  return runAsMcpUser(verified.userId, async () => {
    let session: AuthSession;
    try {
      // Đọc lại người dùng từ DB: bị khoá / xoá → 401 (token còn hạn cũng không dùng được).
      session = await requireAuth();
    } catch {
      return unauthorized(request, true);
    }
    const responses: RpcResponse[] = [];
    for (const message of messages) {
      const response = await handleMessage(session, message);
      if (response) responses.push(response);
    }
    if (responses.length === 0) return new Response(null, { status: 202, headers: mcpCorsHeaders(request) });
    return json(request, batch ? responses : responses[0]);
    // OGS-369: tên ứng dụng đã kết nối → Nguồn tạo việc (ChatGPT → chatgpt).
  }, verified.clientName);
}

/** GET (mở luồng SSE) / DELETE (đóng phiên): không hỗ trợ — máy chủ không phiên, chỉ POST. */
export function mcpMethodNotAllowed(request: Request): Response {
  return new Response("Method Not Allowed", { status: 405, headers: { Allow: "POST, OPTIONS", ...mcpCorsHeaders(request) } });
}

export function mcpOptions(request: Request): Response {
  return new Response(null, { status: 204, headers: mcpCorsHeaders(request) });
}
