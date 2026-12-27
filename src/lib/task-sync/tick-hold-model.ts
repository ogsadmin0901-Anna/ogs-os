// OGS-314 — ô tick không bị dữ liệu cũ ghi đè. THUẦN, test: tick-hold-model.test.ts. Dùng ở src/components/my-tasks/my-task-tick.tsx.
//  - Bấm tick / bỏ tick → ô đổi NGAY (giữ trạng thái vừa bấm) trong lúc chờ máy chủ trả lời.
//  - Máy chủ trả lời xong, trong TICK_STALE_GRACE_MS: màn cha gửi lại một trạng thái CŨ — trạng thái đang hiện lúc bấm, hoặc trạng thái "từ" máy
//    chủ trả (có thể khác trạng thái đang hiện, vd màn hiện Cần làm mà máy chủ đã Đang làm) = bản tải gửi đi trước lúc tick về muộn → bỏ qua,
//    ô vẫn giữ trạng thái vừa bấm. Màn cha gửi trạng thái khác (mới hơn) → theo màn cha.
//  - Hết khoảng giữ (component tự bỏ giữ bằng hẹn giờ) → ô theo màn cha (dữ liệu máy chủ) như thường — máy khác mở lại việc vẫn thấy đúng.

import type { TaskSyncStatus } from "./task-status-sync-model";

/** Lần bấm đang giữ trên ô tick. */
export interface TickHold<S extends string = TaskSyncStatus> {
  /** Các trạng thái coi là dữ liệu cũ (trạng thái đang hiện lúc bấm, trạng thái "từ" máy chủ trả) — không gồm `status`. */
  stale: readonly S[];
  /** Trạng thái ô giữ (vừa bấm / máy chủ trả). */
  status: S;
  /** Máy chủ đã trả lời (bắt đầu đếm khoảng giữ). false = đang chờ máy chủ. */
  settled: boolean;
}

/** Sau khi máy chủ trả lời, giữ trạng thái vừa bấm thêm chừng này (ms) trước dữ liệu cũ về muộn. */
export const TICK_STALE_GRACE_MS = 10_000;

const staleOf = <S extends string>(old: readonly S[], status: S): S[] => [...new Set(old)].filter((s) => s !== status);

/** Bấm xong, chờ máy chủ: ô hiện ngay `status`; `base` = trạng thái đang hiện lúc bấm. */
export const pendingHold = <S extends string>(base: S, status: S): TickHold<S> => ({ stale: staleOf([base], status), status, settled: false });

/**
 * Máy chủ trả lời: giữ trạng thái máy chủ trả (`status`) trước dữ liệu cũ trong khoảng giữ. `old` = trạng thái đang hiện lúc bấm + trạng thái
 * "từ" máy chủ trả — cả hai đều là dữ liệu cũ.
 */
export const settledHold = <S extends string>(old: readonly S[], status: S): TickHold<S> => ({ stale: staleOf(old, status), status, settled: true });

/**
 * Ô tick hiện trạng thái nào: không giữ → màn cha; đang chờ máy chủ → trạng thái vừa bấm; đã trả lời mà màn cha còn gửi trạng thái cũ
 * (bản cũ về muộn) → trạng thái vừa lưu; màn cha gửi trạng thái khác → màn cha.
 */
export function tickShownStatus<S extends string>(hold: TickHold<S> | null, entryStatus: S): S {
  if (!hold) return entryStatus;
  if (!hold.settled) return hold.status;
  return hold.stale.includes(entryStatus) ? hold.status : entryStatus;
}
