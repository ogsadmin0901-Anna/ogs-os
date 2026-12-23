import { desiredEvent, planPush, pushSummary, type PushAction, type PushLink, type PushRef, type PushSource } from "./os-push-model";

// OGS-217 — chạy kế hoạch đẩy OS → Google cho nhiều nguồn với Google / kho liên kết TRUYỀN VÀO (test bằng Google giả: os-push-sync.test.ts).
// Bản thật nối DB + Calendar API ở os-push.ts. Lỗi từng việc chỉ ghi log (onError), không ném — việc đã lưu trên OS không bị ảnh hưởng.

export interface PushGoogle {
  /** Tạo sự kiện, trả id. */
  insert(token: string, body: Record<string, unknown>): Promise<string>;
  /** Ghi đè sự kiện; false = sự kiện đã bị xoá bên Google (404 / 410). */
  replace(token: string, eventId: string, body: Record<string, unknown>): Promise<boolean>;
  /** Xoá sự kiện (đã bị xoá bên Google coi như xong). */
  remove(token: string, eventId: string): Promise<void>;
}

export interface PushStore {
  /** "duplicate" = đã có liên kết (nguồn, người) — lượt khác vừa tạo cùng lúc. */
  createLink(input: { ref: PushRef; ownerId: string; eventId: string; hash: string }): Promise<"created" | "duplicate">;
  updateHash(linkId: string, hash: string): Promise<void>;
  deleteLink(linkId: string): Promise<void>;
}

export interface PushDeps {
  google: PushGoogle;
  store: PushStore;
  /** Access token của người này; null = chưa / đã ngắt kết nối → không đụng lịch của họ. */
  token(userId: string): Promise<string | null>;
  hash(summary: string): string;
  onError?(message: string, err: unknown): void;
}

export interface PushJob {
  ref: PushRef;
  /** null = nguồn không còn (đã xoá). */
  source: PushSource | null;
  links: PushLink[];
}

async function runAction(ref: PushRef, action: PushAction, desired: { body: Record<string, unknown>; hash: string } | null, deps: PushDeps) {
  if (action.type === "delete") {
    const token = await deps.token(action.link.ownerId);
    if (!token) return;
    await deps.google.remove(token, action.link.eventId);
    await deps.store.deleteLink(action.link.id);
    return;
  }
  if (!desired) return;
  if (action.type === "update") {
    const token = await deps.token(action.link.ownerId);
    if (!token) return;
    // Sự kiện đã bị xoá bên Google → bỏ liên kết; lần rà lại sau tạo lại (nếu còn cần).
    if (await deps.google.replace(token, action.link.eventId, desired.body)) await deps.store.updateHash(action.link.id, desired.hash);
    else await deps.store.deleteLink(action.link.id);
    return;
  }
  const token = await deps.token(action.ownerId);
  if (!token) return;
  const eventId = await deps.google.insert(token, desired.body);
  const saved = await deps.store.createLink({ ref, ownerId: action.ownerId, eventId, hash: desired.hash }).catch(async (err: unknown) => {
    await deps.google.remove(token, eventId).catch((cleanup) => deps.onError?.("dọn sự kiện thừa thất bại", cleanup));
    throw err;
  });
  // Lượt khác vừa tạo cùng lúc → bỏ sự kiện thừa vừa tạo (không để 2 sự kiện cho 1 việc).
  if (saved === "duplicate") await deps.google.remove(token, eventId);
}

/**
 * Đồng bộ từng nguồn: tính sự kiện cần có → so với liên kết đã lưu → tạo / ghi đè / xoá bên Google. `connected` = người đã kết nối Google.
 * `onlyOwner` = bước tự rà lại của 1 người (chỉ đụng lịch của chính họ).
 */
export async function runPushJobs(jobs: readonly PushJob[], connected: ReadonlySet<string>, deps: PushDeps, onlyOwner?: string): Promise<void> {
  for (const job of jobs) {
    const desired = desiredEvent(job.source);
    const hash = desired ? deps.hash(pushSummary(desired.body)) : null;
    const actions = planPush({ desired, hash, links: job.links, connected, onlyOwner });
    for (const action of actions) {
      try {
        await runAction(job.ref, action, desired && hash ? { body: desired.body, hash } : null, deps);
      } catch (err) {
        deps.onError?.(`${action.type} ${job.ref.kind}:${job.ref.id} thất bại`, err);
      }
    }
  }
}
