// OGS-314 — ô tick không bị dữ liệu cũ ghi đè. THUẦN, test: tick-hold-model.test.ts. Dùng ở src/components/my-tasks/my-task-tick.tsx.
//  - Bấm tick / bỏ tick → ô đổi NGAY (giữ trạng thái vừa bấm) trong lúc chờ máy chủ trả lời.
//  - Máy chủ trả lời xong, trong TICK_STALE_GRACE_MS: màn cha gửi lại trạng thái CŨ (lúc bấm) = bản tải gửi đi trước lúc tick về muộn → bỏ qua,
//    ô vẫn giữ trạng thái vừa bấm. Màn cha gửi trạng thái khác (mới hơn) → theo màn cha.
//  - Hết khoảng giữ (component tự bỏ giữ bằng hẹn giờ) → ô theo màn cha (dữ liệu máy chủ) như thường — máy khác mở lại việc vẫn thấy đúng.

import type { TaskSyncStatus } from "./task-status-sync-model";

/** Lần bấm đang giữ trên ô tick. */
export interface TickHold<S extends string = TaskSyncStatus> {
  /** Trạng thái màn cha đang gửi lúc bấm. */
  base: S;
  /** Trạng thái ô giữ (vừa bấm / máy chủ trả). */
  status: S;
  /** Máy chủ đã trả lời (bắt đầu đếm khoảng giữ). false = đang chờ máy chủ. */
  settled: boolean;
}

/** Sau khi máy chủ trả lời, giữ trạng thái vừa bấm thêm chừng này (ms) trước dữ liệu cũ về muộn. */
export const TICK_STALE_GRACE_MS = 10_000;

/** Bấm xong, chờ máy chủ: ô hiện ngay `status`. */
export const pendingHold = <S extends string>(base: S, status: S): TickHold<S> => ({ base, status, settled: false });

/** Máy chủ trả lời: giữ trạng thái máy chủ trả (`status`) trước dữ liệu cũ (`base`) trong khoảng giữ. */
export const settledHold = <S extends string>(base: S, status: S): TickHold<S> => ({ base, status, settled: true });

/**
 * Ô tick hiện trạng thái nào: không giữ → màn cha; đang chờ máy chủ → trạng thái vừa bấm; đã trả lời mà màn cha còn gửi trạng thái lúc bấm
 * (bản cũ về muộn) → trạng thái vừa lưu; màn cha gửi trạng thái khác → màn cha.
 */
export function tickShownStatus<S extends string>(hold: TickHold<S> | null, entryStatus: S): S {
  if (!hold) return entryStatus;
  if (!hold.settled) return hold.status;
  return entryStatus === hold.base ? hold.status : entryStatus;
}
