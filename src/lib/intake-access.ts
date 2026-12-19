import "server-only";
import type { Prisma, WorkItemIntake } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { createNotifications, type NotificationInput } from "@/lib/notify";
import {
  assertCanEditWorkItem,
  readableWorkItemWhere,
  WORK_ITEM_NOT_FOUND,
  type AuthzSession,
} from "@/lib/authz";
import {
  intakeItemKey,
  SECTION_INTAKE,
  type DiscoverySection,
  type IntakeDecision,
  type IntakeItem,
  type SendBackCheck,
} from "@/lib/intake";

// Helper server cho Discovery (intake) — src/actions/work-item-intake.ts gọi. Server-only, KHÔNG "use server": các hàm
// nhận id tuỳ ý và ghi thẳng DB, nên không được thành endpoint. Người gọi kiểm quyền trước (hoặc dùng loadDecisionTargets).

type Tx = Prisma.TransactionClient;

/**
 * Số KEY-n tiếp theo của space. CÙNG khoá advisory với nextTaskNumber của src/actions/work-items.ts
 * ("task-number:<spaceId>") → tạo US ở Discovery và tạo việc ở Backlog đồng thời không lấy trùng số.
 */
export async function nextSpaceTaskNumber(tx: Tx, spaceId: string): Promise<number> {
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`task-number:${spaceId}`}))`;
  const items = await tx.workItem.aggregate({ where: { spaceId }, _max: { taskNumber: true } });
  const subtasks = await tx.subtask.aggregate({ where: { workItem: { spaceId } }, _max: { taskNumber: true } });
  return Math.max(items._max.taskNumber ?? 0, subtasks._max.taskNumber ?? 0) + 1;
}

/** backlogOrder lớn nhất toàn hệ thống (như createWorkItem: thứ tự backlog dùng chung 1 dãy, không theo space). */
export async function maxBacklogOrder(tx: Tx): Promise<number> {
  const agg = await tx.workItem.aggregate({ _max: { backlogOrder: true } });
  return agg._max.backlogOrder ?? 0;
}

/**
 * backlogOrder cho đề xuất MỚI: đầu danh sách "Cần quyết định" của space (nhỏ hơn mọi đề xuất đang có) — vừa đề xuất
 * xong là thấy ngay trên cùng. Space chưa có đề xuất → cuối dãy chung như cũ. Gọi SAU
 * nextSpaceTaskNumber (cùng transaction, đã giữ khoá advisory của space) → 2 đề xuất cùng lúc không lấy trùng số.
 */
export async function topProposedBacklogOrder(tx: Tx, spaceId: string): Promise<number> {
  const agg = await tx.workItem.aggregate({ where: { spaceId, intake: "PROPOSED" }, _min: { backlogOrder: true } });
  const min = agg._min.backlogOrder;
  return min == null ? (await maxBacklogOrder(tx)) + 1 : min - 1;
}

/**
 * backlogOrder cho `count` item vừa chuyển vào mục `intake` của space (trừ chính các item đó): "top" = trên mục nhỏ nhất
 * (min − count…), "end" = dưới mục lớn nhất (max + 1…). Mục trống → cuối dãy chung (maxBacklogOrder + 1). Trả số ĐẦU TIÊN;
 * item thứ i nhận số + i.
 */
export async function sectionEdgeOrder(
  tx: Tx,
  spaceId: string,
  intake: WorkItemIntake,
  excludeIds: string[],
  edge: "top" | "end",
): Promise<number> {
  const agg = await tx.workItem.aggregate({
    where: { spaceId, intake, id: { notIn: excludeIds } },
    _min: { backlogOrder: true },
    _max: { backlogOrder: true },
  });
  if (edge === "top") {
    const min = agg._min.backlogOrder;
    return min == null ? (await maxBacklogOrder(tx)) + 1 : min - excludeIds.length;
  }
  const max = agg._max.backlogOrder;
  return (max ?? (await maxBacklogOrder(tx))) + 1;
}

/** Giá trị mặc định của custom field theo loại (như applyTypeDefaults của createWorkItem; loại đề xuất được không phải Bug). */
export async function applyCustomFieldDefaults(tx: Tx, workItemId: string, spaceId: string, typeId: string): Promise<void> {
  const fields = await tx.customField.findMany({
    where: {
      spaceId,
      entity: "work_item",
      defaultValue: { not: null },
      OR: [{ workItemTypes: { none: {} } }, { workItemTypes: { some: { workItemTypeId: typeId } } }],
    },
    select: { id: true, defaultValue: true },
  });
  const data = fields.flatMap((f) => (f.defaultValue == null ? [] : [{ customFieldId: f.id, workItemId, value: f.defaultValue }]));
  if (data.length > 0) await tx.customFieldValue.createMany({ data, skipDuplicates: true });
}

// ---------- Nạp item để quyết định ----------

const DECISION_ROW_SELECT = {
  id: true,
  title: true,
  spaceId: true,
  securityLevelId: true,
  intake: true,
  intakeNote: true,
  status: true,
  priority: true,
  sprintId: true,
  releaseId: true,
  taskNumber: true,
  typeId: true,
  reporterId: true,
  assigneeId: true,
  discoveryProjectId: true,
  workItemType: { select: { name: true } },
  space: { select: { type: true, key: true } },
  linkedBug: { select: { id: true } },
} satisfies Prisma.WorkItemSelect;
export type IntakeDecisionRow = Prisma.WorkItemGetPayload<{ select: typeof DECISION_ROW_SELECT }>;

export interface IntakeDecisionTargets {
  spaceId: string;
  /** Theo đúng thứ tự `ids` của người gọi. */
  rows: IntakeDecisionRow[];
}

/**
 * Item để quyết định: mọi id phải XEM ĐƯỢC (security level + thành viên space), cùng 1 space, và người gọi có quyền
 * "issue.decide" trong space đó (vai trò — docs/SPACE-ROLES.md), 2–4 query cho cả lô. Lỗi: WORK_ITEM_NOT_FOUND /
 * "Các mục phải thuộc cùng một space" / "Bạn không có quyền quyết định ở Discovery trong space này".
 */
export async function loadDecisionTargets(session: AuthzSession, ids: string[]): Promise<IntakeDecisionTargets> {
  const found = await db.workItem.findMany({
    where: { AND: [{ id: { in: ids } }, readableWorkItemWhere(session)] },
    select: DECISION_ROW_SELECT,
  });
  if (found.length !== ids.length) throw new ActionError(WORK_ITEM_NOT_FOUND);
  const spaceIds = [...new Set(found.map((row) => row.spaceId))];
  if (spaceIds.length !== 1) throw new ActionError("Các mục phải thuộc cùng một space");
  const [spaceId] = spaceIds;
  // Item không thuộc space nào (chỉ ADMIN thấy) không bao giờ ở Discovery.
  if (!spaceId) throw new ActionError("Mục này không thuộc space nào — không dùng Discovery được");
  await assertCanEditWorkItem(session, { spaceId }, "issue.decide");
  const byId = new Map(found.map((row) => [row.id, row]));
  return { spaceId, rows: ids.map((id) => byId.get(id) as IntakeDecisionRow) };
}

/** Số khối lịch Calendar của từng item (kể cả khối của subtask — khối subtask cũng lưu workItemId của việc cha). */
export async function countTimeBlocks(ids: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (ids.length === 0) return counts;
  const blocks = await db.timeBlock.findMany({
    where: { OR: [{ workItemId: { in: ids } }, { subtask: { workItemId: { in: ids } } }] },
    select: { workItemId: true, subtask: { select: { workItemId: true } } },
  });
  for (const block of blocks) {
    const owner = block.subtask?.workItemId ?? block.workItemId;
    if (owner) counts.set(owner, (counts.get(owner) ?? 0) + 1);
  }
  return counts;
}

/** Số subtask ĐÃ BẮT ĐẦU (khác TO DO) của từng item — việc có subtask đang làm / xong coi như đã bắt đầu. */
export async function countStartedSubtasks(ids: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (ids.length === 0) return counts;
  const groups = await db.subtask.groupBy({
    by: ["workItemId"],
    where: { workItemId: { in: ids }, status: { not: "TODO" } },
    _count: { _all: true },
  });
  for (const group of groups) counts.set(group.workItemId, group._count._all);
  return counts;
}

/** Dòng quyết định → dữ liệu cho sendBackBlocker / availableIntakeActions. */
export function toSendBackCheck(row: IntakeDecisionRow, timeBlockCount: number, startedSubtaskCount: number): SendBackCheck {
  return {
    intake: row.intake,
    status: row.status,
    sprintId: row.sprintId,
    releaseId: row.releaseId,
    typeName: row.workItemType?.name,
    spaceType: row.space?.type,
    timeBlockCount,
    hasLinkedBug: row.linkedBug !== null,
    startedSubtaskCount,
  };
}

export function decisionRowKey(row: IntakeDecisionRow): string | null {
  return intakeItemKey(row.space?.key, row.taskNumber);
}

// ---------- Tác dụng phụ sau khi quyết định (best-effort, SAU commit) ----------

const NOTIFICATION_TITLE_MAX = 255;
const INTAKE_ACCEPTED_TYPE = "intake_accepted";
const INTAKE_DECLINED_TYPE = "intake_declined";

type RuleRecipient = { type: string; value?: string };

/** Người nhận theo notification rule `event` của space (JSON hỏng → bỏ qua, như emitNotifications). */
async function ruleRecipients(spaceId: string, event: string): Promise<RuleRecipient[]> {
  const rules = await db.notificationRule.findMany({ where: { spaceId, event, enabled: true }, select: { recipients: true } });
  return rules.flatMap((rule) => {
    try {
      const parsed: unknown = JSON.parse(rule.recipients);
      return Array.isArray(parsed) ? (parsed as RuleRecipient[]) : [];
    } catch {
      return [];
    }
  });
}

function resolveRecipients(specs: RuleRecipient[], row: IntakeDecisionRow): string[] {
  const out: string[] = [];
  for (const spec of specs) {
    if (spec.type === "assignee" && row.assigneeId) out.push(row.assigneeId);
    if (spec.type === "reporter" && row.reporterId) out.push(row.reporterId);
    if (spec.type === "user" && typeof spec.value === "string") out.push(spec.value);
  }
  return out;
}

/** Chỉ giữ người XEM ĐƯỢC item (như emitNotifications): chưa khoá, thành viên space / ADMIN, qua security level. */
async function visibleUserIds(userIds: string[], spaceId: string, securityLevelId: string | null): Promise<Set<string>> {
  const ids = [...new Set(userIds)].filter((id) => id.length > 0 && id.length <= 40);
  if (ids.length === 0) return new Set();
  const rows = await db.user.findMany({
    where: {
      id: { in: ids },
      locked: false,
      OR: [{ role: "ADMIN" }, { spaceMembers: { some: { spaceId } } }],
      ...(securityLevelId ? { securityLevels: { some: { securityLevelId } } } : {}),
    },
    select: { id: true },
  });
  return new Set(rows.map((row) => row.id));
}

function logEffectError(effect: string, workItemId: string): (err: unknown) => void {
  return (err) => console.error(`[intake] ${effect} failed`, workItemId, err);
}

function itemLink(spaceId: string, workItemId: string): string {
  return `/spaces/${spaceId}/work-items/${workItemId}`;
}

function notificationTitle(prefix: string, row: IntakeDecisionRow): string {
  const key = decisionRowKey(row);
  return `${prefix}: ${key ? `${key} ` : ""}${row.title}`.slice(0, NOTIFICATION_TITLE_MAX);
}

/**
 * ACCEPT = item vào "giao hàng": chạy automation `work_item_created` + SLA như lúc tạo việc ở Backlog (lúc đề xuất không
 * chạy gì), và gửi ĐÚNG 1 lượt thông báo `intake_accepted` cho (người nhận rule item_created ∪ người đề xuất) − người quyết định.
 */
async function acceptEffects(spaceId: string, actorId: string, rows: IntakeDecisionRow[], note: string | null): Promise<void> {
  const engine = await import("@/lib/enterprise-engine");
  for (const row of rows) {
    // Mỗi item độc lập: 1 rule hỏng không chặn SLA / thông báo của item khác.
    await engine
      .runAutomation("work_item_created", spaceId, row.id, { status: "TODO", priority: row.priority, typeId: row.typeId })
      .catch(logEffectError("automation", row.id));
    await engine
      .handleSlaStatusChange(row.id, "TODO", spaceId, row.typeId, row.priority)
      .catch(logEffectError("sla", row.id));
  }
  const specs = await ruleRecipients(spaceId, "item_created");
  const data: NotificationInput[] = [];
  for (const row of rows) {
    const candidates = [...resolveRecipients(specs, row), ...(row.reporterId ? [row.reporterId] : [])].filter((id) => id !== actorId);
    const recipients = await visibleUserIds(candidates, spaceId, row.securityLevelId);
    for (const userId of recipients) {
      data.push({
        userId,
        type: INTAKE_ACCEPTED_TYPE,
        title: notificationTitle("Làm ngay", row),
        message: note ?? "Đã đưa vào Backlog",
        link: itemLink(spaceId, row.id),
      });
    }
  }
  // OGS-180: qua createNotifications — nhóm duyệt, lọc dự án Riêng tư / HR & FIN, ngữ cảnh space · mã.
  if (data.length > 0) await createNotifications(data);
}

/** DECLINE: người đề xuất (nếu không phải người quyết định) nhận `intake_declined` kèm lý do. */
async function declineEffects(spaceId: string, actorId: string, rows: IntakeDecisionRow[], reason: string): Promise<void> {
  const data: NotificationInput[] = [];
  for (const row of rows) {
    if (!row.reporterId || row.reporterId === actorId) continue;
    const visible = await visibleUserIds([row.reporterId], spaceId, row.securityLevelId);
    if (!visible.has(row.reporterId)) continue;
    data.push({
      userId: row.reporterId,
      type: INTAKE_DECLINED_TYPE,
      title: notificationTitle("Không làm", row),
      message: reason,
      link: itemLink(spaceId, row.id),
    });
  }
  // OGS-180: qua createNotifications — nhóm duyệt, lọc dự án Riêng tư / HR & FIN, ngữ cảnh space · mã.
  if (data.length > 0) await createNotifications(data);
}

/**
 * SEND_BACK = huỷ "vào giao hàng": dừng SLA đang chạy, thu hồi thông báo `intake_accepted` CHƯA đọc.
 * Automation đã chạy lúc ACCEPT không hoàn tác (UI nói rõ).
 */
async function sendBackEffects(spaceId: string, rows: IntakeDecisionRow[]): Promise<void> {
  const ids = rows.map((row) => row.id);
  await db.slaTracking.deleteMany({ where: { workItemId: { in: ids }, status: "RUNNING" } });
  await db.notification.deleteMany({
    where: { type: INTAKE_ACCEPTED_TYPE, read: false, link: { in: ids.map((id) => itemLink(spaceId, id)) } },
  });
}

/**
 * Tác dụng phụ của 1 quyết định đã COMMIT. Best-effort: lỗi chỉ ghi log, không làm hỏng quyết định đã lưu.
 * REOPEN: không có gì. Đề xuất mới / sửa item chưa ACCEPTED: không có gì.
 */
export async function runIntakeEffects(
  decision: IntakeDecision,
  ctx: { spaceId: string; actorId: string; rows: IntakeDecisionRow[]; note: string | null },
): Promise<void> {
  try {
    if (decision === "ACCEPT") await acceptEffects(ctx.spaceId, ctx.actorId, ctx.rows, ctx.note);
    else if (decision === "DECLINE") await declineEffects(ctx.spaceId, ctx.actorId, ctx.rows, ctx.note ?? "");
    else if (decision === "SEND_BACK") await sendBackEffects(ctx.spaceId, ctx.rows);
  } catch (err) {
    console.error("[intake] side effects failed", decision, ctx.rows.map((row) => row.id), err);
  }
}

// ---------- Đếm ----------

/** Mốc "quyết định gần đây" của mục Đã vào Backlog. */
export function acceptedRecentSince(days: number, now: Date = new Date()): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
}

/** Điều kiện của từng mục tab Discovery (gộp với where chung bằng AND). "Đã vào Backlog" chỉ tính quyết định gần đây. */
export function discoverySectionWhere(section: DiscoverySection, acceptedSince: Date): Prisma.WorkItemWhereInput {
  const intake = SECTION_INTAKE[section];
  return section === "acceptedRecent" ? { intake, intakeDecidedAt: { gte: acceptedSince } } : { intake };
}

/** Epic cha người xem không thấy (security level) → parent = null: không lộ tiêu đề / sản phẩm / goal (tab Discovery). */
export async function hideInvisibleParents(session: AuthzSession, items: IntakeItem[]): Promise<IntakeItem[]> {
  const parentIds = [...new Set(items.flatMap((item) => (item.parent ? [item.parent.id] : [])))];
  if (parentIds.length === 0) return items;
  const visible = await db.workItem.findMany({
    where: { AND: [{ id: { in: parentIds } }, readableWorkItemWhere(session)] },
    select: { id: true },
  });
  const visibleIds = new Set(visible.map((row) => row.id));
  return items.map((item) => (item.parent && !visibleIds.has(item.parent.id) ? { ...item, parent: null } : item));
}
