// "Trả Dev sửa tiếp theo bình luận của người" (POST /api/agent/v1/tasks/KEY-12/send-back — 2026-11-21): Agent PO đọc bình luận thường
// của người ở "Chờ duyệt code" / "Xong" (kể cả việc người đã đóng tay), hoặc agent kiểm thấy người yêu cầu sửa cuối lượt kiểm → làm ĐÚNG
// như nút Góp ý / Yêu cầu sửa tiếp (src/actions/code-review.ts): về ai:dang-code, việc DONE mở lại Đang làm, lịch sử ghi tên NGƯỜI viết.
// Người viết phải là người bấm được nút (canApproveCode) — không thì PO trả lời ai bấm được. THUẦN — có test.

import { isButtonComment, type AgentRole } from "./pending";
import { AI_STATES, type AiState } from "./pipeline";

/** Bước có nút người (Góp ý — chờ duyệt code; Yêu cầu sửa tiếp — xong): Agent PO trả Dev thay nút. */
const BUTTON_STATES: readonly AiState[] = [AI_STATES.CODE_REVIEW, AI_STATES.DONE];

/**
 * Bước agent kiểm (Review / UI-UX / Tester / bước agent tự thêm): agent kiểm xong lượt kiểm thấy người vừa yêu cầu sửa → trả Dev qua
 * đường này để OS kiểm CÙNG luật người bấm được nút (không để bot tự đổi bước theo bình luận của bất kỳ ai).
 */
const CHECK_STATES: readonly AiState[] = [AI_STATES.REVIEW, AI_STATES.UIUX, AI_STATES.QA, AI_STATES.AGENT_STEP];

/** Trạng thái AI được trả Dev bằng bình luận người. */
export const SEND_BACK_FROM: readonly AiState[] = [...BUTTON_STATES, ...CHECK_STATES];

const ID_MAX = 40;

/** Body { commentId } → id bình luận người (đã trim). Sai → { error }. */
export function parseSendBackBody(body: Record<string, unknown>): { commentId: string } | { error: string } {
  const raw = body.commentId;
  const id = typeof raw === "string" ? raw.trim() : "";
  if (!id || id.length > ID_MAX) return { error: "commentId (id bình luận của người yêu cầu sửa) bắt buộc" };
  return { commentId: id };
}

export interface SendBackFacts {
  /** Trạng thái AI hiện tại (đọc trong giao dịch đã khoá dòng). */
  state: AiState | null;
  comment: {
    /** Tác giả là bot (có token agent). */
    authorIsBot: boolean;
    /** Tài khoản người viết đã bị khoá. */
    authorLocked: boolean;
    /** Chữ bình luận (đã bỏ HTML). */
    text: string;
    createdAt: Date;
  } | null;
  /** Lúc việc vào trạng thái hiện tại (dòng lịch sử aiState mới nhất); null = không rõ. */
  enteredAt: Date | null;
}

/**
 * Lý do KHÔNG trả Dev được (409 / 400); null = được. Chỉ từ SEND_BACK_FROM; bình luận phải của NGƯỜI còn làm việc (không bot, không tài
 * khoản đã khoá), không phải câu nút bấm (✅ Duyệt code…), viết SAU lúc việc vào bước hiện tại. Mỗi lần trả Dev (và mọi lần đổi bước) ghi 1
 * dòng lịch sử aiState mới → bình luận đã dùng luôn cũ hơn lúc vào bước hiện tại → KHÔNG dùng lại được lần thứ hai (không mở lại việc 2
 * lần bằng cùng 1 bình luận). Việc chưa có dòng lịch sử nào (`enteredAt` null) → không cho (người bấm nút trên trang việc).
 */
export function sendBackBlock(f: SendBackFacts): { status: 400 | 409; message: string } | null {
  if (!f.state || !SEND_BACK_FROM.includes(f.state)) {
    return { status: 409, message: `Task đã đổi trạng thái (hiện là ${f.state ?? "chưa có"}) — chỉ trả Dev từ ${SEND_BACK_FROM.join(" / ")}` };
  }
  if (!f.comment) return { status: 400, message: "Không thấy bình luận này trên việc" };
  if (f.comment.authorIsBot) return { status: 400, message: "Bình luận của bot — chỉ bình luận của NGƯỜI mới trả Dev được" };
  if (f.comment.authorLocked) return { status: 400, message: "Người viết bình luận đã bị khoá tài khoản — không trả Dev theo bình luận này" };
  if (isButtonComment({ isBot: false, text: f.comment.text })) return { status: 400, message: "Bình luận do nút bấm ghi — không phải yêu cầu sửa" };
  if (!f.enteredAt) return { status: 409, message: "Việc chưa có lịch sử bước — người duyệt bấm nút trên trang việc" };
  if (f.comment.createdAt.getTime() <= f.enteredAt.getTime()) {
    return { status: 409, message: "Bình luận viết trước lúc việc vào bước hiện tại (hoặc đã dùng để trả Dev) — đọc lại việc" };
  }
  return null;
}

export interface SendBackCaller {
  callerId: string;
  /** Vai của bot gọi theo hồ sơ vai (directRoleOf / dev) — bot chưa báo hồ sơ nào → []. */
  roles: readonly AgentRole[];
  /** Token canPlan (Agent PO). */
  canPlan: boolean;
}

/**
 * Bot gọi có được trả Dev ở bước này không (chống "mượn tay": bot nào sửa được việc cũng trỏ vào bình luận của người duyệt để mở lại việc).
 * Chờ duyệt code / Xong → CHỈ Agent PO (hồ sơ vai po, hoặc token canPlan). Bước agent kiểm → CHỈ bot đúng vai của bước (`stepRole` —
 * workflow-flow-model.ts advanceRoleOf) và, khi bước giao riêng 1 bot (`stepBotId`), đúng bot đó. Bot chưa báo hồ sơ vai → không được.
 * null = được; còn lại câu 403.
 */
export function sendBackCallerBlock(state: AiState, caller: SendBackCaller, step: { stepRole: AgentRole | null; stepBotId: string | null }): string | null {
  if (BUTTON_STATES.includes(state)) {
    return caller.canPlan || caller.roles.includes("pm") ? null : "Chỉ Agent PO trả việc về Dev theo bình luận ở Chờ duyệt code / Xong";
  }
  if (!step.stepRole || !caller.roles.includes(step.stepRole)) return "Chỉ agent đang làm bước kiểm này trả việc về Dev theo bình luận người";
  if (step.stepBotId && step.stepBotId !== caller.callerId) return "Bước này giao cho bot khác — bot khác không trả việc về Dev được";
  return null;
}

/** Người làm luật "ai duyệt code" (canApproveCode) — để PO @nhắc khi người bình luận không bấm được nút. */
export interface ApproverFacts {
  /** Người được quy trình chỉ định duyệt (còn làm việc). */
  assignedApproverId: string | null;
  /** Người phụ trách (việc / subtask). */
  managerIds: readonly (string | null)[];
  projectOwnerId: string | null;
  reporterId: string | null;
}

/**
 * Người (không gồm admin hệ thống) bấm được Duyệt code / Góp ý / Yêu cầu sửa tiếp trên việc — cùng luật canApproveCode: chỉ định →
 * đúng người đó; không thì người phụ trách + PIC dự án (dự án chưa có PIC / việc ngoài dự án: người tạo). Không trùng, giữ thứ tự.
 */
export function approverIdsOf(f: ApproverFacts): string[] {
  if (f.assignedApproverId) return [f.assignedApproverId];
  const ids = [...f.managerIds, f.projectOwnerId ?? f.reporterId].filter((id): id is string => !!id);
  return [...new Set(ids)];
}
