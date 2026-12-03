import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import type { AuthzSession } from "@/lib/authz";
import { acceptProjectBlocker } from "@/lib/discovery-queue";
import { isAgentCaller } from "@/lib/projects/plan-review";
import { canViewProjectId, readableProjectWhere } from "@/lib/projects/project-access";
import { PROJECT_PRIVATE_MESSAGE } from "@/lib/projects/project-visibility";
import {
  canBeProposed,
  INTAKE_CONFLICT,
  INTAKE_PLACEMENT,
  INTAKE_TRANSITIONS,
  isStampedDecision,
  PROPOSE_TYPE_DENIED,
  sendBackBlocker,
  type IntakeDecision,
} from "@/lib/intake";
import {
  countStartedSubtasks,
  countTimeBlocks,
  decisionRowKey,
  maxBacklogOrder,
  sectionEdgeOrder,
  toSendBackCheck,
  type IntakeDecisionRow,
} from "@/lib/intake-access";

// Các bước của decideIntake (src/actions/work-item-intake.ts): kiểm trước transaction, dữ liệu ghi, lịch sử, thứ tự.
// Server-only, KHÔNG "use server" (hàm nhận dữ liệu đã kiểm quyền và ghi thẳng DB). Luật thuần: @/lib/intake.

type Tx = Prisma.TransactionClient;

/** Cột intake ghi cho cả lô. Quyết định có dấu (Làm ngay / Tiếp theo / Để sau / Không làm) ghi ai + lúc nào + ghi chú. */
export function decisionData(
  decision: IntakeDecision,
  actorId: string,
  note: string | null,
  now: Date,
): Prisma.WorkItemUncheckedUpdateManyInput {
  const intake = INTAKE_TRANSITIONS[decision].to;
  if (isStampedDecision(decision)) return { intake, intakeDecidedAt: now, intakeDecidedById: actorId, intakeNote: note };
  // Về Cần quyết định / Mở lại / Đưa về: xoá dấu quyết định (lý do / ghi chú cũ còn trong History).
  return { intake, intakeDecidedAt: null, intakeDecidedById: null, intakeNote: null };
}

/** Lịch sử (TaskActivity): field "intake" (mã cũ của TỪNG item → mã mới) + "intakeNote" khi ghi chú đổi. */
export function decisionActivities(
  decision: IntakeDecision,
  rows: IntakeDecisionRow[],
  actorId: string,
  nextNote: string | null,
): Prisma.TaskActivityCreateManyInput[] {
  const { to } = INTAKE_TRANSITIONS[decision];
  return rows.flatMap((row) => {
    const entries: Prisma.TaskActivityCreateManyInput[] = [
      { workItemId: row.id, userId: actorId, field: "intake", oldValue: row.intake, newValue: to },
    ];
    if ((row.intakeNote ?? null) !== nextNote) {
      entries.push({ workItemId: row.id, userId: actorId, field: "intakeNote", oldValue: row.intakeNote, newValue: nextNote });
    }
    return entries;
  });
}

/** Kiểm từng item TRƯỚC transaction: đúng 1 trạng thái `from`; mở lại / đưa về cần loại hợp lệ; đưa về qua sendBackBlocker. */
export async function assertDecisionAllowed(decision: IntakeDecision, rows: IntakeDecisionRow[]): Promise<void> {
  const { from } = INTAKE_TRANSITIONS[decision];
  const ids = rows.map((row) => row.id);
  const [timeBlocks, startedSubtasks] = decision === "SEND_BACK"
    ? await Promise.all([countTimeBlocks(ids), countStartedSubtasks(ids)])
    : [new Map<string, number>(), new Map<string, number>()];
  const withKey = (row: IntakeDecisionRow, message: string) =>
    rows.length > 1 ? `${decisionRowKey(row) ?? row.title}: ${message}` : message;
  for (const row of rows) {
    if (!from.includes(row.intake)) throw new ActionError(withKey(row, INTAKE_CONFLICT));
    if ((decision === "REOPEN" || decision === "SEND_BACK") && !canBeProposed(row.workItemType?.name, row.space?.type)) {
      throw new ActionError(withKey(row, PROPOSE_TYPE_DENIED));
    }
    if (decision === "SEND_BACK") {
      const blocker = sendBackBlocker(toSendBackCheck(row, timeBlocks.get(row.id) ?? 0, startedSubtasks.get(row.id) ?? 0));
      if (blocker) throw new ActionError(withKey(row, blocker));
    }
  }
}

/** Điều kiện WHERE của câu UPDATE (lặp lại luật chặn → không đua được với "xếp sprint" chạy cùng lúc). */
export function decisionGuard(decision: IntakeDecision): Prisma.WorkItemWhereInput {
  const intake = { in: [...INTAKE_TRANSITIONS[decision].from] };
  if (decision !== "SEND_BACK") return { intake };
  return { intake, status: "TODO", sprintId: null, releaseId: null, subtasks: { none: { status: { not: "TODO" } } } };
}

/**
 * Thứ tự sau quyết định (INTAKE_PLACEMENT): Làm ngay → cuối Backlog (max toàn hệ thống + 1…); Tiếp theo / Để sau → cuối
 * mục đích; Về Cần quyết định / Đưa về → đầu "Cần quyết định". Giữ đúng thứ tự `ids` của người gọi; 1 câu UPDATE cho cả lô.
 * Gọi SAU câu UPDATE intake (cùng transaction).
 */
export async function placeDecidedItems(tx: Tx, decision: IntakeDecision, spaceId: string, ids: string[]): Promise<void> {
  const placement = INTAKE_PLACEMENT[decision];
  if (!placement) return;
  const base = placement === "backlogEnd"
    ? (await maxBacklogOrder(tx)) + 1
    : await sectionEdgeOrder(tx, spaceId, INTAKE_TRANSITIONS[decision].to, ids, placement === "sectionTop" ? "top" : "end");
  await tx.$executeRaw`
    UPDATE "work_item"
    SET "backlogOrder" = ${base}::int + array_position(${ids}::varchar[], "id") - 1
    WHERE "id" = ANY(${ids}::varchar[])`;
}

/** Bot (kể cả bot ADMIN) không bao giờ quyết Discovery — người quyết (spec mục 3). */
export async function assertHumanDecider(session: AuthzSession): Promise<void> {
  if (await isAgentCaller(session)) throw new ActionError("Bot không quyết Discovery được — người quyết Làm ngay / Để sau / Không làm");
}

/**
 * "Làm ngay" cần dự án (acceptProjectBlocker): `projectId` (chọn trong hộp quyết) phải là dự án của đúng space; trả id các mục CHƯA gắn
 * dự án sẽ được gắn `projectId` (mục đã có dự án giữ nguyên). Quyết định khác → không đụng.
 */
export async function acceptProjectPlan(
  session: AuthzSession,
  decision: IntakeDecision,
  spaceId: string,
  rows: Pick<IntakeDecisionRow, "id" | "discoveryProjectId">[],
  projectId: string | null,
): Promise<{ projectId: string | null; projectName: string | null; assignIds: string[] }> {
  if (decision !== "ACCEPT") return { projectId: null, projectName: null, assignIds: [] };
  let projectName: string | null = null;
  if (projectId) {
    const project = await db.spaceProject.findFirst({ where: { id: projectId, spaceId }, select: { name: true } });
    if (!project) throw new ActionError("Dự án không thuộc space này");
    // Dự án Riêng tư người quyết không xem được (EXC-1788) → không gắn được.
    if (!(await canViewProjectId(session, projectId))) throw new ActionError(PROJECT_PRIVATE_MESSAGE);
    projectName = project.name;
  }
  const missing = rows.filter((row) => !row.discoveryProjectId).map((row) => row.id);
  const spaceHasProjects = missing.length > 0 && !projectId ? (await db.spaceProject.count({ where: { AND: [await readableProjectWhere(session), { spaceId }] } })) > 0 : true;
  const blocker = acceptProjectBlocker({ missingProject: missing.length, chosenProject: projectId !== null, spaceHasProjects });
  if (blocker) throw new ActionError(blocker);
  return { projectId, projectName, assignIds: projectId ? missing : [] };
}
