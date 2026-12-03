// Dữ liệu khối "Duyệt code" trên trang US (docs/superpowers/specs/2026-11-10-project-file-pic-discovery-design.md mục 4.3 + 5.2b).
// THUẦN — có test; src/actions/code-review.ts (getCodeReview) nạp bình luận / ảnh rồi gọi vào đây.
// Định dạng bình luận do bộ chạy ghi (arena-agent src/pipeline.ts + comments.ts): dòng đầu "<tiền tố> · <loại> · <mã>".

import { htmlToText } from "@/lib/agent/markdown";
import type { MergeConflictView } from "@/lib/agent/pipeline-chip";

export type CheckRole = "review" | "uiux" | "tester";

/** Việc có khối Duyệt code: work item, hoặc subtask giao thẳng cho Agent Dev (trạng thái AI ở cột subtask.aiState). */
export type ReviewTarget = { workItemId: string } | { subtaskId: string };

export interface ReviewComment {
  /** Chữ thường (đã bỏ HTML). */
  text: string;
  /** HTML gốc đã lưu (để đọc cấu trúc danh sách — htmlToText làm mất ranh giới khối). Không có thì bỏ qua phần cần cấu trúc. */
  html?: string;
  /** Tác giả là bot (có token agent) — bình luận người không bao giờ tính là kết quả kiểm / PR. */
  authorIsBot: boolean;
  createdAt: Date;
}

export interface ReviewAttachment {
  mimeType: string;
  fileUrl: string;
  fileName: string;
  createdAt: Date;
  /** Người đính kèm là bot (có token agent) — Tester / UI-UX chụp; không thì người đính kèm. */
  uploaderIsBot: boolean;
  /** Vai của bot đính kèm (agent_role_profile.role của mọi bản chạy dùng tài khoản đó). Không có = không rõ vai. */
  uploaderRoles?: readonly string[];
}

/** Vai bot chụp ảnh — để gắn nhãn "Ảnh UI/UX" / "Ảnh Tester". null = người đính kèm, hoặc bot không rõ / nhiều vai. */
export type ImageBotRole = "uiux" | "tester";

export interface CodeReviewParsed {
  prs: { repo: string; url: string }[];
  /** Kết quả bước kiểm DỰNG SẴN (Soát code / Kiểm giao diện / Kiểm thử) — mỗi vai 1 dòng. */
  checks: { role: CheckRole; text: string; at: string }[];
  /** Kết quả bước agent TỰ THÊM của quy trình ("🤖 UIUX-AI · “Tên bước” · ĐẠT · KEY-12") — mỗi tên bước 1 dòng, theo thứ tự thời gian. */
  stepChecks: { role: CheckRole; title: string; text: string; at: string }[];
  images: { url: string; name: string; byBot: boolean; botRole: ImageBotRole | null }[];
  /** Mục "Chưa test được — PIC cần kiểm tay…" trong bình luận Tester mới nhất: tiêu chí Tester chưa kiểm được. null = không có mục. */
  untested: string[] | null;
}

/** Bước của US có khối Duyệt code trên trang: chờ duyệt, đang gộp, đã xong (code đã gộp — còn yêu cầu sửa tiếp được). */
export const CODE_BLOCK_STATES = ["ai:cho-duyet-code", "ai:dang-gop", "ai:xong"] as const;
export type CodeBlockState = (typeof CODE_BLOCK_STATES)[number];
export const isCodeBlockState = (state: string | null): state is CodeBlockState => (CODE_BLOCK_STATES as readonly (string | null)[]).includes(state);
/** Nút người duyệt bấm được: Duyệt code, Góp ý (chờ duyệt) — Yêu cầu sửa tiếp (đã xong). */
export type CodeBlockAction = "approve" | "changes" | "follow-up";

/** Khối của 1 bước: tiêu đề + nút. null = bước không có khối. THUẦN. */
export function codeBlockOf(state: string | null): { title: string; actions: CodeBlockAction[] } | null {
  switch (state) {
    case "ai:cho-duyet-code":
      return { title: "Duyệt code", actions: ["approve", "changes"] };
    case "ai:dang-gop":
      return { title: "Duyệt code", actions: [] };
    case "ai:xong":
      return { title: "Code đã gộp", actions: ["follow-up"] };
    default:
      return null;
  }
}

/**
 * Dữ liệu khối Duyệt code (getCodeReview): state là 1 trong CODE_BLOCK_STATES — hoặc ai:dang-code khi việc vừa bị trả về vì gộp hỏng
 * (mergeConflict khác null, pipeline-chip.ts mergeConflictOf); canApprove do server tính (isCodeApprover).
 */
export interface CodeReviewView extends CodeReviewParsed {
  state: CodeBlockState | "ai:dang-code";
  canApprove: boolean;
  mergeConflict: MergeConflictView | null;
}

/** Khối của dữ liệu đã tải: gộp hỏng → khối "Duyệt code" chỉ xem (thông báo + lý do, không nút); không thì theo bước (codeBlockOf). */
export function reviewBlockOf(view: Pick<CodeReviewView, "state" | "mergeConflict">): ReturnType<typeof codeBlockOf> {
  return view.mergeConflict ? { title: "Duyệt code", actions: [] } : codeBlockOf(view.state);
}

const DEV_PREFIX = "🤖 DEV-AI";
const DEV_DELIVERY_KINDS = ["HOÀN THÀNH", "ĐÃ SỬA"] as const;
const CHECK_PREFIXES: readonly { role: CheckRole; prefix: string }[] = [
  { role: "review", prefix: "🤖 REVIEW-AI" },
  { role: "uiux", prefix: "🤖 UIUX-AI" },
  { role: "tester", prefix: "🤖 TEST-AI" },
];
/** Dòng mở khối commit đã kiểm do bộ chạy ghi cuối bình luận Tester ĐẠT — PIC không cần xem mã commit. */
const TESTED_MARKER = "Commit đã kiểm (bộ chạy ghi):";
const PR_URL = /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/\d+/;
const PR_LINE = /^PR(?: \(([\w.-]+\/[\w.-]+|\?)\))?: (.*)$/;

/** Tiêu đề mục bộ chạy Tester ghi khi còn tiêu chí chưa kiểm được (hợp đồng với arena-agent) — PIC phải kiểm tay trước khi duyệt. */
export const UNTESTED_HEADING = "Chưa test được — PIC cần kiểm tay trước khi duyệt";
const UNTESTED_MAX = 30;
/** Khối cấp 1 do markdownToHtml (lib/agent/markdown.ts) ghi — không lồng nhau cùng loại. */
const TOP_BLOCK = /<(p|h[1-6]|ul|ol|blockquote|pre|table|hr)\b[^>]*>(?:([\s\S]*?)<\/\1>)?/gi;
const LIST_ITEM = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;
const LIST_MARK = /^\s*(?:[-*+•]|\d+[.)])\s+/;

function isUntestedHeading(line: string): boolean {
  return line.replace(/^[#\s]+/, "").replace(/[\s:：]+$/, "").trim() === UNTESTED_HEADING;
}

/** Các dòng chữ của 1 đoạn / tiêu đề (tách theo <br>). */
function blockLines(inner: string): string[] {
  return inner.split(/<br\s*\/?>/i).map((l) => htmlToText(l));
}

/**
 * Tiêu chí dưới tiêu đề UNTESTED_HEADING trong HTML bình luận: danh sách ngay sau tiêu đề, hoặc các dòng tiếp theo cùng đoạn với
 * tiêu đề. null = không có tiêu đề; [] = có tiêu đề nhưng không liệt kê gì. THUẦN.
 */
export function untestedItems(html: string): string[] | null {
  const blocks = [...html.matchAll(TOP_BLOCK)].map((m) => ({ tag: m[1].toLowerCase(), inner: m[2] ?? "" }));
  for (const [i, block] of blocks.entries()) {
    if (!/^(p|h[1-6])$/.test(block.tag)) continue;
    const lines = blockLines(block.inner);
    const at = lines.findIndex(isUntestedHeading);
    if (at === -1) continue;
    const next = blocks[i + 1];
    const raw = at < lines.length - 1
      ? lines.slice(at + 1)
      : next && (next.tag === "ul" || next.tag === "ol")
        ? [...next.inner.matchAll(LIST_ITEM)].map((m) => htmlToText(m[1]))
        : [];
    return raw.map((l) => l.replace(LIST_MARK, "").trim()).filter(Boolean).slice(0, UNTESTED_MAX);
  }
  return null;
}

function firstLine(text: string): string {
  return text.trimStart().split("\n", 1)[0] ?? "";
}

/** Tên bước tự thêm nằm trong ngoặc kép cong ở phần thứ 2 của dòng đầu (bộ chạy ghi). */
const STEP_TITLE_PART = /^“(.+)”$/;

/**
 * Dòng đầu bình luận agent kiểm → tên bước tự thêm (nếu có) + loại kết quả: "🤖 UIUX-AI · ĐẠT · KEY-12" → { stepTitle: null, kind:
 * "ĐẠT" }; "🤖 UIUX-AI · “Marketing duyệt” · TRẢ VỀ · KEY-12" → { stepTitle: "Marketing duyệt", kind: "TRẢ VỀ" }. THUẦN.
 */
export function checkHeader(text: string): { stepTitle: string | null; kind: string | null } {
  const parts = firstLine(text).split(" · ").map((p) => p.trim());
  const title = STEP_TITLE_PART.exec(parts[1] ?? "");
  return title ? { stepTitle: title[1].trim(), kind: parts[2] ?? null } : { stepTitle: null, kind: parts[1] ?? null };
}

function isDelivery(c: ReviewComment): boolean {
  const first = firstLine(c.text);
  return c.authorIsBot && first.startsWith(DEV_PREFIX) && DEV_DELIVERY_KINDS.some((k) => first.includes(`· ${k}`));
}

/** Dòng "PR (owner/repo): <link>" / "PR: <link>" của bình luận gửi PR; chỉ nhận link PR GitHub. */
function prsOf(text: string): { repo: string; url: string }[] {
  const seen = new Set<string>();
  const out: { repo: string; url: string }[] = [];
  for (const line of text.split("\n")) {
    const m = PR_LINE.exec(line.trim());
    const link = m ? PR_URL.exec(m[2] ?? "") : null;
    if (!m || !link || seen.has(link[0])) continue;
    seen.add(link[0]);
    out.push({ repo: m[1] && m[1] !== "?" ? m[1] : (link[1] ?? ""), url: link[0] });
  }
  return out;
}

function stripTestedBlock(text: string): string {
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.trim() === TESTED_MARKER);
  return (at === -1 ? text : lines.slice(0, at).join("\n")).trim();
}

/** Vai bot chụp ảnh từ vai các bản chạy của tài khoản: đúng 1 trong uiux / tester → vai đó; không có hoặc có cả hai → null (không đoán). */
export function imageBotRole(roles: readonly string[]): ImageBotRole | null {
  const uiux = roles.includes("uiux");
  const tester = roles.includes("tester");
  if (uiux === tester) return null;
  return uiux ? "uiux" : "tester";
}

/**
 * PR = các dòng PR của bình luận Dev gửi PR CUỐI (bot, DEV-AI · HOÀN THÀNH / ĐÃ SỬA). Kết quả kiểm = bình luận bot mới nhất mỗi vai
 * (REVIEW-AI / UIUX-AI / TEST-AI) SAU lần gửi đó; ảnh = tệp image/* tạo sau lần gửi đó; tiêu chí chưa test = mục UNTESTED_HEADING của
 * bình luận Tester đó. Chưa có lần gửi nào → không cắt mốc.
 */
export function parseCodeReview(comments: readonly ReviewComment[], attachments: readonly ReviewAttachment[]): CodeReviewParsed {
  const sorted = [...comments].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const delivery = sorted.findLast(isDelivery);
  const since = delivery ? delivery.createdAt.getTime() : Number.NEGATIVE_INFINITY;

  const checks: CodeReviewParsed["checks"] = [];
  let untested: string[] | null = null;
  const stepChecks: CodeReviewParsed["stepChecks"] = [];
  for (const { role, prefix } of CHECK_PREFIXES) {
    const mine = sorted.filter((c) => c.authorIsBot && c.createdAt.getTime() > since && firstLine(c.text).startsWith(prefix));
    // Bước tự thêm mượn vai này: mỗi tên bước lấy bình luận mới nhất; không lẫn vào dòng của bước dựng sẵn.
    const byStep = new Map<string, ReviewComment>();
    for (const c of mine) {
      const title = checkHeader(c.text).stepTitle;
      if (title) byStep.set(title, c);
    }
    for (const [title, c] of byStep) stepChecks.push({ role, title, text: stripTestedBlock(c.text), at: c.createdAt.toISOString() });
    const latest = mine.findLast((c) => checkHeader(c.text).stepTitle === null);
    if (!latest) continue;
    checks.push({ role, text: stripTestedBlock(latest.text), at: latest.createdAt.toISOString() });
    if (role === "tester" && latest.html) untested = untestedItems(latest.html);
  }
  stepChecks.sort((a, b) => a.at.localeCompare(b.at));

  const images = attachments
    .filter((a) => a.mimeType.startsWith("image/") && a.createdAt.getTime() > since)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((a) => ({ url: a.fileUrl, name: a.fileName, byBot: a.uploaderIsBot, botRole: a.uploaderIsBot ? imageBotRole(a.uploaderRoles ?? []) : null }));

  return { prs: delivery ? prsOf(delivery.text) : [], checks, stepChecks, images, untested };
}
