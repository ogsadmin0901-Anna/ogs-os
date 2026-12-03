// Kiến thức đưa cho bộ chạy agent mỗi việc (GET /api/agent/v1/memory/context — lib/agent/memory.ts nạp DB rồi gọi các hàm dưới).
// THUẦN — có test.
//  - pinned: mục "Luôn đưa" của vai, cập nhật mới nhất trước, cộng dồn ≤ pinnedCharsFor(vai) ký tự (tiêu đề + tóm tắt + nội
//    dung + chú thích ảnh); vượt thì bỏ phần cũ hơn, báo truncated.
//  - related: mục tìm theo việc (câu tìm = contextQuery), ≤ relatedItems mục, nội dung mỗi mục cắt ≤ relatedItemChars; không lặp mục
//    đã có ở pinned.
//  Lọc lại ACTIVE / chưa hết hạn / đúng vai ở đây dù SQL đã lọc — chặn hai lớp để mục nháp / lưu trữ không bao giờ lọt vào prompt.

import {
  botCanSee,
  CONTEXT_LIMITS,
  MEMORY_LIMITS,
  normalizeRole,
  normalizeRoles,
  pinnedCharsFor,
  type MemoryContext,
  type MemoryContextItem,
  type MemoryKind,
  type MemoryStatus,
} from "@/lib/agent/memory-model";

/** 1 dòng agent_memory đã nạp (kèm chú thích ảnh) — đầu vào của buildContext. */
export interface ContextRow {
  id: string;
  title: string;
  summary: string | null;
  kind: MemoryKind;
  roles: string[];
  content: string;
  pinned: boolean;
  tags: string[];
  status: MemoryStatus;
  expiresAt: Date | null;
  updatedAt: Date;
  fileCaptions: string[];
}

export interface BuildContextOptions {
  /** Vai bộ chạy truyền (role=) — mục có roles rỗng áp mọi vai. */
  role: string;
  now: Date;
}

/** MemoryContext trừ searchId (có sau khi ghi nhật ký tìm). */
export type BuiltContext = Omit<MemoryContext, "searchId">;

/** Số ký tự 1 mục chiếm trong prompt — dùng cho trần pinned. */
export function contextItemChars(item: Pick<MemoryContextItem, "title" | "summary" | "content" | "fileCaptions">): number {
  return item.title.length + (item.summary?.length ?? 0) + item.content.length + item.fileCaptions.reduce((n, c) => n + c.length, 0);
}

/** Cắt chữ ≤ max ký tự (tính cả dấu "…"). */
export function cutText(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

function roleApplies(roles: readonly string[], role: string): boolean {
  const own = normalizeRoles(roles);
  return own.length === 0 || own.includes(normalizeRole(role));
}

function toItem(row: ContextRow, content: string): MemoryContextItem {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    kind: row.kind,
    roles: normalizeRoles(row.roles),
    content,
    pinned: row.pinned,
    tags: [...row.tags],
    fileCaptions: [...row.fileCaptions],
  };
}

/** Mục Luôn đưa mới nhất trước, dừng ở mục đầu tiên làm vượt trần (`maxChars` — trần theo vai, pinnedCharsFor). */
function pickPinned(rows: readonly ContextRow[], usable: (r: ContextRow) => boolean, maxChars: number): { items: MemoryContextItem[]; truncated: boolean } {
  const sorted = rows.filter((r) => r.pinned && usable(r)).sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  const items: MemoryContextItem[] = [];
  let used = 0;
  for (const row of sorted) {
    const item = toItem(row, row.content);
    const size = contextItemChars(item);
    if (used + size > maxChars) return { items, truncated: true };
    used += size;
    items.push(item);
  }
  return { items, truncated: false };
}

/** Ghép context: `pinnedRows` (thứ tự bất kỳ), `relatedRows` (theo thứ hạng tìm kiếm). */
export function buildContext(pinnedRows: readonly ContextRow[], relatedRows: readonly ContextRow[], opts: BuildContextOptions): BuiltContext {
  const usable = (r: ContextRow) => botCanSee(r, opts.now) && roleApplies(r.roles, opts.role);
  const { items: pinned, truncated } = pickPinned(pinnedRows, usable, pinnedCharsFor(opts.role));
  const seen = new Set(pinned.map((i) => i.id));
  const related: MemoryContextItem[] = [];
  for (const row of relatedRows) {
    if (related.length >= CONTEXT_LIMITS.relatedItems) break;
    if (seen.has(row.id) || !usable(row)) continue;
    seen.add(row.id);
    related.push(toItem(row, cutText(row.content, CONTEXT_LIMITS.relatedItemChars)));
  }
  return { pinned, related, truncated };
}

// ---------- Câu tìm theo việc ----------

/** Số ký tự đầu mô tả (đã bỏ định dạng) đưa vào câu tìm. */
export const CONTEXT_DESCRIPTION_CHARS = 300;

export interface ContextSource {
  /** Tiêu đề task / tên dự án. */
  title: string;
  /** Nhãn thường của task (đã bỏ nhãn ai:*). */
  labels?: readonly string[];
  /** Mô tả task (HTML / Markdown) hoặc mục tiêu dự án. */
  description?: string | null;
}

/** HTML / Markdown → chữ: bỏ thẻ, thực thể HTML, ảnh, đích link (giữ chữ của link), URL. Ký hiệu còn lại rơi ở bước tách từ. */
function stripMarkup(text: string): string {
  return text
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:[a-z]+|#\d+|#x[0-9a-f]+);/gi, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ");
}

/** Chỉ giữ chữ / số (cả dấu tiếng Việt) — bỏ luôn cú pháp tìm của Postgres ("…", -từ). */
function words(text: string): string[] {
  return text.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
}

/** Ghép từ thành chuỗi ≤ max ký tự, không cắt giữa từ. */
function joinWithin(list: readonly string[], max: number): string {
  let out = "";
  for (const word of list) {
    const next = out ? `${out} ${word}` : word;
    if (next.length > max) break;
    out = next;
  }
  return out;
}

/** Câu tìm kiến thức liên quan: tiêu đề + nhãn + ~300 ký tự đầu mô tả, bỏ định dạng, bỏ từ lặp. Không còn chữ nào → null. */
export function contextQuery(src: ContextSource): string | null {
  const description = joinWithin(words(stripMarkup(src.description ?? "")), CONTEXT_DESCRIPTION_CHARS);
  const seen = new Set<string>();
  const unique = words([src.title, ...(src.labels ?? []), description].join(" ")).filter((word) => {
    const key = word.toLocaleLowerCase("vi");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return joinWithin(unique, MEMORY_LIMITS.query) || null;
}
