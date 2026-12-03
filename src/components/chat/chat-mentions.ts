import { normalizeSearch } from "./emoji-picker-model";

// Tách @nhắc tên trong nội dung tin (THUẦN — dùng khi hiển thị). Tên tiếng Việt có dấu: "@Lê Thanh Bình anh…" → chỉ
// "@Lê Thanh Bình" là mention (các chữ VIẾT HOA liền nhau sau @), phần còn lại là chữ thường. Tên không viết hoa
// ("@admin") → chỉ lấy 1 từ. "@" giữa chữ (email) không tính.

/** Đoạn của tin: chữ thường, @tên, hoặc @all (nhắc cả kênh). */
export type MentionPart = { kind: "text" | "mention" | "all"; text: string };

const WORD = String.raw`[\p{L}\p{M}\p{N}_]`;
const CAPITALIZED = String.raw`\p{Lu}${WORD}*`;
const MENTION_RE = new RegExp(
  String.raw`(?<![\p{L}\p{M}\p{N}_])@(?:${CAPITALIZED}(?:[  ]${CAPITALIZED})*|${WORD}[\p{L}\p{M}\p{N}_.-]*${WORD}|${WORD})`,
  "gu",
);
const ALL_RE = /^@(all|everyone|channel)$/i;

export function splitMentions(content: string): MentionPart[] {
  const parts: MentionPart[] = [];
  let last = 0;
  for (const match of content.matchAll(MENTION_RE)) {
    const start = match.index ?? 0;
    if (start > last) parts.push({ kind: "text", text: content.slice(last, start) });
    parts.push({ kind: ALL_RE.test(match[0]) ? "all" : "mention", text: match[0] });
    last = start + match[0].length;
  }
  if (last < content.length) parts.push({ kind: "text", text: content.slice(last) });
  return parts;
}

// ── Gợi ý khi gõ @ (ô soạn tin) ──────────────────────────────────────────────────────────────────────────────────────
// Trước đây: chữ sau @ chỉ nhận a-z (gõ "@Đ" là tắt gợi ý) và so chuỗi CÓ dấu → "@dat" không ra "Lê Quốc Đạt".
// Giờ: bỏ dấu (đ → d), khớp ĐẦU bất kỳ chữ nào trong tên (họ / tên đệm / tên), hoặc gõ liền "quocdat".

/** Chữ đang gõ sau @ ở cuối đoạn trước con trỏ; null = không đang nhắc tên (không có @, @ giữa chữ như email, đã gõ cách). */
export function mentionQuery(textBeforeCursor: string): string | null {
  const match = textBeforeCursor.match(/(?<![\p{L}\p{M}\p{N}_])@([\p{L}\p{M}\p{N}_.]*)$/u);
  return match ? match[1] : null;
}

/** Lọc + xếp người để gợi ý: tên (chữ cuối) khớp trước, rồi họ / tên đệm, rồi khớp khi gõ liền. Giữ thứ tự gốc trong cùng hạng. */
export function searchMentionUsers<T extends { name: string | null }>(users: readonly T[], query: string): T[] {
  const q = normalizeSearch(query).replace(/\s+/g, "");
  const ranked: { user: T; rank: number }[] = [];
  for (const user of users) {
    if (!user.name) continue;
    const words = normalizeSearch(user.name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const rank = mentionRank(words, q);
    if (rank !== null) ranked.push({ user, rank });
  }
  return ranked.sort((a, b) => a.rank - b.rank).map((r) => r.user);
}

function mentionRank(words: readonly string[], q: string): number | null {
  if (!q) return 0;
  if (words[words.length - 1]?.startsWith(q)) return 0;
  if (words.some((w) => w.startsWith(q))) return 1;
  if (words.join("").includes(q)) return 2;
  return null;
}
