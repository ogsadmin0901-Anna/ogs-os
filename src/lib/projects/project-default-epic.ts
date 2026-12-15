import "server-only";
import type { Prisma, WorkItem } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { isId } from "@/lib/ids";
import type { AuthSession } from "@/lib/require-auth";
import { ensureEpicType } from "@/lib/epic-type";
import { currentAgentUserId } from "@/lib/agent/context";
import { botCreatedPlanState } from "@/lib/projects/plan-item";
import { PROJECT_GROUPS_MAX } from "@/lib/process-templates/apply-model";
import { finishWorkItemCreate, planWorkItemCreate, writeWorkItem, type WorkItemCreatePlan } from "@/lib/work-item-create";
import { chooseProjectDefaultEpic, defaultEpicTitle } from "@/lib/projects/project-default-epic-model";

// OGS-163 — "lấy hoặc tạo Epic chung của dự án" dùng chung cho Tạo nhanh (actions/quick-create.ts), tab "Dự án & Việc" của khách
// (lib/crm/customer-task-server.ts) và Áp mẫu quy trình (actions/process-templates.ts). Việc chỉ thuộc dự án qua 1 Epic cha
// (SpaceProjectEpic) nên khi người dùng không chọn nhóm, máy chủ gắn việc vào Epic tên = tên dự án — chưa có thì tạo Epic đó và gắn
// vào cuối danh sách nhóm của dự án, CÙNG giao dịch với việc. Dự án đã đủ số nhóm tối đa → nhóm đầu tiên. Luật thuần:
// project-default-epic-model.ts. Server-only, KHÔNG "use server".

type Tx = Prisma.TransactionClient;

export const EPIC_NOT_IN_PROJECT = "Nhóm việc (Epic) không thuộc dự án đã chọn";

/** Dự án cần cho việc chọn / tạo Epic chung. */
export interface DefaultEpicProject {
  id: string;
  name: string;
  spaceId: string;
  productId: string | null;
}

/** Kết quả bước kiểm: đã có nhóm (`epicId`) hoặc kế hoạch tạo Epic chung (`epicPlan`). */
export interface ProjectEpicPlan {
  readonly project: DefaultEpicProject;
  readonly epicId: string | null;
  readonly epicPlan: WorkItemCreatePlan | null;
}

async function projectGroups(client: Tx | typeof db, projectId: string) {
  const rows = await client.spaceProjectEpic.findMany({
    where: { projectId },
    orderBy: [{ sortOrder: "asc" }, { workItemId: "asc" }],
    select: { workItem: { select: { id: true, title: true } } },
  });
  return rows.map((r) => r.workItem);
}

/**
 * Bước kiểm (chỉ đọc, trừ việc bổ sung loại "Epic" cho space còn thiếu — như Thêm nhóm ở trang dự án): nhóm nhận việc mới của dự án.
 * `requestedEpicId` (API cũ còn gửi nhóm cụ thể) → phải là nhóm của dự án. Không gửi → Epic chung (chưa có thì lập kế hoạch tạo).
 * Người gọi đã kiểm được xem dự án + quyền tạo việc ở space của dự án.
 */
export async function planProjectDefaultEpic(
  session: AuthSession,
  project: DefaultEpicProject,
  requestedEpicId?: string | null,
): Promise<ProjectEpicPlan> {
  if (requestedEpicId) {
    const link = isId(requestedEpicId)
      ? await db.spaceProjectEpic.findFirst({ where: { workItemId: requestedEpicId, projectId: project.id }, select: { workItemId: true } })
      : null;
    if (!link) throw new ActionError(EPIC_NOT_IN_PROJECT);
    return { project, epicId: link.workItemId, epicPlan: null };
  }
  const choice = chooseProjectDefaultEpic(await projectGroups(db, project.id), project.name, PROJECT_GROUPS_MAX);
  if (choice.kind === "existing") return { project, epicId: choice.epicId, epicPlan: null };
  const epicType = await ensureEpicType(project.spaceId);
  const epicPlan = await planWorkItemCreate(session, {
    spaceId: project.spaceId,
    typeId: epicType.id,
    title: defaultEpicTitle(project.name),
    status: "TODO",
    productId: project.productId ?? undefined,
  });
  return { project, epicId: null, epicPlan };
}

/**
 * Bước ghi (trong giao dịch của nơi gọi): trả id nhóm nhận việc. Cần tạo Epic chung → khoá theo dự án, đọc lại nhóm (người khác vừa tạo
 * cùng lúc thì dùng lại, không sinh Epic thứ hai), rồi tạo Epic + gắn cuối danh sách nhóm. `created` = Epic vừa tạo (null = dùng nhóm có sẵn).
 */
export async function writeProjectDefaultEpic(tx: Tx, plan: ProjectEpicPlan): Promise<{ epicId: string; created: WorkItem | null }> {
  if (plan.epicId) return { epicId: plan.epicId, created: null };
  if (!plan.epicPlan) throw new Error("writeProjectDefaultEpic: thiếu kế hoạch tạo Epic chung");
  const projectId = plan.project.id;
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`project-default-epic:${projectId}`}))`;
  const choice = chooseProjectDefaultEpic(await projectGroups(tx, projectId), plan.project.name, PROJECT_GROUPS_MAX);
  if (choice.kind === "existing") return { epicId: choice.epicId, created: null };
  const created = await writeWorkItem(tx, plan.epicPlan);
  const last = await tx.spaceProjectEpic.aggregate({ where: { projectId }, _max: { sortOrder: true } });
  await tx.spaceProjectEpic.create({ data: { workItemId: created.id, projectId, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
  return { epicId: created.id, created };
}

/** Sau khi giao dịch xong: automation / thông báo của Epic vừa tạo (không tạo thì bỏ qua). */
export async function finishProjectDefaultEpic(plan: ProjectEpicPlan, created: WorkItem | null): Promise<void> {
  if (plan.epicPlan && created) await finishWorkItemCreate(plan.epicPlan, created);
}

/**
 * Kế hoạch tạo việc (đã kiểm khi chưa biết Epic cha — Epic chung có thể chưa có) → gắn Epic cha lúc ghi. Bot tạo việc dưới nhóm của dự án
 * → việc đề xuất chờ duyệt, như planWorkItemCreate làm khi biết sẵn Epic cha.
 */
export function withProjectEpic(plan: WorkItemCreatePlan, epicId: string): WorkItemCreatePlan {
  const planState = plan.data.planState ?? (currentAgentUserId() !== undefined ? botCreatedPlanState(true) : null);
  return { ...plan, data: { ...plan.data, parentId: epicId, planState } };
}
