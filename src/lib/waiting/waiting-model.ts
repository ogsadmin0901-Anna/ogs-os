// "Chờ tôi" — việc agent đã làm xong phần mình, đang chờ NGƯỜI: ai là người phải xử lý từng việc (1 người), câu thông báo, nhắc hằng
// ngày. THUẦN — có test (waiting-model.test.ts). Luật ai được làm gì nằm ở chỗ cũ, ở đây chỉ chọn 1 người theo đúng luật đó:
//  - Chờ duyệt code (ai:cho-duyet-code): người được bấm "Duyệt code" (canApproveCode — code-review-rule.ts), chọn theo thứ tự như "Cần
//    người": người phụ trách → PIC dự án → người tạo → người được giao; ai không được duyệt thì bỏ qua.
//  - Cần người (ai:can-nguoi): needsHumanRecipient (needs-human-model.ts) — dùng thẳng, không viết lại.
//  - Việc PO đề xuất chờ duyệt (plan_state de-xuat): PIC dự án; admin cũng thấy trong danh sách nhưng không được báo.

import { canApproveCode } from "@/lib/agent/code-review-rule";
import type { PersonFact } from "@/lib/agent/needs-human-model";
import { vnParts } from "@/lib/vn-time";
import { userTaskLabel, type UserTaskParts } from "@/lib/work-item-task-code";

/** Người trong luật: bot (có token agent) / admin hệ thống (User.role ADMIN). */
export interface WaitingPerson extends PersonFact {
  isAdmin: boolean;
}

export interface CodeReviewFacts {
  /** Người phụ trách theo thứ tự ưu tiên: subtask → việc (cha). null = ô trống. */
  managers: readonly (WaitingPerson | null)[];
  /** PIC dự án chứa việc (qua Epic cha — như luật server). null = việc lẻ / dự án chưa có PIC. */
  projectOwner: WaitingPerson | null;
  /** Người tạo việc (subtask: người tạo việc cha — như luật server). */
  reporter: WaitingPerson | null;
  /** Người được giao (subtask: của subtask). */
  assignee: WaitingPerson | null;
  /** Người vừa đổi trạng thái — không chọn chính họ. null = không loại ai. */
  actorId: string | null;
  /**
   * Người quy trình CHỈ ĐỊNH làm bước (Người duyệt code / bước người tự thêm — owner Q1: THAY người phụ trách). Người gọi đã kiểm còn
   * làm việc; null / không truyền = luật cũ.
   */
  designatedId?: string | null;
}

/** id người phải duyệt code (hoặc làm bước người), null = không có ai (vd PIC dự án là bot và không có người phụ trách). */
export function codeReviewResponsible(f: CodeReviewFacts): string | null {
  if (f.designatedId) return f.designatedId === f.actorId ? null : f.designatedId;
  const projectOwnerId = f.projectOwner?.id ?? null;
  const reporterId = f.reporter?.id ?? null;
  const managerIds = f.managers.map((m) => m?.id ?? null);
  const candidates = [...f.managers, f.projectOwner, f.reporter, f.assignee];
  const found = candidates.find(
    (p): p is WaitingPerson =>
      p !== null &&
      !p.isAgent &&
      p.id !== f.actorId &&
      canApproveCode({ userId: p.id, isSystemAdmin: p.isAdmin, isBot: p.isAgent, projectOwnerId, reporterId, managerIds }),
  );
  return found?.id ?? null;
}

/** Người được báo khi Agent PO nộp đề xuất: PIC dự án (người thật, không phải người vừa đổi). */
export function planProposalReviewer(owner: PersonFact | null, actorId: string | null): string | null {
  return owner && !owner.isAgent && owner.id !== actorId ? owner.id : null;
}

/** Ai thấy việc PO đề xuất chờ duyệt của 1 dự án trong "Chờ tôi": PIC dự án, admin. */
export function canSeePlanProposals(viewer: { id: string; isAdmin: boolean }, ownerId: string | null): boolean {
  return viewer.isAdmin || (ownerId !== null && ownerId === viewer.id);
}

const TITLE_MAX = 255;

// OGS-331: tiêu đề thông báo chỉ dùng mã người dùng thấy (TASK-####; việc con "TASK-<cha> › <tên>"; không có mã → tên) — không KEY-số.

/** "Chờ bạn duyệt code: TASK-0360 <tên>" · việc con "… TASK-0360 › <tên việc con>" · không có mã "… <tên>". */
export function codeReviewNoticeTitle(task: UserTaskParts): string {
  return `Chờ bạn duyệt code: ${userTaskLabel(task)}`.slice(0, TITLE_MAX);
}

/**
 * "TASK-0360 chờ bạn: Người test tay — <tên việc>" · việc con (AC4) "TASK-0360 › <tên việc con> chờ bạn: Người test tay" · không có mã
 * → "Chờ bạn: … — <tên>".
 */
export function humanStepNoticeTitle(task: UserTaskParts, stepTitle: string): string {
  if (task.code && task.sub) return `${userTaskLabel(task)} chờ bạn: ${stepTitle}`.slice(0, TITLE_MAX);
  return `${task.code ? `${task.code} chờ bạn` : "Chờ bạn"}: ${stepTitle} — ${task.name}`.slice(0, TITLE_MAX);
}

/** "Cần người xử lý: TASK-0360 <tên>" · việc con "… TASK-0360 › <tên việc con>" · không có mã "… <tên>". */
export function needsHumanNoticeTitle(task: UserTaskParts): string {
  return `Cần người xử lý: ${userTaskLabel(task)}`.slice(0, TITLE_MAX);
}

/** Nội dung thông báo bước người: 2 dòng đầu (có chữ) của hướng dẫn bước; không có hướng dẫn → câu mặc định. */
export function humanStepNoticeMessage(instructions: string): string {
  const lines = instructions.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 2);
  return lines.length > 0 ? lines.join("\n") : "Mở việc, làm bước này rồi bấm “Xong” (hoặc “Trả lại” nếu chưa đạt).";
}

export function planProposalNoticeTitle(count: number, projectName: string): string {
  return `Agent PO đề xuất ${count} việc chờ bạn duyệt — ${projectName}`.slice(0, TITLE_MAX);
}

export interface WaitingCounts {
  codeReview: number;
  /** Việc đang ở bước NGƯỜI tự thêm của quy trình chờ người này bấm Xong / Trả lại. Không truyền = 0. */
  humanSteps?: number;
  needsHuman: number;
  planProposals: number;
}

export function waitingTotal(c: WaitingCounts): number {
  return c.codeReview + (c.humanSteps ?? 0) + c.needsHuman + c.planProposals;
}

/** "Bạn có N việc đang chờ: X duyệt code · W bước chờ bạn · Y cần người · Z việc PO đề xuất" (bỏ phần bằng 0). Không có việc → null. */
export function waitingSummaryTitle(c: WaitingCounts): string | null {
  const total = waitingTotal(c);
  if (total === 0) return null;
  const parts = [
    c.codeReview > 0 && `${c.codeReview} duyệt code`,
    (c.humanSteps ?? 0) > 0 && `${c.humanSteps} bước chờ bạn`,
    c.needsHuman > 0 && `${c.needsHuman} cần người`,
    c.planProposals > 0 && `${c.planProposals} việc PO đề xuất`,
  ].filter((p): p is string => typeof p === "string");
  return `Bạn có ${total} việc đang chờ: ${parts.join(" · ")}`;
}

/** Giờ VN bắt đầu nhắc hằng ngày. */
export const WAITING_REMINDER_HOUR = 8;

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Khoá "đã nhắc hôm nay" (bảng hrm_reminder_log, dùng chung — tạo trùng khoá = đã nhắc): `cho-toi:<user>:<ngày VN>`. Trước 08:00 giờ
 * VN → null (chưa tới giờ nhắc).
 */
export function waitingReminderKey(userId: string, now: Date = new Date()): string | null {
  const vn = vnParts(now);
  if (vn.hour < WAITING_REMINDER_HOUR) return null;
  return `cho-toi:${userId}:${vn.year}-${pad(vn.month)}-${pad(vn.day)}`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Đã chờ bao lâu: "vừa xong" (< 1 phút) / "N phút" / "N giờ" / "N ngày". */
export function waitingAgeLabel(since: Date, now: Date = new Date()): string {
  const ms = now.getTime() - since.getTime();
  if (ms < MINUTE) return "vừa xong";
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)} phút`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)} giờ`;
  return `${Math.floor(ms / DAY)} ngày`;
}

export interface ProposalProject {
  id: string;
  name: string;
  spaceId: string;
  spaceName: string;
  ownerId: string | null;
}

export interface ProposalGroup {
  projectId: string;
  projectName: string;
  spaceId: string;
  spaceName: string;
  count: number;
  /** Việc chờ lâu nhất được đề xuất lúc nào. */
  since: Date;
  /** Người xem là PIC (người phải duyệt) — admin xem dự án người khác thì false (không tính vào nhắc hằng ngày). */
  mine: boolean;
}

/** Gom việc PO đề xuất chờ duyệt theo dự án (chỉ dự án trong `projects`), dự án chờ lâu nhất trước. */
export function groupPlanProposals(
  projects: readonly ProposalProject[],
  items: readonly { projectId: string | null; createdAt: Date }[],
  viewerId: string,
): ProposalGroup[] {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const groups = new Map<string, ProposalGroup>();
  for (const it of items) {
    const p = it.projectId ? byId.get(it.projectId) : undefined;
    if (!p) continue;
    const g = groups.get(p.id);
    groups.set(
      p.id,
      g
        ? { ...g, count: g.count + 1, since: it.createdAt < g.since ? it.createdAt : g.since }
        : { projectId: p.id, projectName: p.name, spaceId: p.spaceId, spaceName: p.spaceName, count: 1, since: it.createdAt, mine: p.ownerId === viewerId },
    );
  }
  return [...groups.values()].sort((a, b) => a.since.getTime() - b.since.getTime());
}
