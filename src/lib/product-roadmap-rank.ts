// Thứ tự thẻ trong 1 ô của bảng Roadmap (WorkItem.roadmapRank) — THUẦN, dùng chung client (lạc quan) + server (ghi DB).
// Ô xếp theo rank tăng dần, thẻ chưa có rank (null) đứng sau. Thả 1 thẻ vào giữa → chỉ ghi rank của thẻ đó (điểm giữa 2
// thẻ kề); chỉ khi không còn chỗ (thẻ phía trước chưa có rank, rank không tăng dần, khe quá hẹp) mới đánh số lại cả đoạn.

export const RANK_STEP = 1024;
const MIN_GAP = 1e-6;

export interface RankEntry {
  id: string;
  rank: number | null;
}

export interface RankUpdate {
  id: string;
  rank: number;
}

const ranked = (rank: number | null): rank is number => rank !== null && Number.isFinite(rank);

/**
 * `order` = toàn bộ thẻ của ô theo thứ tự MONG MUỐN (đã chèn `movedId` vào chỗ thả), rank = giá trị hiện tại.
 * Trả các thẻ cần ghi rank mới (luôn gồm `movedId`). Các thẻ chưa có rank nằm SAU thẻ được thả giữ nguyên null.
 */
export function planRoadmapRanks(order: readonly RankEntry[], movedId: string): RankUpdate[] {
  const index = order.findIndex((e) => e.id === movedId);
  if (index === -1) return [];
  let tailStart = order.length;
  while (tailStart > index + 1 && order[tailStart - 1].rank === null) tailStart--;
  const head = order.slice(0, tailStart);
  const others = head.filter((e) => e.id !== movedId);
  const increasing = others.every((e, i) => ranked(e.rank) && (i === 0 || e.rank > (others[i - 1].rank as number)));

  if (increasing) {
    const prev = index > 0 ? (head[index - 1].rank as number) : null;
    const next = index + 1 < head.length ? (head[index + 1].rank as number) : null;
    const rank =
      prev === null && next === null ? RANK_STEP
        : prev === null ? (next as number) - RANK_STEP
          : next === null ? prev + RANK_STEP
            : next - prev > MIN_GAP ? (prev + next) / 2
              : null;
    if (rank !== null) return [{ id: movedId, rank }];
  }
  return head
    .map((e, i) => ({ id: e.id, rank: (i + 1) * RANK_STEP, old: e.rank }))
    .filter((u) => u.id === movedId || u.rank !== u.old)
    .map(({ id, rank }) => ({ id, rank }));
}

/** Chèn `movedId` vào `cellIds` (đã bỏ chính nó) trước `beforeId`; null / không thấy → cuối ô. */
export function insertIntoCell(cellIds: readonly string[], movedId: string, beforeId: string | null): string[] {
  const rest = cellIds.filter((id) => id !== movedId);
  const at = beforeId ? rest.indexOf(beforeId) : -1;
  return at === -1 ? [...rest, movedId] : [...rest.slice(0, at), movedId, ...rest.slice(at)];
}
