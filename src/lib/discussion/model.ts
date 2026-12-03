// Phiên trao đổi với Claude → US → Discovery: luật THUẦN (có test model.test.ts), dùng chung lõi server + MCP + giao diện.
// Spec: docs/superpowers/specs/2026-11-23-voice-discussion-discovery-design.md. Không import db / server-only.

import { ActionError } from "@/lib/action-error";
import {
  DISCUSSION_LIMITS,
  DISCUSSION_PRIORITIES,
  type DiscoveryKind,
  type DiscussionPriority,
  type DiscussionStoryInput,
  type DiscussionStoryStatus,
} from "@/lib/discussion/types";

// ---------- Kiểm đầu vào ----------

export interface DiscussionContentInput {
  title: unknown;
  summary: unknown;
  stories: unknown;
}

export interface ValidDiscussionContent {
  title: string;
  summary: string;
  stories: DiscussionStoryInput[];
}

/** Gộp khoảng trắng trong 1 dòng (tiêu đề, tiêu chí). */
const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();
/** Giữ xuống dòng, bỏ khoảng trắng thừa 2 đầu + \r. */
const multiLine = (s: string): string => s.replace(/\r\n?/g, "\n").trim();

function text(value: unknown, label: string, max: number, opts: { multiline?: boolean; required?: boolean } = {}): string {
  const raw = value === undefined || value === null ? "" : value;
  if (typeof raw !== "string") throw new ActionError(`${label} phải là chữ`);
  const s = opts.multiline ? multiLine(raw) : oneLine(raw);
  if (opts.required !== false && !s) throw new ActionError(`${label} còn trống`);
  if ([...s].length > max) throw new ActionError(`${label} dài quá ${max.toLocaleString("vi-VN")} ký tự`);
  return s;
}

export function parsePriority(value: unknown, label = "Độ ưu tiên"): DiscussionPriority {
  if (value === undefined || value === null || value === "") return "MEDIUM";
  const s = typeof value === "string" ? value.trim().toUpperCase() : "";
  const hit = DISCUSSION_PRIORITIES.find((p) => p === s);
  if (!hit) throw new ActionError(`${label} chỉ nhận ${DISCUSSION_PRIORITIES.join(", ")}`);
  return hit;
}

export function parseAcceptance(value: unknown, label = "Tiêu chí chấp nhận"): string[] {
  if (!Array.isArray(value)) throw new ActionError(`${label} phải là danh sách dòng`);
  const lines = value.map((line, i) => text(line, `${label} dòng ${i + 1}`, DISCUSSION_LIMITS.acceptanceItem, { required: false })).filter(Boolean);
  if (lines.length < DISCUSSION_LIMITS.acceptanceMin) throw new ActionError(`${label}: cần ít nhất ${DISCUSSION_LIMITS.acceptanceMin} dòng`);
  if (lines.length > DISCUSSION_LIMITS.acceptanceMax) throw new ActionError(`${label}: tối đa ${DISCUSSION_LIMITS.acceptanceMax} dòng`);
  return lines;
}

function parseStory(raw: unknown, n: number): DiscussionStoryInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ActionError(`US số ${n} không hợp lệ`);
  const r = raw as Record<string, unknown>;
  return {
    title: text(r.title, `US số ${n}: tiêu đề`, DISCUSSION_LIMITS.title),
    story: text(r.story, `US số ${n}: nội dung`, DISCUSSION_LIMITS.story, { multiline: true }),
    acceptance: parseAcceptance(r.acceptance, `US số ${n}: tiêu chí chấp nhận`),
    priority: parsePriority(r.priority, `US số ${n}: độ ưu tiên`),
  };
}

/** Tiêu đề + tóm tắt + 1..15 US (độ dài theo DISCUSSION_LIMITS). Sai → ActionError (câu đọc được cho người / model). */
export function validateDiscussionContent(input: DiscussionContentInput): ValidDiscussionContent {
  const title = text(input.title, "Tên phiên", DISCUSSION_LIMITS.title);
  const summary = text(input.summary, "Tóm tắt", DISCUSSION_LIMITS.summary, { multiline: true });
  if (!Array.isArray(input.stories) || input.stories.length === 0) throw new ActionError("Cần ít nhất 1 US");
  if (input.stories.length > DISCUSSION_LIMITS.storiesMax) throw new ActionError(`Tối đa ${DISCUSSION_LIMITS.storiesMax} US mỗi phiên`);
  return { title, summary, stories: input.stories.map((s, i) => parseStory(s, i + 1)) };
}

export interface StoryPatch {
  title?: string;
  story?: string;
  acceptance?: string[];
  priority?: DiscussionPriority;
}

/** Sửa tại chỗ 1 US (hộp duyệt): chỉ trường gửi lên, cùng giới hạn như lúc tạo. Không gửi gì → lỗi. */
export function validateStoryPatch(input: Record<string, unknown>): StoryPatch {
  const patch: StoryPatch = {
    ...(input.title !== undefined && { title: text(input.title, "Tiêu đề", DISCUSSION_LIMITS.title) }),
    ...(input.story !== undefined && { story: text(input.story, "Nội dung", DISCUSSION_LIMITS.story, { multiline: true }) }),
    ...(input.acceptance !== undefined && { acceptance: parseAcceptance(input.acceptance) }),
    ...(input.priority !== undefined && { priority: parsePriority(input.priority) }),
  };
  if (Object.keys(patch).length === 0) throw new ActionError("Không có gì để sửa");
  return patch;
}

// ---------- Nơi đưa vào Discovery ----------

/** Space có bảng Feedback → mục Feedback (Idea); space Scrum → mục intake PROPOSED (WorkItem); khác → null (không Discovery được). */
export function discoveryKindFor(space: { type: string; feedbackBoard: boolean }): DiscoveryKind | null {
  if (space.feedbackBoard) return "feedback";
  return space.type === "SCRUM" ? "work_item" : null;
}

export interface SpaceCandidate {
  id: string;
  key: string;
  name: string;
  /** Space có dự án gắn sản phẩm đang bàn. */
  hasProductProject: boolean;
}

export type SpaceChoice =
  | { kind: "ok"; space: SpaceCandidate }
  | { kind: "ask"; options: readonly SpaceCandidate[]; message: string }
  | { kind: "none"; message: string };

/**
 * Space đích khi chỉ có sản phẩm (quyết định 1 của spec): `candidates` = space người nói TẠO ĐƯỢC mục và Discovery được. Có `requestedKey`
 * → đúng space đó (không nằm trong ứng viên → none). Không → ưu tiên space có dự án của sản phẩm; 1 → dùng; nhiều → hỏi lại; 0 → none.
 */
export function chooseTargetSpace(candidates: readonly SpaceCandidate[], productName: string, requestedKey?: string | null): SpaceChoice {
  if (requestedKey) {
    const key = requestedKey.trim().toUpperCase();
    const hit = candidates.find((c) => c.key.toUpperCase() === key);
    return hit
      ? { kind: "ok", space: hit }
      : { kind: "none", message: `Không đưa được vào Discovery của space "${key}" (không có, không Discovery được, hoặc bạn không có quyền tạo mục ở đó)` };
  }
  const preferred = candidates.filter((c) => c.hasProductProject);
  const pool = preferred.length > 0 ? preferred : candidates;
  if (pool.length === 1) return { kind: "ok", space: pool[0] };
  if (pool.length === 0) {
    return { kind: "none", message: `Bạn chưa tạo được mục Discovery ở space nào cho sản phẩm ${productName} — nhờ quản lý space thêm bạn vào space phát triển` };
  }
  const list = pool.map((c) => `${c.key} (${c.name})`).join("; ");
  return {
    kind: "ask",
    options: pool,
    message: `Sản phẩm ${productName} có Discovery ở ${pool.length} space: ${list}. Hỏi người dùng muốn đưa vào space nào rồi gọi lại với space = mã space.`,
  };
}

// ---------- Link + mô tả mục ----------

/** Link mở sẵn hộp duyệt (quyết định 4): trang dự án → tab Discovery; bảng Feedback; Discovery thường. */
export function discussionPath(s: { id: string; spaceId: string; projectId: string | null; feedbackBoard: boolean }): string {
  const q = `discussion=${encodeURIComponent(s.id)}`;
  if (s.projectId) return `/spaces/${s.spaceId}/projects/${s.projectId}?tab=discovery&${q}`;
  return `/spaces/${s.spaceId}/${s.feedbackBoard ? "feedback" : "discovery"}?${q}`;
}

/** Link tuyệt đối khi biết địa chỉ OS (NEXTAUTH_URL), không thì giữ đường dẫn. */
export function absoluteUrl(base: string | null | undefined, path: string): string {
  const root = base?.trim().replace(/\/+$/, "");
  return root ? `${root}${path}` : path;
}

/** Link mục Discovery đã tạo: mục Feedback (mở sẵn mục) / việc. */
export function discoveryItemPath(kind: DiscoveryKind, spaceId: string, ref: string): string {
  return kind === "feedback" ? `/spaces/${spaceId}/feedback?selected=${encodeURIComponent(ref)}` : `/spaces/${spaceId}/work-items/${ref}`;
}

const VN_OFFSET_MS = 7 * 3_600_000;
const vnParts = (d: Date) => {
  const iso = new Date(d.getTime() + VN_OFFSET_MS).toISOString();
  return { y: iso.slice(0, 4), m: iso.slice(5, 7), d: iso.slice(8, 10) };
};

/** "dd/mm" giờ VN. */
export function vnDayMonth(date: Date): string {
  const p = vnParts(date);
  return `${p.d}/${p.m}`;
}

/** "yyyy-mm-dd" giờ VN. */
export function vnIsoDate(date: Date): string {
  const p = vnParts(date);
  return `${p.y}-${p.m}-${p.d}`;
}

/** Dòng nguồn cuối mô tả mục Discovery. */
export function sourceLine(s: { createdAt: Date; speaker: string; link: string }): string {
  return `Từ trao đổi với Claude ngày ${vnDayMonth(s.createdAt)} — ${s.speaker} — ${s.link}`;
}

/** Mô tả mục Discovery (chữ thuần, nhiều dòng — bảng Feedback hiện nguyên, Discovery Scrum dựng <p> từng dòng). */
export function discoveryDescription(story: Pick<DiscussionStoryInput, "story" | "acceptance">, source: string): string {
  return [story.story.trim(), "", "Tiêu chí chấp nhận:", ...story.acceptance.map((a) => `- ${a}`), "", source].join("\n");
}

/** Nhãn mục Feedback (bảng Feedback không có mã số). */
export function feedbackLabel(title: string): string {
  const chars = [...title.trim()];
  return `Feedback "${chars.length > 40 ? `${chars.slice(0, 40).join("").trim()}…` : chars.join("")}"`;
}

// ---------- Câu đọc to ----------

/** "1. Tiêu đề" mỗi dòng — chỉ số + tiêu đề (đọc to cho người nghe). */
export function readOutList(stories: readonly { position: number; title: string }[]): string {
  return [...stories].sort((a, b) => a.position - b.position).map((s) => `${s.position}. ${s.title}`).join("\n");
}

export function savedReply(s: { target: string; stories: readonly { position: number; title: string }[] }): string {
  return `Đã lưu ${s.stories.length} US vào phiên trao đổi (${s.target}), chờ duyệt:\n${readOutList(s.stories)}\nNói số US muốn đưa vào Discovery, hoặc số muốn bỏ.`;
}

export interface DecideSummary {
  added: readonly { position: number; label: string }[];
  dropped: readonly { position: number }[];
  skipped: readonly { position: number | null; reason: string }[];
  pending: readonly { position: number; title: string }[];
}

const numbers = (ps: readonly number[]): string => [...ps].sort((a, b) => a - b).join(", ");

/** Câu ngắn sau decide_stories: đã đưa (mã mục) / đã bỏ / bỏ qua (lý do) / còn chờ (số + tiêu đề). */
export function decideReply(target: string, r: DecideSummary): string {
  const parts: string[] = [];
  if (r.added.length > 0) {
    const labels = [...r.added].sort((a, b) => a.position - b.position).map((a) => a.label).join(", ");
    parts.push(`Đã đưa ${r.added.length} US vào Discovery của ${target}: ${labels}.`);
  }
  if (r.dropped.length > 0) parts.push(`Đã bỏ US số ${numbers(r.dropped.map((d) => d.position))}.`);
  for (const s of r.skipped) parts.push(`${s.position === null ? "1 US" : `Số ${s.position}`}: ${s.reason}.`);
  if (parts.length === 0) parts.push("Chưa đưa hay bỏ US nào.");
  parts.push(r.pending.length > 0 ? `Còn ${r.pending.length} US chờ:\n${readOutList(r.pending)}` : "Không còn US nào chờ duyệt.");
  return parts.join("\n");
}

export interface PendingSessionLine {
  title: string;
  createdAt: Date;
  createdBy: string;
  pending: readonly { position: number; title: string }[];
}

/** list_discussions: câu đọc to — mỗi phiên: tên, ngày, người nói, số US chờ + số + tiêu đề. */
export function pendingSessionsReply(rows: readonly PendingSessionLine[]): string {
  if (rows.length === 0) return "Không có phiên trao đổi nào còn US chờ duyệt.";
  const blocks = rows.map((r, i) => {
    const head = `Phiên ${i + 1}: "${r.title}" — ${vnDayMonth(r.createdAt)}, ${r.createdBy}`;
    return r.pending.length > 0 ? `${head}, còn ${r.pending.length} US chờ:\n${readOutList(r.pending)}` : `${head}, đã duyệt hết.`;
  });
  return `Có ${rows.length} phiên:\n${blocks.join("\n")}`;
}

/** Số người nói ("lấy 1, 3") → id US; số không có trong phiên → `unknown`. Số trùng gộp 1. */
export function idsForPositions(stories: readonly { id: string; position: number }[], positions: readonly number[]): { ids: string[]; unknown: number[] } {
  const ids: string[] = [];
  const unknown: number[] = [];
  for (const p of [...new Set(positions)]) {
    const hit = stories.find((s) => s.position === p);
    if (hit) ids.push(hit.id);
    else unknown.push(p);
  }
  return { ids, unknown };
}

// ---------- File tóm tắt trong Bộ nhớ ----------

export const DISCUSSION_MEMORY_FOLDER = "Trao đổi";
export const US_SECTION_START = "<!-- danh-sach-us -->";
export const US_SECTION_END = "<!-- /danh-sach-us -->";

/** "<yyyy-mm-dd> <tên>.md" (tên file chuẩn hoá ở createMemoryFile). `copy` ≥ 2 → thêm " (n)" khi trùng tên. */
export function memoryFileName(createdAt: Date, title: string, copy = 1): string {
  const stem = `${vnIsoDate(createdAt)} ${title}`.replace(/[/\\]/g, "-").slice(0, 180).trim();
  return `${stem}${copy > 1 ? ` (${copy})` : ""}.md`;
}

const PRIORITY_VI: Record<DiscussionPriority, string> = { HIGH: "cao", MEDIUM: "vừa", LOW: "thấp" };

export interface MemoryStoryRow extends DiscussionStoryInput {
  position: number;
  status: DiscussionStoryStatus;
  /** Mã / nhãn mục Discovery khi ADDED. */
  label?: string | null;
}

function statusText(s: MemoryStoryRow): string {
  if (s.status === "ADDED") return s.label ? `đã vào Discovery (${s.label})` : "đã vào Discovery";
  return s.status === "DROPPED" ? "đã bỏ" : "chờ duyệt";
}

/** Chữ từ Claude / người đưa vào file: bỏ "<!--" / "-->" — không giả / phá được 2 dấu mốc danh sách US (chữ MCP là dữ liệu không tin). THUẦN. */
export function noComment(text: string): string {
  let out = text;
  for (let prev = ""; prev !== out; ) {
    prev = out;
    out = out.replace(/<!--|-->/g, "");
  }
  return out;
}

/** Đoạn danh sách US (gồm 2 dấu mốc) — thay lại mỗi lần quyết. */
export function usListSection(stories: readonly MemoryStoryRow[]): string {
  const rows = [...stories]
    .sort((a, b) => a.position - b.position)
    .map((s) =>
      [
        `${s.position}. **${noComment(s.title)}** — ưu tiên ${PRIORITY_VI[s.priority]} — ${statusText(s)}`,
        `   ${noComment(s.story).replace(/\n+/g, " ")}`,
        ...s.acceptance.map((a) => `   - ${noComment(a)}`),
      ].join("\n"),
    );
  return [US_SECTION_START, ...rows, US_SECTION_END].join("\n");
}

/** Thay đoạn giữa 2 dấu mốc (quyết định 6); thiếu dấu mốc (người đã xoá) → thêm đoạn mới ở cuối. Phần khác giữ nguyên. */
export function replaceUsSection(content: string, section: string): string {
  // Dấu mốc ĐẦU tiên + dấu kết CUỐI cùng (chữ người sửa lỡ chứa dấu mốc cũng không làm đoạn lớn dần).
  const start = content.indexOf(US_SECTION_START);
  const end = content.lastIndexOf(US_SECTION_END);
  if (start >= 0 && end > start) return `${content.slice(0, start)}${section}${content.slice(end + US_SECTION_END.length)}`;
  const head = content.replace(/\s+$/, "");
  return `${head ? `${head}\n\n` : ""}## Danh sách US\n\n${section}\n`;
}

export interface MemoryDocInput {
  title: string;
  summary: string;
  createdAt: Date;
  speaker: string;
  project: string | null;
  product: string | null;
  link: string;
  stories: readonly MemoryStoryRow[];
}

/** Nội dung file tóm tắt: thông tin phiên + tóm tắt (bối cảnh / quyết định / câu hỏi mở — Claude viết) + danh sách US. */
export function buildMemoryDoc(d: MemoryDocInput): string {
  const p = vnParts(d.createdAt);
  const scope = [d.project && `Dự án: ${d.project}`, d.product && `Sản phẩm: ${d.product}`].filter(Boolean).join(" · ");
  return [
    `# ${noComment(d.title)}`,
    "",
    `- Ngày: ${p.d}/${p.m}/${p.y}`,
    `- Người nói: ${d.speaker} (trao đổi với Claude)`,
    ...(scope ? [`- ${scope}`] : []),
    `- Phiên trên OS: ${d.link}`,
    "",
    "## Tóm tắt",
    "",
    noComment(d.summary).trim(),
    "",
    "## Danh sách US",
    "",
    usListSection(d.stories),
    "",
  ].join("\n");
}
