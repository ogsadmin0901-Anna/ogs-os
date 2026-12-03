// Hàng việc của Agent PO với Discovery (docs/superpowers/specs/2026-11-10-project-file-pic-discovery-design.md mục 4.4–4.5, 6):
//  - ai chấm / nhận mục (discoveryOwnerBot), mục nào cần chấm lại (needsDiscoveryScore);
//  - mục "Làm ngay" đang chờ gì (discoveryWaitReason) và đã sẵn sàng cho PO đưa vào dự án chưa (isAdoptCandidate / adoptBlockReason);
//  - thứ tự dòng trên tab Discovery (compareDiscoveryRows).
// THUẦN (client + server) — có test. Chỉ import KIỂU.

import type { WorkItemIntake } from "@prisma/client";

export interface PlanBot {
  id: string;
  username: string;
}

/**
 * Bot chấm / nhận mục Discovery: mục có dự án có Agent lên plan → bot đó; còn lại (chưa gắn dự án, hoặc dự án chưa chọn Agent lên plan)
 * → bot `canPlan` là thành viên space có username nhỏ nhất; không có bot nào → null (mục chờ người).
 */
export function discoveryOwnerBot(item: { projectPlannerId: string | null }, spaceCanPlanBots: readonly PlanBot[]): string | null {
  if (item.projectPlannerId) return item.projectPlannerId;
  const first = [...spaceCanPlanBots].sort((a, b) => (a.username < b.username ? -1 : a.username > b.username ? 1 : 0))[0];
  return first?.id ?? null;
}

// Trạng thái plan cả dự án KHÔNG còn giữ mục "Làm ngay" (2026-11-17 — duyệt từng việc PO đề xuất,
// docs/superpowers/specs/2026-11-17-project-per-item-approval-design.md): PO đưa mục vào dự án lúc nào cũng được.

export type DiscoveryWaitReason = "need-project" | "need-planner";

/**
 * Mục "Làm ngay" đang chờ gì trước khi PO nhận được: chưa gắn dự án → need-project; dự án chưa chọn Agent lên plan → need-planner; còn
 * lại → null. Mục chưa Làm ngay → null.
 */
export function discoveryWaitReason(
  item: { intake: WorkItemIntake; discoveryProjectId: string | null },
  project: { plannerId: string | null } | null,
): DiscoveryWaitReason | null {
  if (item.intake !== "ACCEPTED") return null;
  if (!item.discoveryProjectId || !project) return "need-project";
  return project.plannerId ? null : "need-planner";
}

/**
 * "Làm ngay" cần dự án (spec 4.4): mục chưa gắn dự án mà người quyết không chọn dự án trong hộp quyết → chặn. Space chưa có dự án nào →
 * không có gì để chọn, Làm ngay như cũ (mục không vào hàng của Agent PO). null = được.
 */
export function acceptProjectBlocker(f: { missingProject: number; chosenProject: boolean; spaceHasProjects: boolean }): string | null {
  if (f.missingProject === 0 || f.chosenProject || !f.spaceHasProjects) return null;
  return "Chọn dự án cho mục \"Làm ngay\" — Agent lên plan của dự án sẽ viết spec và giao Dev";
}

/** Câu hiện trên dòng / panel (tiếng Việt nghiệp vụ). */
export const DISCOVERY_WAIT_LABEL: Record<DiscoveryWaitReason, string> = {
  "need-project": "Chưa chọn dự án",
  "need-planner": "Dự án chưa có Agent lên plan",
};

/** Sự kiện để xét mục "Làm ngay" có vào hàng nhận của PO không. */
export interface AdoptFacts {
  intake: WorkItemIntake;
  discoveryProjectId: string | null;
  /** Dự án của Epic cha hiện tại (null = không có cha / cha không phải Epic gắn dự án). */
  parentProjectId: string | null;
  /**
   * Mục được NGƯỜI quyết "Làm ngay" qua Discovery (intakeDecidedAt có, người quyết không phải bot). Việc tạo thẳng vào Backlog (không qua
   * Discovery) không bao giờ vào hàng nhận — dù có ai gắn dự án.
   */
  decidedByHuman: boolean;
  /** Mục đã có nhãn dây chuyền `ai:*`. */
  hasAiLabel: boolean;
  /** Việc đã bắt đầu (khác TO DO) — người đang làm / đã xong. */
  started: boolean;
}

/** Đã nằm trong Epic của đúng dự án của mục. */
export function isAdopted(f: Pick<AdoptFacts, "discoveryProjectId" | "parentProjectId">): boolean {
  return f.discoveryProjectId !== null && f.parentProjectId === f.discoveryProjectId;
}

/**
 * Hàng nhận của PO: mục người quyết "Làm ngay" qua Discovery, có dự án, chưa vào dây chuyền AI, chưa bắt đầu. Mục đã nằm trong Epic của
 * dự án mà CHƯA có nhãn `ai:*` vẫn ở hàng (PATCH xong mà /state hỏng → bộ chạy chạy lại, PATCH lại y như cũ rồi /state).
 */
export function isAdoptCandidate(f: AdoptFacts): boolean {
  return f.intake === "ACCEPTED" && f.discoveryProjectId !== null && f.decidedByHuman && !f.hasAiLabel && !f.started;
}

/**
 * Lý do không cho đường nhận (adoptFor) chạy trên mục này → 409: không do người quyết qua Discovery / đã bắt đầu / đã vào dây chuyền AI.
 * Mục đã nằm trong Epic của dự án nhưng chưa có nhãn `ai:*` → ĐƯỢC chạy lại (thử lại sau khi /state hỏng). Chặn mục có nhãn `ai:*` giữ
 * đúng thứ tự "đặt Epic cha TRƯỚC, gắn ai:spec-san-sang SAU" — luật khoá cha của việc trong dây chuyền (Task 5) không bao giờ vướng.
 * Luật quyền / dự án / plan: checkAdoptScope (lib/agent/plan-scope.ts). null = được.
 */
export function adoptBlockReason(f: AdoptFacts): { status: 409; message: string } | null {
  if (!f.decidedByHuman) return { status: 409, message: "Mục không được người quyết \"Làm ngay\" qua Discovery — không đưa vào dự án qua adoptFor" };
  if (f.started) return { status: 409, message: "Việc đã bắt đầu / đã Xong — không đưa vào dự án nữa" };
  if (f.hasAiLabel) return { status: 409, message: "Mục đã vào dây chuyền AI — không nhận lại qua adoptFor" };
  return null;
}

/** Sự kiện cho cạnh "chưa có nhãn → ai:spec-san-sang" khi PO vừa đưa mục vào dự án (POST /state, transitionTask). */
export interface AdoptTransitionFacts {
  /** Token đang gọi bật canPlan. */
  canPlan: boolean;
  botId: string;
  intake: WorkItemIntake;
  discoveryProjectId: string | null;
  /** Người quyết "Làm ngay" qua Discovery (xem AdoptFacts.decidedByHuman). */
  decidedByHuman: boolean;
  /** Dự án của Epic cha (null = không có). */
  parentProjectId: string | null;
  /** Agent lên plan của dự án Epic cha. */
  plannerId: string | null;
}

/**
 * Mở cạnh null → ai:spec-san-sang không cần "DUYỆT SPEC" của người (người đã quyết "Làm ngay" qua Discovery; spec do PO viết — spec mục
 * 4.5): token canPlan của đúng Agent lên plan, mục đã nằm trong Epic của đúng dự án đã gắn.
 */
export function adoptTransitionAllowed(f: AdoptTransitionFacts): boolean {
  return (
    f.canPlan &&
    f.plannerId === f.botId &&
    f.intake === "ACCEPTED" &&
    f.decidedByHuman &&
    isAdopted(f)
  );
}

/** Sự kiện để đổi ô Dự án của 1 mục (setDiscoveryProject). */
export interface ProjectChangeFacts {
  /** Loại / space dùng được Discovery (canBeProposed). */
  proposable: boolean;
  intake: WorkItemIntake;
  decidedByHuman: boolean;
  adopted: boolean;
  /** Người gọi là bot (có token agent). */
  isBot: boolean;
  /** Người gọi có quyền quyết Discovery ("issue.decide"). */
  canDecide: boolean;
  /** Dự án mới (null = bỏ trống). */
  projectId: string | null;
}

/**
 * Ai đổi được ô Dự án: mục còn ở Discovery → ai sửa được mục (đã kiểm ở action); mục đã "Làm ngay" → CHỈ người có quyền quyết Discovery,
 * mục phải được người quyết qua Discovery (việc Backlog thường không được gắn dự án — gắn vào là vào hàng nhận của PO, đi thẳng Spec sẵn
 * sàng không qua duyệt spec), không bỏ trống, chưa nằm trong Epic của dự án. Bot không bao giờ. null = được.
 */
export function projectChangeBlocker(f: ProjectChangeFacts): string | null {
  if (f.isBot) return "Bot không đổi dự án của mục Discovery";
  if (!f.proposable) return "Chỉ Story / Task của space Scrum dùng Discovery mới gắn dự án được";
  if (f.intake !== "ACCEPTED") return null;
  if (!f.decidedByHuman) return "Việc không qua Discovery — không gắn dự án Discovery được";
  if (!f.canDecide) return "Chỉ người có quyền quyết định ở Discovery mới đổi dự án của mục đã Làm ngay";
  if (!f.projectId) return "Mục đã \"Làm ngay\" cần có dự án";
  if (f.adopted) return "Mục đã nằm trong Epic của dự án — đổi Epic cha thay vì đổi dự án";
  return null;
}

/** Cần (chấm) lại: chưa chấm, hoặc NGƯỜI bình luận sau lần chấm cuối. */
export function needsDiscoveryScore(f: { scoredAt: Date | null; lastHumanCommentAt: Date | null }): boolean {
  if (!f.scoredAt) return true;
  return f.lastHumanCommentAt !== null && f.lastHumanCommentAt.getTime() > f.scoredAt.getTime();
}

/** Thứ tự dòng: Ưu tiên giảm dần, chưa chấm (null) cuối; hoà → giữ thứ tự cũ (`order`, vd thứ tự xếp hạng). */
export function compareDiscoveryRows(a: { priority: number | null; order: number }, b: { priority: number | null; order: number }): number {
  if (a.priority !== b.priority) {
    if (a.priority === null) return 1;
    if (b.priority === null) return -1;
    return b.priority - a.priority;
  }
  return a.order - b.order;
}

/**
 * Epic tạo qua `adoptFor` — mỗi mục Discovery tối đa 1: chưa tạo / Epic đã xoá → "create"; Epic đã tạo còn trong dự án → "reuse" (POST lặp
 * trả lại Epic đó); còn tồn tại mà đã rời dự án → "conflict" (409).
 */
export function adoptEpicDecision(prev: { exists: boolean; inProject: boolean } | null): "create" | "reuse" | "conflict" {
  if (!prev || !prev.exists) return "create";
  return prev.inProject ? "reuse" : "conflict";
}

/**
 * Bot tạo mục Discovery (POST /tasks {discovery:true}): chỉ space Scrum, không phải space có bảng Feedback (tab Discovery ở đó là trang
 * Feedback — mục tạo ra không ai thấy để quyết → 409), loại đề xuất được. null = được.
 */
export function discoveryCreateBlocker(f: { scrum: boolean; feedbackBoard: boolean; proposable: boolean }): { status: 400 | 409; message: string } | null {
  if (!f.scrum) return { status: 400, message: "Discovery chỉ có ở space Scrum" };
  if (f.feedbackBoard) return { status: 409, message: "Space này dùng bảng Feedback thay cho tab Discovery — không tạo mục Discovery ở đây (người không thấy để quyết)" };
  if (!f.proposable) return { status: 400, message: "Chỉ Story / Task đưa vào Discovery được" };
  return null;
}
