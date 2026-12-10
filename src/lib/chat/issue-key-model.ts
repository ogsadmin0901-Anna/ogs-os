// Mã việc trong tin chat → link mở việc (OGS-37). THUẦN — dùng ở chat-format.tsx (hiển thị) + actions/chat-issue-links.ts (mở việc).
// Test: issue-key-model.test.ts.
// Hai dạng mã có thật trong Ogs OS:
//   - Mã theo space "<MÃSPACE>-<số>" (khoá hệ thống, vd OGS-73) — chỉ nhận khi mã space có thật (danh sách `knownKeys`).
//   - Mã TASK-#### toàn hệ thống (OGS-35, vd TASK-0042).
// Chữ HOA, có ranh giới từ (không dính chữ / số / "-" / "_" hai bên). Bỏ số 0 đứng đầu khi mở (OGS-0073 → OGS-73; TASK-42 → TASK-0042).
// Không nhận trong URL (chat-format tách link trước) hay khối code (`…` / ```…```).

import { formatTaskCode } from "@/lib/work-item-task-code";

export const TASK_KEY = "TASK";

/** Mã việc đã chuẩn hoá. kind "task" → tra cột taskCode; "space" → tra (Space.key, taskNumber). */
export type IssueRef =
  | { kind: "task"; code: string; number: number }
  | { kind: "space"; code: string; key: string; number: number };

const ISSUE_RE = /(?<![\p{L}\p{M}\p{N}_-])([A-Z][A-Z0-9]{0,9})-(\d{1,9})(?![\p{L}\p{M}\p{N}_]|-[\p{L}\p{M}\p{N}])/gu;
const SINGLE_RE = /^([A-Z][A-Z0-9]{0,9})-(\d{1,9})$/;

function toRef(key: string, digits: string): IssueRef | null {
  const number = Number(digits);
  if (!Number.isSafeInteger(number) || number <= 0) return null;
  if (key === TASK_KEY) return { kind: "task", code: formatTaskCode(number), number };
  return { kind: "space", code: `${key}-${number}`, key, number };
}

/** "OGS-0073" → OGS-73; "TASK-42" → TASK-0042. Chữ thường / có khoảng trắng / số 0 → null. Không kiểm space có thật. */
export function parseIssueCode(raw: string): IssueRef | null {
  const m = SINGLE_RE.exec((raw ?? "").trim());
  return m ? toRef(m[1], m[2]) : null;
}

export type IssuePart = { kind: "text"; text: string } | { kind: "issue"; text: string; code: string };

/**
 * Tách mã việc trong đoạn chữ thuần (đã bỏ URL). `knownKeys` = mã space có thật (chữ hoa); TASK luôn nhận. Mã không có thật → chữ.
 */
export function splitIssueKeys(text: string, knownKeys: ReadonlySet<string>): IssuePart[] {
  const parts: IssuePart[] = [];
  let last = 0;
  for (const match of text.matchAll(ISSUE_RE)) {
    const key = match[1];
    if (key !== TASK_KEY && !knownKeys.has(key)) continue;
    const ref = toRef(key, match[2]);
    if (!ref) continue;
    const start = match.index ?? 0;
    if (start > last) parts.push({ kind: "text", text: text.slice(last, start) });
    parts.push({ kind: "issue", text: match[0], code: ref.code });
    last = start + match[0].length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts.length > 0 ? parts : [{ kind: "text", text }];
}

export interface CodeSegment {
  text: string;
  /** Nằm trong khối code (`…` hoặc ```…```) — không nhận mã việc. */
  code: boolean;
}

const CODE_RE = /```[\s\S]*?```|`[^`\n]+`/g;

/** Tách nội dung tin thành đoạn thường / đoạn code (giữ nguyên dấu `). */
export function splitCodeSegments(content: string): CodeSegment[] {
  const out: CodeSegment[] = [];
  let last = 0;
  for (const match of content.matchAll(CODE_RE)) {
    const start = match.index ?? 0;
    if (start > last) out.push({ text: content.slice(last, start), code: false });
    out.push({ text: match[0], code: true });
    last = start + match[0].length;
  }
  if (last < content.length) out.push({ text: content.slice(last), code: false });
  return out;
}

/** Link mở việc theo mã (trang /chat/item/<mã> — mở tab mới / bấm giữ Ctrl). */
export const issueOpenHref = (code: string) => `/chat/item/${encodeURIComponent(code)}`;
