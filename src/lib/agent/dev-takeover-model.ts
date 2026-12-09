// Bot Dev rảnh nhận thay việc CHƯA bắt đầu đang giao cho 1 bot Dev bận (POST /tasks/KEY-12/takeover — lib/agent/dev-takeover.ts).
// "Chưa bắt đầu" = chưa có trạng thái AI (việc giao thẳng), hoặc đã có spec chờ Dev nhận (ai:spec-san-sang — vd US trong plan đã
// duyệt): owner 2026-11-17 muốn tận dụng hết các bot Dev, kể cả việc cùng 1 dự án. THUẦN — có test (dev-takeover-model.test.ts).

import { AI_STATES } from "@/lib/agent/pipeline";

export interface TakeoverFacts {
  /** Bot gọi là Agent Dev (hồ sơ vai mới nhất = dev). */
  callerIsDev: boolean;
  callerId: string;
  /** Bot `from` (người làm hiện tại theo bot gọi) — null = không có tài khoản này. */
  from: { id: string; isDev: boolean } | null;
  /** Người làm hiện tại của việc (đọc trong transaction đã khoá dòng). */
  assigneeId: string | null;
  /** Trạng thái dây chuyền AI hiện tại (null = chưa bắt đầu). */
  aiState: string | null;
  status: string;
  /** Việc PO đề xuất đang chờ duyệt / cần sửa / đã bỏ (lib/projects/plan-item.ts isHeldByPlan) — chưa ai được làm. */
  heldByPlan: boolean;
}

export interface TakeoverBlock {
  status: 403 | 409;
  message: string;
}

/** null = được nhận thay; còn lại = mã HTTP + lý do (tiếng Việt). */
export function takeoverBlockReason(f: TakeoverFacts, fromUsername: string): TakeoverBlock | null {
  if (!f.callerIsDev) return { status: 403, message: "Chỉ bot Dev mới nhận thay việc của bot Dev khác" };
  if (!f.from || !f.from.isDev) return { status: 403, message: `"${fromUsername}" không phải bot Dev — chỉ nhận thay việc của bot Dev` };
  if (f.from.id === f.callerId) return { status: 409, message: "Không nhận thay việc của chính mình" };
  if (f.assigneeId !== f.from.id) return { status: 409, message: `Việc không còn giao cho ${fromUsername} — nạp lại rồi thử tiếp` };
  if (f.status === "DONE") return { status: 409, message: "Việc đã Xong — không nhận thay được" };
  if (f.status === "CANCELLED") return { status: 409, message: "Việc đã Hủy — không nhận thay được" };
  if (f.heldByPlan) return { status: 409, message: "Việc đang chờ duyệt (PO đề xuất) — chưa nhận thay được" };
  if (f.aiState !== null && f.aiState !== AI_STATES.SPEC_READY) {
    return { status: 409, message: "Việc đã bắt đầu trong dây chuyền AI — chỉ nhận thay việc chưa bắt đầu" };
  }
  return null;
}

export interface ClaimFacts {
  /** Trạng thái AI hiện tại / đích của lần đổi (transitionTask). */
  from: string | null;
  to: string;
  callerId: string;
  /** Người làm hiện tại của việc (đọc trong transaction đã khoá dòng). */
  assigneeId: string | null;
  /** Trong bot gọi + người làm, ai là bot Dev (devBotIdsAmong). */
  devBotIds: ReadonlySet<string>;
}

/**
 * Nhận việc đã có spec (ai:spec-san-sang → ai:dang-code): bot Dev rảnh có thể đã nhận thay (takeover đổi người làm) — bot Dev cũ không
 * còn là người làm thì không nhận nữa (409), tránh 2 bot cùng code 1 việc. Bot gọi không phải Dev, việc giao người / chưa giao ai → như
 * cũ. null = được.
 */
export function claimBlockReason(f: ClaimFacts): string | null {
  if (f.from !== AI_STATES.SPEC_READY || f.to !== AI_STATES.CODING) return null;
  if (f.assigneeId === null || f.assigneeId === f.callerId) return null;
  return f.devBotIds.has(f.callerId) && f.devBotIds.has(f.assigneeId) ? "Việc đã được bot Dev khác nhận" : null;
}
