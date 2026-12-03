// Ai được tạo / sửa task qua POST / PATCH /api/agent/v1/tasks, trong phạm vi nào (docs/agent-pipeline/README.md,
// docs/superpowers/specs/2026-11-17-project-per-item-approval-design.md). THUẦN — có test.
//  - Bot vai trò ADMIN (trợ lý của sếp): như cũ — mọi việc, quyền space như người thật.
//  - Token canPlan (Agent PO): Epic của dự án bot được chọn "Agent lên plan" (plannerId) và US / Task con trực tiếp của Epic đó — theo
//    TỪNG việc (work_item.plan_state, lib/projects/plan-item.ts), không còn khoá theo trạng thái plan cả dự án:
//      · thêm Epic / US bất cứ lúc nào (server gán de-xuat);
//      · việc người tạo (null) → không sửa trường nào, không bỏ, không đổi Epic cha (chỉ đọc + bình luận). Riêng việc người tạo đang
//        trong dây chuyền agent (giao bot / có nhãn ai:*) thì vẫn làm rõ spec (mô tả, repo, nhãn) như PM-AI ở mọi việc (luồng 2);
//      · de-xuat / can-sua → sửa đủ (kể cả "planState": "da-bo") — cả việc PO đã gắn "Cần người" lúc lên plan (chưa từng vào làm);
//      · da-duyet chưa vào làm → chỉ mô tả, repo, nhãn; đã vào làm (ai:spec-san-sang trở đi) → khoá cấu trúc (PLAN_LOCKED_FIELDS);
//      · da-bo → không sửa (người khôi phục).
//    Ngoài dự án: chỉ spec (mô tả, repo, nhãn).
//  - Đường riêng "đưa mục Discovery Làm ngay vào dự án" (body có `adoptFor`): checkAdoptScope.
//  - Bot khác: 403 như trước.
// Quyền space (tạo / sửa việc) vẫn do server action của người kiểm — ở đây chỉ là phạm vi thêm cho bot không phải ADMIN.

import type { WorkItemIntake } from "@prisma/client";
import type { PlanStatus } from "@/lib/projects/plan";
import type { PlanItemState } from "@/lib/projects/plan-item";

export interface PlanWriter {
  /** Vai trò hệ thống ADMIN. */
  isAdmin: boolean;
  /** Token bật canPlan (AgentToken.canPlan). */
  canPlan: boolean;
  botId: string;
}

/** Dự án mà việc thuộc về (Epic gắn dự án, hoặc dự án của Epic cha). */
export interface PlanProjectRef {
  id: string;
  name: string;
  /** Agent lên plan của dự án (bot Agent PO) — khác PIC (người). */
  plannerId: string | null;
  planStatus: PlanStatus | null;
}

/** Epic = nhóm việc của dự án; story = US / Task / Bug… con trực tiếp của Epic. */
export type PlanItemKind = "epic" | "story";

/** Trường cấu trúc — khoá khi việc đã vào làm (tên trường trong body PATCH). */
export const PLAN_LOCKED_FIELDS = ["title", "type", "parent", "assignee", "sprint", "points", "targets"] as const;

/** Trường spec — sửa được cả khi việc đã duyệt / đã vào làm. KHÔNG nằm trong PLAN_LOCKED_FIELDS. */
export const SPEC_FIELDS = ["description", "repos"] as const;

export interface ScopeDenied {
  status: 400 | 403 | 409;
  message: string;
}

export const NO_TASK_WRITE =
  "Bot này không được tạo / sửa task (chỉ bot có vai trò ADMIN, hoặc token canPlan trong dự án bot được chọn lên plan)";

/** Qua được cửa đầu tiên (trước khi đọc body / DB): ADMIN hoặc canPlan. */
export function canWriteTasks(w: PlanWriter): boolean {
  return w.isAdmin || w.canPlan;
}

function deny(status: ScopeDenied["status"], message: string): ScopeDenied {
  return { status, message };
}

function notPic(w: PlanWriter, project: PlanProjectRef): ScopeDenied | null {
  return project.plannerId === w.botId
    ? null
    : deny(403, `Bot không phải Agent lên plan của dự án "${project.name}" — chỉ lên plan cho dự án chọn mình ở ô "Agent lên plan"`);
}

/** Việc 1 bot đang sửa — theo plan_state của chính nó. */
export interface PlanItemFacts {
  planState: PlanItemState | null;
  /** Đã vào làm (ai:spec-san-sang trở đi) — theo luật plan: isPlanStarted (lib/agent/direct-assign.ts). */
  started: boolean;
  /** Việc đang trong dây chuyền agent: có nhãn ai:*, hoặc giao cho bot. */
  pipeline: boolean;
}

const DROPPED = "Việc đã bị bỏ — chỉ người (PIC dự án / admin) khôi phục được";

const HUMAN_ITEM =
  "Việc người tạo — Agent PO không sửa / bỏ / đổi Epic cha; chỉ đọc để tránh trùng, góp ý bằng bình luận (POST /tasks/<mã>/comments)";

export interface CreateScopeInput {
  kind: PlanItemKind;
  /** Epic: dự án ở trường `project`. US / Task: dự án của Epic cha (null = không có cha / cha không phải Epic gắn dự án). */
  project: PlanProjectRef | null;
  /** Body có `parent`. */
  hasParent?: boolean;
  /** plan_state của Epic cha (US / Task). */
  parentPlanState?: PlanItemState | null;
}

/** Tạo việc: null = được; ngược lại lý do bị chặn. */
export function checkCreateScope(w: PlanWriter, input: CreateScopeInput): ScopeDenied | null {
  if (w.isAdmin) return null;
  if (!w.canPlan) return deny(403, NO_TASK_WRITE);
  if (!input.project) {
    return deny(
      403,
      input.kind === "epic"
        ? `Bot lên plan chỉ tạo Epic gắn dự án mình lên plan — gửi kèm "project"`
        : `Bot lên plan chỉ tạo US / Task có "parent" là Epic của dự án mình lên plan`,
    );
  }
  const pic = notPic(w, input.project);
  if (pic) return pic;
  if (input.kind === "epic" && input.hasParent) return deny(403, "Epic của dự án không có việc cha — bỏ \"parent\"");
  if (input.parentPlanState === "da-bo") return deny(409, "Epic này đã bị bỏ — không thêm việc vào được");
  return null;
}

export interface UpdateScopeInput {
  kind: PlanItemKind;
  /** Dự án của việc: Epic gắn dự án, hoặc dự án của Epic cha. null = việc ngoài dự án. */
  project: PlanProjectRef | null;
  /** Tên các trường gửi lên trong body (title, type, parent, assignee, sprint, points, targets, labels, description…). */
  fields: readonly string[];
  /** `type` mới đổi Epic ↔ việc thường. */
  changesKind: boolean;
  /** Có đổi `parent`: dự án của Epic cha mới (null = bỏ cha / cha mới không phải Epic gắn dự án). undefined = không đổi cha. */
  newParentProject?: PlanProjectRef | null;
  /** plan_state + đã vào làm + trong dây chuyền của chính việc. */
  item: PlanItemFacts;
}

/** Trường PM-AI sửa được ở mọi việc: spec (mô tả, repo) + nhãn thường (vd giao-dien — việc giao thẳng có giao diện qua UI/UX). */
const SPEC_ONLY_FIELDS: readonly string[] = [...SPEC_FIELDS, "labels"];

/** Body chỉ gồm trường spec / nhãn (SPEC_ONLY_FIELDS) — không rỗng. */
function isSpecOnly(fields: readonly string[]): boolean {
  return fields.length > 0 && fields.every((f) => SPEC_ONLY_FIELDS.includes(f));
}

/** Trường bị khoá có trong `fields`. */
export function lockedFieldsIn(fields: readonly string[]): string[] {
  return PLAN_LOCKED_FIELDS.filter((f) => fields.includes(f));
}

/** Sửa việc: null = được; ngược lại lý do bị chặn. Luật dữ liệu (`targets` chỉ cho Epic gắn dự án) áp cho cả bot ADMIN. */
export function checkUpdateScope(w: PlanWriter, input: UpdateScopeInput): ScopeDenied | null {
  if (input.fields.includes("targets") && (input.kind !== "epic" || !input.project)) {
    return deny(400, `"targets" chỉ dùng cho Epic gắn dự án`);
  }
  if (w.isAdmin) return null;
  if (!w.canPlan) return deny(403, NO_TASK_WRITE);
  const { project, item } = input;
  // Spec (mô tả, repo) + nhãn: việc ngoài dự án → được (owner 2026-11-12: đừng chặn agent). Việc NGƯỜI TẠO trong dự án: chỉ khi việc đang
  // trong dây chuyền agent (giao bot / có nhãn ai:*) — PO tiếp nhận làm rõ spec (luồng 2). Việc PO đề xuất: chỉ Agent lên plan của dự án.
  if (isSpecOnly(input.fields)) {
    if (!project) return null;
    if (item.planState === null) return item.pipeline ? null : deny(403, HUMAN_ITEM);
    // Việc PO đề xuất: chỉ Agent lên plan của dự án sửa; việc đã bỏ thì không ai sửa (người khôi phục).
    return item.planState === "da-bo" ? deny(409, DROPPED) : notPic(w, project);
  }
  if (!project) return deny(403, "Bot lên plan chỉ sửa Epic / US / Task thuộc dự án mình lên plan (việc ngoài dự án: chỉ mô tả, repo, nhãn)");
  if (item.planState === null) return deny(403, HUMAN_ITEM);
  const pic = notPic(w, project);
  if (pic) return pic;
  if (input.changesKind) return deny(403, "Bot lên plan không đổi Epic ↔ US / Task được");
  if (input.kind === "epic" && input.fields.includes("parent")) return deny(403, "Epic của dự án không có việc cha");
  const stop = itemStateStop(item, input.fields);
  if (stop) return stop;
  if (input.newParentProject === undefined) return null;
  const dest = input.newParentProject;
  if (!dest) return deny(403, `"parent" mới phải là Epic của dự án bot lên plan`);
  return notPic(w, dest);
}

/**
 * Bot ghi mô tả (PUT /tasks/<mã>/description — mọi bot, kể cả PM-AI dây chuyền không có canPlan): việc NGƯỜI TẠO trong dự án mà không
 * nằm trong dây chuyền agent → 403 (PO không viết lại spec việc người); việc đã bỏ → 409. Bot ADMIN, việc ngoài dự án, việc PO đề xuất
 * (cả PM-AI dây chuyền ghi spec việc đã duyệt) → được. null = được.
 */
export function checkSpecWrite(w: PlanWriter, project: PlanProjectRef | null, item: PlanItemFacts): ScopeDenied | null {
  if (w.isAdmin || !project) return null;
  if (item.planState === "da-bo") return deny(409, DROPPED);
  return item.planState === null && !item.pipeline ? deny(403, HUMAN_ITEM) : null;
}

/** Luật theo plan_state của việc PO đề xuất (đã qua isSpecOnly): da-bo → 409; đã vào làm → khoá cấu trúc (409); đã duyệt chưa làm → chỉ spec (403). */
function itemStateStop(item: PlanItemFacts, fields: readonly string[]): ScopeDenied | null {
  if (item.planState === "da-bo") return deny(409, DROPPED);
  if (item.started) {
    const locked = lockedFieldsIn(fields);
    return locked.length > 0
      ? deny(409, `Việc đã vào làm — không sửa ${locked.join(", ")} được; mô tả, repo, nhãn, độ ưu tiên, trạng thái, ước lượng, ngày vẫn sửa được`)
      : null;
  }
  if (item.planState === "da-duyet") {
    return deny(403, "Việc đã duyệt — Agent PO chỉ sửa mô tả (spec), repo, nhãn; muốn đổi khác / bỏ thì bình luận đề xuất cho PIC dự án");
  }
  return null;
}

/**
 * Agent lên plan ghi chỉ tiêu của dự án (PUT /projects/<id>/targets): chỉ token canPlan của đúng bot ở ô "Agent lên plan" (cả bot ADMIN
 * khác cũng 403). Không còn khoá theo trạng thái plan cả dự án — chỉ tiêu người đã nhập số / đã gắn Epic giữ bằng checkTargetDrops. null = được.
 */
export function checkTargetWrite(w: PlanWriter, project: PlanProjectRef): ScopeDenied | null {
  if (!w.canPlan) return deny(403, "Token chưa bật canPlan — không ghi chỉ tiêu được");
  return notPic(w, project);
}

/** Chỉ tiêu đang có của dự án, đủ để biết bot bỏ được không. */
export interface TargetDropRow {
  id: string;
  name: string;
  /** Số thực tế người nhập — null = chưa nhập. */
  actual: number | null;
  /** Số Epic đang gắn chỉ tiêu này. */
  epicCount: number;
}

/**
 * Agent lên plan gửi lại cả bộ chỉ tiêu, dòng không gửi = xoá. Bot chỉ được bỏ chỉ tiêu chưa có số thực tế và chưa gắn Epic nào — bỏ
 * dòng người đã nhập số / đã gắn Epic thì mất dữ liệu của người → 409, bảo PO gửi lại dòng đó. null = được.
 */
export function checkTargetDrops(existing: readonly TargetDropRow[], sentIds: readonly string[]): ScopeDenied | null {
  const sent = new Set(sentIds);
  const kept = existing.filter((t) => !sent.has(t.id) && (t.actual !== null || t.epicCount > 0));
  if (kept.length === 0) return null;
  const names = kept.map((t) => `"${t.name}"`).join(", ");
  return deny(409, `Không bỏ được chỉ tiêu ${names}: đã có số thực tế hoặc đã gắn Epic — gửi lại các chỉ tiêu này (kèm id) cùng bộ chỉ tiêu mới`);
}

export interface AdoptScopeInput {
  /** Dự án nơi mục được đưa vào: dự án của Epic cha mới (PATCH), hoặc `project` của Epic mới (POST). */
  project: PlanProjectRef;
  /** Mục Discovery ghi ở `adoptFor`. */
  item: { intake: WorkItemIntake; discoveryProjectId: string | null };
}

/**
 * Đưa mục Discovery người đã quyết "Làm ngay" vào dự án (`adoptFor`): CHỈ token canPlan của đúng bot ở ô "Agent lên plan" (cả bot ADMIN
 * không phải planner cũng 403); mục phải là "Làm ngay" (409) và gắn đúng dự án này (403). Trạng thái plan cả dự án không còn chặn. Được
 * thì bot đặt Epic cha (của dự án), mô tả, người làm (bot Dev), hạn, hoặc tạo Epic mới trong dự án — không qua duyệt (người đã quyết làm;
 * spec mục 4.5). null = được.
 */
export function checkAdoptScope(w: PlanWriter, input: AdoptScopeInput): ScopeDenied | null {
  const { project, item } = input;
  if (!w.canPlan) return deny(403, "Token chưa bật canPlan — không đưa mục Discovery vào dự án được");
  const pic = notPic(w, project);
  if (pic) return pic;
  if (item.intake !== "ACCEPTED") return deny(409, "Mục Discovery chưa được người quyết \"Làm ngay\" — chưa đưa vào dự án được");
  if (item.discoveryProjectId !== project.id) {
    return deny(403, `Mục Discovery không gắn dự án "${project.name}" — chỉ đưa vào đúng dự án người đã chọn`);
  }
  return null;
}
