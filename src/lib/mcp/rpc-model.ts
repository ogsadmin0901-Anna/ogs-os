// Giao thức MCP qua HTTP (Streamable HTTP, không phiên, trả JSON — không SSE). THUẦN — có test (rpc-model.test.ts).
// Hỗ trợ: initialize, notifications/*, ping, tools/list, tools/call. Danh sách công cụ + xử lý: tools.ts.

export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;
export const SERVER_INFO = { name: "ogs-os", title: "Ogs OS", version: "1.0.0" } as const;

export const SERVER_INSTRUCTIONS =
  "Ogs OS là hệ thống quản lý công việc của công ty (space, việc/US/task, sprint, bình luận, lịch). Mọi thao tác chạy dưới tên và quyền " +
  "của người dùng đã kết nối. Mã việc dạng KEY-12 (vd EXC-1465). Người được nhắc bằng username. Giờ theo giờ Việt Nam (+07:00). " +
  "Khi người dùng hỏi về 1 dự án, sản phẩm hay việc cụ thể, gọi get_context trước để nắm tình hình hiện tại rồi mới trả lời. " +
  "Câu hỏi tổng quan: tiến độ tuần / ai đang trễ → week_progress; danh sách dự án → list_projects (chi tiết get_project); " +
  "mục tiêu / OKR → list_goals. Trước khi tạo / sửa / bình luận / ghi, nói rõ sẽ làm gì và hỏi người dùng. " +
  "Trả lời người dùng bằng tiếng Việt. Không xoá được gì qua kết nối này.";

export type JsonRpcId = string | number;

export interface JsonRpcRequest {
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

export const RPC = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL: -32603,
} as const;

export type RpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId | null; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId | null; error: { code: number; message: string } };

export const rpcResult = (id: JsonRpcId | null, result: unknown): RpcResponse => ({ jsonrpc: "2.0", id, result });
export const rpcError = (id: JsonRpcId | null, code: number, message: string): RpcResponse => ({ jsonrpc: "2.0", id, error: { code, message } });

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** 1 thông điệp → request hợp lệ hoặc lỗi -32600 (giữ id nếu đọc được). */
export function parseMessage(raw: unknown): { ok: true; value: JsonRpcRequest } | { ok: false; response: RpcResponse } {
  const id = isRecord(raw) && (typeof raw.id === "string" || typeof raw.id === "number") ? raw.id : null;
  if (!isRecord(raw) || raw.jsonrpc !== "2.0" || typeof raw.method !== "string") {
    return { ok: false, response: rpcError(id, RPC.INVALID_REQUEST, "Invalid Request") };
  }
  if (raw.params !== undefined && !isRecord(raw.params)) return { ok: false, response: rpcError(id, RPC.INVALID_PARAMS, "params phải là object") };
  return { ok: true, value: { ...(id !== null && { id }), method: raw.method, params: raw.params as Record<string, unknown> | undefined } };
}

/** Phiên bản giao thức: client xin bản mình hỗ trợ → trả đúng bản đó; không thì bản mới nhất mình có. */
export function negotiateVersion(requested: unknown): string {
  return typeof requested === "string" && (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
    ? requested
    : SUPPORTED_PROTOCOL_VERSIONS[0];
}

export function initializeResult(params: Record<string, unknown> | undefined) {
  return {
    protocolVersion: negotiateVersion(params?.protocolVersion),
    capabilities: { tools: { listChanged: false } },
    serverInfo: SERVER_INFO,
    instructions: SERVER_INSTRUCTIONS,
  };
}

/** Kết quả tools/call: JSON gọn trong 1 khối text (isError = lỗi nghiệp vụ, model đọc rồi tự sửa / báo người). */
export function toolResult(data: unknown, isError = false) {
  const text = typeof data === "string" ? data : JSON.stringify(data, null, 1);
  return { content: [{ type: "text", text }], ...(isError && { isError: true }) };
}

/** Origin header (gọi từ trình duyệt) phải ĐÚNG là OS hoặc Claude — chặn trang lạ gọi thẳng (DNS rebinding). Không có Origin = gọi từ máy chủ. */
export function isAllowedOrigin(origin: string | null, ownOrigin: string, allowedOrigins: readonly string[]): boolean {
  return !origin || origin === ownOrigin || allowedOrigins.includes(origin);
}
