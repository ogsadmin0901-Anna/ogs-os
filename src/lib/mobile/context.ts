import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

// Ngữ cảnh "đang chạy thay người dùng Ogs OS App" (EXC-1436): route /api/mobile/v1 đã xác thực token app → bọc phần xử lý trong
// runAsMobileUser(userId, …). requireAuth() (src/lib/require-auth.ts) thấy ngữ cảnh này thì dùng người đó làm người gọi — nhờ vậy
// route gọi lại được server action chat có sẵn (src/actions/chat.ts) với ĐÚNG kiểm quyền như trên Web. Tách riêng ngữ cảnh bot AI
// (lib/agent/context.ts) vì nhiều chỗ coi "đang trong ngữ cảnh agent" = bot. Chỉ route mobile đặt được (cookie / header không đặt được).

const KEY = Symbol.for("arena-qms.mobile-context");
type Store = { userId: string };
const g = globalThis as unknown as Record<symbol, AsyncLocalStorage<Store> | undefined>;
const storage = (g[KEY] ??= new AsyncLocalStorage<Store>());

export function runAsMobileUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  return storage.run({ userId }, fn);
}

/** Id người dùng app nếu đang chạy trong route mobile, ngược lại undefined. */
export function currentMobileUserId(): string | undefined {
  return storage.getStore()?.userId;
}
