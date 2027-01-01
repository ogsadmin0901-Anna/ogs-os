// OGS-374 — Xoá mềm Task (WorkItem) và Project (SpaceProject): luật THUẦN (test soft-delete-model.test.ts). Không import server-only.
//
// Xoá Task / Project = ghi deletedAt + deletedById, không xoá dòng. Lọc lúc ĐỌC ở 1 chỗ: client Prisma `db` (src/lib/db.ts) chạy
// scopeSoftDeleteArgs cho MỌI truy vấn (danh sách, số đếm, lịch, tìm kiếm, CEO Command Center, Workload, API v1, MCP, agent, nhắc việc…):
//  - Đọc WorkItem / SpaceProject → thêm `deletedAt: null`.
//  - Model "con" của việc (khoá ngoại 1-1 tới WorkItem / Subtask — subtask, Bug, bình luận, file, giờ làm, lịch sử, link, nhắc việc, việc
//    lặp…) ẩn theo việc. Ngoại lệ (dòng có nội dung riêng, chỉ trỏ tham chiếu tới việc) ở SOFT_DELETE_KEEP_RELATIONS.
//  - Dự án đã xoá CHỈ ẩn dự án + phần con của chính dự án (SOFT_DELETE_PROJECT_CHILDREN: người tham gia, liên kết Epic, chỉ tiêu,
//    check-in…). Việc / Epic / hợp đồng / ngân sách… trỏ tới dự án vẫn hiện (spec mục 9).
//  - Quan hệ danh sách trong include / select / _count → thêm `where`.
//  - Quan hệ 1-1 KHÔNG bắt buộc tới dòng đã xoá (Epic cha đã xoá, dự án đã xoá của Epic…) → trả null như chưa gắn (Prisma không cho
//    `where` trên quan hệ 1-1, nên nạp thêm cột cần xét rồi bỏ đi sau khi đọc — prepareSoftDeleteArgs + detachDeletedRows).
// Trang Đã xoá, hàm khôi phục và trang báo "Đã xoá" của CEO chạy trong runIncludingDeleted (src/lib/soft-delete.ts) → bỏ toàn bộ lớp này.

import { PRIVACY_READ_OPS, mergeWhere, type DmmfModelLite } from "@/lib/private-work-model";

/** Model có cột deletedAt. */
export const SOFT_DELETE_MODELS: ReadonlySet<string> = new Set(["WorkItem", "SpaceProject"]);

/**
 * Quan hệ 1-1 có khoá ngoại tới việc / subtask mà dòng KHÔNG ẩn theo khi việc bị xoá (ghi lý do). Còn lại: dòng ẩn theo việc.
 * Test (soft-delete-model.test.ts) rà mọi quan hệ tới WorkItem / Subtask / SpaceProject đều đã được xếp loại.
 */
export const SOFT_DELETE_KEEP_RELATIONS: Readonly<Record<string, string>> = {
  "WorkItem.parent": "Story / việc con vẫn hiện khi Epic / việc cha bị xoá, giữ liên kết (chỗ hiện cha trả null)",
  "WorkItem.financeWorkItem": "Mốc vẫn hiện khi việc Finance của mốc bị xoá (chỗ hiện việc Finance trả null)",
  "Idea.epic": "Ý tưởng / phản hồi là nội dung riêng; epic chỉ là nơi ý tưởng được đưa vào",
  "CrmCampaignContact.deal": "Khách trong chiến dịch là dữ liệu CRM riêng; deal chỉ là kết quả chuyển đổi",
  "Annex.sourceTask": "Phụ lục là chứng từ riêng; việc Soạn phụ lục chỉ là nguồn tạo",
  "AgentMemory.sourceTask": "Ghi nhớ của agent là nội dung riêng; việc chỉ là nguồn",
  "IdempotencyKey.workItem": "Khoá chống tạo trùng phải luôn thấy được (ẩn đi thì gửi lại sẽ tạo việc trùng)",
  "MeetingActionItem.task":
    "Việc cần làm là nội dung riêng của biên bản cuộc họp (OGS-413); Task đã xoá mềm → task trả null = Chưa tạo, Chủ trì tạo lại được",
};

/** Phần con của CHÍNH dự án — ẩn theo khi dự án bị xoá. Quan hệ khác tới dự án (việc, hợp đồng, ngân sách, kênh chat…): dòng ở lại. */
export const SOFT_DELETE_PROJECT_CHILDREN: ReadonlySet<string> = new Set([
  "SpaceProjectMember.project",
  "SpaceProjectEpic.project",
  "SpaceProjectTarget.project",
  "SpaceProjectCheckIn.project",
  "SpaceProjectNote.project",
  "SpaceProjectPlanFile.project",
  "SpaceProjectFile.project",
  "SpaceProjectCodeLog.project",
  "SpaceProjectService.project",
  "ProjectWeeklyCheckIn.project",
  "ProjectExternalChannel.project",
  "ProjectTemplateApplication.project",
  "CrmCustomerProject.project",
  "GoalProject.project",
]);

/** Quan hệ tới dự án mà dòng ở lại khi dự án bị xoá (ghi lý do) — để test biết đã xếp loại hết. */
export const SOFT_DELETE_PROJECT_KEEP: Readonly<Record<string, string>> = {
  "Annex.project": "Phụ lục là chứng từ Tài chính",
  "BrandOpsToggle.project": "Cấu hình vận hành sàn của nhãn",
  "Budget.project": "Ngân sách là số liệu Tài chính",
  "ChatChannel.project": "Nhóm chat + tin nhắn giữ nguyên (đã chụp tên dự án)",
  "CommerceAdsCampaign.project": "Dữ liệu Commerce",
  "CommerceCreatorBooking.project": "Dữ liệu Commerce",
  "CommerceOpsRecord.project": "Dữ liệu Commerce",
  "CommerceVideoBooking.project": "Dữ liệu Commerce",
  "DiscussionSession.project": "Phiên trao đổi là nội dung riêng",
  "FinContract.project": "Hợp đồng là chứng từ Tài chính",
  "FinExpense.project": "Khoản chi là chứng từ Tài chính (OGS-432 — Project_ID của sheet 04 FO)",
  "FinInvoice.project": "Hoá đơn là chứng từ Tài chính",
  "Idea.project": "Phản hồi là nội dung riêng",
  "MemoryFolder.project": "Bộ nhớ công ty giữ nguyên",
  "SpaceProject.predecessorProject": "PRJ kế nhiệm vẫn hiện khi PRJ cũ bị xoá",
  "TimeBlock.project": "Cuộc họp (OGS-371) vẫn hiện trên Lịch khi dự án gắn kèm bị xoá",
  "WorkItem.discoveryProject": "Việc vẫn hiện khi dự án bị xoá (spec mục 9)",
  "WorkItem.handoverProject": "Deal vẫn hiện khi dự án bàn giao bị xoá",
};

export interface SoftDeleteFieldLite {
  name: string;
  kind: string;
  type: string;
  isList: boolean;
  isRequired: boolean;
  relationName?: string | null;
  relationFromFields?: readonly string[] | null;
}

type RelationInfo = { type: string; isList: boolean; isRequired: boolean; relationName: string | null };
export type SoftDeleteGuard = { field: string; fk: string; required: boolean; target: string; relationName: string | null };

export interface SoftDeleteIndex {
  /** model → field quan hệ → thông tin. */
  readonly relations: ReadonlyMap<string, ReadonlyMap<string, RelationInfo>>;
  /** Model ẩn theo việc / subtask / dự án: các quan hệ 1-1 có khoá ngoại phải còn thấy. */
  readonly guards: ReadonlyMap<string, readonly SoftDeleteGuard[]>;
}

const WORK_TARGETS = new Set(["WorkItem", "Subtask"]);

/** Quan hệ `${model}.${field}` (khoá ngoại 1-1 tới `target`) làm dòng ẩn theo không. */
export function isSoftDeleteGuard(key: string, target: string): boolean {
  if (WORK_TARGETS.has(target)) return !(key in SOFT_DELETE_KEEP_RELATIONS);
  if (target === "SpaceProject") return SOFT_DELETE_PROJECT_CHILDREN.has(key);
  return false;
}

export function buildSoftDeleteIndex(models: readonly (DmmfModelLite & { fields: readonly SoftDeleteFieldLite[] })[]): SoftDeleteIndex {
  const relations = new Map<string, Map<string, RelationInfo>>();
  const guards = new Map<string, SoftDeleteGuard[]>();
  for (const model of models) {
    const rel = new Map<string, RelationInfo>();
    const list: SoftDeleteGuard[] = [];
    for (const f of model.fields) {
      if (f.kind !== "object") continue;
      rel.set(f.name, { type: f.type, isList: f.isList, isRequired: f.isRequired, relationName: f.relationName ?? null });
      const fk = f.relationFromFields?.[0];
      if (f.isList || !fk || SOFT_DELETE_MODELS.has(model.name)) continue;
      if (!isSoftDeleteGuard(`${model.name}.${f.name}`, f.type)) continue;
      list.push({ field: f.name, fk, required: f.isRequired, target: f.type, relationName: f.relationName ?? null });
    }
    relations.set(model.name, rel);
    if (list.length > 0) guards.set(model.name, list);
  }
  return { relations, guards };
}

type Where = Record<string, unknown>;

const hasRule = (index: SoftDeleteIndex, model: string) => SOFT_DELETE_MODELS.has(model) || index.guards.has(model);

/**
 * Điều kiện "chưa bị xoá" của 1 model (null = model không liên quan). `skipRelation` = tên quan hệ đang đi từ dòng cha (include danh
 * sách `subtasks` của 1 việc: không cần xét lại chính việc đó).
 */
export function softDeleteWhereFor(index: SoftDeleteIndex, model: string, depth = 0, skipRelation: string | null = null): Where | null {
  if (SOFT_DELETE_MODELS.has(model)) return { deletedAt: null };
  const list = index.guards.get(model);
  if (!list || depth > 3) return null;
  const parts: Where[] = [];
  for (const g of list) {
    if (skipRelation && g.relationName === skipRelation) continue;
    const inner = softDeleteWhereFor(index, g.target, depth + 1);
    if (!inner) continue;
    const ok = { [g.field]: { is: inner } };
    parts.push(g.required ? ok : { OR: [{ [g.fk]: null }, ok] });
  }
  if (parts.length === 0) return null;
  return parts.length === 1 ? parts[0] : { AND: parts };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** aggregate CHỈ lấy _max / _min (số KEY-n, thứ tự kế tiếp) → không lọc: số của việc đã xoá không được cấp lại. */
function isSequenceAggregate(args: Record<string, unknown>): boolean {
  const keys = Object.keys(args).filter((k) => k !== "where");
  return keys.length > 0 && keys.every((k) => k === "_max" || k === "_min");
}

// ---------- Quan hệ 1-1 tới dòng đã xoá → null ----------

/** Cột / quan hệ cần nạp thêm để xét 1 dòng của `model` còn thấy được không (null = model không liên quan). */
export function visibilitySelection(index: SoftDeleteIndex, model: string, depth = 0): Record<string, unknown> | null {
  if (SOFT_DELETE_MODELS.has(model)) return { deletedAt: true };
  const list = index.guards.get(model);
  if (!list || depth > 3) return null;
  const out: Record<string, unknown> = {};
  for (const g of list) {
    const inner = visibilitySelection(index, g.target, depth + 1);
    if (!inner) continue;
    out[g.fk] = true;
    out[g.field] = { select: inner };
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Cùng luật với softDeleteWhereFor, chạy trên dòng đã nạp (có đủ cột của visibilitySelection). */
export function isRowVisible(index: SoftDeleteIndex, model: string, row: unknown, depth = 0): boolean {
  if (!isObj(row)) return true;
  if (SOFT_DELETE_MODELS.has(model)) return row.deletedAt === null || row.deletedAt === undefined;
  const list = index.guards.get(model);
  if (!list || depth > 3) return true;
  for (const g of list) {
    if (row[g.fk] === null || row[g.fk] === undefined) continue;
    if (!isRowVisible(index, g.target, row[g.field], depth + 1)) return false;
  }
  return true;
}

/** Gộp `extra` (select của visibilitySelection) vào select / include của 1 quan hệ. Trả lựa chọn mới (không đổi gốc). */
function withVisibility(value: unknown, extra: Record<string, unknown>): unknown {
  if (isObj(value) && isObj(value.select)) return { ...value, select: mergeSelection(value.select, extra) };
  // true / include / {}: mọi cột thường đã có → chỉ cần thêm quan hệ.
  const relationsOnly = Object.fromEntries(Object.entries(extra).filter(([, v]) => isObj(v)));
  if (Object.keys(relationsOnly).length === 0) return value;
  const base: Record<string, unknown> = isObj(value) ? { ...value } : {};
  base.include = mergeSelection(isObj(base.include) ? base.include : {}, relationsOnly);
  return base;
}

function mergeSelection(target: Record<string, unknown>, extra: Record<string, unknown>): Record<string, unknown> {
  const out = { ...target };
  for (const [key, value] of Object.entries(extra)) {
    const cur = out[key];
    if (!isObj(value)) {
      if (cur === undefined || cur === false) out[key] = true;
      continue;
    }
    if (cur === undefined || cur === false) out[key] = value;
    else out[key] = withVisibility(cur, value.select as Record<string, unknown>);
  }
  return out;
}

// ---------- Gắn điều kiện vào truy vấn ----------

/** Thêm `where` vào quan hệ danh sách, nạp thêm cột xét quan hệ 1-1 không bắt buộc (đệ quy). */
function walkSelection(index: SoftDeleteIndex, model: string, selection: unknown): unknown {
  if (!isObj(selection)) return selection;
  const fields = index.relations.get(model);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(selection)) {
    if (key === "_count") {
      out[key] = walkCount(index, model, value);
      continue;
    }
    const info = fields?.get(key);
    if (!info || value === false || value === undefined) {
      out[key] = value;
      continue;
    }
    let next: unknown = value;
    if (info.isList) {
      const cond = softDeleteWhereFor(index, info.type, 0, info.relationName);
      if (cond) {
        const base: Record<string, unknown> = isObj(value) ? { ...value } : {};
        base.where = mergeWhere(base.where, cond);
        next = base;
      }
    } else if (!info.isRequired) {
      const extra = visibilitySelection(index, info.type);
      if (extra) next = withVisibility(value, extra);
    }
    if (isObj(next)) {
      const base = { ...next };
      if (base.include !== undefined) base.include = walkSelection(index, info.type, base.include);
      if (base.select !== undefined) base.select = walkSelection(index, info.type, base.select);
      next = base;
    }
    out[key] = next;
  }
  return out;
}

function walkCount(index: SoftDeleteIndex, model: string, value: unknown): unknown {
  if (!isObj(value) || !isObj(value.select)) return value;
  const fields = index.relations.get(model);
  const select: Record<string, unknown> = {};
  for (const [rel, v] of Object.entries(value.select)) {
    const info = fields?.get(rel);
    const cond = info?.isList ? softDeleteWhereFor(index, info.type, 0, info.relationName) : null;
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
 * Bản `args` đã gắn điều kiện xoá mềm cho 1 truy vấn (model, operation). Không đổi `args` gốc.
 *  - Đọc model có luật → thêm vào `where` (trừ aggregate chỉ _max / _min).
 *  - Mọi thao tác: include / select / _count → như trên cho quan hệ lồng.
 */
export function scopeSoftDeleteArgs(index: SoftDeleteIndex, model: string, operation: string, args: unknown): unknown {
  if (!isObj(args)) {
    if (args !== undefined || !PRIVACY_READ_OPS.has(operation)) return args;
    return scopeSoftDeleteArgs(index, model, operation, {});
  }
  const out: Record<string, unknown> = { ...args };
  if (PRIVACY_READ_OPS.has(operation) && !(operation === "aggregate" && isSequenceAggregate(args))) {
    const cond = softDeleteWhereFor(index, model);
    if (cond) out.where = mergeWhere(out.where, cond);
  }
  if (operation === "count" || operation === "aggregate" || operation === "groupBy") return out;
  if (out.include !== undefined) out.include = walkSelection(index, model, out.include);
  if (out.select !== undefined) out.select = walkSelection(index, model, out.select);
  return out;
}

/** Truy vấn này có đụng luật xoá mềm không (tránh đi qua bộ lọc với truy vấn không liên quan). */
export function needsSoftDeleteScope(index: SoftDeleteIndex, model: string | undefined, operation: string, args: unknown): boolean {
  if (!model) return false;
  if (PRIVACY_READ_OPS.has(operation) && hasRule(index, model)) return true;
  return isObj(args) && (selectionTouches(index, model, args.include) || selectionTouches(index, model, args.select));
}

function selectionTouches(index: SoftDeleteIndex, model: string, selection: unknown, depth = 0): boolean {
  if (!isObj(selection) || depth > 8) return false;
  const fields = index.relations.get(model);
  for (const [key, value] of Object.entries(selection)) {
    if (value === false || value === undefined) continue;
    if (key === "_count") {
      if (!isObj(value) || !isObj(value.select)) continue;
      for (const rel of Object.keys(value.select)) {
        const info = fields?.get(rel);
        if (info?.isList && hasRule(index, info.type)) return true;
      }
      continue;
    }
    const info = fields?.get(key);
    if (!info) continue;
    if (hasRule(index, info.type) && (info.isList || !info.isRequired)) return true;
    if (isObj(value) && (selectionTouches(index, info.type, value.include, depth + 1) || selectionTouches(index, info.type, value.select, depth + 1))) {
      return true;
    }
  }
  return false;
}

// ---------- Sau khi đọc: quan hệ 1-1 tới dòng đã xoá → null, bỏ cột đã nạp thêm ----------

/**
 * Đi theo `scoped` (args đã gắn — có cột nạp thêm) và `original` (args người gọi): quan hệ 1-1 không bắt buộc tới dòng đã xoá → null;
 * cột / quan hệ chỉ có trong `scoped` → bỏ khỏi kết quả. Đổi `result` tại chỗ và trả lại nó.
 */
export function detachDeletedRows(index: SoftDeleteIndex, model: string, original: unknown, scoped: unknown, result: unknown): unknown {
  if (!isObj(scoped)) return result;
  const orig = isObj(original) ? original : {};
  const scopedSel = isObj(scoped.select) ? scoped.select : isObj(scoped.include) ? scoped.include : null;
  if (!scopedSel) return result;
  const origSel = isObj(orig.select) ? orig.select : isObj(orig.include) ? orig.include : {};
  const isSelect = isObj(scoped.select);
  const rows = Array.isArray(result) ? result : [result];
  for (const row of rows) walkRow(index, model, origSel, scopedSel, isSelect, row);
  return result;
}

function walkRow(
  index: SoftDeleteIndex,
  model: string,
  origSel: Record<string, unknown>,
  scopedSel: Record<string, unknown>,
  isSelect: boolean,
  row: unknown,
): void {
  if (!isObj(row)) return;
  const fields = index.relations.get(model);
  for (const [key, scopedValue] of Object.entries(scopedSel)) {
    if (key === "_count" || scopedValue === false || scopedValue === undefined) continue;
    const origValue = origSel[key];
    const info = fields?.get(key);
    // Cột / quan hệ chỉ nạp để xét → bỏ khỏi kết quả (include: cột thường vốn đã có, chỉ bỏ quan hệ nạp thêm).
    if (origValue === undefined || origValue === false) {
      if (isSelect || info) delete row[key];
      continue;
    }
    if (!info) continue;
    const child = row[key];
    if (!info.isList && !info.isRequired && isObj(child) && !isRowVisible(index, info.type, child)) {
      row[key] = null;
      continue;
    }
    if (!isObj(scopedValue)) continue;
    const childScoped = isObj(scopedValue.select) ? scopedValue.select : isObj(scopedValue.include) ? scopedValue.include : null;
    if (!childScoped) continue;
    const childOrigValue = isObj(origValue) ? origValue : {};
    const childOrig = isObj(childOrigValue.select) ? childOrigValue.select : isObj(childOrigValue.include) ? childOrigValue.include : {};
    const childIsSelect = isObj(scopedValue.select);
    // Người gọi chọn select mà bộ lọc thêm cột: bỏ cột thường không có trong select gốc.
    const children = Array.isArray(child) ? child : [child];
    for (const c of children) walkRow(index, info.type, childOrig, childScoped, childIsSelect, c);
  }
}
