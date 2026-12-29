import "server-only";
import { createHash } from "node:crypto";
import { after } from "next/server";
import { Prisma } from "@prisma/client";
import { dbUnscoped } from "@/lib/db";
import { redis } from "@/lib/redis";
import { vnInstant, vnToday, vnYmd } from "@/lib/calendar-time";
import { IN_DELIVERY } from "@/lib/intake";
import { visibleWorkWhere } from "@/lib/projects/plan-visibility";
import { googleAccessToken, GoogleNotConnectedError } from "./account";
import { deleteEvent, insertEvent, replaceEvent } from "./calendar-api";
import { googleConfig } from "./config";
import { desiredEvent, uniqueRefs, type PushLink, type PushRef, type PushSource, type PushSourceKind } from "./os-push-model";
import { runPushJobs, type PushGoogle, type PushJob, type PushStore } from "./os-push-sync";

// OGS-217 — đẩy Việc / Việc con có hạn và ca Live sang Google Calendar của PIC (chiều OS → Google). Luật thuần: os-push-model.ts.
//  - Chỗ lưu việc / ca Live gọi schedulePush SAU khi đã lưu: chạy nền sau khi trả kết quả (next/server `after`) → Google lỗi / chậm không
//    chặn, không làm hỏng việc lưu; lỗi chỉ ghi log, bước tự rà lại vá sau.
//  - Bước tự rà lại (scheduleReconcile): khi PIC vừa kết nối Google / mở trang Lịch — chỉ việc / ca Live của CHÍNH người đó, hạn từ hôm
//    nay; tối đa 1 lần / 10 phút / người (trừ lúc vừa kết nối).
//  - Chỉ ghi lịch của người đã kết nối, bằng token của chính họ. Chỉ đụng sự kiện có trong google_event_link (sự kiện gốc bên Google không
//    bao giờ bị sửa / xoá). Máy chủ chưa cấu hình Google → bỏ qua toàn bộ.
//  - Đọc việc bằng dbUnscoped: đồng bộ chạy nền, không theo người xem — `db` sẽ ẩn việc Riêng tư rồi coi như việc đã xoá. Việc Riêng tư /
//    có Mức bảo mật chỉ đẩy "Bận (OS)" + link, không trả nội dung cho ai.
//  - OGS-374: dbUnscoped không lọc xoá mềm → tự loại việc đã xoá (deletedAt) ở đây: việc đã xoá = nguồn không còn → gỡ sự kiện; khôi phục
//    thì schedulePush lại → đẩy lại.

const RECONCILE_EVERY_SECONDS = 10 * 60;
const RECONCILE_KEY = "gcal:push:reconcile:v1:";
/** Trần mỗi loại nguồn trong 1 lần rà lại (tránh gọi Google hàng loạt). */
const RECONCILE_CAP = 300;
const REDIS_TIMEOUT_MS = 1_000;

const CLOSED = ["DONE", "CANCELLED"] as const;

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const refKey = (ref: PushRef) => `${ref.kind}:${ref.id}`;

function workItemUrl(base: string | null, spaceId: string | null, workItemId: string): string | null {
  return base && spaceId ? `${base}/spaces/${encodeURIComponent(spaceId)}/work-items/${encodeURIComponent(workItemId)}` : null;
}

const hiddenOf = (item: { isPrivate: boolean; securityLevelId: string | null } | null | undefined) =>
  !!item && (item.isPrivate || item.securityLevelId !== null);

const PARENT_SELECT = { id: true, spaceId: true, intake: true, planState: true, isPrivate: true, securityLevelId: true } as const;

/** Việc thật đang làm: đã vào làm, không phải đề xuất chờ duyệt, thuộc 1 space (như màn Công việc / Lịch). */
function isActiveItem(item: { spaceId: string | null; intake: string; planState: string | null }): boolean {
  return item.spaceId !== null && item.intake === IN_DELIVERY.intake && (item.planState === null || item.planState === "da-duyet");
}

/** Đọc nguồn theo ref (đã gộp theo loại). Nguồn không còn → không có trong Map. */
async function loadSources(refs: readonly PushRef[]): Promise<Map<string, PushSource>> {
  const base = googleConfig()?.baseUrl ?? null;
  const ids = (kind: PushSourceKind) => refs.filter((r) => r.kind === kind).map((r) => r.id);
  const [itemIds, subtaskIds, liveIds] = [ids("work_item"), ids("subtask"), ids("live_shift")];
  const [items, subtasks, blocks] = await Promise.all([
    itemIds.length
      ? dbUnscoped.workItem.findMany({
          where: { id: { in: itemIds }, deletedAt: null },
          select: { ...PARENT_SELECT, title: true, status: true, assigneeId: true, deadline: true, deadlineAt: true },
        })
      : [],
    subtaskIds.length
      ? dbUnscoped.subtask.findMany({
          where: { id: { in: subtaskIds }, workItem: { is: { deletedAt: null } } },
          select: { id: true, title: true, status: true, assigneeId: true, deadline: true, workItem: { select: PARENT_SELECT } },
        })
      : [],
    liveIds.length
      ? dbUnscoped.timeBlock.findMany({
          where: { id: { in: liveIds }, OR: [{ workItemId: null }, { workItem: { is: { deletedAt: null } } }] },
          select: {
            id: true,
            title: true,
            userId: true,
            startAt: true,
            endAt: true,
            isLiveShift: true,
            googleEventId: true,
            workItem: { select: { isPrivate: true, securityLevelId: true } },
          },
        })
      : [],
  ]);
  const out = new Map<string, PushSource>();
  for (const item of items) {
    out.set(refKey({ kind: "work_item", id: item.id }), {
      kind: "work_item",
      id: item.id,
      title: item.title,
      status: item.status,
      assigneeId: item.assigneeId,
      deadline: item.deadline,
      deadlineAt: item.deadlineAt,
      active: isActiveItem(item),
      hidden: hiddenOf(item),
      url: workItemUrl(base, item.spaceId, item.id),
    });
  }
  for (const sub of subtasks) {
    out.set(refKey({ kind: "subtask", id: sub.id }), {
      kind: "subtask",
      id: sub.id,
      title: sub.title,
      status: sub.status,
      assigneeId: sub.assigneeId,
      deadline: sub.deadline,
      deadlineAt: null,
      active: isActiveItem(sub.workItem),
      hidden: hiddenOf(sub.workItem),
      url: workItemUrl(base, sub.workItem.spaceId, sub.workItem.id),
    });
  }
  for (const block of blocks) {
    out.set(refKey({ kind: "live_shift", id: block.id }), {
      kind: "live_shift",
      id: block.id,
      title: block.title,
      userId: block.userId,
      startAt: block.startAt,
      endAt: block.endAt,
      isLiveShift: block.isLiveShift,
      hasMeet: block.googleEventId !== null,
      hidden: hiddenOf(block.workItem),
      url: base ? `${base}/calendar?date=${vnYmd(block.startAt)}` : null,
    });
  }
  return out;
}

async function loadLinks(refs: readonly PushRef[]): Promise<Map<string, PushLink[]>> {
  const rows = await dbUnscoped.googleEventLink.findMany({
    where: { OR: (["work_item", "subtask", "live_shift"] as const).flatMap((kind) => {
      const ids = refs.filter((r) => r.kind === kind).map((r) => r.id);
      return ids.length ? [{ sourceKind: kind, sourceId: { in: ids } }] : [];
    }) },
    select: { id: true, sourceKind: true, sourceId: true, ownerId: true, googleEventId: true, contentHash: true },
  });
  const out = new Map<string, PushLink[]>();
  for (const row of rows) {
    const key = `${row.sourceKind}:${row.sourceId}`;
    const list = out.get(key) ?? [];
    list.push({ id: row.id, ownerId: row.ownerId, eventId: row.googleEventId, hash: row.contentHash });
    out.set(key, list);
  }
  return out;
}

/** Token theo người trong 1 lượt đồng bộ; null = chưa / đã ngắt kết nối (hoặc Google thu hồi quyền) → bỏ qua lịch người đó. */
function tokenCache() {
  const cache = new Map<string, Promise<string | null>>();
  return (userId: string) => {
    let found = cache.get(userId);
    if (!found) {
      found = googleAccessToken(userId).catch((err: unknown) => {
        if (!(err instanceof GoogleNotConnectedError)) console.error("[google-push] lấy access token thất bại", userId, err);
        return null;
      });
      cache.set(userId, found);
    }
    return found;
  };
}

const STORE: PushStore = {
  async createLink({ ref, ownerId, eventId, hash }) {
    try {
      await dbUnscoped.googleEventLink.create({
        data: { sourceKind: ref.kind, sourceId: ref.id, ownerId, googleEventId: eventId, contentHash: hash },
      });
      return "created";
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") return "duplicate";
      throw err;
    }
  },
  async updateHash(linkId, hash) {
    await dbUnscoped.googleEventLink.updateMany({ where: { id: linkId }, data: { contentHash: hash } });
  },
  async deleteLink(linkId) {
    await dbUnscoped.googleEventLink.deleteMany({ where: { id: linkId } });
  },
};

const GOOGLE: PushGoogle = {
  insert: insertEvent,
  replace: replaceEvent,
  remove: (token, eventId) => deleteEvent(token, eventId, "none"),
};

/** Đồng bộ các nguồn (onlyOwner = chỉ lịch của người này). Lỗi từng nguồn chỉ ghi log. */
async function syncRefs(refs: readonly PushRef[], onlyOwner?: string): Promise<void> {
  const list = uniqueRefs(refs);
  if (list.length === 0 || !googleConfig()) return;
  const [sources, links] = await Promise.all([loadSources(list), loadLinks(list)]);
  const jobs: PushJob[] = list.map((ref) => ({ ref, source: sources.get(refKey(ref)) ?? null, links: links.get(refKey(ref)) ?? [] }));
  const owners = new Set<string>();
  for (const job of jobs) {
    for (const link of job.links) owners.add(link.ownerId);
    const desired = desiredEvent(job.source);
    if (desired) owners.add(desired.ownerId);
  }
  if (owners.size === 0) return;
  const connected = new Set(
    (await dbUnscoped.googleAccount.findMany({ where: { userId: { in: [...owners] } }, select: { userId: true } })).map((r) => r.userId),
  );
  if (connected.size === 0) return;
  await runPushJobs(jobs, connected, {
    google: GOOGLE,
    store: STORE,
    token: tokenCache(),
    hash: sha256,
    onError: (message, err) => console.error(`[google-push] ${message}`, err),
  }, onlyOwner);
}

// Chạy lần lượt trong tiến trình: 2 lần lưu liền nhau của cùng 1 việc không đẩy lệch thứ tự / tạo trùng.
let queue: Promise<void> = Promise.resolve();
function enqueue(job: () => Promise<void>): Promise<void> {
  const run = queue.then(job).catch((err: unknown) => console.error("[google-push] đồng bộ Google Calendar thất bại", err));
  queue = run;
  return run;
}

/** Chạy sau khi trả kết quả cho người dùng (ngoài request — script / test — thì chạy nền ngay). */
function runLater(job: () => Promise<void>): void {
  const task = () => enqueue(job);
  try {
    after(task);
  } catch {
    void task();
  }
}

/**
 * Gọi SAU khi đã lưu việc / việc con / ca Live (tạo, sửa, xoá, đổi trạng thái, đổi PIC). Không chờ, không ném lỗi.
 * Việc: kèm các việc con có hạn của nó (đổi Riêng tư / Mức bảo mật của việc cha đổi luôn tiêu đề của chúng).
 */
export function schedulePush(refs: readonly PushRef[]): void {
  if (!googleConfig()) return;
  const list = uniqueRefs(refs);
  if (list.length === 0) return;
  runLater(async () => {
    const itemIds = list.filter((r) => r.kind === "work_item").map((r) => r.id);
    const children = itemIds.length
      ? await dbUnscoped.subtask.findMany({ where: { workItemId: { in: itemIds }, deadline: { not: null } }, select: { id: true } })
      : [];
    await syncRefs([...list, ...children.map((c) => ({ kind: "subtask" as const, id: c.id }))]);
  });
}

async function withTimeout<T>(promise: Promise<T>, fallback: T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), REDIS_TIMEOUT_MS);
  });
  try {
    return await Promise.race([promise.catch(() => fallback), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Dự phòng khi mất Redis: mốc rà lại gần nhất trong tiến trình. */
const lastReconcile = new Map<string, number>();

/** true = được rà lại lúc này (chưa rà trong 10 phút qua). */
async function claimReconcile(userId: string): Promise<boolean> {
  const viaRedis = await withTimeout<"OK" | null | "down">(
    redis.set(`${RECONCILE_KEY}${userId}`, "1", "EX", RECONCILE_EVERY_SECONDS, "NX"),
    "down",
  );
  if (viaRedis !== "down") return viaRedis === "OK";
  const now = Date.now();
  const last = lastReconcile.get(userId);
  if (last !== undefined && now - last < RECONCILE_EVERY_SECONDS * 1000) return false;
  lastReconcile.set(userId, now);
  return true;
}

/** Nguồn cần rà lại cho 1 người: việc / việc con chưa xong có hạn từ hôm nay, ca Live từ hôm nay, và mọi sự kiện đã đẩy lên lịch họ. */
async function reconcileRefs(userId: string, now: Date): Promise<PushRef[]> {
  const today = vnToday(now);
  const todayDate = new Date(`${today}T00:00:00.000Z`);
  const [items, subtasks, lives, links] = await Promise.all([
    dbUnscoped.workItem.findMany({
      where: { AND: [{ assigneeId: userId, status: { notIn: [...CLOSED] }, deadline: { gte: todayDate }, spaceId: { not: null }, deletedAt: null }, IN_DELIVERY, visibleWorkWhere()] },
      select: { id: true },
      orderBy: { deadline: "asc" },
      take: RECONCILE_CAP,
    }),
    dbUnscoped.subtask.findMany({
      where: { assigneeId: userId, status: { notIn: [...CLOSED] }, deadline: { gte: todayDate }, workItem: { is: { AND: [IN_DELIVERY, visibleWorkWhere(), { spaceId: { not: null }, deletedAt: null }] } } },
      select: { id: true },
      orderBy: { deadline: "asc" },
      take: RECONCILE_CAP,
    }),
    dbUnscoped.timeBlock.findMany({
      where: { userId, isLiveShift: true, googleEventId: null, startAt: { gte: vnInstant(today, 0) } },
      select: { id: true },
      orderBy: { startAt: "asc" },
      take: RECONCILE_CAP,
    }),
    dbUnscoped.googleEventLink.findMany({ where: { ownerId: userId }, select: { sourceKind: true, sourceId: true }, take: RECONCILE_CAP * 3 }),
  ]);
  return [
    ...items.map((r) => ({ kind: "work_item" as const, id: r.id })),
    ...subtasks.map((r) => ({ kind: "subtask" as const, id: r.id })),
    ...lives.map((r) => ({ kind: "live_shift" as const, id: r.id })),
    ...links.map((r) => ({ kind: r.sourceKind as PushSourceKind, id: r.sourceId })),
  ];
}

/**
 * Bước tự rà lại cho CHÍNH `userId` (người gọi lấy từ phiên đăng nhập): đẩy phần còn thiếu, sửa phần lệch, xoá sự kiện của việc đã xong /
 * đã xoá / đã đổi PIC. `force` = bỏ qua giới hạn 10 phút (vừa kết nối Google). Chạy nền, không ném lỗi.
 */
export function scheduleReconcile(userId: string, opts: { force?: boolean } = {}): void {
  if (!googleConfig()) return;
  runLater(async () => {
    const connected = await dbUnscoped.googleAccount.findUnique({ where: { userId }, select: { userId: true } });
    if (!connected) return;
    // Vừa kết nối: vẫn ghi mốc để lần mở trang Lịch ngay sau đó không rà lại lần nữa.
    const claimed = await claimReconcile(userId);
    if (!opts.force && !claimed) return;
    await syncRefs(await reconcileRefs(userId, new Date()), userId);
  });
}
