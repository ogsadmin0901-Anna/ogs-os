import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

// Ngữ cảnh "đang chạy thay người dùng qua connector MCP (Claude)": route /api/mcp đã xác thực token OAuth → bọc phần xử lý trong
// runAsMcpUser(userId, …). requireAuth() (src/lib/require-auth.ts) thấy ngữ cảnh này thì dùng người đó làm người gọi — server action có
// sẵn chạy với ĐÚNG kiểm quyền như Web. Tách riêng ngữ cảnh bot (lib/agent/context.ts — nhiều chỗ coi "ngữ cảnh agent" = bot) và app
// (lib/mobile/context.ts) để ghi được "qua Claude". Chỉ route MCP đặt được.

const KEY = Symbol.for("arena-qms.mcp-context");
// OGS-369: + tên ứng dụng đã kết nối (McpClient.name) để ghi Nguồn tạo việc (ChatGPT → chatgpt — created-via-model.ts).
type Store = { userId: string; clientName?: string | null };
const g = globalThis as unknown as Record<symbol, AsyncLocalStorage<Store> | undefined>;
const storage = (g[KEY] ??= new AsyncLocalStorage<Store>());

export function runAsMcpUser<T>(userId: string, fn: () => Promise<T>, clientName?: string | null): Promise<T> {
  return storage.run({ userId, clientName: clientName ?? null }, fn);
}

/** Id người dùng nếu đang chạy trong route MCP, ngược lại undefined. */
export function currentMcpUserId(): string | undefined {
  return storage.getStore()?.userId;
}

/** Tên ứng dụng MCP đang gọi (OGS-369), null khi không rõ / không chạy trong route MCP. */
export function currentMcpClientName(): string | null {
  return storage.getStore()?.clientName ?? null;
}
