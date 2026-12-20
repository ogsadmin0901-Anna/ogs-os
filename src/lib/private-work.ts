import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { currentAgentUserId, currentPersonUserId } from "@/lib/agent/context";
import { currentMcpUserId } from "@/lib/mcp/context";
import { currentMobileUserId } from "@/lib/mobile/context";
import { decidePrivacyViewer, type PrivacyViewer } from "@/lib/private-work-model";

// Việc Riêng tư (OGS-175): người đang xem của request hiện tại — client `db` (src/lib/db.ts) gọi trước mỗi truy vấn đụng việc.
// Ngữ cảnh agent / bot làm thay người / MCP → "agent" (không thấy việc Riêng tư nào). App → người dùng app. Web → phiên cookie.
// Ngoài request (job nền, unstable_cache, script) → "none": không thấy việc Riêng tư nào (an toàn, không lộ qua cache dùng chung).

const sessionViewers = new WeakMap<object, Promise<PrivacyViewer>>();

// Dữ liệu dùng chung cho nhiều người (cache Redis — src/lib/cache.ts): tính như "không ai" → không bao giờ chứa việc Riêng tư.
const SHARED_KEY = Symbol.for("ogs-os.private-work-shared");
const g = globalThis as unknown as Record<symbol, AsyncLocalStorage<true> | undefined>;
const sharedStorage = (g[SHARED_KEY] ??= new AsyncLocalStorage<true>());

/** Chạy `fn` như người đọc dùng chung (cache cho nhiều người): mọi truy vấn qua `db` loại việc Riêng tư. */
export function runAsSharedReader<T>(fn: () => Promise<T>): Promise<T> {
  return sharedStorage.run(true, fn);
}

// Vòng gửi nhắc việc (src/lib/work-item-reminder.ts — chạy nền, không có người xem): thấy cả việc Riêng tư để chủ việc vẫn được nhắc.
// Người nhận khác người tạo bị chặn khi ghi thông báo (src/lib/notify.ts) / nhắc hạn chỉ tới người làm. KHÔNG dùng ở chỗ khác (test rà).
const SWEEP_KEY = Symbol.for("ogs-os.private-work-reminder-sweep");
const sweepStorage = (g[SWEEP_KEY] ??= new AsyncLocalStorage<true>());

export function runAsReminderSweep<T>(fn: () => Promise<T>): Promise<T> {
  return sweepStorage.run(true, fn);
}

async function sessionViewer(): Promise<PrivacyViewer> {
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    let pending = sessionViewers.get(h);
    if (!pending) {
      pending = (async () => {
        const { auth } = await import("@/lib/auth");
        const session = await auth();
        return decidePrivacyViewer({ sessionUserId: session?.user?.id ?? null, sessionRole: session?.user?.role ?? null });
      })().catch((): PrivacyViewer => ({ kind: "none" }));
      sessionViewers.set(h, pending);
    }
    return await pending;
  } catch (err) {
    // Lỗi nội bộ của Next (trang đang dựng tĩnh → chuyển sang dựng động…) phải ném lại; ngoài request → không có người xem.
    const { unstable_rethrow } = await import("next/navigation");
    unstable_rethrow(err);
    return { kind: "none" };
  }
}

export async function currentPrivacyViewer(): Promise<PrivacyViewer> {
  if (sharedStorage.getStore()) return { kind: "none" };
  if (sweepStorage.getStore()) return { kind: "system" };
  const agentUserId = currentAgentUserId();
  const personUserId = currentPersonUserId();
  const mcpUserId = currentMcpUserId();
  const mobileUserId = currentMobileUserId();
  if (agentUserId || personUserId || mcpUserId || mobileUserId) {
    return decidePrivacyViewer({ agentUserId, personUserId, mcpUserId, mobileUserId });
  }
  return sessionViewer();
}

/** Người gọi là agent / bot / MCP / connector (không được bật Riêng tư — họ không bao giờ đọc lại được việc đó). */
export function isPrivacyAgentCaller(): boolean {
  return Boolean(currentAgentUserId() || currentPersonUserId() || currentMcpUserId());
}
