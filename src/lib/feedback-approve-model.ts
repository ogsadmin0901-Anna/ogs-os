// Duyệt góp ý → tạo việc (OGS-297). THUẦN — có test (feedback-approve-model.test.ts). Server: src/actions/feedback.ts (createBacklogItem,
// updateFeedback); danh sách Người làm / Agent Dev: src/lib/feedback-board-data.ts, src/lib/system-users-server.ts.
//  - Loại việc: space cho chọn Agent (OGS) → Task, rồi Story (góp ý lỗi: Bug trước). Space khác giữ cách cũ (User Story → Story…).
//    Không bao giờ ra Epic; không có Task lẫn Story (và không có Bug cho góp ý lỗi) → báo lỗi, không tạo gì, không tự thêm loại.
//  - Tên việc: tiêu đề góp ý; tiêu đề quá ngắn (dưới 10 ký tự hoặc chỉ 1 từ) → câu đầu của nội dung (tối đa 200 ký tự); nội dung rỗng
//    → giữ tiêu đề.

// i18n-ignore — câu lỗi gốc (dịch qua src/i18n/server-error-sources.ts)
export const FEEDBACK_NO_WORK_TYPE = "Space này chưa có loại Task hay Story — nhờ Admin thêm loại việc cho space rồi duyệt lại";
// i18n-ignore — câu lỗi gốc
export const FEEDBACK_AGENT_DEV_MISSING = "Agent Dev chưa là thành viên space này — Admin thêm Agent Dev vào space rồi duyệt lại";
// i18n-ignore — câu lỗi gốc
export const FEEDBACK_AGENT_DEV_DENIED = "Chỉ CEO hoặc Admin giao việc cho Agent Dev";

/** Tiêu đề dưới số ký tự này (sau khi bỏ khoảng trắng 2 đầu) là "quá ngắn". */
export const FEEDBACK_TITLE_MIN_CHARS = 10;
/** Tên việc tối đa (cùng giới hạn tiêu đề góp ý). */
export const FEEDBACK_WORK_TITLE_MAX = 200;

type FeedbackKind = "US" | "BUG" | "IDEA";

/** Thứ tự loại việc thử khi duyệt (tên chuẩn hoá: "task" / "story" / "bug"). Không bao giờ có Epic. */
export function feedbackWorkTypeOrder(kind: string | null | undefined, agentSpace: boolean): readonly string[] {
  const k = (kind ?? "") as FeedbackKind;
  if (k === "BUG") return ["bug", "task", "story"];
  if (agentSpace) return ["task", "story"];
  // Space khác (QMSDEV, EXC…): giữ cách chọn cũ — User Story ra Story.
  if (k === "US") return ["story", "task"];
  return ["task", "story"];
}

/** Tên loại việc → khoá so khớp: bỏ khoảng trắng, không phân biệt hoa thường, "User Story" = "story". */
export function workTypeKey(name: string): string {
  const n = name.trim().replace(/\s+/g, " ").toLowerCase();
  return n === "user story" ? "story" : n;
}

/** Loại việc tạo khi duyệt góp ý (loại đầu tiên space có theo feedbackWorkTypeOrder) — null = space không có loại phù hợp. */
export function pickFeedbackWorkType<T extends { name: string }>(types: readonly T[], kind: string | null | undefined, agentSpace: boolean): T | null {
  for (const want of feedbackWorkTypeOrder(kind, agentSpace)) {
    const hit = types.find((t) => workTypeKey(t.name) === want);
    if (hit) return hit;
  }
  return null;
}

/** Tiêu đề "quá ngắn": dưới FEEDBACK_TITLE_MIN_CHARS ký tự hoặc chỉ có 1 từ. */
export function isFeedbackTitleTooShort(title: string): boolean {
  const t = title.trim();
  return [...t].length < FEEDBACK_TITLE_MIN_CHARS || !/\s/.test(t);
}

/** Cắt chuỗi tối đa `max` ký tự (theo ký tự, không cắt đôi emoji), bỏ khoảng trắng cuối. */
function clip(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : chars.slice(0, max).join("").trimEnd();
}

/**
 * Câu đầu của nội dung (chữ thuần): dòng có chữ đầu tiên, cắt ở dấu . ! ? … đứng trước khoảng trắng / cuối dòng (không cắt "v1.2",
 * "1.000"). Dấu chấm cuối câu bỏ đi; ! ? giữ. Không có chữ → "".
 */
export function firstSentence(text: string | null | undefined): string {
  const line = (text ?? "")
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .find((l) => l.length > 0);
  if (!line) return "";
  const m = /^(.*?)([.!?…]+)(?=\s|$)/u.exec(line);
  if (!m) return line;
  const body = m[1].trim();
  if (!body) return line;
  return /[!?]/.test(m[2]) ? `${body}${m[2]}` : body;
}

/** Tên việc tạo từ góp ý (spec mục 12 / AC2). `descriptionText` = nội dung đã đổi sang chữ thuần. */
export function feedbackWorkItemTitle(title: string, descriptionText: string | null | undefined): string {
  const t = title.trim();
  if (!isFeedbackTitleTooShort(t)) return clip(t, FEEDBACK_WORK_TITLE_MAX);
  const sentence = firstSentence(descriptionText);
  return clip(sentence || t, FEEDBACK_WORK_TITLE_MAX);
}

/** Ứng viên Agent Dev: thành viên space là bot đang dùng được, `role` = vai báo gần nhất. */
export interface AgentDevCandidate {
  id: string;
  name: string | null;
  role: string | null | undefined;
}

/** Agent Dev của space: bot vai "dev" (nhiều bot → theo tên rồi id, cố định). Không có → null (ẩn công tắc "Giao Agent Dev"). */
export function pickAgentDev<T extends AgentDevCandidate>(candidates: readonly T[]): T | null {
  const devs = candidates.filter((c) => (c.role ?? "").trim().toLowerCase() === "dev");
  devs.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "vi") || a.id.localeCompare(b.id));
  return devs[0] ?? null;
}

/** Tuỳ chọn duyệt từ client (server action nhận bất cứ gì) → chỉ nhận `assignAgentDev: true`. */
export function parseApproveOptions(raw: unknown): { assignAgentDev: boolean } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { assignAgentDev: false };
  return { assignAgentDev: (raw as { assignAgentDev?: unknown }).assignAgentDev === true };
}
