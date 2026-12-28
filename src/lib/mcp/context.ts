import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { CONNECTOR_APP, type ConnectorApp } from "@/lib/mcp/connector-app-model";

// Ngữ cảnh "đang chạy thay người dùng qua connector MCP (Claude)": route /api/mcp đã xác thực token OAuth → bọc phần xử lý trong
// runAsMcpUser(userId, …). requireAuth() (src/lib/require-auth.ts) thấy ngữ cảnh này thì dùng người đó làm người gọi — server action có
// sẵn chạy với ĐÚNG kiểm quyền như Web. Tách riêng ngữ cảnh bot (lib/agent/context.ts — nhiều chỗ coi "ngữ cảnh agent" = bot) và app
// (lib/mobile/context.ts) để ghi được "qua Claude". Chỉ route MCP đặt được.

const KEY = Symbol.for("arena-qms.mcp-context");
type Store = { userId: string; app: ConnectorApp };
const g = globalThis as unknown as Record<symbol, AsyncLocalStorage<Store> | undefined>;
const storage = (g[KEY] ??= new AsyncLocalStorage<Store>());

/** `app` = ứng dụng của kết nối (OGS-348, lib/mcp/connector-app-model.ts) — ghi "Nguồn tạo" khi tạo việc. */
export function runAsMcpUser<T>(userId: string, fn: () => Promise<T>, app: ConnectorApp = CONNECTOR_APP.unknown): Promise<T> {
  return storage.run({ userId, app }, fn);
}

/** Id người dùng nếu đang chạy trong route MCP, ngược lại undefined. */
export function currentMcpUserId(): string | undefined {
  return storage.getStore()?.userId;
}

/** Ứng dụng của kết nối đang gọi (Claude / ChatGPT / Kết nối AI); ngoài route MCP → undefined. */
export function currentMcpApp(): ConnectorApp | undefined {
  return storage.getStore()?.app;
}
