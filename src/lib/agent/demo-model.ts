// Video demo sau khi Tester ĐẠT → group chat của sản phẩm (spec docs/superpowers/specs/2026-11-23-demo-video-group-chat-design.md).
// Luật THUẦN (có test demo-model.test.ts) cho POST /api/agent/v1/tasks/<mã>/demo (server: lib/agent/demo.ts) và tab
// Users → Agent AI → Group nhận demo (actions/demo-routes.ts): chọn group theo bảng ghép, dựng chữ tin nhắn, chống gửi trùng.

export const DEMO_ROUTE_KINDS = ["product", "repo", "default"] as const;
export type DemoRouteKind = (typeof DEMO_ROUTE_KINDS)[number];

/** refKey của dòng mặc định. */
export const DEMO_DEFAULT_REF = "*";
/** Độ dài tối đa phần "làm được gì" bot gửi kèm. */
export const DEMO_SUMMARY_MAX = 600;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** Gửi ngay: video phải vừa tải lên trong chừng này giờ (không đem file cũ của việc đi gửi lại). */
export const DEMO_VIDEO_MAX_AGE_HOURS = 6;
/** Demo chờ gửi (quy trình không có Tester): video khi lưu bản chờ ≤ chừng này ngày; bản chờ quá chừng này ngày → bỏ. */
export const DEMO_PENDING_MAX_AGE_DAYS = 3;
const TITLE_MAX = 200;
const ATTACHMENT_ID_MAX = 40;

export function isDemoRouteKind(value: unknown): value is DemoRouteKind {
  return typeof value === "string" && (DEMO_ROUTE_KINDS as readonly string[]).includes(value);
}

/** 1 dòng bảng ghép (kèm kênh) như server đọc ra. */
export interface DemoRouteRow {
  kind: string;
  refKey: string;
  channelId: string;
  channelName: string | null;
  /** ChannelType của kênh — DM không bao giờ nhận demo. */
  channelType: string;
}

/** Việc cần gửi demo: các sản phẩm theo thứ tự ưu tiên (của việc → Epic cha → dự án) + repo việc khai. */
export interface DemoTarget {
  productIds: readonly (string | null | undefined)[];
  repoKeys: readonly string[];
}

export interface DemoRouteChoice {
  channelId: string;
  channelName: string;
  /** Ghép theo phần nào (để ghi log / trả lời). */
  matchedBy: DemoRouteKind;
  refKey: string;
}

const usable = (row: DemoRouteRow): boolean => row.channelType !== "DM";

/**
 * Group nhận demo: sản phẩm (theo thứ tự `productIds`, bỏ trống / trùng) → repo (theo thứ tự `repoKeys`) → mặc định. Dòng trỏ tới kênh
 * DM bị bỏ qua (coi như không có). Không khớp gì → null. THUẦN.
 */
export function pickDemoRoute(target: DemoTarget, rows: readonly DemoRouteRow[]): DemoRouteChoice | null {
  const byKey = new Map<string, DemoRouteRow>();
  for (const row of rows) if (usable(row)) byKey.set(`${row.kind}:${row.refKey}`, row);
  const pick = (kind: DemoRouteKind, refKey: string): DemoRouteChoice | null => {
    const row = byKey.get(`${kind}:${refKey}`);
    return row ? { channelId: row.channelId, channelName: row.channelName?.trim() || "(không tên)", matchedBy: kind, refKey } : null;
  };
  const products = [...new Set(target.productIds.filter((id): id is string => typeof id === "string" && id.length > 0))];
  for (const id of products) {
    const hit = pick("product", id);
    if (hit) return hit;
  }
  for (const key of [...new Set(target.repoKeys)]) {
    const hit = pick("repo", key);
    if (hit) return hit;
  }
  return pick("default", DEMO_DEFAULT_REF);
}

/** Câu 409 khi không có group nào khớp. */
export const DEMO_NO_ROUTE_REASON =
  "Chưa có group nhận demo cho sản phẩm / repo của việc này và chưa đặt group mặc định (Users → Agent AI → Group nhận demo)";

export interface DemoRequest {
  attachmentId: string;
  summary: string;
  /** true = CHƯA gửi, lưu "demo chờ gửi" (Dev quay thay Tester) — gửi sau qua …/demo/send-pending. */
  defer: boolean;
}

export type ParsedDemo = { ok: true; value: DemoRequest } | { ok: false; error: string };

/** Body `{ attachmentId, summary, defer? }` → giá trị đã kiểm. defer: bỏ trống = false, có thì phải true / false. summary: bỏ khoảng trắng thừa, gộp dòng trống, ≤ DEMO_SUMMARY_MAX. THUẦN. */
export function parseDemoRequest(body: unknown): ParsedDemo {
  const obj = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  const attachmentId = obj?.attachmentId;
  if (typeof attachmentId !== "string" || !attachmentId.trim() || attachmentId.length > ATTACHMENT_ID_MAX) {
    return { ok: false, error: 'Thiếu trường "attachmentId" (id file video đã tải lên việc)' };
  }
  const rawSummary = obj?.summary ?? "";
  if (typeof rawSummary !== "string") return { ok: false, error: '"summary" phải là chữ' };
  const summary = rawSummary
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
  if (summary.length > DEMO_SUMMARY_MAX) return { ok: false, error: `"summary" tối đa ${DEMO_SUMMARY_MAX} ký tự` };
  const defer = obj?.defer ?? false;
  if (typeof defer !== "boolean") return { ok: false, error: '"defer" phải là true hoặc false' };
  return { ok: true, value: { attachmentId: attachmentId.trim(), summary, defer } };
}

/** Video được dùng phải tải lên trong chừng này (ms): gửi ngay 6 giờ, lưu chờ gửi 3 ngày. THUẦN. */
export function demoVideoMaxAgeMs(defer: boolean): number {
  return defer ? DEMO_PENDING_MAX_AGE_DAYS * DAY_MS : DEMO_VIDEO_MAX_AGE_HOURS * HOUR_MS;
}

/** Câu 404 của send-pending khi việc không có demo chờ (đã gửi / chưa quay) — bot gọi sau bỏ qua im lặng. */
export const DEMO_NO_PENDING_REASON = "Không có demo chờ gửi";
/** Câu 404 khi bản chờ quá hạn (đã bị xoá). */
export const DEMO_PENDING_EXPIRED_REASON = `Demo chờ gửi đã quá ${DEMO_PENDING_MAX_AGE_DAYS} ngày — đã bỏ, quay lại nếu cần`;
/** Câu 404 khi video của bản chờ không còn trong việc (đã bị xoá). */
export const DEMO_PENDING_FILE_GONE_REASON = "Video của demo chờ gửi không còn trong việc — đã bỏ bản chờ";

/** Bản chờ lưu lúc `createdAt` đã quá hạn (≥ 3 ngày) ở thời điểm `now`? THUẦN. */
export function isDemoPendingExpired(createdAt: Date, now: Date): boolean {
  return now.getTime() - createdAt.getTime() >= DEMO_PENDING_MAX_AGE_DAYS * DAY_MS;
}

/**
 * Đầu tin demo của 1 việc — cũng là dấu để nhận ra demo đã gửi (chống gửi trùng). `code` = mã người dùng thấy (TASK-####; OGS-331 —
 * không dùng khoá KEY-n trong chữ hệ thống ở Chat); chưa có mã TASK → "🎬 Demo · ". THUẦN.
 */
export function demoMessagePrefix(code: string | null): string {
  return code ? `🎬 Demo ${code} · ` : "🎬 Demo · ";
}

/** 1 điều kiện nhận ra tin demo cũ: chữ bắt đầu bằng `prefix` (và chứa `contains` nếu có). */
export interface DemoMessageMatcher {
  prefix: string;
  contains?: string;
}

/**
 * Cách nhận ra tin demo đã gửi của 1 việc (chống gửi trùng): đầu câu mới theo mã TASK + đầu câu cũ theo khoá KEY-n (tin gửi trước
 * OGS-331). Chưa có mã TASK → đầu câu chung "🎬 Demo · " phải kèm link việc (link chứa id việc — không nhận nhầm tin của việc khác);
 * không có link thì chỉ còn đầu câu cũ. THUẦN.
 */
export function previousDemoMatchers(code: string | null, legacyKey: string | null, url: string): DemoMessageMatcher[] {
  const out: DemoMessageMatcher[] = [];
  if (code) out.push({ prefix: demoMessagePrefix(code) });
  else if (url) out.push({ prefix: demoMessagePrefix(null), contains: url });
  if (legacyKey) out.push({ prefix: `🎬 Demo ${legacyKey} · ` });
  return out;
}

export interface DemoMessageInput {
  /** Mã người dùng thấy (TASK-####), null = chưa có mã. */
  code: string | null;
  title: string;
  summary: string;
  url: string;
}

/**
 * Chữ tin trong group (chữ thường, không Markdown — khung chat tự nhận link):
 *   🎬 Demo TASK-0012 · Tên việc — đã qua kiểm thử, chưa lên production.
 *   <1–3 câu làm được gì>            (bỏ dòng này nếu bot không gửi)
 *   Góp ý: trả lời ngay ở đây hoặc trong việc: <link>
 * THUẦN.
 */
/** "@" trong chữ bot gửi → "@" + ký tự rỗng: không thành nhắc tên (@all, @username) — không bắn thông báo cả group. THUẦN. */
export function noMention(text: string): string {
  return text.replace(/@/g, "@\u200b");
}

export function buildDemoMessage(input: DemoMessageInput): string {
  const title = noMention(input.title.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX));
  const head = `${demoMessagePrefix(input.code)}${title} — đã qua kiểm thử, chưa lên production.`;
  const summary = noMention(input.summary.trim());
  const tail = `Góp ý: trả lời ngay ở đây hoặc trong việc: ${input.url}`;
  return summary ? `${head}\n${summary}\n${tail}` : `${head}\n${tail}`;
}

/** Bình luận trên việc sau khi gửi (chữ, server đổi sang HTML). THUẦN. */
export function demoPostedComment(channelName: string): string {
  return `Đã gửi demo vào group "${channelName}".`;
}

/**
 * Dòng cuối tin demo khi video được thay bằng bản quay mới (owner 2026-11-25: "có video mới thì replace trong group chat") — giờ VN.
 * THUẦN.
 */
export function demoReplacedLine(now: Date): string {
  const vn = new Date(now.getTime() + 7 * 60 * MINUTE_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `🔄 Video đã thay bằng bản mới lúc ${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())} ${pad(vn.getUTCDate())}/${pad(vn.getUTCMonth() + 1)}.`;
}

/** Bình luận trên việc sau khi thay video trong tin demo cũ. THUẦN. */
export function demoReplacedComment(channelName: string): string {
  return `Đã thay video demo mới vào tin demo cũ trong group "${channelName}".`;
}

/** 1 lựa chọn group trên màn hình chỉnh (kênh nhóm, không DM): tên, kênh riêng tư thì ghi thêm. THUẦN. */
export function demoChannelLabel(channel: { name: string | null; type: string }): string {
  const name = channel.name?.trim() || "(không tên)";
  return channel.type === "PRIVATE" ? `${name} (riêng tư)` : name;
}
