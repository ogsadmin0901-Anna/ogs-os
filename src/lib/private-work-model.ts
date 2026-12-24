// Việc Riêng tư (OGS-175) — luật THUẦN (có test private-work-model.test.ts). Không import server-only để test chạy bằng tsx.
//
// Việc có isPrivate = true chỉ NGƯỜI TẠO (reporterId) thấy: CEO / Quản trị / thành viên space / người theo dõi đều không thấy.
// Agent / bot / MCP / connector (và bot làm thay người) LUÔN không thấy, kể cả việc của chính chủ. Mọi thứ gắn với việc — việc con
// (2 tầng cha), subtask, bình luận, file, giờ làm, khối lịch, nhắc việc, lịch sử… — ẩn theo việc.
//
// Lọc lúc ĐỌC ở 1 chỗ: client Prisma `db` (src/lib/db.ts) chạy scopePrivateArgs cho MỌI truy vấn → không file nào phải nhớ gắn tay.
// Model "gắn với việc" tự suy từ schema (quan hệ 1-1 có khoá ngoại tới WorkItem / Subtask), test rà (private-work-audit.test.ts) báo
// khi thêm model / truy vấn mới mà chưa đi qua đây.

import type { Prisma } from "@prisma/client";

// ---------- Câu báo lỗi (giữ nguyên chữ: server-error-sources.ts dịch theo câu gốc) ----------

export const PRIVATE_ASSIGNEE_MSG = "Tắt Riêng tư trước khi giao cho người khác";
export const PRIVATE_OWNER_ONLY_MSG = "Chỉ người tạo việc mới bật / tắt được Riêng tư";
export const PRIVATE_AGENT_MSG = "Agent không tạo / bật được việc Riêng tư";
export const PRIVATE_REPORTER_MSG = "Tắt Riêng tư trước khi đổi người tạo việc";

// ---------- Người xem ----------

/**
 * Ai đang đọc: `user` = người thật (thấy việc Riêng tư của chính mình); `agent` = bot / MCP / connector / bot làm thay người;
 * `none` = không xác định được (job nền, cache dùng chung, script) → coi như agent: không thấy việc Riêng tư nào;
 * `system` = CHỈ vòng gửi nhắc việc (runAsReminderSweep) — thấy mọi việc để nhắc đúng người tạo; thông báo tới người khác bị chặn ở
 * src/lib/notify.ts, nhắc hạn chỉ gửi cho người làm (= người tạo với việc Riêng tư).
 */
export type PrivacyViewer = { kind: "user"; userId: string } | { kind: "agent" } | { kind: "none" } | { kind: "system" };

export interface PrivacyViewerInput {
  /** runAsAgent (route /api/agent/v1, kể cả `?for=` chạy thay người hỏi). */
  agentUserId?: string;
  /** runAsPerson — bot làm thay người thật: vẫn là agent. */
  personUserId?: string;
  /** runAsMcpUser — connector Claude. */
  mcpUserId?: string;
  /** runAsMobileUser — app Ogs OS: người thật. */
  mobileUserId?: string;
  /** Phiên đăng nhập Web (cookie). */
  sessionUserId?: string | null;
  sessionRole?: string | null;
}

/** Suy người xem từ ngữ cảnh gọi. Ngữ cảnh agent / MCP thắng mọi thứ khác; tài khoản bot (role SYSTEM) đăng nhập Web vẫn là agent. */
export function decidePrivacyViewer(input: PrivacyViewerInput): PrivacyViewer {
  if (input.agentUserId || input.personUserId || input.mcpUserId) return { kind: "agent" };
  if (input.mobileUserId) return { kind: "user", userId: input.mobileUserId };
  if (input.sessionUserId) return input.sessionRole === "SYSTEM" ? { kind: "agent" } : { kind: "user", userId: input.sessionUserId };
  return { kind: "none" };
}

// ---------- Điều kiện Prisma ----------

/** 1 việc (không xét cha) người xem được thấy: không Riêng tư, hoặc là người tạo. */
function selfVisible(viewer: PrivacyViewer): Prisma.WorkItemWhereInput {
  if (viewer.kind === "system") return {};
  return viewer.kind === "user" ? { OR: [{ isPrivate: false }, { reporterId: viewer.userId }] } : { isPrivate: false };
}

/**
 * Điều kiện Prisma cho WorkItem: bản thân việc, cha và ông của nó đều thấy được (việc con / cháu của việc Riêng tư ẩn theo).
 * Bọc AND để lỡ spread cùng OR của người gọi cũng không bị ghi đè — nên gộp bằng `{ AND: [filter, privateWorkWhere(...)] }`.
 */
export function privateWorkWhere(viewer: PrivacyViewer): Prisma.WorkItemWhereInput {
  if (viewer.kind === "system") return {};
  const self = selfVisible(viewer);
  const parentOk = (inner: Prisma.WorkItemWhereInput): Prisma.WorkItemWhereInput => ({
    OR: [{ parentId: null }, { parent: { is: inner } }],
  });
  return { AND: [self, parentOk({ AND: [self, parentOk(self)] })] };
}

/** Bản cho người thật (userId = người đang xem). */
export function privateWorkWhereForUser(userId: string): Prisma.WorkItemWhereInput {
  return privateWorkWhere({ kind: "user", userId });
}

/** Bản cho agent / bot / MCP / connector: luôn loại việc Riêng tư. */
export function privateWorkWhereForAgent(): Prisma.WorkItemWhereInput {
  return privateWorkWhere({ kind: "agent" });
}

/** Cùng luật với privateWorkWhere, chạy trên dữ liệu đã đọc (test / lọc trong bộ nhớ). */
export interface PrivacyRow {
  isPrivate: boolean;
  reporterId: string | null;
  parent?: PrivacyRow | null;
}

export function canViewPrivateRow(row: PrivacyRow, viewer: PrivacyViewer, depth = 0): boolean {
  if (viewer.kind === "system") return true;
  const selfOk = !row.isPrivate || (viewer.kind === "user" && row.reporterId === viewer.userId);
  if (!selfOk) return false;
  if (depth >= 2 || !row.parent) return true;
  return canViewPrivateRow(row.parent, viewer, depth + 1);
}

// ---------- Luật ghi ----------

export interface PrivateState {
  isPrivate: boolean;
  reporterId: string | null;
  assigneeId: string | null;
}

/**
 * Kiểm 1 lần tạo (before = null) / sửa. Trả câu lỗi hoặc null.
 *  - Bật / tắt Riêng tư: chỉ người tạo; agent không bật được (bot không bao giờ đọc lại được việc đó).
 *  - Việc Riêng tư: người làm là người tạo hoặc trống; không đổi người tạo khi còn Riêng tư.
 */
export function privateWriteError(input: {
  actorId: string;
  actorIsAgent: boolean;
  before: PrivateState | null;
  after: PrivateState;
}): string | null {
  const { actorId, actorIsAgent, before, after } = input;
  const toggled = before ? before.isPrivate !== after.isPrivate : after.isPrivate;
  if (toggled) {
    if (actorIsAgent) return PRIVATE_AGENT_MSG;
    if (before && before.reporterId !== actorId) return PRIVATE_OWNER_ONLY_MSG;
  }
  if (!after.isPrivate) return null;
  if (before?.isPrivate && before.reporterId !== after.reporterId) return PRIVATE_REPORTER_MSG;
  if (after.assigneeId && after.assigneeId !== after.reporterId) return PRIVATE_ASSIGNEE_MSG;
  return null;
}

// ---------- Gắn điều kiện vào mọi truy vấn (client `db`) ----------

/** Thao tác ĐỌC: thêm điều kiện vào `where` của chính model. Ghi (create / update / delete…) không lọc — quyền ghi kiểm trước đó. */
export const PRIVACY_READ_OPS: ReadonlySet<string> = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
  "count",
  "groupBy",
  "aggregate",
]);

/**
 * Quan hệ tới việc KHÔNG làm ẩn dòng (dòng có nội dung riêng, chỉ trỏ tham chiếu tới việc). Thêm quan hệ mới vào đây phải có lý do —
 * test rà kiểm mọi quan hệ còn lại đều được lọc.
 */
export const PRIVACY_UNGUARDED_RELATIONS: Readonly<Record<string, string>> = {
  "Idea.epic": "Ý tưởng / phản hồi là nội dung riêng; epic chỉ là nơi ý tưởng được đưa vào",
  "CrmCampaignContact.deal": "Khách trong chiến dịch là dữ liệu CRM riêng; deal chỉ là kết quả chuyển đổi",
  "WorkItem.financeWorkItem": "WorkItem lọc bằng privateWorkWhere (cha / ông), không theo việc tài chính gắn kèm",
  "WorkItem.parent": "WorkItem lọc bằng privateWorkWhere (đã gồm cha / ông)",
};

/** Dạng tối thiểu của DMMF (Prisma.dmmf.datamodel.models) mà phần lọc cần. */
export interface DmmfFieldLite {
  name: string;
  kind: string;
  type: string;
  isList: boolean;
  isRequired: boolean;
  relationFromFields?: readonly string[] | null;
}
export interface DmmfModelLite {
  name: string;
  fields: readonly DmmfFieldLite[];
}

type FieldInfo = { type: string; isList: boolean; isRelation: boolean };

export interface PrivacyIndex {
  /** model → field → thông tin (chỉ field quan hệ). */
  readonly relations: ReadonlyMap<string, ReadonlyMap<string, FieldInfo>>;
  /** Quan hệ 1-1 có khoá ngoại tới WorkItem / Subtask của từng model (đã bỏ PRIVACY_UNGUARDED_RELATIONS). */
  readonly guards: ReadonlyMap<string, readonly { field: string; fk: string; required: boolean; target: "WorkItem" | "Subtask" }[]>;
}

const GUARD_TARGETS = new Set(["WorkItem", "Subtask"]);

export function buildPrivacyIndex(models: readonly DmmfModelLite[]): PrivacyIndex {
  const relations = new Map<string, Map<string, FieldInfo>>();
  const guards = new Map<string, { field: string; fk: string; required: boolean; target: "WorkItem" | "Subtask" }[]>();
  for (const model of models) {
    const rel = new Map<string, FieldInfo>();
    const list: { field: string; fk: string; required: boolean; target: "WorkItem" | "Subtask" }[] = [];
    for (const f of model.fields) {
      if (f.kind !== "object") continue;
      rel.set(f.name, { type: f.type, isList: f.isList, isRelation: true });
      const fk = f.relationFromFields?.[0];
      if (f.isList || !fk || !GUARD_TARGETS.has(f.type)) continue;
      if (`${model.name}.${f.name}` in PRIVACY_UNGUARDED_RELATIONS) continue;
      list.push({ field: f.name, fk, required: f.isRequired, target: f.type as "WorkItem" | "Subtask" });
    }
    relations.set(model.name, rel);
    if (list.length > 0) guards.set(model.name, list);
  }
  return { relations, guards };
}

type Where = Record<string, unknown>;

/** Điều kiện của 1 model (null = model không gắn với việc). WorkItem = privateWorkWhere; model khác = mọi quan hệ tới việc đều thấy. */
export function privacyWhereFor(index: PrivacyIndex, model: string, viewer: PrivacyViewer, depth = 0): Where | null {
  if (viewer.kind === "system") return null;
  if (model === "WorkItem") return privateWorkWhere(viewer) as Where;
  const list = index.guards.get(model);
  if (!list || depth > 2) return null;
  const parts: Where[] = [];
  for (const g of list) {
    const inner = privacyWhereFor(index, g.target, viewer, depth + 1);
    if (!inner) continue;
    const ok = { [g.field]: { is: inner } };
    parts.push(g.required ? ok : { OR: [{ [g.fk]: null }, ok] });
  }
  return parts.length === 0 ? null : { AND: parts };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Gộp điều kiện, GIỮ khoá của `existing` ở tầng ngoài (findUnique cần trường unique như `id` nằm ngay tầng đầu của where) — điều kiện
 * mới vào cuối mảng AND.
 */
export function mergeWhere(existing: unknown, extra: Where): Where {
  if (!isObj(existing)) return extra;
  const and = existing.AND === undefined ? [] : Array.isArray(existing.AND) ? existing.AND : [existing.AND];
  return { ...existing, AND: [...and, extra] };
}

/** aggregate CHỈ lấy _max / _min (số KEY-n, thứ tự Backlog kế tiếp) → không lọc, tránh cấp trùng số với việc Riêng tư của người khác. */
function isSequenceAggregate(args: Record<string, unknown>): boolean {
  const keys = Object.keys(args).filter((k) => k !== "where");
  return keys.length > 0 && keys.every((k) => k === "_max" || k === "_min");
}

/** Thêm `where` vào các quan hệ DANH SÁCH tới model gắn với việc trong include / select / _count (đệ quy). */
function walkSelection(index: PrivacyIndex, model: string, selection: unknown, viewer: PrivacyViewer): unknown {
  if (!isObj(selection)) return selection;
  const fields = index.relations.get(model);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(selection)) {
    if (key === "_count") {
      out[key] = walkCount(index, model, value, viewer);
      continue;
    }
    const info = fields?.get(key);
    if (!info || value === false || value === undefined) {
      out[key] = value;
      continue;
    }
    const cond = info.isList ? privacyWhereFor(index, info.type, viewer) : null;
    if (!cond && !isObj(value)) {
      out[key] = value;
      continue;
    }
    const base: Record<string, unknown> = isObj(value) ? { ...value } : {};
    if (cond) base.where = mergeWhere(base.where, cond);
    if (base.include !== undefined) base.include = walkSelection(index, info.type, base.include, viewer);
    if (base.select !== undefined) base.select = walkSelection(index, info.type, base.select, viewer);
    out[key] = base;
  }
  return out;
}

function walkCount(index: PrivacyIndex, model: string, value: unknown, viewer: PrivacyViewer): unknown {
  if (!isObj(value) || !isObj(value.select)) return value;
  const fields = index.relations.get(model);
  const select: Record<string, unknown> = {};
  for (const [rel, v] of Object.entries(value.select)) {
    const info = fields?.get(rel);
    const cond = info?.isList ? privacyWhereFor(index, info.type, viewer) : null;
    if (!cond || v === false) {
      select[rel] = v;
      continue;
    }
    const base: Record<string, unknown> = isObj(v) ? { ...v } : {};
    base.where = mergeWhere(base.where, cond);
    select[rel] = base;
  }
  return { ...value, select };
}

/**
 * Bản `args` đã gắn điều kiện Riêng tư cho 1 truy vấn Prisma (model, operation). Không đổi `args` gốc.
 *  - Đọc model gắn với việc → thêm vào `where`.
 *  - Mọi thao tác: quan hệ danh sách trong include / select / _count → thêm `where`.
 */
export function scopePrivateArgs(
  index: PrivacyIndex,
  model: string,
  operation: string,
  args: unknown,
  viewer: PrivacyViewer,
): unknown {
  if (!isObj(args)) {
    // findMany() / count() không đối số: vẫn phải lọc.
    if (args !== undefined || !PRIVACY_READ_OPS.has(operation)) return args;
    return scopePrivateArgs(index, model, operation, {}, viewer);
  }
  const out: Record<string, unknown> = { ...args };
  if (PRIVACY_READ_OPS.has(operation) && !(operation === "aggregate" && isSequenceAggregate(args))) {
    const cond = privacyWhereFor(index, model, viewer);
    if (cond) out.where = mergeWhere(out.where, cond);
  }
  if (out.include !== undefined) out.include = walkSelection(index, model, out.include, viewer);
  if (out.select !== undefined) out.select = walkSelection(index, model, out.select, viewer);
  return out;
}

/** Truy vấn này có cần biết người xem không (tránh đọc phiên cho truy vấn không đụng việc). */
export function needsPrivacyScope(index: PrivacyIndex, model: string | undefined, operation: string, args: unknown): boolean {
  if (!model) return false;
  if (model === "Notification" && PRIVACY_READ_OPS.has(operation)) return true;
  if (PRIVACY_READ_OPS.has(operation) && isGuardedModel(index, model)) return true;
  return isObj(args) && (selectionTouchesWork(index, model, args.include) || selectionTouchesWork(index, model, args.select));
}

function isGuardedModel(index: PrivacyIndex, model: string): boolean {
  return model === "WorkItem" || index.guards.has(model);
}

/** include / select có quan hệ danh sách (hoặc _count) tới model gắn với việc không. */
function selectionTouchesWork(index: PrivacyIndex, model: string, selection: unknown, depth = 0): boolean {
  if (!isObj(selection) || depth > 8) return false;
  const fields = index.relations.get(model);
  for (const [key, value] of Object.entries(selection)) {
    if (value === false || value === undefined) continue;
    if (key === "_count") {
      if (!isObj(value) || !isObj(value.select)) continue;
      for (const rel of Object.keys(value.select)) {
        const info = fields?.get(rel);
        if (info?.isList && isGuardedModel(index, info.type)) return true;
      }
      continue;
    }
    const info = fields?.get(key);
    if (!info) continue;
    if (info.isList && isGuardedModel(index, info.type)) return true;
    if (isObj(value) && (selectionTouchesWork(index, info.type, value.include, depth + 1) || selectionTouchesWork(index, info.type, value.select, depth + 1))) {
      return true;
    }
  }
  return false;
}

// ---------- Thông báo ----------

/** Thông báo không có cột việc — nhận ra qua link chứa id việc (cuid). `hiddenIds` = id việc Riêng tư người xem không được thấy. */
export function notificationPrivacyWhere(hiddenIds: readonly string[]): Prisma.NotificationWhereInput | null {
  if (hiddenIds.length === 0) return null;
  return { OR: [{ link: null }, { NOT: { OR: hiddenIds.map((id) => ({ link: { contains: id } })) } }] };
}

/** Id việc trong 1 link nội bộ (…/work-items/<id>, ?item=<id>, /all-work/<id>, /my-work/<id> — OGS-242…) — dùng chặn tạo thông báo mới. */
export function workItemIdsInLink(link: string | null | undefined): string[] {
  if (!link) return [];
  const ids = new Set<string>();
  for (const m of link.matchAll(/(?:work-items|all-work|my-work|items|tasks)\/([a-z0-9]{20,30})/gi)) ids.add(m[1]);
  for (const m of link.matchAll(/[?&](?:item|task|workItem|selected)=([a-z0-9]{20,30})/gi)) ids.add(m[1]);
  return [...ids];
}

/** Form tạo / sửa việc: bật Riêng tư mà người làm là người khác người tạo → báo lỗi ngay trên form (máy chủ chặn lại lần nữa). */
export function privateAssigneeBlocked(input: { isPrivate: boolean; assigneeId: string | null | undefined; ownerId: string | null | undefined }): boolean {
  return input.isPrivate && !!input.assigneeId && input.assigneeId !== input.ownerId;
}
