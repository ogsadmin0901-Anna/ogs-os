import { htmlToText } from "./markdown";
import { AI_STATES, type AiState } from "./pipeline";

// "Có việc cho AI không?" — máy chạy agent hỏi vài phút 1 lần (rẻ, không gọi Claude) và chỉ chạy PM / Dev / agent kiểm khi có việc
// thật, nên người trả lời xong là AI làm tiếp ngay, không phải đợi lượt 30 phút. THUẦN — có test.

/**
 * pm = PM-AI / Agent PO, dev = DEV-AI, review / uiux / tester = Agent Review Code / UI/UX / Tester, research = Agent Research (chỉ nhận
 * việc khi có câu hỏi "→ RESEARCH-AI" — xem addressedRole).
 */
export type AgentRole = "pm" | "dev" | "review" | "uiux" | "tester" | "research";
export const AGENT_ROLES: readonly AgentRole[] = ["pm", "dev", "review", "uiux", "tester", "research"];

export interface LastComment {
  /** Bình luận của bot (user có token) hay của người. */
  isBot: boolean;
  text: string;
}

const DEV_PREFIX = /^\s*🤖\s*DEV-AI/;
const PM_PREFIX = /^\s*🤖\s*PM-AI/;

/** Tiền tố bình luận của các agent kiểm (kết quả review / UI/UX / test — đạt hay trả về đều ghi bằng bình luận trên task). */
export const REVIEW_PREFIX = /^\s*🤖\s*REVIEW-AI/;
export const UIUX_PREFIX = /^\s*🤖\s*UIUX-AI/;
export const TEST_PREFIX = /^\s*🤖\s*TEST-AI/;
const CHECK_PREFIXES = [REVIEW_PREFIX, UIUX_PREFIX, TEST_PREFIX] as const;

/** Bộ chạy Dev gộp hỏng, trả US về ai:dang-code: "🤖 DEV-AI · CẦN CẬP NHẬT NHÁNH · KEY-12" (arena-agent KIND.mergeBack). */
const MERGE_BACK = /^\s*🤖\s*DEV-AI\s*·\s*CẦN CẬP NHẬT NHÁNH/;

/** Bình luận BOT "gộp hỏng — Dev cập nhật nhánh" — là góp ý Dev phải sửa (như agent kiểm trả về). */
export function isMergeBackComment(c: LastComment): boolean {
  return c.isBot && MERGE_BACK.test(c.text.normalize("NFC"));
}

/**
 * Bộ chạy Dev (việc ở ai:dang-gop) vừa gỡ xung đột với code mới trên nhánh dev và nhờ Agent Review soát RIÊNG phần vừa gỡ:
 * "🤖 DEV-AI · NHỜ SOÁT PHẦN GỘP · KEY-12" (arena-agent KIND.mergeCheckAsk). Review soát xong ghi "🤖 REVIEW-AI · PHẦN GỘP ỔN / CHƯA ỔN"
 * → lượt lại về Dev (gộp tiếp, hoặc trả về vòng sửa). Việc vẫn ở ai:dang-gop — PIC không phải duyệt lại.
 */
const MERGE_CHECK_ASK = /^\s*🤖\s*DEV-AI\s*·\s*NHỜ SOÁT PHẦN GỘP/;

/** Bình luận BOT "nhờ Review soát phần vừa gỡ xung đột lúc gộp". Người gõ đúng khuôn không tính. */
export function isMergeCheckRequest(c: LastComment): boolean {
  return c.isBot && MERGE_CHECK_ASK.test(c.text.normalize("NFC"));
}

/** Bình luận của BOT có tiền tố agent kiểm (`🤖 REVIEW-AI` / `🤖 UIUX-AI` / `🤖 TEST-AI`). Người gõ đúng khuôn không tính. */
export function isCheckAgentComment(c: LastComment): boolean {
  return c.isBot && CHECK_PREFIXES.some((re) => re.test(c.text));
}

/**
 * Dòng đầu bình luận bot có MŨI TÊN NGƯỜI NHẬN — agent hỏi / trả lời đúng agent chuyên môn (docs/superpowers/specs/2026-11-11-agent-
 * team-qa-design.md, bộ chạy arena-agent dựng y hệt): "🤖 DEV-AI · CÂU HỎI → UIUX-AI · KEY-12", "🤖 RESEARCH-AI · TRẢ LỜI → PM-AI · KEY-12".
 * REVIEW-AI gửi được nhưng KHÔNG nhận câu hỏi (Review chỉ kiểm code) → không khớp. Cho phép khoảng trắng thừa như các tiền tố khác.
 */
const ADDRESSED_HEADER =
  /^🤖\s*(PM|DEV|REVIEW|UIUX|TEST|RESEARCH)-AI\s*·\s*(CÂU HỎI|TRẢ LỜI)\s*→\s*(PM|DEV|UIUX|TEST|RESEARCH)-AI\s*·\s*[A-Za-z][A-Za-z0-9]{0,9}-\d{1,9}(?![A-Za-z0-9-])/;

const ADDRESSEE_ROLE: Readonly<Record<string, AgentRole>> = { PM: "pm", DEV: "dev", UIUX: "uiux", TEST: "tester", RESEARCH: "research" };

/**
 * Vai được hỏi / được trả lời theo mũi tên ở dòng đầu bình luận. Chỉ bình luận của BOT (người gõ đúng khuôn không tính — như
 * isCheckAgentComment). Không mũi tên / sai khuôn → null (dùng luật cũ — bộ chạy cũ chưa có mũi tên vẫn chạy).
 */
export function addressedRole(c: LastComment): AgentRole | null {
  if (!c.isBot) return null;
  // Trình soạn có thể lưu "→" dạng thực thể HTML; htmlToText không giải mã thực thể này.
  const firstLine = c.text.replace(/&rarr;|&#8594;|&#x2192;/gi, "→").normalize("NFC").trim().split("\n", 1)[0].trim();
  const m = ADDRESSED_HEADER.exec(firstLine);
  return m ? ADDRESSEE_ROLE[m[3]] : null;
}

/** Phần nào của AI cần làm tiếp với task ở trạng thái `state`, biết bình luận mới nhất. null = đang chờ người / không có việc. */
export function roleNeeded(state: AiState, last: LastComment | null): AgentRole | null {
  switch (state) {
    case AI_STATES.NEW:
      return "pm";
    case AI_STATES.NEEDS_CLARIFICATION:
      // PO đang làm rõ spec mà hỏi agent khác (vd "PM-AI · CÂU HỎI → RESEARCH-AI") / agent khác trả lời "→ PM-AI" → đúng vai đó. Hỏi /
      // trả lời không đổi nhãn: Research trả lời "→ PM-AI" thì PO làm tiếp như khi người trả lời (về ai:dang-phan-tich).
      if (last) {
        const to = addressedRole(last);
        if (to) return to;
      }
      // Người đã trả lời (bình luận mới nhất là của người) → PM đọc và làm tiếp.
      return last && !last.isBot ? "pm" : null;
    case AI_STATES.SPEC_REVIEW:
      // Người đã duyệt / góp ý spec → PM đọc và làm tiếp.
      return last && !last.isBot ? "pm" : null;
    case AI_STATES.DEV_BLOCKED: {
      if (!last) return "pm";
      if (!last.isBot) return "pm"; // người trả lời thay PM-AI → PM gom lại cho DEV
      // Có mũi tên → đúng agent được hỏi / được trả lời (Dev hỏi UI/UX, UI/UX trả lời Dev, UI/UX chuyển lên PO, PO hỏi Research…).
      const to = addressedRole(last);
      if (to) return to;
      // Không mũi tên = luật cũ:
      if (DEV_PREFIX.test(last.text)) return "pm"; // DEV-AI vừa hỏi
      if (PM_PREFIX.test(last.text)) return "dev"; // PM-AI đã trả lời
      return null;
    }
    case AI_STATES.SPEC_READY:
      return "dev";
    case AI_STATES.CODING:
      // Agent kiểm vừa trả US về (bình luận cuối là của REVIEW-AI / UIUX-AI / TEST-AI), bộ chạy gộp hỏng trả về ("DEV-AI · CẦN CẬP NHẬT
      // NHÁNH" — bộ chạy khởi động lại vẫn thấy việc), hoặc NGƯỜI vừa góp ý → DEV sửa. DEV nhận sửa
      // thì đăng 1 bình luận "🤖 DEV-AI …" (bình luận "đã nhận" không tính) để thôi báo. Còn lại: DEV đang có lượt chạy.
      return last && (!last.isBot || isCheckAgentComment(last) || isMergeBackComment(last)) ? "dev" : null;
    case AI_STATES.REVIEW:
      return "review";
    case AI_STATES.UIUX:
      return "uiux";
    case AI_STATES.QA:
      return "tester";
    case AI_STATES.TESTING:
      // Người test báo lỗi / góp ý trên task → DEV sửa.
      return last && !last.isBot ? "dev" : null;
    case AI_STATES.CODE_REVIEW:
      // Chờ PIC bấm Duyệt code / Góp ý — không bot nào có việc (Góp ý tự đưa US về ai:dang-code cho DEV).
      return null;
    case AI_STATES.MERGING:
      // PIC đã duyệt → bộ chạy Dev gộp nhánh US vào nhánh dev. Dev vừa gỡ xung đột và nhờ soát phần vừa gỡ → Agent Review (lượt ngắn).
      return last && isMergeCheckRequest(last) ? "review" : "dev";
    case AI_STATES.AGENT_STEP:
      // Bước agent tự thêm: vai = kiểu agent của bước con trỏ — cần quy trình, xem roleNeededAt.
      return null;
    case AI_STATES.HUMAN_STEP:
      // Bước người tự thêm: chờ người bấm Xong / Trả lại — không bot nào có việc.
      return null;
    case AI_STATES.NEEDS_HUMAN:
      // Bị kẹt mà NGƯỜI vừa bình luận (vd "làm tiếp", đã gỡ vướng) → PM-AI đọc rồi đưa task về bước phù hợp (RESUME_STATES) hoặc
      // trả lời / giữ nguyên nếu chưa gỡ được. Bình luận mới nhất của bot → vẫn chờ người.
      return last && !last.isBot ? "pm" : null;
    default:
      // ANALYZING (PM đang có lượt chạy làm), DONE (AI thôi theo dõi).
      return null;
  }
}

/**
 * roleNeeded + bước agent tự thêm của quy trình (docs/superpowers/specs/2026-11-20-workflow-flexible-steps-design.md mục 4):
 * ai:cho-buoc-agent → vai của bước con trỏ (`stepRole` = doer.role — workflow-flow-model.ts agentStepRole); trạng thái khác như roleNeeded.
 */
export function roleNeededAt(state: AiState, last: LastComment | null, stepRole: AgentRole | null): AgentRole | null {
  return state === AI_STATES.AGENT_STEP ? stepRole : roleNeeded(state, last);
}

// ---------- Bot đọc mọi bình luận của người (2026-11-21) ----------
// Việc agent đã chạm (có nhãn ai:*), người bình luận thường → luôn có bot đọc: Chờ duyệt code / Xong (kể cả người đóng tay) → PO đọc
// (sửa → trả Dev như nút Góp ý / Yêu cầu sửa tiếp; hỏi → trả lời; cảm ơn → thôi). Đang code: bình luận người bị bình luận bot khác đè
// vẫn về Dev (so với bình luận DEV-AI thật mới nhất).

/** 1 bình luận cho luật /pending: + lúc viết (so với lúc việc vào bước hiện tại). Không có `createdAt` = không so được (coi như mới). */
export interface PendingComment extends LastComment {
  createdAt?: Date;
}

/**
 * Bình luận NGƯỜI do nút bấm ghi thay (không phải lời người tự viết): "✅ Duyệt code — …" (approveCommentFor), "✅ <bước> — xong (…)"
 * (bước người — humanStepDoneComment). PO không đọc lại các bình luận này như một yêu cầu mới.
 */
export function isButtonComment(c: LastComment): boolean {
  return !c.isBot && /^\s*✅\s/.test(c.text.normalize("NFC"));
}

/**
 * Bình luận người chưa bot nào đọc: bình luận có nghĩa mới nhất (bỏ "đã nhận") là của NGƯỜI, không phải câu nút bấm, viết SAU lúc việc
 * vào bước hiện tại (`enteredAt` — dòng lịch sử aiState mới nhất; bình luận ghi cùng giao dịch đổi bước như Duyệt code không tính).
 * `newestFirst` = mới → cũ. Không có → null.
 */
export function unreadHumanComment(newestFirst: readonly PendingComment[], enteredAt: Date | null): PendingComment | null {
  const last = lastMeaningfulComment(newestFirst) as PendingComment | null;
  if (!last || last.isBot || isButtonComment(last)) return null;
  if (enteredAt && last.createdAt && last.createdAt.getTime() <= enteredAt.getTime()) return null;
  return last;
}

/** Bình luận thật (không phải "đã nhận") của DEV-AI. */
const isRealDevComment = (c: LastComment) => c.isBot && DEV_PREFIX.test(c.text) && !isAckComment(c);

/**
 * Đang code mà có bình luận NGƯỜI (không phải câu nút bấm) mới hơn bình luận DEV-AI thật mới nhất — kể cả khi sau đó có bình luận bot
 * khác (PO báo đã chuyển Dev sửa, bình luận server…) đè lên. Chưa thấy bình luận DEV-AI thật nào trong `newestFirst` → false (giữ luật
 * cũ: Dev mới nhận việc, bình luận người trước đó là lịch sử).
 */
export function humanAfterLastDev(newestFirst: readonly LastComment[]): boolean {
  const dev = newestFirst.findIndex(isRealDevComment);
  if (dev < 0) return false;
  return newestFirst.slice(0, dev).some((c) => !c.isBot && !isButtonComment(c));
}

/** Số bình luận mới nhất đọc mỗi việc ở /pending: đủ bỏ qua vài "đã nhận" + thấy bình luận DEV-AI thật gần nhất (humanAfterLastDev). */
export const PENDING_COMMENT_SCAN = 20;

/** Bình luận đã đọc từ DB (mới → cũ, nội dung HTML) → dạng luật /pending (chữ, bot hay người, lúc viết). */
export function pendingComments(rows: readonly { content: string; createdAt: Date; author: { agentTokens: readonly unknown[] } }[]): PendingComment[] {
  return rows.map((c) => ({ isBot: c.author.agentTokens.length > 0, text: htmlToText(c.content), createdAt: c.createdAt }));
}

/** Việc / subtask đã DONE: /pending chỉ xét khi có bình luận người trong chừng này ngày (giới hạn truy vấn — PO đọc vài phút 1 lần). */
export const DONE_COMMENT_DAYS = 7;

/** Nhãn của việc người đã chuyển Done mà bot vẫn đọc bình luận (người muốn làm tiếp / hỏi lại việc agent đã làm). */
export const DONE_READ_STATES: readonly AiState[] = [AI_STATES.DONE, AI_STATES.NEEDS_HUMAN, AI_STATES.CODE_REVIEW];

export interface RoleNeededFacts {
  /** Vai bước agent tự thêm đang đứng (ai:cho-buoc-agent) — workflow-flow-model.ts agentStepRole. */
  stepRole: AgentRole | null;
  /** Lúc việc vào trạng thái AI hiện tại (dòng lịch sử aiState mới nhất); null = không rõ. */
  enteredAt: Date | null;
  /** Trạng thái việc (status) đang là DONE — người đã đóng / dây chuyền đã xong. */
  statusDone: boolean;
}

/**
 * Luật /pending đầy đủ (dùng thay roleNeededAt ở /pending): roleNeededAt + bot đọc bình luận người:
 * - ai:cho-duyet-code / ai:xong: bình luận người mới (unreadHumanComment) → PO đọc (pm).
 * - ai:dang-code: luật cũ, thêm: người bình luận sau bình luận DEV-AI thật mới nhất (humanAfterLastDev) → Dev.
 * - Việc đã DONE (statusDone): chỉ còn PO đọc bình luận người mới ở ai:xong / ai:can-nguoi / ai:cho-duyet-code (DONE_READ_STATES); vai
 *   khác không nhận việc đã đóng.
 */
export function roleNeededFor(state: AiState, newestFirst: readonly PendingComment[], facts: RoleNeededFacts): AgentRole | null {
  const last = lastMeaningfulComment(newestFirst);
  if (facts.statusDone) {
    if (!DONE_READ_STATES.includes(state)) return null;
    if (state === AI_STATES.NEEDS_HUMAN) return roleNeeded(state, last);
    return unreadHumanComment(newestFirst, facts.enteredAt) ? "pm" : null;
  }
  if (state === AI_STATES.CODE_REVIEW || state === AI_STATES.DONE) return unreadHumanComment(newestFirst, facts.enteredAt) ? "pm" : null;
  const role = roleNeededAt(state, last, facts.stepRole);
  if (role || state !== AI_STATES.CODING) return role;
  return humanAfterLastDev(newestFirst) ? "dev" : null;
}

/**
 * Bình luận bot "đã đọc" (PO / agent kiểm đọc bình luận người chỉ để biết — cảm ơn, ok…): "🤖 PM-AI · ĐÃ ĐỌC · KEY-12". Là bình luận
 * THẬT của bot (che bình luận người → /pending thôi báo việc) nhưng không gửi thông báo cho ai (src/actions/comments.ts).
 */
const READ_MARK = /^\s*🤖\s*[A-Z]+(?:-[A-Z]+)*-AI\s*·\s*ĐÃ ĐỌC\b/u;

/** Nội dung đã lưu (HTML) là bình luận bot không cần báo ai: "đã nhận" hoặc "đã đọc". */
export function isSilentBotCommentContent(html: string): boolean {
  if (isAckCommentContent(html)) return true;
  const text = html.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").normalize("NFC");
  return READ_MARK.test(text);
}

/** Chờ tối đa bao lâu (giây) khi gọi /pending?wait=… (long-poll). Dưới nginx / proxy ~60 s → trần 45 s. Sai / trống → 0 (trả ngay). */
export const PENDING_WAIT_MAX_SECONDS = 45;
export function parseWaitSeconds(raw: string | null | undefined): number {
  const n = Number(raw);
  if (!raw || !Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.floor(n), PENDING_WAIT_MAX_SECONDS);
}

/** Bình luận "đã nhận" của bot (máy trả lời người ngay khi họ vừa bình luận) — KHÔNG tính là "AI đã xử lý", nên không che tín hiệu
 *  "người vừa trả lời / góp ý" mà roleNeeded dựa vào. Khuôn: bắt đầu bằng "🤖 AI · ĐÃ NHẬN". */
export const ACK_PREFIX = "🤖 AI · ĐÃ NHẬN";
export function isAckComment(c: LastComment): boolean {
  return c.isBot && c.text.trimStart().startsWith(ACK_PREFIX);
}

/**
 * Nội dung bình luận đã lưu (HTML) là "🤖 AI · ĐÃ NHẬN" của bot — vẫn đăng, nhưng không gửi thông báo cho ai (src/actions/comments.ts):
 * người không cần biết bot vừa nhận việc.
 */
export function isAckCommentContent(html: string): boolean {
  const text = html.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ");
  return text.trimStart().startsWith(ACK_PREFIX);
}

/** Bình luận có ý nghĩa mới nhất (bỏ qua "đã nhận" của bot). `newestFirst` = mới → cũ. */
export function lastMeaningfulComment(newestFirst: readonly LastComment[]): LastComment | null {
  return newestFirst.find((c) => !isAckComment(c)) ?? null;
}

/**
 * Các loại việc /pending đếm: 6 vai + `plan` (dự án bot lên plan cần lên / sửa plan — Agent PO) + `discovery` (mục Discovery cần PO chấm)
 * + `adopt` (mục "Làm ngay" chờ PO đưa vào dự án) — lib/agent/discovery.ts + `feedback` (mục bảng Feedback cần PO chấm + viết spec) —
 * lib/agent/feedback.ts.
 */
/**
 * summary = việc dây chuyền Xong ≤ 14 ngày chờ Agent PO viết "Tổng kết việc" (lib/agent/summary-queue.ts) — chỉ đếm khi bộ chạy gửi
 * `summary=1` (bộ chạy cũ không gửi → luôn 0, không bị đánh thức vì việc nó không làm được) và token canPlan. Việc Xong lâu hơn
 * (`summaryBackfill`) KHÔNG phải loại ở đây: không đánh thức long-poll.
 */
export type PendingKind = AgentRole | "plan" | "discovery" | "adopt" | "feedback" | "summary";
export const PENDING_KINDS: readonly PendingKind[] = [...AGENT_ROLES, "plan", "discovery", "adopt", "feedback", "summary"];
export type PendingCounts = Record<PendingKind, number>;

/**
 * `?roles=review,uiux` → ["review", "uiux"]: long-poll chỉ trả sớm khi có việc cho các vai này (agent kiểm không bị đánh thức liên tục vì
 * việc của PM / DEV và ngược lại). Trống → null = mọi loại. Tên lạ → lỗi (gõ sai thì báo ngay, không âm thầm chờ đủ 45 s).
 */
export function parsePendingRoles(raw: string | null | undefined): PendingKind[] | null {
  const names = [...new Set((raw ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))];
  if (names.length === 0) return null;
  const bad = names.filter((n) => !(PENDING_KINDS as readonly string[]).includes(n));
  if (bad.length > 0) throw new Error(`roles không hợp lệ: ${bad.join(", ")} (dùng ${PENDING_KINDS.join(", ")})`);
  return names as PendingKind[];
}

/** Có việc để long-poll trả ngay không: một trong các loại `roles` (null = mọi loại) > 0. */
export function hasPendingWork(counts: PendingCounts, roles: readonly PendingKind[] | null): boolean {
  return (roles ?? PENDING_KINDS).some((k) => counts[k] > 0);
}
