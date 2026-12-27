import type { Prisma } from "@prisma/client";

// OGS-118: tách việc của NGƯỜI và việc của AGENT AI ở mọi danh sách việc + số liệu. THUẦN (dùng được ở client) — test: work-kind-model.test.ts.
//  - Phân loại theo NGƯỜI LÀM (assignee): người làm là tài khoản agent (bot AI — src/lib/work-kind/work-kind-server.ts
//    getAgentAssigneeIds) → "agent"; người thật (kể cả Admin) hoặc chưa có người làm → "people". Không đổi bảng dữ liệu.
//  - Bộ chuyển "Người | Agent AI | Tất cả" trên Backlog / Bảng / Timeline / Việc của tôi / Lịch → Toàn đội; lựa chọn lưu localStorage
//    theo người dùng + trang (+ space): khoá `ogs:assignee-kind:<userId>:<trang>[:<spaceId>]`, giá trị people | agent | all.
//  - Mặc định: Người. Admin ở space phát triển (FEEDBACK_SPACE_KEY): Tất cả.
//  - Nhân viên không phải Admin chỉ thấy việc agent mà họ là Người phụ trách / người duyệt (code / plan) — lọc ở truy vấn server
//    (staffVisibleWorkWhere). Link trực tiếp, thông báo, tìm kiếm KHÔNG lọc.
//  - OGS-315 (trang Việc của tôi): "Việc Dev/Agent" = việc ở space phát triển (space xây OS — FEEDBACK_SPACE_KEY, gửi xuống qua
//    WorkKindContext.devSpaceKey) HOẶC người làm là agent (devAgentKindOf). Việc ở space phát triển giao cho người thật vẫn là Dev/Agent.
//    Mặc định của trang khi chưa lưu: Người (ẩn Dev/Agent) với mọi người, kể cả Admin. Giá trị lưu / ?kind= vẫn people | agent | all.

/** Dữ liệu bộ chuyển server gửi xuống giao diện (work-kind-server.ts getWorkKindContext) — ngoài id bot không gửi gì của người khác. */
export interface WorkKindContext {
  userId: string;
  isAdmin: boolean;
  /** Đang ở space phát triển (Admin mặc định "Tất cả"). */
  isDevSpace: boolean;
  /** Id tài khoản agent — phân loại việc theo người làm. */
  agentIds: string[];
  /** OGS-315: mã space phát triển (space xây OS) — việc ở space này là "Việc Dev/Agent" ở trang Việc của tôi. Thiếu = chỉ xét người làm. */
  devSpaceKey?: string | null;
}

/** Chế độ của bộ chuyển. */
export type AssigneeKind = "people" | "agent" | "all";
/** Loại của 1 việc. */
export type WorkKind = "people" | "agent";

export const ASSIGNEE_KINDS: readonly AssigneeKind[] = ["people", "agent", "all"];

/** Tham số URL đặt sẵn bộ chuyển khi mở trang (OGS-191 — vd /calendar?view=tasks&kind=agent từ Tổng quan CEO). */
export const ASSIGNEE_KIND_PARAM = "kind";

/** Trang có bộ chuyển (phần khoá lưu lựa chọn). */
export type AssigneeKindPage = "backlog" | "board" | "timeline" | "my-tasks" | "team-week";

export function parseAssigneeKind(value: unknown): AssigneeKind | null {
  return typeof value === "string" && (ASSIGNEE_KINDS as readonly string[]).includes(value) ? (value as AssigneeKind) : null;
}

/** Khoá localStorage của lựa chọn: theo người dùng + trang (+ space với trang thuộc space). */
export function assigneeKindStorageKey(userId: string, page: AssigneeKindPage, spaceId?: string | null): string {
  return `ogs:assignee-kind:${userId}:${page}${spaceId ? `:${spaceId}` : ""}`;
}

/** Khoá localStorage của các nhóm đang thu gọn (chế độ "Tất cả") — cạnh khoá lựa chọn. */
export function collapsedKindsStorageKey(userId: string, page: AssigneeKindPage, spaceId?: string | null): string {
  return `${assigneeKindStorageKey(userId, page, spaceId)}:collapsed`;
}

/**
 * Lựa chọn khi chưa lưu gì: Admin ở space phát triển → Tất cả; còn lại → Người. OGS-315: trang Việc của tôi luôn Người (ẩn việc
 * Dev/Agent) — kể cả Admin.
 */
export function defaultAssigneeKind(flags: { isAdmin: boolean; isDevSpace: boolean }, page?: AssigneeKindPage): AssigneeKind {
  if (page === "my-tasks") return "people";
  return flags.isAdmin && flags.isDevSpace ? "all" : "people";
}

/** Bộ chuyển hiện khi: Admin (luôn) · nhân viên có ít nhất 1 việc agent liên quan (server đã lọc → có việc agent trong dữ liệu). */
export function showAssigneeKindSwitch(flags: { isAdmin: boolean; agentCount: number }): boolean {
  return flags.isAdmin || flags.agentCount > 0;
}

/** Lựa chọn dùng thật: đã lưu (hợp lệ) → dùng; không thì mặc định. Không thấy bộ chuyển → luôn "Người". */
export function resolveAssigneeKind(stored: unknown, fallback: AssigneeKind, switchVisible: boolean): AssigneeKind {
  if (!switchVisible) return "people";
  return parseAssigneeKind(stored) ?? fallback;
}

/** Loại của việc theo người làm. Chưa có người làm → "people". */
export function workKindOf(assigneeId: string | null | undefined, agentIds: ReadonlySet<string>): WorkKind {
  return assigneeId && agentIds.has(assigneeId) ? "agent" : "people";
}

/** Cùng mã space (không phân biệt hoa thường / khoảng trắng). Thiếu một bên → không khớp. */
export function sameSpaceKey(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return a.trim().toUpperCase() === b.trim().toUpperCase();
}

/**
 * OGS-315: loại việc ở trang Việc của tôi — "agent" (= Việc Dev/Agent) khi người làm là agent HOẶC việc ở space phát triển (kể cả giao cho
 * người thật); còn lại "people" (việc vận hành).
 */
export function devAgentKindOf(
  item: { assigneeId: string | null | undefined; spaceKey: string | null | undefined },
  agentIds: ReadonlySet<string>,
  devSpaceKey: string | null | undefined,
): WorkKind {
  if (workKindOf(item.assigneeId, agentIds) === "agent") return "agent";
  return sameSpaceKey(item.spaceKey, devSpaceKey) ? "agent" : "people";
}

export function matchesAssigneeKind(kind: AssigneeKind, workKind: WorkKind): boolean {
  return kind === "all" || kind === workKind;
}

export interface KindCounts {
  people: number;
  agent: number;
  all: number;
}

export function countByWorkKind<T>(items: readonly T[], kindOf: (item: T) => WorkKind): KindCounts {
  let agent = 0;
  for (const item of items) if (kindOf(item) === "agent") agent += 1;
  return { people: items.length - agent, agent, all: items.length };
}

/** Chia 2 nhóm (giữ thứ tự trong nhóm). */
export function splitByWorkKind<T>(items: readonly T[], kindOf: (item: T) => WorkKind): Record<WorkKind, T[]> {
  const out: Record<WorkKind, T[]> = { people: [], agent: [] };
  for (const item of items) out[kindOf(item)].push(item);
  return out;
}

/** Lọc theo chế độ của bộ chuyển. */
export function filterByAssigneeKind<T>(items: readonly T[], kind: AssigneeKind, kindOf: (item: T) => WorkKind): T[] {
  return kind === "all" ? [...items] : items.filter((item) => kindOf(item) === kind);
}

/** Thứ tự 2 nhóm ở chế độ "Tất cả": Người trước, Agent AI sau. */
export const WORK_KIND_GROUPS: readonly WorkKind[] = ["people", "agent"];

/** % hoàn thành (làm tròn) — không có việc → null. */
export function donePercent(done: number, total: number): number | null {
  return total > 0 ? Math.round((done / total) * 100) : null;
}

// ---------- Điều kiện truy vấn (Prisma) — dùng chung cho danh sách và số liệu ----------

/** Việc của 1 loại theo danh sách id agent. Không có agent nào → "agent" không khớp việc nào, "people" = mọi việc. */
export function workKindWhere(kind: WorkKind, agentIds: readonly string[]): Prisma.WorkItemWhereInput {
  if (kind === "agent") return { assigneeId: { in: [...agentIds] } };
  if (agentIds.length === 0) return {};
  // OR (không NOT trên cột tuỳ chọn): NOT IN với NULL là NULL → việc chưa có người làm phải ghi riêng.
  return { OR: [{ assigneeId: null }, { assigneeId: { notIn: [...agentIds] } }] };
}

/**
 * "Việc nhân viên được thấy": Admin → mọi việc ({}). Nhân viên → việc của người + việc agent mà họ là Người phụ trách / người duyệt
 * code (reviewerId) / người duyệt plan (planReviewedById).
 */
export function staffVisibleWorkWhere(viewer: { userId: string; isAdmin: boolean }, agentIds: readonly string[]): Prisma.WorkItemWhereInput {
  if (viewer.isAdmin || agentIds.length === 0) return {};
  return {
    OR: [
      { assigneeId: null },
      { assigneeId: { notIn: [...agentIds] } },
      { managerId: viewer.userId },
      { reviewerId: viewer.userId },
      { planReviewedById: viewer.userId },
    ],
  };
}

/** Bản lọc trong bộ nhớ của staffVisibleWorkWhere — cho dữ liệu đọc từ cache dùng chung (vd danh sách việc trong sprint). */
export function staffCanSeeWork(
  viewer: { userId: string; isAdmin: boolean },
  agentIds: ReadonlySet<string>,
  item: { assigneeId: string | null | undefined; managerId?: string | null; reviewerId?: string | null; planReviewedById?: string | null },
): boolean {
  if (viewer.isAdmin || !item.assigneeId || !agentIds.has(item.assigneeId)) return true;
  return item.managerId === viewer.userId || item.reviewerId === viewer.userId || item.planReviewedById === viewer.userId;
}

// ---------- Cảnh báo khi tạo việc trong space phát triển ----------

/**
 * Tạo việc trong space phát triển (chỉ dành cho việc xây OS) mà người làm là NHÂN VIÊN (người thật, không phải Admin) → cảnh báo.
 * Agent / Admin / chưa chọn người làm → không cảnh báo. Chỉ là cảnh báo trên giao diện — server không chặn.
 */
export function needsStaffInDevSpaceWarning(input: { isDevSpace: boolean; assigneeId: string | null | undefined; agentIds: ReadonlySet<string>; adminIds: ReadonlySet<string> }): boolean {
  const { isDevSpace, assigneeId, agentIds, adminIds } = input;
  return isDevSpace && !!assigneeId && !agentIds.has(assigneeId) && !adminIds.has(assigneeId);
}
