// OGS-334 — "Sắp xếp: Theo hạn / Tự xếp" của bảng Công việc V3. THUẦN (client + server action + test my-work-order-model.test.ts).
// Luật (spec OGS-334 mục 7 / 9 / 12):
//  - Theo hạn (mặc định): như cũ, không có tay nắm.
//  - Tự xếp: trong mỗi khối của "Nhóm theo", việc đã từng kéo đứng trước theo thứ tự đã lưu; việc chưa kéo lần nào đứng sau, giữ cách xếp
//    theo hạn như cũ. Đổi Ngày làm / hạn không đổi thứ tự đã lưu (thứ tự không phụ thuộc ngày).
//  - Thứ tự là 1 danh sách RIÊNG từng người (bảng user_work_item_order), không tách theo kiểu nhóm — đổi "Nhóm theo" vẫn dùng thứ tự tương
//    đối đó trong từng khối.
//  - Kéo chỉ đổi vị trí tương đối giữa các việc đang hiện: chỉ ghi số thứ tự cho dòng đang hiện trong khối (từ đầu khối tới dòng cuối cùng
//    cần có số — rankPrefix); việc bị ẩn (lọc, khối khác) giữ nguyên số của nó.
//  - Số thứ tự là số thực: thường chỉ ghi 1 dòng (lấy số ở giữa 2 dòng kề — planRanks). Chỉ khi các dòng trong khối chưa có số / số trùng
//    mới ghi lại số cho đoạn đầu khối đó (không đánh số lại cả danh sách).

export type MyWorkSort = "due" | "manual";
export const MY_WORK_SORTS: readonly MyWorkSort[] = ["due", "manual"];
export const DEFAULT_MY_WORK_SORT: MyWorkSort = "due";
export const isMyWorkSort = (v: unknown): v is MyWorkSort => typeof v === "string" && (MY_WORK_SORTS as readonly string[]).includes(v);
/** Giá trị đã lưu (cột user.my_work_sort) → lựa chọn; lạ / trống → Theo hạn. */
export const parseMyWorkSort = (v: unknown): MyWorkSort => (isMyWorkSort(v) ? v : DEFAULT_MY_WORK_SORT);

/** Khoá 1 dòng: "item:<id>" | "subtask:<id>" (cùng dạng entryKey của màn Công việc). */
export type OrderKey = `${"item" | "subtask"}:${string}`;
/** Tối đa số dòng 1 lần lưu (1 khối đang hiện). */
export const MY_WORK_ORDER_MAX_KEYS = 500;

/** Tách khoá → loại + id. Sai dạng → null. */
export function parseOrderKey(key: string): { kind: "item" | "subtask"; id: string } | null {
  const i = key.indexOf(":");
  if (i <= 0) return null;
  const kind = key.slice(0, i);
  const id = key.slice(i + 1);
  if ((kind !== "item" && kind !== "subtask") || id.length === 0 || id.length > 40) return null;
  return { kind, id };
}

export type OrderRanks = ReadonlyMap<string, number>;

/**
 * Tự xếp trong 1 khối: dòng có số đứng trước theo số tăng dần (trùng số → giữ thứ tự cũ); dòng chưa có số đứng sau, giữ nguyên thứ tự cũ
 * (thứ tự Theo hạn người gọi đã xếp).
 */
export function applyManualOrder<E>(rows: readonly E[], keyOf: (row: E) => string, ranks: OrderRanks): E[] {
  const ranked: { row: E; rank: number; i: number }[] = [];
  const rest: E[] = [];
  rows.forEach((row, i) => {
    const rank = ranks.get(keyOf(row));
    if (rank === undefined || !Number.isFinite(rank)) rest.push(row);
    else ranked.push({ row, rank, i });
  });
  ranked.sort((a, b) => a.rank - b.rank || a.i - b.i);
  return [...ranked.map((r) => r.row), ...rest];
}

/**
 * Các dòng (thứ tự mới của khối đang hiện) phải có số sau khi kéo: từ đầu khối tới dòng vừa kéo hoặc dòng cuối cùng đã có số (lấy dòng xa
 * hơn). Dòng chưa có số đứng sau đoạn này vẫn theo hạn.
 */
export function rankPrefix(nextKeys: readonly string[], moved: string, isRanked: (key: string) => boolean): string[] {
  let last = nextKeys.indexOf(moved);
  nextKeys.forEach((key, i) => {
    if (key !== moved && isRanked(key) && i > last) last = i;
  });
  return last < 0 ? [] : nextKeys.slice(0, last + 1);
}

/** Khoảng nhỏ nhất giữa 2 số kề để còn chèn số ở giữa (dưới mức này → ghi lại số cho đoạn). */
const MIN_GAP = 1e-6;

/**
 * Số thứ tự mới cho `keys` (đoạn rankPrefix, theo đúng thứ tự muốn hiện) — chỉ trả dòng cần ghi.
 *  - Mọi dòng khác dòng vừa kéo đã có số và đang tăng dần → chỉ dòng vừa kéo nhận số ở giữa 2 dòng kề (đầu đoạn: số dòng sau − 1; cuối đoạn:
 *    số dòng trước + 1; đoạn chỉ có nó: số lớn nhất của người đó + 1).
 *  - Còn lại (có dòng chưa có số / số không tăng / hết chỗ chèn): dùng lại các số đang có của đoạn (xếp tăng dần) cho các dòng đầu, dòng thừa
 *    nhận số lớn nhất + 1, + 2… Số trùng nhau → đánh số mới cho cả đoạn từ số lớn nhất + 1.
 * `globalMax` = số lớn nhất người đó đang có (mọi việc, kể cả việc đang ẩn); chưa có → 0.
 */
export function planRanks(input: { keys: readonly string[]; moved: string; ranks: OrderRanks; globalMax: number }): Map<string, number> {
  const { keys, moved, ranks } = input;
  const globalMax = Number.isFinite(input.globalMax) ? input.globalMax : 0;
  const out = new Map<string, number>();
  const at = keys.indexOf(moved);
  if (at < 0) return out;
  const rankOf = (key: string): number | undefined => {
    const r = ranks.get(key);
    return r !== undefined && Number.isFinite(r) ? r : undefined;
  };
  const others = keys.filter((k) => k !== moved);
  const otherRanks = others.map(rankOf);
  const fast = otherRanks.every((r, i) => r !== undefined && (i === 0 || r > (otherRanks[i - 1] as number)));
  if (fast) {
    const prev = at > 0 ? rankOf(keys[at - 1]) : undefined;
    const next = at < keys.length - 1 ? rankOf(keys[at + 1]) : undefined;
    let value: number | null;
    if (prev !== undefined && next !== undefined) value = next - prev > MIN_GAP ? (prev + next) / 2 : null;
    else if (next !== undefined) value = next - 1;
    else if (prev !== undefined) value = prev + 1;
    else value = globalMax + 1;
    if (value !== null) {
      if (rankOf(moved) !== value) out.set(moved, value);
      return out;
    }
  }
  const slots = keys.map(rankOf).filter((r): r is number => r !== undefined).sort((a, b) => a - b);
  const distinct = slots.every((r, i) => i === 0 || r - slots[i - 1] > MIN_GAP);
  const values = distinct ? [...slots, ...keys.slice(slots.length).map((_, i) => globalMax + 1 + i)] : keys.map((_, i) => globalMax + 1 + i);
  keys.forEach((key, i) => {
    if (rankOf(key) !== values[i]) out.set(key, values[i]);
  });
  return out;
}

/** Số lớn nhất trong bảng thứ tự (rỗng → 0). */
export function maxRank(ranks: OrderRanks): number {
  let max = 0;
  for (const r of ranks.values()) if (Number.isFinite(r) && r > max) max = r;
  return max;
}
