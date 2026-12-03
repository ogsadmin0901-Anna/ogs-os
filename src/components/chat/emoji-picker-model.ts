import type { EmojiItem } from "./emoji-data";

// Logic thuần của bộ chọn emoji (tìm kiếm không dấu, "Dùng gần đây", điều hướng phím mũi tên) — tách khỏi UI để test.

/** Số emoji "Dùng gần đây" giữ lại. */
export const RECENT_MAX = 16;
/** Khớp giới hạn server (ChatReaction.emoji VarChar(16)). */
const EMOJI_MAX_LENGTH = 16;
const RECENT_STORAGE_KEY = "chat:emoji-recent";

/** Chữ thường, bỏ dấu tiếng Việt (NFD + bỏ dấu kết hợp; đ không tách được nên thay riêng), gộp khoảng trắng. */
export function normalizeSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/\s+/g, " ")
    .trim();
}

const WORD_SPLIT = /[\s\-/&,.()]+/;
const wordCache = new WeakMap<EmojiItem, readonly string[]>();

/** Các từ (đã chuẩn hoá) của tên + từ khoá + chính emoji — tính 1 lần / emoji. */
function searchWords(item: EmojiItem): readonly string[] {
  const cached = wordCache.get(item);
  if (cached) return cached;
  const words = normalizeSearch(`${item.name} ${item.keywords} ${item.emoji}`).split(WORD_SPLIT).filter(Boolean);
  wordCache.set(item, words);
  return words;
}

/**
 * Tìm emoji: mọi từ trong query phải khớp ĐẦU một từ của tên / từ khoá (không dấu, Việt + Anh).
 * Tên bắt đầu bằng từ đầu tiên của query đứng trước; còn lại giữ thứ tự bộ dữ liệu.
 */
export function searchEmojis(items: readonly EmojiItem[], query: string): EmojiItem[] {
  const tokens = normalizeSearch(query).split(WORD_SPLIT).filter(Boolean);
  if (tokens.length === 0) return [];
  const matches = items.filter((item) => {
    const words = searchWords(item);
    return tokens.every((token) => words.some((word) => word.startsWith(token)));
  });
  const rank = (item: EmojiItem) => (normalizeSearch(item.name).startsWith(tokens[0]) ? 0 : 1);
  return [...matches].sort((a, b) => rank(a) - rank(b)); // sort ổn định → giữ thứ tự gốc trong cùng hạng
}

/** Đọc danh sách gần đây từ chuỗi localStorage — hỏng / sai kiểu → []; lọc phần tử lạ, bỏ trùng, cắt RECENT_MAX. */
export function parseRecent(raw: string | null): string[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const valid = parsed.filter((e): e is string => typeof e === "string" && e.length > 0 && e.length <= EMOJI_MAX_LENGTH);
  return [...new Set(valid)].slice(0, RECENT_MAX);
}

/** Emoji vừa chọn lên đầu, bỏ bản trùng, giới hạn `max` — trả mảng mới. */
export function pushRecent(list: readonly string[], emoji: string, max = RECENT_MAX): string[] {
  return [emoji, ...list.filter((e) => e !== emoji)].slice(0, max);
}

export function readRecentEmojis(): string[] {
  try {
    return parseRecent(window.localStorage.getItem(RECENT_STORAGE_KEY));
  } catch {
    return []; // localStorage bị chặn (chế độ riêng tư…) → không có "gần đây"
  }
}

export function saveRecentEmojis(list: readonly string[]): void {
  try {
    window.localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Bị chặn / đầy → bỏ qua, chỉ mất "gần đây".
  }
}

export interface CellPosition {
  top: number;
  left: number;
}

export type GridArrowKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

/**
 * Ô kế tiếp khi bấm mũi tên trong lưới emoji (ô theo thứ tự DOM, vị trí offsetTop/offsetLeft).
 * Trái/phải: ô liền trước/sau. Lên/xuống: hàng kề (có thể ở nhóm khác), cột gần nhất. -1 = không có.
 */
export function adjacentIndex(cells: readonly CellPosition[], index: number, key: GridArrowKey): number {
  const here = cells[index];
  if (!here) return -1;
  if (key === "ArrowLeft") return index - 1;
  if (key === "ArrowRight") return index + 1 < cells.length ? index + 1 : -1;
  const neighbour = key === "ArrowDown" ? cells.find((c) => c.top > here.top) : cells.findLast((c) => c.top < here.top);
  if (!neighbour) return -1;
  const distance = (i: number) => Math.abs(cells[i].left - here.left);
  return cells.reduce((best, cell, i) => {
    if (cell.top !== neighbour.top) return best;
    return best === -1 || distance(i) < distance(best) ? i : best;
  }, -1);
}
