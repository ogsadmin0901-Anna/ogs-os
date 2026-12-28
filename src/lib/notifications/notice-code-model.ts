// OGS-331 — chặn chung lúc lưu thông báo: chữ dạng KEY-số (khoá theo space, vd OGS-310, CRM-12) trong tiêu đề / nội dung đổi sang mã
// người dùng thấy (TASK-####; việc con "TASK-<cha> › <tên việc con>"; không có mã TASK → tên việc). THUẦN — có test
// (notice-code-model.test.ts); phần tra DB ở src/lib/notify.ts.
// Luật: chỉ đổi khi tìm ra việc (nơi gọi chỉ đưa vào `found` những mã đã tra thấy); không đổi trong link / URL / đường dẫn; mã TASK giữ
// nguyên. Không bao giờ để lại KEY-số của việc đã tìm ra.

import { userTaskLabel, type UserTaskParts } from "@/lib/work-item-task-code";

/** 1 mã KEY-số tìm thấy trong chữ (ngoài link). `code` = "KEY-n" đã bỏ số 0 đứng đầu. */
export interface SpaceCodeHit {
  key: string;
  number: number;
  code: string;
  start: number;
  end: number;
}

// Cùng dạng mã với chat (src/lib/chat/issue-key-model.ts): chữ HOA, có ranh giới từ; đứng sau "/" (nhánh ai/OGS-12, đường dẫn) → không nhận.
const SPACE_CODE_RE = /(?<![\p{L}\p{M}\p{N}_\-/])([A-Z][A-Z0-9]{0,9})-(\d{1,9})(?![\p{L}\p{M}\p{N}_/]|-[\p{L}\p{M}\p{N}])/gu;
// Link: http(s)://…, www.…, đường dẫn bắt đầu bằng "/" (đầu chữ, sau khoảng trắng hoặc ( [ < " ').
const LINK_RE = /(?:[a-z][a-z0-9+.-]*:\/\/|www\.)\S+|(?<![^\s(\[<"'])\/\S+/giu;

const TASK_KEY = "TASK";

function linkSpans(text: string): [number, number][] {
  return [...text.matchAll(LINK_RE)].map((m) => [m.index ?? 0, (m.index ?? 0) + m[0].length]);
}

/** Mọi mã KEY-số trong chữ, bỏ mã TASK và mã nằm trong link. */
export function findSpaceCodes(text: string): SpaceCodeHit[] {
  if (!text) return [];
  const links = linkSpans(text);
  const hits: SpaceCodeHit[] = [];
  for (const m of text.matchAll(SPACE_CODE_RE)) {
    const key = m[1];
    const number = Number(m[2]);
    if (key === TASK_KEY || !Number.isSafeInteger(number) || number <= 0) continue;
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (links.some(([a, b]) => start >= a && start < b)) continue;
    hits.push({ key, number, code: `${key}-${number}`, start, end });
  }
  return hits;
}

/**
 * Chữ thay cho 1 mã. `rest` = chữ ngay sau mã. Việc thường có mã TASK → chỉ mã. Việc con → "TASK-<cha> › <tên>" (tên đã đứng ngay sau
 * mã thì chỉ "TASK-<cha> ›"). Không có mã TASK → tên việc (tên đã đứng ngay sau thì bỏ mã).
 */
function replacementFor(p: UserTaskParts, rest: string): { text: string; eatSpace: boolean } {
  const nameFollows = !!p.name && rest.replace(/^\s+/, "").startsWith(p.name);
  if (p.code && !p.sub) return { text: p.code, eatSpace: false };
  if (p.code) return { text: nameFollows ? `${p.code} ›` : userTaskLabel(p), eatSpace: false };
  return nameFollows ? { text: "", eatSpace: true } : { text: p.name, eatSpace: false };
}

/**
 * Phần được chèn cho 1 người nhận (review OGS-331): người nhận xem được việc → đủ mã + tên. Không xem được → không lộ tên việc: có mã
 * TASK thì chỉ mã (việc con: chỉ mã việc cha), không có mã TASK → null (để nguyên chữ như mã không tìm ra).
 */
export function partsForRecipient(p: UserTaskParts, visible: boolean): UserTaskParts | null {
  if (visible) return p;
  return p.code ? { code: p.code, name: "", sub: false } : null;
}

/** Đổi mọi mã KEY-số đã tìm ra (`found`: "KEY-n" → phần hiện cho người dùng); mã không có trong `found` để nguyên. */
export function rewriteSpaceCodes(text: string, found: ReadonlyMap<string, UserTaskParts>): string {
  const hits = findSpaceCodes(text).filter((h) => found.has(h.code));
  if (hits.length === 0) return text;
  let out = "";
  let last = 0;
  for (const h of hits) {
    if (h.start < last) continue;
    const rest = text.slice(h.end);
    const r = replacementFor(found.get(h.code)!, rest);
    out += text.slice(last, h.start) + r.text;
    last = h.end;
    if (r.eatSpace) last += rest.length - rest.replace(/^\s+/, "").length;
  }
  return out + text.slice(last);
}
