import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";

// Ngữ cảnh "đang chạy thay bot AI": route /api/agent/v1 đã xác thực token Bearer → bọc phần xử lý trong runAsAgent(userId, …).
// requireAuth() (src/lib/require-auth.ts) thấy ngữ cảnh này thì dùng bot làm người gọi — nhờ vậy route gọi lại được các
// server action có sẵn (bình luận, sửa mô tả…) với ĐÚNG kiểm quyền như người thật. Chỉ route agent mới đặt được ngữ
// cảnh (cookie / header từ client KHÔNG đặt được): server action thường gọi từ trình duyệt không bao giờ chạy trong đây.
// Lưu trên globalThis để mọi bundle (route / action) dùng chung 1 instance.

const KEY = Symbol.for("arena-qms.agent-context");
type Store = { userId: string };
const g = globalThis as unknown as Record<symbol, AsyncLocalStorage<Store> | undefined>;
const storage = (g[KEY] ??= new AsyncLocalStorage<Store>());

export function runAsAgent<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  return storage.run({ userId }, fn);
}

/** Id bot nếu đang chạy trong route agent, ngược lại undefined. */
export function currentAgentUserId(): string | undefined {
  return storage.getStore()?.userId;
}

// Ngữ cảnh "bot làm thay 1 NGƯỜI THẬT đã nhờ nó trong chat" (hiện chưa nơi nào gọi — luồng Agent Marketing đã bỏ): chạy server action có sẵn như
// chính người đó bấm trên Web. Khác runAsAgent(asker.id): ở đây ngữ cảnh bot được GỠ (storage.exit) nên currentAgentUserId() trả
// undefined — các chỗ coi "ngữ cảnh agent = bot" (isAgentCaller, chặn bot duyệt / đăng) nhìn thấy người thật. Vì vậy CHỈ gọi sau khi
// server đã kiểm người đó vừa nhắn nhờ bot (resolveAsker) và, với việc duyệt / đăng / xoá, sau khi chính họ trả lời "Đồng ý".
const PERSON_KEY = Symbol.for("arena-qms.agent-person-context");
const personStorage = (g[PERSON_KEY] ??= new AsyncLocalStorage<Store>());

export function runAsPerson<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  return storage.exit(() => personStorage.run({ userId }, fn));
}

/** Id người thật mà bot đang làm thay (runAsPerson), ngược lại undefined. */
export function currentPersonUserId(): string | undefined {
  return personStorage.getStore()?.userId;
}
