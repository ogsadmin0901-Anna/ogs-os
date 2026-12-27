// OGS-314 — đồng bộ trạng thái việc giữa các máy (PC / iPhone). THUẦN (client + server), test: task-status-sync-model.test.ts.
//  - Trigger DB (prisma/sql/2026-12-27-ogs314-task-status-notify.sql) phát `work_item_status` qua kênh pubsub của chat mỗi khi cột trạng thái
//    của việc / việc con đổi; sự kiện CHỈ mang mã (không tên / nội dung việc).
//  - Màn đang hiện việc đó (Việc của tôi, dòng việc OGS-306, chi tiết việc, trang mới OGS-318…) tự tải lại ngầm qua hook dùng chung
//    src/hooks/use-task-status-sync.ts: gom các lần tải trong ~1 giây, tải lại 1 lần khi người dùng quay lại tab (iPhone chạy nền mất kết nối).

/** Trạng thái việc (WorkItemStatus) — chuỗi, file thuần không nhập Prisma. */
export type TaskSyncStatus = "TODO" | "IN_PROGRESS" | "IN_REVIEW" | "DONE" | "BLOCKED" | "CANCELLED";

const STATUSES: ReadonlySet<string> = new Set<TaskSyncStatus>(["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED", "CANCELLED"]);

/** Sự kiện "việc đổi trạng thái" trên luồng thời gian thực. */
export interface TaskStatusEvent {
  type: "work_item_status";
  kind: "item" | "subtask";
  /** Id việc (kind = item) hoặc việc con. */
  id: string;
  /** Việc chứa: kind = item → chính nó; subtask → việc cha. */
  workItemId: string;
  /** Space của việc (việc con: của việc cha) — null khi việc không thuộc space nào. */
  spaceId: string | null;
  status: TaskSyncStatus;
}

const ID_MAX = 40;
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= ID_MAX;

/** Payload thô của trigger (JSON không tin cậy) → sự kiện; sai dạng → null (bỏ qua, không phát). */
export function parseTaskStatusEvent(raw: unknown): TaskStatusEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r.type !== "work_item_status") return null;
  if (r.kind !== "item" && r.kind !== "subtask") return null;
  if (!isId(r.id) || !isId(r.workItemId)) return null;
  if (r.spaceId !== null && r.spaceId !== undefined && !isId(r.spaceId)) return null;
  if (typeof r.status !== "string" || !STATUSES.has(r.status)) return null;
  return {
    type: "work_item_status",
    kind: r.kind,
    id: r.id,
    workItemId: r.workItemId,
    spaceId: (r.spaceId as string | null | undefined) ?? null,
    status: r.status as TaskSyncStatus,
  };
}

/**
 * Máy chủ: luồng của người xem có nhận sự kiện không. Space bị chặn với người này (thiếu quyền "Xem Dự án & Công việc" — OGS-146) → không.
 * Việc còn lại: chỉ mã đi qua, máy nhận tự tải lại theo quyền của mình nên không lộ việc người đó không được xem.
 */
export function taskEventVisible(event: Pick<TaskStatusEvent, "spaceId">, hiddenSpaceIds: readonly string[]): boolean {
  return !event.spaceId || !hiddenSpaceIds.includes(event.spaceId);
}

/** Màn đang hiện gì: id việc / việc con đang hiện, và (tuỳ chọn) space — việc bất kỳ trong space đó đổi cũng tải lại. */
export interface TaskSyncWatch {
  ids: ReadonlySet<string>;
  spaceIds: ReadonlySet<string>;
}

export const EMPTY_TASK_SYNC_WATCH: TaskSyncWatch = { ids: new Set(), spaceIds: new Set() };

/** Gói danh sách id (bỏ rỗng / trùng) thành TaskSyncWatch. */
export function taskSyncWatch(ids: Iterable<string | null | undefined>, spaceIds: Iterable<string | null | undefined> = []): TaskSyncWatch {
  const pick = (values: Iterable<string | null | undefined>) => {
    const out = new Set<string>();
    for (const v of values) if (v) out.add(v);
    return out;
  };
  return { ids: pick(ids), spaceIds: pick(spaceIds) };
}

/** Màn có đang hiện việc của sự kiện không: chính việc / việc con, việc cha của việc con (tiến độ checklist), hoặc space đang theo dõi. */
export function taskEventMatches(event: TaskStatusEvent, watch: TaskSyncWatch): boolean {
  if (watch.ids.has(event.id) || watch.ids.has(event.workItemId)) return true;
  return !!event.spaceId && watch.spaceIds.has(event.spaceId);
}

/** Sự kiện thời gian thực tối thiểu hook cần đọc (luồng chung — src/lib/realtime-events.ts). */
export type TaskSyncSignal = TaskStatusEvent | { type: "resync"; initial?: boolean } | { type: string };

/**
 * Có tải lại không khi nhận 1 sự kiện: việc đang hiện đổi trạng thái → có; luồng vừa nối lại sau khi đứt (`resync`, không phải lần nối đầu)
 * → có (có thể đã lỡ sự kiện); còn lại không.
 */
export function shouldReloadOn(event: TaskSyncSignal, watch: TaskSyncWatch): boolean {
  if (event.type === "resync") return !(event as { initial?: boolean }).initial;
  if (event.type !== "work_item_status") return false;
  return taskEventMatches(event as TaskStatusEvent, watch);
}

/** Khoảng gom các lần tải lại (spec mục 7: ~1 giây). */
export const TASK_SYNC_BATCH_MS = 1000;

export interface ReloadBatcher {
  /** Xin tải lại — trong khoảng gom chỉ chạy 1 lần (hàm `run` mới nhất), ở cuối khoảng. */
  request: (run: () => void) => void;
  /** Huỷ lần đang chờ. */
  cancel: () => void;
  /** Đang có lần chờ chạy. */
  pending: () => boolean;
}

export interface BatcherTimers {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
}

const DEFAULT_TIMERS: BatcherTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

/** Gom tải lại: lần xin đầu hẹn chạy sau `delayMs`; các lần xin trong lúc chờ gộp vào lần đó (chạy hàm mới nhất). */
export function createReloadBatcher(delayMs: number = TASK_SYNC_BATCH_MS, timers: BatcherTimers = DEFAULT_TIMERS): ReloadBatcher {
  let handle: unknown = null;
  let latest: (() => void) | null = null;
  return {
    request(run) {
      latest = run;
      if (handle !== null) return;
      handle = timers.set(() => {
        handle = null;
        const fn = latest;
        latest = null;
        fn?.();
      }, delayMs);
    },
    cancel() {
      if (handle !== null) timers.clear(handle);
      handle = null;
      latest = null;
    },
    pending: () => handle !== null,
  };
}
