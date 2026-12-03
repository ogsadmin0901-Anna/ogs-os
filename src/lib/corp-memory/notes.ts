// Bộ nhớ công ty — agent GHI ngữ cảnh làm việc (spec § "Bổ sung 2026-11-18"). THUẦN, có test notes.test.ts.
// POST /api/agent/v1/memory/notes { task, kind, title, contentMd } → thư mục dự án chứa việc → "<Sản phẩm>/Theo space/<space của việc>"
// → thư mục space của việc dưới "Theo space" (visibility.ts routeNoteTarget — owner 2026-11-21; không bao giờ thư mục sản phẩm trần / gốc
// công ty), file theo kind (NOTE_FILE). Mỗi việc 1 mục "## <mã> <tên việc> — <title>" + dòng "_<Loại> · <vai> · <ngày>_": ghi lại cùng task +
// kind → THAY mục cũ (không nhân bản), mục mới lên đầu; phần người sửa tay ngoài mục đó giữ nguyên. File > 40 000 ký tự → mục cũ nhất
// (cuối file) chuyển sang "Lưu trữ/<tên file>"; file chính giữ ở CUỐI mục "## Tóm gọn phần đã cất" — mỗi mục đã cất 1 dòng (spec
// docs/superpowers/specs/2026-11-23-apk-reuse-and-archive-digest-design.md § B). Ghi DB: src/lib/corp-memory/agent.ts + note-write.ts.

import { demoteHeadings, vnDateLabel } from "@/lib/corp-memory/import-format";
import { ARCHIVE_FOLDER_NAME, MEMORY_LIMITS, truncateText } from "@/lib/corp-memory/model";

/** summary = "Tổng kết việc" Agent PO viết 1 lần khi việc dây chuyền Xong (lib/agent/summary-queue.ts). */
export const NOTE_KINDS = ["spec", "decision", "code", "review", "test", "research", "summary"] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];

export const NOTE_LIMITS = { title: 120, content: 3000 } as const;
/** File ghi chú dài hơn → chuyển mục cũ nhất sang Lưu trữ. */
export const NOTE_ARCHIVE_THRESHOLD = 40_000;
/** Ghi chú / bot / giờ. */
export const NOTE_RATE_PER_HOUR = 30;

/** Tên loại trên dòng "_<Loại> · vai · ngày_" — cũng là chỗ nhận ra mục của loại nào (spec + decision chung 1 file). */
export const NOTE_KIND_LABEL: Readonly<Record<NoteKind, string>> = {
  spec: "Spec",
  decision: "Quyết định",
  code: "Code",
  review: "Review",
  test: "Kiểm thử",
  research: "Nghiên cứu",
  summary: "Tổng kết",
};

interface NoteFile {
  slug: string;
  name: string;
}

const SPEC_FILE: NoteFile = { slug: "spec", name: "Spec & quyết định.md" };
const CODE_FILE: NoteFile = { slug: "code", name: "Code & kiến trúc.md" };

export const NOTE_FILE: Readonly<Record<NoteKind, NoteFile>> = {
  spec: SPEC_FILE,
  decision: SPEC_FILE,
  code: CODE_FILE,
  review: CODE_FILE,
  test: { slug: "test", name: "Kiểm thử.md" },
  research: { slug: "research", name: "Nghiên cứu.md" },
  summary: { slug: "summary", name: "Tổng kết việc.md" },
};

/** Khoá nạp (sourceRef, source "agent") của file ghi chú trong 1 thư mục — và của file lưu trữ đi kèm. */
export function noteFileKey(folderId: string, kind: NoteKind, archive = false): string {
  return `${archive ? "archive" : "note"}:${folderId}:${NOTE_FILE[kind].slug}`;
}

export function isNoteKind(value: unknown): value is NoteKind {
  return typeof value === "string" && (NOTE_KINDS as readonly string[]).includes(value);
}

export interface NoteInput {
  task: string;
  kind: NoteKind;
  title: string;
  contentMd: string;
}

const TASK_CODE = /^[A-Z][A-Z0-9]*-\d+$/;

/** Body bot gửi → NoteInput đã làm sạch, hoặc câu lỗi (API trả 400). */
export function parseNoteInput(raw: unknown): { ok: true; value: NoteInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "Body phải là object { task, kind, title, contentMd }" };
  const b = raw as Record<string, unknown>;
  const task = typeof b.task === "string" ? b.task.trim().toUpperCase() : "";
  if (!TASK_CODE.test(task)) return { ok: false, error: '"task" phải là mã việc dạng KEY-12' };
  if (!isNoteKind(b.kind)) return { ok: false, error: `"kind" phải là một trong: ${NOTE_KINDS.join(", ")}` };
  const title = typeof b.title === "string" ? b.title.replace(/\s+/g, " ").trim() : "";
  if (!title) return { ok: false, error: '"title" không được trống' };
  if (title.length > NOTE_LIMITS.title) return { ok: false, error: `"title" tối đa ${NOTE_LIMITS.title} ký tự` };
  const contentMd = typeof b.contentMd === "string" ? b.contentMd.replace(/\r\n?/g, "\n").trim() : "";
  if (!contentMd) return { ok: false, error: '"contentMd" không được trống' };
  if (contentMd.length > NOTE_LIMITS.content) return { ok: false, error: `"contentMd" tối đa ${NOTE_LIMITS.content} ký tự` };
  return { ok: true, value: { task, kind: b.kind, title, contentMd } };
}

const oneLine = (text: string): string => text.replace(/[\s_]+/g, " ").trim();

export function buildNoteSection(n: { code: string; taskTitle: string; kind: NoteKind; title: string; contentMd: string; role: string; date: Date }): string {
  const heading = `## ${n.code} ${oneLine(n.taskTitle)} — ${oneLine(n.title)}`;
  const meta = `_${NOTE_KIND_LABEL[n.kind]} · ${oneLine(n.role) || "agent"} · ${vnDateLabel(n.date)}_`;
  return `${heading}\n${meta}\n\n${demoteHeadings(n.contentMd)}`;
}

/** Tách file theo dòng "## " (ngoài khối code): phần đầu file + các mục (đã cắt khoảng trắng 2 đầu). */
export function splitSections(markdown: string): { preamble: string; sections: string[] } {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const pre: string[] = [];
  const sections: string[][] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence && /^## /.test(line)) sections.push([line]);
    else if (sections.length > 0) sections[sections.length - 1].push(line);
    else pre.push(line);
  }
  return { preamble: pre.join("\n").trim(), sections: sections.map((s) => s.join("\n").trim()) };
}

function joinSections(preamble: string, sections: readonly string[]): string {
  return `${[preamble, ...sections].filter(Boolean).join("\n\n")}\n`;
}

/** Mục là của việc `code` + loại `kind`: tiêu đề "## <code> …" và dòng đầu sau tiêu đề bắt đầu "_<Loại> ·". */
function sectionMatches(section: string, code: string, kind: NoteKind): boolean {
  const [heading, ...rest] = section.split("\n");
  if (heading !== `## ${code}` && !heading.startsWith(`## ${code} `)) return false;
  const meta = rest.find((l) => l.trim() !== "")?.trim() ?? "";
  return meta.startsWith(`_${NOTE_KIND_LABEL[kind]} ·`);
}

const fileStem = (fileName: string): string => fileName.replace(/\.md$/i, "");

/**
 * Ghi 1 mục vào file ghi chú: bỏ mục cũ cùng việc + loại, mục mới lên đầu (sau phần đầu file). Dài hơn `threshold` → chuyển mục cuối
 * (cũ nhất) ra `archived` (thứ tự trong file: mới → cũ) tới khi vừa, luôn giữ ít nhất mục vừa ghi. Mỗi mục chuyển đi thêm 1 dòng vào
 * mục "## Tóm gọn phần đã cất" (luôn ở cuối file, không bao giờ bị chuyển, không tính là mục của việc nào).
 */
export function applyAgentNote(
  markdown: string,
  section: string,
  target: { code: string; kind: NoteKind; fileName: string },
  threshold: number = NOTE_ARCHIVE_THRESHOLD,
): { content: string; archived: string[] } {
  const parsed = splitSections(markdown);
  const { digestLines, rest } = takeDigest(parsed.sections);
  const preamble =
    parsed.preamble ||
    (rest.length === 0 && digestLines === null
      ? `# ${fileStem(target.fileName)}\n\nAgent ghi lại khi làm việc — mỗi việc 1 mục, mới nhất ở trên. Người sửa tay được.`
      : "");
  const sections = [section.trim(), ...rest.filter((s) => !sectionMatches(s, target.code, target.kind))];
  const archived: string[] = [];
  let digest = digestLines === null ? null : buildDigestSection(digestLines);
  const withDigest = () => (digest === null ? sections : [...sections, digest]);
  while (sections.length > 1 && joinSections(preamble, withDigest()).length > threshold) {
    archived.unshift(sections.pop() as string);
    digest = buildDigestSection(mergeDigestLines(digestLines ?? [], archived.map((s) => archiveDigestLine(s, target.fileName))));
  }
  return { content: joinSections(preamble, withDigest()), archived };
}

// ---------- Tóm gọn phần đã cất ----------

export const ARCHIVE_DIGEST_HEADING = "## Tóm gọn phần đã cất";
/** Cả mục tóm gọn (tiêu đề + dòng) tối đa — quá thì bỏ dòng cũ nhất (cuối). */
export const ARCHIVE_DIGEST_MAX_CHARS = 6000;
/** "Ý đầu tiên" của mục đã cất, tối đa. */
export const ARCHIVE_DIGEST_IDEA_MAX = 160;
const DIGEST_INTRO = `_Mỗi mục đã chuyển sang ${ARCHIVE_FOLDER_NAME} 1 dòng, mới nhất ở trên — cần chi tiết thì mở file trong ${ARCHIVE_FOLDER_NAME}._`;
const SECTION_CODE = /^([A-Z][A-Z0-9]*-\d+)(?:\s|$)/;

export function isDigestSection(section: string): boolean {
  return section.split("\n")[0].trim() === ARCHIVE_DIGEST_HEADING;
}

/** Tách mục tóm gọn ra khỏi danh sách mục: dòng "- …" của mọi mục tóm gọn (null = file chưa có mục này) + các mục còn lại. */
function takeDigest(sections: readonly string[]): { digestLines: string[] | null; rest: string[] } {
  const digests = sections.filter(isDigestSection);
  const rest = sections.filter((s) => !isDigestSection(s));
  if (digests.length === 0) return { digestLines: null, rest };
  const lines = digests.flatMap((d) => d.split("\n").slice(1).map((l) => l.trim()).filter((l) => l.startsWith("- ")));
  return { digestLines: lines, rest };
}

/**
 * Ý đầu tiên của mục: dòng nội dung đầu tiên (bỏ dòng "_Loại · vai · ngày_", khối code, đường kẻ, dấu danh sách / định dạng); chỉ có
 * tiêu đề con → tiêu đề con đầu tiên.
 */
function firstIdea(body: readonly string[]): string {
  let inFence = false;
  let firstHeading = "";
  for (const raw of body) {
    const line = raw.trim();
    if (/^(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || line === "" || /^_.*_$/.test(line) || /^(---+|\*\*\*+|___+)$/.test(line)) continue;
    if (/^#+\s/.test(line)) {
      firstHeading ||= line.replace(/^#+\s+/, "").replace(/[*`]+/g, "").replace(/\s+/g, " ").trim();
      continue;
    }
    const text = line
      .replace(/^>\s*/, "")
      .replace(/^([-*+]|\d+[.)])\s+/, "")
      .replace(/^\[[ xX]\]\s+/, "")
      .replace(/[*`]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    // Dòng chỉ là nhãn ("**Yêu cầu gốc:**", "Đã làm:") → bỏ, lấy dòng sau.
    if (text && !(text.endsWith(":") && text.length <= 40)) return text;
  }
  return firstHeading;
}

/** Khoá chống lặp của 1 dòng / 1 mục: mã việc nếu tiêu đề bắt đầu bằng mã, không thì cả tiêu đề. */
function digestKey(label: string): string {
  return SECTION_CODE.exec(label)?.[1] ?? label;
}

/** Nhãn (mã + tên việc) trong dòng tóm gọn tối đa chừng này ký tự. */
export const ARCHIVE_DIGEST_LABEL_MAX = 90;

const ARCHIVE_REF = (fileName: string) => ` (đủ ở ${ARCHIVE_FOLDER_NAME}/${fileName})`;

/**
 * 1 dòng tóm gọn cho 1 mục đã cất: "- <mã> <tên việc> — <ý đầu tiên ≤ 160 ký tự> (đủ ở Lưu trữ/<tên file>)". Tiêu đề agent
 * "## <mã> <tên việc> — <tiêu đề ghi chú>" → bỏ phần tiêu đề ghi chú; mục người viết (tiêu đề lạ) → giữ cả tiêu đề. Mục trống nội dung
 * → ý = tiêu đề ghi chú.
 */
export function archiveDigestLine(section: string, fileName: string): string {
  const [headingLine, ...body] = section.trim().split("\n");
  const heading = headingLine.replace(/^##\s+/, "").replace(/\s+/g, " ").trim();
  // Tiêu đề agent: "<mã> <tên việc> — <loại?> — <tiêu đề ghi chú>" → nhãn = phần đầu; ý = tiêu đề ghi chú (agent tự tóm 1 câu) —
  // không có thì dòng nội dung đầu tiên.
  const parts = SECTION_CODE.test(heading) ? heading.split(" — ").map((p) => p.trim()) : [heading];
  // Tên việc dài (cả đoạn yêu cầu làm tiêu đề) → cắt gọn; mã việc ở đầu nên khoá chống lặp không đổi.
  const label = truncateText(parts[0] ?? heading, ARCHIVE_DIGEST_LABEL_MAX);
  const noteTitle = parts.length >= 2 ? (parts[parts.length - 1] ?? "") : "";
  const idea = truncateText(noteTitle || firstIdea(body), ARCHIVE_DIGEST_IDEA_MAX);
  return `- ${label}${idea ? ` — ${idea}` : ""}${ARCHIVE_REF(fileName)}`;
}

/** Khoá của 1 dòng tóm gọn đã có (phần trước " — " đầu tiên, hoặc trước "(đủ ở …)"). */
function lineKey(line: string): string {
  const text = line.replace(/^-\s+/, "");
  const dash = text.indexOf(" — ");
  const label = dash >= 0 ? text.slice(0, dash) : text.replace(/\s*\(đủ ở [^)]*\)\s*$/, "");
  return digestKey(label.trim());
}

/**
 * Gộp dòng mới (mới → cũ) lên trên dòng đã có: không lặp theo mã việc (mục không mã: theo tiêu đề) — dòng mới thắng; cả mục tóm gọn
 * ≤ ARCHIVE_DIGEST_MAX_CHARS (bỏ dòng cuối = cũ nhất). Giữ ít nhất 1 dòng.
 */
export function mergeDigestLines(existing: readonly string[], fresh: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of [...fresh, ...existing]) {
    const key = lineKey(line);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  while (out.length > 1 && buildDigestSection(out).length > ARCHIVE_DIGEST_MAX_CHARS) out.pop();
  return out;
}

export function buildDigestSection(lines: readonly string[]): string {
  return [ARCHIVE_DIGEST_HEADING, DIGEST_INTRO, "", ...lines].join("\n");
}

/** Dòng tóm gọn cho mọi mục của 1 file lưu trữ (thứ tự trong file: mới → cũ). */
export function archiveDigestLines(archiveMd: string, fileName: string): string[] {
  return splitSections(archiveMd)
    .sections.filter((s) => !isDigestSection(s))
    .map((s) => archiveDigestLine(s, fileName));
}

/**
 * Gộp `fresh` vào mục tóm gọn của file chính và đặt mục đó ở cuối file. Không đổi gì (mục giống hệt, đã ở cuối, hoặc không có dòng nào
 * và file chưa có mục) → trả nguyên `markdown` (chạy bù chạy lại không ghi).
 */
export function withArchiveDigest(markdown: string, fresh: readonly string[]): string {
  const parsed = splitSections(markdown);
  const { digestLines, rest } = takeDigest(parsed.sections);
  if (digestLines === null && fresh.length === 0) return markdown;
  const digest = buildDigestSection(mergeDigestLines(digestLines ?? [], fresh));
  const digests = parsed.sections.filter(isDigestSection);
  if (digests.length === 1 && digests[0] === digest && isDigestSection(parsed.sections[parsed.sections.length - 1])) return markdown;
  return joinSections(parsed.preamble, [...rest, digest]);
}

/** Thêm mục chuyển từ file chính lên đầu file lưu trữ (chúng mới hơn các mục đã lưu trữ trước đó). */
export function mergeIntoArchive(archiveMd: string, moved: readonly string[], fileName: string): string {
  const parsed = splitSections(archiveMd);
  const preamble =
    parsed.preamble || `# Lưu trữ — ${fileStem(fileName)}\n\nMục cũ chuyển từ "${fileName}" khi file dài quá. Agent không nạp mặc định, vẫn mở đọc được.`;
  return joinSections(preamble, [...moved.map((s) => s.trim()), ...parsed.sections]);
}

/**
 * Mã việc đã có mục loại `kind` trong file ghi chú (tiêu đề "## <mã> …" + dòng "_<Loại> · vai · dd/mm/yyyy_") → ngày ghi "yyyy-mm-dd"
 * (dòng loại không có ngày đọc được → null). Hàng "Tổng kết" bỏ việc đã có tổng kết (và viết lại khi việc Xong lại SAU ngày đó).
 */
export function noteSectionDates(markdown: string, kind: NoteKind): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const section of splitSections(markdown).sections) {
    const code = /^## ([A-Z][A-Z0-9]*-\d+)(?:\s|$)/.exec(section)?.[1];
    if (!code || !sectionMatches(section, code, kind)) continue;
    const meta = section.split("\n").slice(1).find((l) => l.trim() !== "") ?? "";
    const d = /(\d{2})\/(\d{2})\/(\d{4})_\s*$/.exec(meta.trim());
    const date = d ? `${d[3]}-${d[2]}-${d[1]}` : null;
    const prev = out.get(code);
    // Cùng mã 2 mục (người chép tay): giữ ngày mới hơn.
    if (prev === undefined || (date !== null && (prev === null || date > prev))) out.set(code, date);
  }
  return out;
}

/** Tóm tắt file ghi chú = tiêu đề 3 mục mới nhất. */
export function notesSummary(markdown: string): string {
  const heads = splitSections(markdown)
    .sections.filter((s) => !isDigestSection(s))
    .slice(0, 3)
    .map((s) => s.split("\n")[0].replace(/^##\s+/, "").trim())
    .filter(Boolean);
  return heads.length === 0 ? "" : truncateText(`Mới nhất: ${heads.join("; ")}`, MEMORY_LIMITS.summary);
}
