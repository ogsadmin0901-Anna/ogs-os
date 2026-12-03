// Trang Training (Users → Agent AI → Training): tách file Markdown nhập kiến thức thành từng mục. THUẦN — có test (import.test.ts).
//
// Định dạng (docs/superpowers/plans/2026-11-10-training-agent.md — "Định dạng file nhập"):
//  - Mỗi mục bắt đầu bằng dòng `## ` + tiêu đề. Trước tiêu đề có thể có nhãn ngoặc vuông: `[Luôn đưa]` → pinned; loại `[Quyết định]`,
//    `[Quy ước]`, `[Bài học]`, `[Sở thích]`, `[Thuật ngữ]`, `[Ghi chú]` (không có → loại mặc định khi nhập).
//  - Dòng đầu nội dung dạng `> …` = tóm tắt. Ghi chú `<!-- … -->` bị bỏ qua.
//  - Đoạn trước `##` đầu tiên = 1 mục riêng (tiêu đề = dòng đầu), trừ khi chỉ có ghi chú / dòng trống. Không có `##` nào = 1 mục.
//  - `##` nằm trong khối code (```) không tách mục; `###` trở xuống là nội dung.

import { findSecret, MEMORY_LIMITS, titleKey, type MemoryKind } from "@/lib/agent/memory-model";

export interface ImportDraft {
  title: string;
  summary: string | null;
  content: string;
  /** null = không có nhãn loại → dùng loại mặc định chọn lúc nhập. */
  kind: MemoryKind | null;
  /** Nhãn [Luôn đưa]. */
  pinned: boolean;
}

export interface DuplicateTitle {
  /** Tiêu đề (bản xuất hiện đầu tiên). */
  title: string;
  /** Vị trí các mục trùng trong danh sách. */
  indexes: number[];
}

export interface ParsedHeading {
  title: string;
  kind: MemoryKind | null;
  pinned: boolean;
}

/** Nhãn (đã bỏ dấu, chữ thường) → loại. */
const KIND_LABELS: Readonly<Record<string, MemoryKind>> = {
  "quyet dinh": "DECISION",
  "quy uoc": "CONVENTION",
  "bai hoc": "LESSON",
  "so thich": "PREFERENCE",
  "thuat ngu": "GLOSSARY",
  "ghi chu": "NOTE",
};
const PINNED_LABEL = "luon dua";

const SECTION_RE = /^ {0,3}##(?:[ \t]+|$)(.*)$/;
const FENCE_RE = /^\s*(```|~~~)/;
const LEADING_LABEL_RE = /^\[([^\]\n]{1,40})\]\s*/;
const RULE_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;

/** Tiêu đề mục: bỏ các nhãn ngoặc vuông đứng đầu mà ta hiểu ([Luôn đưa], loại); gặp nhãn lạ thì dừng (giữ lại trong tiêu đề). */
export function parseHeading(raw: string): ParsedHeading {
  let rest = raw.trim();
  let kind: MemoryKind | null = null;
  let pinned = false;
  for (let m = LEADING_LABEL_RE.exec(rest); m; m = LEADING_LABEL_RE.exec(rest)) {
    const label = titleKey(m[1]);
    if (label === PINNED_LABEL) pinned = true;
    else if (KIND_LABELS[label]) kind ??= KIND_LABELS[label];
    else break;
    rest = rest.slice(m[0].length);
  }
  return { title: rest.replace(/\s+/g, " ").trim(), kind, pinned };
}

/** Bỏ ghi chú HTML (kể cả nhiều dòng); ghi chú chưa đóng = bỏ tới hết file (như trình duyệt). */
function stripComments(md: string): string {
  return md.replace(/<!--[\s\S]*?(?:-->|$)/g, "");
}

/** Bỏ dòng trống đầu / cuối và đường kẻ ngang (---) ở cuối mục. */
function trimLines(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start].trim() === "") start++;
  while (end > start && (lines[end - 1].trim() === "" || RULE_RE.test(lines[end - 1]))) end--;
  return lines.slice(start, end);
}

function toDraft(heading: ParsedHeading, body: string[]): ImportDraft {
  const lines = trimLines(body);
  let summary: string | null = null;
  if (lines.length > 0 && lines[0].trimStart().startsWith(">")) {
    summary = lines[0].trimStart().replace(/^>\s?/, "").trim() || null;
    lines.shift();
  }
  const content = trimLines(lines)
    .map((l) => l.replace(/\s+$/, ""))
    .join("\n");
  return { title: heading.title, summary, content, kind: heading.kind, pinned: heading.pinned };
}

/** Tách văn bản Markdown thành các mục kiến thức (xem đầu file). */
export function splitMarkdown(md: string): ImportDraft[] {
  const lines = stripComments(md.replace(/\r\n?/g, "\n")).split("\n");
  const sections: { heading: string | null; body: string[] }[] = [{ heading: null, body: [] }];
  let inFence = false;
  for (const line of lines) {
    if (FENCE_RE.test(line)) inFence = !inFence;
    const m = inFence ? null : SECTION_RE.exec(line);
    if (m) sections.push({ heading: m[1].replace(/(?:^|\s+)#+\s*$/, ""), body: [] });
    else sections[sections.length - 1].body.push(line);
  }

  const drafts: ImportDraft[] = [];
  for (const section of sections) {
    if (section.heading !== null) {
      drafts.push(toDraft(parseHeading(section.heading), section.body));
      continue;
    }
    // Đoạn trước tiêu đề `##` đầu tiên: tiêu đề = dòng đầu (bỏ dấu # của tiêu đề Markdown), phần còn lại = nội dung.
    const body = trimLines(section.body);
    if (body.length === 0) continue;
    const first = body[0].replace(/^\s*#{1,6}\s*/, "");
    drafts.push(toDraft(parseHeading(first), body.slice(1)));
  }
  return drafts;
}

/** Nhóm các mục trùng tiêu đề (bỏ dấu, không phân biệt hoa thường / khoảng trắng). Tiêu đề trống không tính. */
export function duplicateTitles(drafts: ReadonlyArray<Pick<ImportDraft, "title">>): DuplicateTitle[] {
  const groups = new Map<string, DuplicateTitle>();
  drafts.forEach((d, i) => {
    const key = titleKey(d.title);
    if (!key) return;
    const group = groups.get(key);
    if (group) group.indexes.push(i);
    else groups.set(key, { title: d.title, indexes: [i] });
  });
  return [...groups.values()].filter((g) => g.indexes.length > 1);
}

/** Lỗi của 1 mục (rỗng = lưu được): thiếu / quá dài, có vẻ chứa token / mật khẩu. */
export function draftIssues(draft: Pick<ImportDraft, "title" | "summary" | "content">): string[] {
  const issues: string[] = [];
  const title = draft.title.trim();
  const summary = draft.summary?.trim() ?? "";
  const content = draft.content.trim();
  if (!title) issues.push("Thiếu tiêu đề");
  else if (title.length > MEMORY_LIMITS.title) issues.push(`Tiêu đề dài quá ${MEMORY_LIMITS.title} ký tự`);
  if (summary.length > MEMORY_LIMITS.summary) issues.push(`Tóm tắt dài quá ${MEMORY_LIMITS.summary} ký tự`);
  if (!content) issues.push("Chưa có nội dung");
  else if (content.length > MEMORY_LIMITS.content) issues.push(`Nội dung dài quá ${MEMORY_LIMITS.content} ký tự — tách thành nhiều mục`);
  const secret = findSecret([title, summary, content].join("\n"));
  if (secret) issues.push(`Có vẻ chứa ${secret} — xoá trước khi lưu`);
  return issues;
}
