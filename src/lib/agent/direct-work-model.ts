import type { AgentRole } from "./pending";
import { followAssignment, type AssignmentRow } from "./assignment-chain";

// "Giao việc thẳng cho agent" (docs/superpowers/specs/2026-11-12-research-direct-assign-design.md): người giao US / Task cho bot PO /
// Review / UI/UX / Tester / Research (không cần nhãn ai:*) → bot làm theo mô tả, đăng 1 bình luận kết quả / hỏi thêm, giao lại người.
// Agent Dev KHÔNG đi luồng này (giữ luồng 2 — lib/agent/direct-assign.ts). THUẦN — có test (direct-work-model.test.ts).

/**
 * Vai trong /pending của bot theo hồ sơ vai mới nhất (agent_role_profile.role): po (cả "pm" cũ) → "pm", review / uiux / tester /
 * research giữ nguyên. dev / lạ / chưa có hồ sơ → null (không nhận việc giao thẳng theo luồng này).
 */
export function directRoleOf(profileRole: string | null | undefined): AgentRole | null {
  const r = (profileRole ?? "").trim().toLowerCase();
  if (r === "po" || r === "pm") return "pm";
  if (r === "review" || r === "uiux" || r === "tester" || r === "research") return r;
  return null;
}

/** Hồ sơ vai mới nhất là Agent Dev (agent_role_profile.role = "dev") — bot Dev nhận thay việc của nhau (lib/agent/dev-takeover.ts). */
export function isDevRole(profileRole: string | null | undefined): boolean {
  return (profileRole ?? "").trim().toLowerCase() === "dev";
}

/**
 * Dòng đầu bình luận kết quả / hỏi thêm của việc giao thẳng (bộ chạy arena-agent dựng y hệt): "🤖 RESEARCH-AI · TÌM HIỂU · KEY-12",
 * "🤖 REVIEW-AI · KẾT QUẢ · KEY-12", "🤖 PM-AI · CẦN THÊM THÔNG TIN · KEY-12". Cho phép khoảng trắng thừa như các tiền tố khác.
 */
const DIRECT_OUTPUT_HEADER =
  /^🤖\s*(PM|REVIEW|UIUX|TEST|RESEARCH|MARKETING)-AI\s*·\s*(KẾT QUẢ|TÌM HIỂU|CẦN THÊM THÔNG TIN)\s*·\s*[A-Za-z][A-Za-z0-9]{0,9}-\d{1,9}(?![A-Za-z0-9-])/;

/** Bình luận (chữ) có dòng đầu là kết quả / hỏi thêm của việc giao thẳng. Chưa xét ai viết — xem directTaskRole. */
export function isDirectOutputText(text: string): boolean {
  const firstLine = text.normalize("NFC").trim().split("\n", 1)[0].trim();
  return DIRECT_OUTPUT_HEADER.test(firstLine);
}

export interface DirectComment {
  /** Bình luận của chính bot đang gọi. */
  bySelf: boolean;
  /** Bình luận của bot (bất kỳ — user có token) hay của người. */
  isBot: boolean;
  text: string;
}

export interface DirectTaskFacts {
  /** Vai của bot gọi (directRoleOf). null = bot không đi luồng này (Dev / chưa có hồ sơ vai). */
  role: AgentRole | null;
  /** Bot gọi đang là người làm (assignee) của task. */
  isAssignee: boolean;
  isEpic: boolean;
  /** Task có nhãn ai:* (đang trong dây chuyền — luồng khác lo). */
  hasAiLabel: boolean;
  isDone: boolean;
  /** Bình luận mới → cũ. */
  comments: readonly DirectComment[];
}

/**
 * Task có phải việc giao thẳng đang chờ bot gọi làm không → vai của bot (để đếm / báo trong /pending), không thì null.
 * Chờ làm = chưa có bình luận kết quả / hỏi thêm nào của CHÍNH bot đó, hoặc NGƯỜI đã bình luận sau bình luận mới nhất đó (người
 * trả lời / góp ý rồi giao lại cho bot). Bình luận của bot khác (kể cả "🤖 AI · ĐÃ NHẬN") không tính là người.
 */
export function directTaskRole(f: DirectTaskFacts): AgentRole | null {
  if (!f.role || !f.isAssignee || f.isEpic || f.hasAiLabel || f.isDone) return null;
  for (const c of f.comments) {
    if (!c.isBot) return f.role; // người bình luận sau lượt cuối của bot (hoặc bot chưa có lượt nào)
    if (c.bySelf && isDirectOutputText(c.text)) return null; // bot đã trả lời, chưa ai nói thêm
  }
  return f.role;
}

export type { AssignmentRow } from "./assignment-chain";

/**
 * Người THẬT gần nhất đặt người làm thành `assigneeId` (người làm hiện tại) — bộ chạy giao việc lại cho người này khi xong. Lần do bot
 * đặt bị bỏ qua (tìm tiếp lần cũ hơn); lần bot Dev nhận thay (`devBotIds`, isTakeoverRow) → lần theo người đã giao cho bot Dev trước.
 * Không có / chưa có người làm → null (bộ chạy dùng người tạo).
 */
export function pickAssignedBy(
  newestFirst: readonly AssignmentRow[],
  assigneeId: string | null,
  devBotIds: ReadonlySet<string> = new Set(),
): { username: string; name: string } | null {
  const hit = followAssignment(newestFirst, assigneeId, devBotIds, (r) => !r.user.isBot);
  return hit ? { username: hit.user.username, name: hit.user.name } : null;
}

/**
 * Body PATCH /tasks/<code> chỉ đổi người làm sang 1 người: đúng 1 khoá `assignee` là username (chữ, không rỗng). Trả username, không
 * phải dạng đó → null (đi đường sửa task thường).
 */
export function handbackTarget(body: unknown): string | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== "assignee") return null;
  const value = (body as Record<string, unknown>).assignee;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export interface HandbackFacts {
  /** Bot gọi đang là người làm của task. */
  isAssignee: boolean;
  /** Người nhận (theo username). null = không có người dùng này. */
  target: { isBot: boolean; locked: boolean; isMember: boolean } | null;
}

/**
 * Bot giao việc lại cho người (xong việc giao thẳng): bot không có quyền sửa task (không ADMIN / canPlan) vẫn được đổi người làm, chỉ
 * khi bot đang là người làm, và người nhận là NGƯỜI (không phải bot), chưa khoá, là thành viên space của task. null = được.
 */
export function handbackBlockReason(f: HandbackFacts): string | null {
  if (!f.isAssignee) return "Chỉ bot đang là người làm của task mới giao lại được";
  if (!f.target || f.target.locked) return "Không có người dùng này (hoặc đã khoá)";
  if (f.target.isBot) return "Chỉ giao lại cho người, không giao cho bot";
  if (!f.target.isMember) return "Người nhận không phải thành viên space của task";
  return null;
}

/**
 * Body PATCH /tasks/<code> đúng `{ status: "IN_PROGRESS" }`: bot đang là người làm bắt tay làm việc giao thẳng → việc TO DO thành IN
 * PROGRESS (như người kéo thẻ). Không phải dạng đó → false (đi đường sửa task thường).
 */
export function isStartWorkBody(body: unknown): boolean {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return false;
  const keys = Object.keys(body);
  return keys.length === 1 && keys[0] === "status" && (body as Record<string, unknown>).status === "IN_PROGRESS";
}
