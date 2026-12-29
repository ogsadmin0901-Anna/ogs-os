import "server-only";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { isHrFinSpaceType } from "@/lib/hr-fin/hr-fin-model";
import { getAgentUserIds } from "@/lib/system-users-server";
import { createNotifications } from "@/lib/notify";
import { isOpenWorkStatus } from "@/lib/agent/done-guard-model";
import { syncFeedbackThreadForWorkItems } from "@/lib/feedback-thread";

// Engine automation / SLA / notification rule của space, chạy SAU khi work item đổi (createWorkItem / updateWorkItem).
// Chuyển từ src/actions/enterprise.ts ("use server") sang đây: các hàm nhận workItemId / spaceId / actorId tuỳ ý và
// ghi thẳng DB, nên không được là endpoint. Người gọi phải kiểm quyền trên item TRƯỚC khi gọi (@/lib/authz).
// Engine tối giản: automation đánh giá điều kiện AND đồng bộ; SLA bắt đầu / dừng theo trạng thái; notification in-app.

type RuleCondition = { field: string; op: string; value: string };
type RuleAction = { type: string; params: Record<string, unknown> };

/** Điều kiện của rule (AND) so với ngữ cảnh work item. */
function evalConditions(conditions: RuleCondition[], ctx: Record<string, unknown>): boolean {
  for (const c of conditions) {
    const v = ctx[c.field];
    const target = c.value;
    switch (c.op) {
      case "=": if (String(v) !== target) return false; break;
      case "!=": if (String(v) === target) return false; break;
      case "contains": if (!String(v ?? "").includes(target)) return false; break;
      default: break;
    }
  }
  return true;
}

/** Space HR & FIN: bỏ hành động đặt Hoàn thành (chỉ người duyệt chuyển được) và giao việc cho agent AI. */
function hrFinBlockedAction(action: RuleAction, agentIds: ReadonlySet<string>): boolean {
  if (action.type === "set_status") return action.params.status === "DONE";
  if (action.type === "assign") return typeof action.params.assigneeId === "string" && agentIds.has(action.params.assigneeId);
  return false;
}

async function executeAction(action: RuleAction, workItemId: string) {
  switch (action.type) {
    case "set_status": {
      // OGS-314: automation (máy) không mở lại việc đã Xong — đặt trạng thái mở thì bỏ qua việc đang DONE (chỉ người mở lại bằng tay).
      const status = String(action.params.status ?? "");
      await db.workItem.updateMany({
        where: { id: workItemId, ...(isOpenWorkStatus(status) ? { status: { not: "DONE" } } : {}) },
        data: { status: status as never },
      });
      // OGS-326: việc tạo từ góp ý Hoàn thành / mở lại do automation → luồng trả lời góp ý (+ báo người gửi khi Xong).
      await syncFeedbackThreadForWorkItems([workItemId], null);
      break;
    }
    case "set_priority":
      await db.workItem.update({ where: { id: workItemId }, data: { priority: action.params.priority as never } });
      break;
    case "assign":
      // OGS-175: việc Riêng tư chỉ giao cho người tạo → automation không giao việc Riêng tư cho người khác.
      await db.workItem.updateMany({
        where: { id: workItemId, OR: [{ isPrivate: false }, { reporterId: action.params.assigneeId as string }] },
        data: { assigneeId: action.params.assigneeId as string },
      });
      break;
    case "add_comment":
      // Stub: needs Comment model
      break;
    case "add_label":
      // Stub
      break;
    default: break;
  }
}

/** Chạy automation rule của space cho 1 trigger. Gọi từ createWorkItem / updateWorkItem. */
export async function runAutomation(trigger: string, spaceId: string, workItemId: string, ctx: Record<string, unknown>) {
  const rules = await db.automationRule.findMany({
    where: { spaceId, trigger, enabled: true },
  });
  if (rules.length === 0) return;
  // OGS-148: space HR & FIN — automation không được đi vòng luật duyệt (ghi thẳng Hoàn thành) hay giao việc cho agent AI.
  const hrFin = isHrFinSpaceType((await db.space.findUnique({ where: { id: spaceId }, select: { type: true } }))?.type);
  const agentIds: ReadonlySet<string> = hrFin ? await getAgentUserIds() : new Set<string>();
  for (const rule of rules) {
    try {
      const conditions = JSON.parse(rule.conditions) as RuleCondition[];
      if (!evalConditions(conditions, ctx)) continue;
      const actions = JSON.parse(rule.actions) as RuleAction[];
      for (const action of actions) {
        if (hrFin && hrFinBlockedAction(action, agentIds)) continue;
        await executeAction(action, workItemId);
      }
    } catch (err) {
      console.error("[automation] rule failed", rule.id, err);
    }
  }
}

/** Đánh dấu SLA quá hạn của 1 work item (cho cron hoặc khi cập nhật). */
export async function checkSlaBreaches(workItemId: string) {
  const tracking = await db.slaTracking.findMany({
    where: { workItemId, status: "RUNNING" },
    include: { sla: true },
  });
  const now = Date.now();
  for (const t of tracking) {
    const elapsed = (now - t.startedAt.getTime()) / 60000;
    if (elapsed > t.sla.goalMinutes) {
      await db.slaTracking.update({
        where: { id: t.id },
        data: { status: "BREACHED", breachedAt: new Date() },
      });
    }
  }
}

/**
 * Chỉ giữ người nhận XEM ĐƯỢC item (notification mang tiêu đề + link): user còn hoạt động, là thành viên space hoặc
 * global ADMIN, và qua security level của item (không bypass ADMIN). Rule "user:<id>" trỏ tới người ngoài space bị bỏ.
 */
async function visibleRecipients(userIds: string[], spaceId: string, workItemId: string): Promise<string[]> {
  const ids = userIds.filter(isId);
  if (ids.length === 0) return [];
  const item = await db.workItem.findUnique({ where: { id: workItemId }, select: { securityLevelId: true } });
  if (!item) return [];
  const rows = await db.user.findMany({
    where: {
      id: { in: ids },
      locked: false,
      OR: [{ role: "ADMIN" }, { spaceMembers: { some: { spaceId } } }],
      ...(item.securityLevelId ? { securityLevels: { some: { securityLevelId: item.securityLevelId } } } : {}),
    },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

/** Gửi notification theo rule của space khi có sự kiện. Gọi từ updateWorkItem, createWorkItem… */
export async function emitNotifications(event: string, spaceId: string, workItemId: string, ctx: {
  actorId: string;
  assigneeId?: string | null;
  reporterId?: string | null;
  title: string;
  summary?: string;
  /** OGS-180: người đã nhận thông báo mặc định của cùng sự kiện (giao việc / đến lượt duyệt) — luật space không báo trùng. */
  skipUserIds?: readonly string[];
}): Promise<string[]> {
  const rules = await db.notificationRule.findMany({
    where: { spaceId, event, enabled: true },
  });
  if (rules.length === 0) return [];

  const recipientSet = new Set<string>();
  for (const rule of rules) {
    try {
      const recipients = JSON.parse(rule.recipients) as Array<{ type: string; value?: string }>;
      for (const r of recipients) {
        switch (r.type) {
          case "assignee": if (ctx.assigneeId) recipientSet.add(ctx.assigneeId); break;
          case "reporter": if (ctx.reporterId) recipientSet.add(ctx.reporterId); break;
          case "user": if (r.value) recipientSet.add(r.value); break;
        }
      }
    } catch { /* rule hỏng → bỏ qua */ }
  }

  // Không báo cho chính người thao tác, và người đã nhận thông báo mặc định của cùng lần lưu (OGS-180).
  recipientSet.delete(ctx.actorId);
  for (const id of ctx.skipUserIds ?? []) recipientSet.delete(id);
  const recipients = await visibleRecipients([...recipientSet], spaceId, workItemId);
  if (recipients.length === 0) return [];

  // OGS-180: qua createNotifications — nhóm "system", cài đặt + lọc dự án Riêng tư / HR & FIN của người nhận, ngữ cảnh space · mã.
  await createNotifications(
    recipients.map((userId) => ({
      userId,
      type: event,
      title: ctx.title,
      message: ctx.summary ?? event,
      link: `/spaces/${spaceId}/work-items/${workItemId}`,
      workItemId,
    })),
  );
  // OGS-370: người đã nhận (đợt giao đồng loạt không báo lại cùng người cho từng việc của đợt).
  return recipients;
}

/** Bắt đầu / dừng theo dõi SLA khi work item đổi trạng thái. Gọi từ updateWorkItem. */
export async function handleSlaStatusChange(workItemId: string, newStatus: string, spaceId: string, typeId: string | null, priority: string) {
  const slas = await db.slaDefinition.findMany({ where: { spaceId } });
  for (const sla of slas) {
    if (sla.filterTypeId && sla.filterTypeId !== typeId) continue;
    if (sla.filterPriority && sla.filterPriority !== priority) continue;

    // Vào lại startStatus (kể cả sau khi đã COMPLETED / BREACHED) → tracking khởi động lại sạch.
    if (sla.startStatus && sla.startStatus === newStatus) {
      await db.slaTracking.upsert({
        where: { slaId_workItemId: { slaId: sla.id, workItemId } },
        create: { slaId: sla.id, workItemId, startedAt: new Date(), status: "RUNNING" },
        update: { startedAt: new Date(), status: "RUNNING", stoppedAt: null, breachedAt: null },
      });
    }
    if (sla.stopStatus && sla.stopStatus === newStatus) {
      const existing = await db.slaTracking.findUnique({
        where: { slaId_workItemId: { slaId: sla.id, workItemId } },
      });
      if (existing && existing.status === "RUNNING") {
        const elapsed = (Date.now() - existing.startedAt.getTime()) / 60000;
        const breached = elapsed > sla.goalMinutes;
        await db.slaTracking.update({
          where: { id: existing.id },
          data: {
            stoppedAt: new Date(),
            status: breached ? "BREACHED" : "COMPLETED",
            breachedAt: breached ? new Date() : null,
          },
        });
      }
    }
  }
}
