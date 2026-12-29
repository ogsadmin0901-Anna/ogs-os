import "server-only";
import { revalidatePath } from "next/cache";
import type { Prisma, WorkItem } from "@prisma/client";
import { db } from "@/lib/db";
import { ActionError } from "@/lib/action-error";
import { syncWorkReminders } from "@/lib/work-reminder";
import { assertFinTaskWritable, assertId, assertOptionalSameSpaceFk, assertOptionalSpaceMemberUser, assertSpaceAccess } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { isBugWorkItemTypeName } from "@/lib/bug-rules";
import { normalizeWorkItemTitle } from "@/lib/work-item-title";
import { parseInput } from "@/lib/validations/goal";
import { createWorkItemSchema } from "@/lib/validations/work-item";
import { INTAKE_FIELDS } from "@/lib/intake";
import { managerForCreate } from "@/lib/work-item-manager";
import { currentAgentUserId } from "@/lib/agent/context";
import { syncLeadMilestones } from "@/lib/crm/lead-stage";
import { dealCreatePlan, nextDealCode } from "@/lib/crm/deal-server";
import { deadlineWrite } from "@/lib/crm/customer-work-model";
import { vnDateFromYMD } from "@/lib/vn-time";
import { vnToday } from "@/lib/calendar-time";
import { botCreatedPlanState } from "@/lib/projects/plan-item";
import { assertSpaceMemberIds, assertStatusGate } from "@/lib/work-item-status-gate";
import { assertNoAgentOnHrFin, hrFinFieldsData } from "@/lib/hr-fin/hr-fin-server";
import { assertFreelancerIds } from "@/lib/freelancers/freelancer-server";
import { assertNoNewAgents } from "@/lib/system-users-server";
import { areaFieldsOf } from "@/lib/tasks/task-area-model";
import { notifyTaskChange } from "@/lib/notifications/task-notify";
import { privateWriteError } from "@/lib/private-work-model";
import { isPrivacyAgentCaller } from "@/lib/private-work";
import { schedulePush } from "@/lib/google/os-push";
import { isSelf, withoutSelf } from "@/lib/tasks/fin-creator-model";
import { isFinCreatorSpace } from "@/lib/tasks/fin-creator-server";
import { ceoOpenSpaceOf } from "@/lib/tasks/ceo-creator-server";
import { canAssignAnyone, resolveOpenAssignee, type OpenAssignee } from "@/lib/tasks/open-assignee-server";
import { SPACE_JOIN_HISTORY_FIELD } from "@/lib/tasks/open-assignee-model";
import { invalidateCache } from "@/lib/cache";
import { MEMBER_ROLE_KEY } from "@/lib/space-permissions";
import { currentCreatedVia } from "@/lib/tasks/created-via-server";
import type { CreatedVia } from "@/lib/tasks/created-via-model";

// Tạo work item tách 3 bước (OGS-65) để nơi gọi ghi thêm dữ liệu CÙNG MỘT GIAO DỊCH với task (vd tạo task follow up + dòng nối khách
// ↔ task + tương tác khách — lỗi bước nào thì không lưu gì):
//   1. planWorkItemCreate — kiểm quyền / kiểm dữ liệu (chỉ đọc DB). Lỗi ở đây = chưa ghi gì.
//   2. writeWorkItem(tx, plan) — ghi task (+ giá trị mặc định custom field, bản ghi Bug) trong transaction của nơi gọi.
//   3. finishWorkItemCreate — sau khi giao dịch xong: mốc lead, automation, thông báo trong OS, làm mới trang.
// createWorkItem (src/actions/work-items.ts) = 1 → $transaction(2) → 3. Server-only, KHÔNG "use server": export ở đây không thành endpoint.

type Tx = Prisma.TransactionClient;

/** Dữ liệu tạo work item (như form "Tạo việc"); đi qua whitelist zod createWorkItemSchema. */
export interface CreateWorkItemData {
  title: string;
  description?: string;
  typeId?: string;
  status?: string;
  priority?: string;
  points?: number;
  parentId?: string;
  assigneeId?: string;
  /** Người phụ trách: không gửi → tự điền (src/lib/work-item-manager-model.ts), null → để trống. */
  managerId?: string | null;
  /** Bắt buộc (kiểm lúc chạy): item không thuộc space nào chỉ ADMIN xem được nên không cho tạo. */
  spaceId?: string;
  sprintId?: string;
  estimate?: number;
  deadline?: string;
  /** Hạn (ngày giờ) — OGS-61: Date / ISO; có thì ô deadline lấy theo ngày GMT+7. */
  deadlineAt?: string | Date | null;
  startDate?: string;
  endDate?: string;
  productId?: string;
  // CRM/Deal fields
  dealValue?: number;
  currency?: string;
  probability?: number;
  stageId?: string;
  customerId?: string;
  // Khai thác lead (Deal)
  profit?: number | null;
  leadSourceId?: string;
  leadById?: string;
  referrerName?: string | null;
  leadDate?: string;
  // Deal (OGS-60) — chỉ loại Deal; lossReason bắt buộc khi stage thuộc nhóm Lost (Cancel).
  serviceCategoryId?: string | null;
  channel?: "DIRECT" | "PMAX" | "" | null;
  expectedCloseDate?: string | null;
  followUpDate?: string | null;
  nextAction?: string | null;
  quoteUrl?: string | null;
  quoteVersion?: string | null;
  lossReason?: string | null;
  nmvTarget?: number | null;
  approvedBudget?: number | null;
  measureFrom?: string | null;
  measureTo?: string | null;
  // OGS-35: trường task mới
  collaboratorIds?: string[];
  /** Freelancer làm Người phối hợp (OGS-145) — id trong danh bạ, chưa ẩn. */
  freelancerIds?: string[];
  reviewerId?: string | null;
  inputLinks?: string[];
  resultLinks?: string[];
  blockedReason?: string | null;
  remindUserIds?: string[];
  remindAt?: string | null;
  epicOutput?: string | null;
  deliveryDate?: string | null;
  // OGS-148: việc HR & FIN
  periodType?: "MONTH" | "QUARTER" | "YEAR" | null;
  periodKey?: string | null;
  opsGroup?: "HR" | "FIN" | null;
  docUrl?: string | null;
  /** Việc Riêng tư (OGS-175): chỉ người tạo thấy; người làm phải là người tạo hoặc trống. */
  isPrivate?: boolean;
}

/**
 * Số KEY-n tiếp theo của space (WorkItem và Subtask dùng chung 1 dãy). Khoá advisory theo space trong transaction
 * của lần tạo → 2 lần tạo đồng thời không lấy trùng số (Subtask không có unique (space, taskNumber) để bắt P2002).
 */
export async function nextTaskNumber(tx: Tx, spaceId: string): Promise<number> {
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`task-number:${spaceId}`}))`;
  const [items, subtasks] = [
    await tx.workItem.aggregate({ where: { spaceId }, _max: { taskNumber: true } }),
    await tx.subtask.aggregate({ where: { workItem: { spaceId } }, _max: { taskNumber: true } }),
  ];
  return Math.max(items._max.taskNumber ?? 0, subtasks._max.taskNumber ?? 0) + 1;
}

const INTAKE_FIELD_SET: ReadonlySet<string> = new Set(INTAKE_FIELDS);

/**
 * Cột Discovery (intake, intakeNote…) chỉ ghi qua src/actions/work-item-intake.ts → create / update chung bỏ các key này
 * của client TRƯỚC whitelist zod. Giá trị không phải object để nguyên (parseInput báo lỗi).
 */
export function withoutIntakeFields<T>(data: T): T {
  if (!data || typeof data !== "object" || Array.isArray(data)) return data;
  return Object.fromEntries(Object.entries(data).filter(([key]) => !INTAKE_FIELD_SET.has(key))) as T;
}

export async function assertProductId(productId: string | null | undefined): Promise<string | null | undefined> {
  if (!productId) return productId;
  const product = await db.product.findUnique({ where: { id: assertId(productId, "Sản phẩm") }, select: { id: true } });
  if (!product) throw new ActionError("Sản phẩm không tồn tại");
  return product.id;
}

async function botPlanStateUnder(parentId: string): Promise<string | null> {
  return botCreatedPlanState((await db.spaceProjectEpic.count({ where: { workItemId: parentId } })) > 0);
}

export async function typeNameOf(typeId: string | null | undefined): Promise<string | null> {
  if (!typeId) return null;
  return (await db.workItemType.findUnique({ where: { id: typeId }, select: { name: true } }))?.name ?? null;
}

type DealLeadFields = Partial<{
  profit: number | null; leadSourceId: string | null; leadById: string;
  referrerName: string | null; leadDate: Date; startDate: Date;
}>;

/**
 * Deal (loại "Deal"): field khai thác lead — mặc định Start Date = Ngày nhận lead = hôm nay, Người mang lead về = người tạo,
 * Nguồn lead lấy từ khách (docs/specs/CRM-lead-dashboard.md 6.5). Loại khác → không ghi gì.
 */
async function dealLeadDefaults(
  session: AuthSession,
  spaceId: string,
  typeName: string | null,
  customerId: string | null,
  input: { profit?: number | null; leadSourceId?: string | null; leadById?: string | null; referrerName?: string | null; leadDate?: Date | null; startDate?: Date | null },
): Promise<DealLeadFields> {
  if (typeName !== "Deal") return {};
  const [leadSourceId, leadById, customer] = await Promise.all([
    assertOptionalSameSpaceFk(spaceId, "crmLeadSource", input.leadSourceId),
    assertOptionalSpaceMemberUser(spaceId, input.leadById, "Người khai thác"),
    customerId ? db.crmCustomer.findUnique({ where: { id: customerId }, select: { leadSourceId: true } }) : null,
  ]);
  // Start Date thay "Ngày nhận lead" (T.10-03): 2 cột luôn cùng ngày, mặc định hôm nay.
  const startDate = input.startDate ?? input.leadDate ?? vnDateFromYMD(vnToday());
  return {
    profit: input.profit ?? null,
    leadSourceId: leadSourceId ?? customer?.leadSourceId ?? null,
    leadById: leadById ?? session.user.id,
    referrerName: input.referrerName?.trim() || null,
    leadDate: startDate,
    startDate,
  };
}

/**
 * Trường task mới lúc tạo (OGS-35): người phối hợp / nhắc ai / người duyệt phải là thành viên space; freelancer (OGS-145) phải có trong
 * danh bạ và chưa ẩn; Agent chỉ chọn được ở space OGS.
 */
async function taskExtraFieldsForCreate(
  spaceId: string,
  input: {
    collaboratorIds?: string[]; freelancerIds?: string[]; reviewerId?: string | null; inputLinks?: string[]; resultLinks?: string[];
    blockedReason?: string | null; remindUserIds?: string[]; remindAt?: Date | null; epicOutput?: string | null; deliveryDate?: Date | null;
  },
  /** OGS-235: người tạo không là thành viên (nhóm Tài chính ở space HR & FIN) — chính họ được nằm trong "Người được nhắc". */
  selfId: string | null = null,
  /** Người tạo — OGS-297: chỉ CEO / Admin chọn Agent mới. */
  viewer?: AuthSession,
  /** OGS-375: người được giao sắp được thêm vào space (CEO / mgr giao) — được nằm trong "Người được nhắc" (nhắc mặc định = người làm). */
  joinId: string | null = null,
) {
  const self = selfId ? withoutSelf(selfId, input.remindUserIds) : { others: input.remindUserIds, hadSelf: false };
  const joined = joinId ? withoutSelf(joinId, self.others) : { others: self.others, hadSelf: false };
  const remind = { others: joined.others, hadSelf: self.hadSelf };
  const [collaboratorIds, remindOthers, reviewerId, freelancerIds] = await Promise.all([
    assertSpaceMemberIds(spaceId, input.collaboratorIds, "Người phối hợp"),
    assertSpaceMemberIds(spaceId, remind.others, "Người được nhắc"),
    assertOptionalSpaceMemberUser(spaceId, input.reviewerId, "Người duyệt"),
    assertFreelancerIds(input.freelancerIds),
    assertNoNewAgents(spaceId, input.collaboratorIds ?? [], [], viewer),
  ]);
  const withSelf = remind.hadSelf && selfId ? [selfId, ...(remindOthers ?? [])] : remindOthers;
  const remindUserIds = joined.hadSelf && joinId ? [joinId, ...(withSelf ?? [])] : withSelf;
  return {
    collaboratorIds: collaboratorIds ?? [],
    freelancerIds: freelancerIds ?? [],
    reviewerId: reviewerId ?? null,
    inputLinks: input.inputLinks ?? [],
    resultLinks: input.resultLinks ?? [],
    blockedReason: input.blockedReason?.trim() || null,
    remindUserIds: remindUserIds ?? [],
    remindAt: input.remindAt ?? null,
    epicOutput: input.epicOutput?.trim() || null,
    deliveryDate: input.deliveryDate ?? null,
  };
}

/** Kết quả bước kiểm — chỉ dùng trong server (truyền cho writeWorkItem / finishWorkItemCreate). */
export interface WorkItemCreatePlan {
  readonly session: AuthSession;
  readonly spaceId: string;
  readonly title: string;
  readonly typeName: string | null;
  readonly description: string | null;
  readonly data: Omit<Prisma.WorkItemUncheckedCreateInput, "taskNumber" | "backlogOrder" | "dealCode">;
  readonly isDeal: boolean;
  /** OGS-375: người được giao chưa ở space (CEO / mgr giao) → writeWorkItem thêm làm Thành viên space + ghi lịch sử việc. */
  readonly joinAssignee?: { readonly id: string; readonly name: string } | null;
}

/**
 * Bước 1: kiểm quyền tạo ở space gốc, mọi khoá ngoại cùng space (Epic xem được, người làm là thành viên…). Chỉ đọc DB.
 * `opts.finCreator` (OGS-235 — chỉ hàm tạo lõi gửi, cho việc Không gian Finance): người có nhóm Tài chính tạo ở space HR & FIN mình không
 * là thành viên — kiểm lại ở đây (isFinCreatorSpace), Người làm / Người được nhắc là chính mình thì không cần là thành viên.
 */
export async function planWorkItemCreate(
  session: AuthSession,
  raw: CreateWorkItemData,
  /** OGS-330: `ceoOpen` (chỉ hàm tạo lõi gửi) — CEO tạo ở space riêng CRM / FIN / PEP không cần quyền tạo theo thành viên (kiểm lại ở đây). */
  /**
   * OGS-375: `openAssignee` (chỉ hàm tạo lõi gửi) — người tạo là CEO / mgr V6.3: người được giao chưa ở space vẫn nhận (space thường: thêm vào
   * space khi ghi; HR & FIN: chặn). Kiểm lại vai ở đây (canAssignAnyone).
   */
  /** OGS-369: `createdVia` — nguồn tạo do nơi gọi quyết (API v1 → agent); không gửi → đọc ngữ cảnh lần gọi (currentCreatedVia). */
  opts: { finCreator?: boolean; ceoOpen?: boolean; openAssignee?: boolean; createdVia?: CreatedVia } = {},
): Promise<WorkItemCreatePlan> {
  // goalId KHÔNG nhận ở đây: goal chỉ gắn với Epic qua setEpicGoal (kiểm quyền + ghi activity). reporter = người gọi.
  // Luôn tạo thẳng vào Backlog (intake ACCEPTED); đề xuất ở Discovery đi qua proposeWorkItem.
  const input = parseInput(createWorkItemSchema, withoutIntakeFields(raw));
  const finCreator = opts.finCreator === true && input.opsGroup === "FIN" && (await isFinCreatorSpace(session, input.spaceId));
  // OGS-330: CEO chưa là thành viên được tự giao cho mình (hàm tạo lõi thêm CEO vào space cùng giao dịch); người khác vẫn phải là thành viên.
  const ceoOpen = !finCreator && opts.ceoOpen === true && (await ceoOpenSpaceOf(session, input.spaceId)) !== null;
  const spaceId = finCreator || ceoOpen ? assertId(input.spaceId, "spaceId") : await assertSpaceAccess(session, input.spaceId, "create");
  const selfId = finCreator || ceoOpen ? session.user.id : null;
  const title = normalizeWorkItemTitle(input.title);
  const openAssignee = opts.openAssignee === true && (await canAssignAnyone(session));
  const assigneeCheck: Promise<OpenAssignee | null | undefined> =
    selfId && isSelf(selfId, input.assigneeId)
      ? Promise.resolve({ id: selfId, join: null })
      : openAssignee
        ? resolveOpenAssignee(spaceId, input.assigneeId)
        : assertOptionalSpaceMemberUser(spaceId, input.assigneeId, "Người được giao").then((id) => (id ? { id, join: null } : id === undefined ? undefined : null));
  const [typeId, parentId, sprintId, stageId, customerId, productId, assignee] = await Promise.all([
    assertOptionalSameSpaceFk(spaceId, "workItemType", input.typeId),
    assertOptionalSameSpaceFk(spaceId, "workItem", input.parentId, { visibleTo: session.user.id, label: "Item cha" }),
    assertOptionalSameSpaceFk(spaceId, "sprint", input.sprintId),
    assertOptionalSameSpaceFk(spaceId, "crmPipelineStage", input.stageId),
    assertOptionalSameSpaceFk(spaceId, "crmCustomer", input.customerId),
    assertProductId(input.productId),
    assigneeCheck,
  ]);
  const assigneeId = assignee ? assignee.id : assignee;
  const joinAssignee = assignee?.join ?? null;
  // OGS-145: Agent chỉ làm Người làm ở space OGS.
  await assertNoNewAgents(spaceId, [assigneeId], [], session);
  // OGS-175: việc Riêng tư — người làm là người tạo hoặc trống; agent không tạo được việc Riêng tư.
  const isPrivate = input.isPrivate === true;
  const privateError = privateWriteError({
    actorId: session.user.id,
    actorIsAgent: isPrivacyAgentCaller(),
    before: null,
    after: { isPrivate, reporterId: session.user.id, assigneeId: assigneeId ?? null },
  });
  if (privateError) throw new ActionError(privateError);
  const typeName = await typeNameOf(typeId);
  const extra = await taskExtraFieldsForCreate(spaceId, input, selfId, session, joinAssignee?.id ?? null);
  // OGS-148: việc HR & FIN không giao cho bot AI; Kỳ / Nhóm / Link tài liệu chỉ ở space HR & FIN.
  await assertNoAgentOnHrFin(spaceId, [assigneeId, extra.reviewerId]);
  const spaceInfo = await db.space.findUnique({ where: { id: spaceId }, select: { type: true, key: true } });
  const hrFin = hrFinFieldsData(spaceInfo?.type ?? null, input);
  // OGS-171: Không gian + workspace suy từ space (mọi đường tạo: áp mẫu quy trình, mobile, API agent / MCP…). Hàm tạo lõi
  // (src/lib/tasks/create-task-core.ts) ghi đè khi người tạo chọn Không gian.
  const areaFields = areaFieldsOf({ spaceType: spaceInfo?.type, spaceKey: spaceInfo?.key, opsGroup: hrFin.opsGroup ?? null, typeName });
  // OGS-201: CEO (không kèm vai Finance) không tạo việc Không gian Finance — mọi đường tạo (form, Tạo nhanh, mobile, API, nhập file).
  assertFinTaskWritable(session, [areaFields.area], "create");
  // Điều kiện trạng thái đích (OGS-35): Đang làm / Chờ duyệt / Xong cần PIC, Bị chặn cần lý do, Xong cần minh chứng nếu loại bắt buộc.
  await assertStatusGate({
    workItemId: null,
    status: input.status ?? "TODO",
    assigneeId: assigneeId ?? null,
    blockedReason: extra.blockedReason,
    typeId: typeId ?? null,
    resultLinks: extra.resultLinks,
    statusChanged: true,
    // OGS-148: tạo việc HR & FIN thẳng ở Hoàn thành bị chặn (chỉ vào Hoàn thành từ Chờ duyệt).
    approval: { spaceId, fromStatus: null, assigneeId: null, reviewerId: null, actor: session },
  });
  const managerId = await managerForCreate(session, {
    spaceId,
    typeName,
    assigneeId: assigneeId ?? null,
    parentId: parentId ?? null,
    explicit: input.managerId,
  });
  // Deal (OGS-60): stage mặc định Pitching, luật lý do mất, người phụ trách deal; mã DEAL cấp trong transaction (writeWorkItem).
  const deal = await dealCreatePlan(db, { spaceId, isDeal: typeName === "Deal", input, stageId: stageId ?? null, assigneeId: assigneeId ?? null });
  const itemStageId = deal ? deal.stageId : (stageId ?? null);
  const lead = await dealLeadDefaults(session, spaceId, typeName, customerId ?? null, input);
  // Bot (route agent) tạo việc con của Epic dự án → việc PO đề xuất, chờ người duyệt (lib/projects/plan-item.ts). Ghi cùng lúc tạo để
  // Agent Dev không kịp nhận việc chưa duyệt. Người tạo → null (việc người tạo không bao giờ bị plan chặn).
  const planState = currentAgentUserId() !== undefined && parentId ? await botPlanStateUnder(parentId) : null;

  return {
    session,
    spaceId,
    title,
    typeName,
    description: input.description ?? null,
    isDeal: !!deal,
    joinAssignee,
    data: {
      title,
      spaceId,
      reporterId: session.user.id,
      intake: "ACCEPTED",
      description: input.description ?? null,
      typeId: typeId ?? null,
      status: input.status,
      priority: input.priority,
      points: input.points,
      parentId: parentId ?? null,
      assigneeId: assigneeId ?? null,
      managerId,
      sprintId: sprintId ?? null,
      estimate: input.estimate ?? null,
      deadline: input.deadline ?? null,
      // OGS-61: "Hạn (ngày giờ)" ghi luôn ô ngày cũ (ngày GMT+7).
      ...deadlineWrite(null, { deadline: input.deadline, deadlineAt: input.deadlineAt }),
      startDate: input.startDate ?? null,
      endDate: input.endDate ?? null,
      productId: productId ?? null,
      dealValue: input.dealValue ?? null,
      currency: input.currency ?? null,
      probability: input.probability ?? null,
      stageId: itemStageId,
      customerId: customerId ?? null,
      ...lead,
      ...(deal ? deal.data : {}),
      ...extra,
      blockedReason: input.status === "BLOCKED" ? extra.blockedReason : null,
      ...hrFin,
      ...areaFields,
      planState,
      isPrivate,
      // OGS-369: Nguồn tạo (staff / agent / chatgpt) — mọi đường người / bot tạo việc đi qua đây; việc hệ thống tự sinh để trống.
      createdVia: opts.createdVia ?? currentCreatedVia(),
    },
  };
}

/** Bước 2: ghi task trong transaction `tx` của nơi gọi (số KEY-n, thứ tự Backlog, mã DEAL, custom field mặc định, bản ghi Bug). */
export async function writeWorkItem(tx: Tx, plan: WorkItemCreatePlan): Promise<WorkItem> {
  if (plan.joinAssignee) await joinSpaceAsMember(tx, plan.spaceId, plan.joinAssignee.id);
  const taskNumber = await nextTaskNumber(tx, plan.spaceId);
  // backlogOrder không có unique → đọc 1 lần là đủ.
  const maxOrder = await tx.workItem.aggregate({ _max: { backlogOrder: true } });
  const item = await tx.workItem.create({
    data: {
      ...plan.data,
      taskNumber,
      backlogOrder: (maxOrder._max.backlogOrder ?? 0) + 1,
      ...(plan.isDeal ? { dealCode: await nextDealCode(tx, plan.spaceId) } : {}),
    },
  });
  if (item.typeId) await applyTypeDefaults(tx, plan, item);
  // OGS-375: lịch sử việc — "Thêm làm thành viên space: <tên người được giao>".
  if (plan.joinAssignee) {
    await tx.taskActivity.create({ data: { workItemId: item.id, userId: plan.session.user.id, field: SPACE_JOIN_HISTORY_FIELD, oldValue: null, newValue: plan.joinAssignee.name.slice(0, 500) } });
  }
  // Nhắc hạn trong app (OGS-66): việc tạo sẵn hạn / mốc bàn giao + PIC → có nhắc 09:00 ngày đến hạn (cùng giao dịch).
  if (item.assigneeId && (item.deadline || item.deadlineAt || item.deliveryDate)) await syncWorkReminders(tx, item.id);
  return item;
}

/**
 * Thêm người làm Thành viên space (vai trò dựng sẵn "Thành viên") trong giao dịch của nơi gọi; đã là thành viên → giữ nguyên vai trò.
 * Dùng cho OGS-330 (CEO tạo việc ở space riêng chưa vào) và OGS-375 (người được giao chưa ở space). Nơi gọi xoá cache thành viên sau giao dịch.
 */
export async function joinSpaceAsMember(tx: Tx, spaceId: string, userId: string): Promise<void> {
  const role = await tx.spaceRole.findUnique({ where: { spaceId_key: { spaceId, key: MEMBER_ROLE_KEY } }, select: { id: true } });
  await tx.spaceMember.upsert({
    where: { spaceId_userId: { spaceId, userId } },
    update: {},
    create: { spaceId, userId, role: "MEMBER", spaceRoleId: role?.id ?? null },
  });
}

/** Giá trị mặc định của custom field theo loại + bản ghi Bug cho item loại Bug. */
async function applyTypeDefaults(tx: Tx, plan: WorkItemCreatePlan, item: WorkItem): Promise<void> {
  const typeId = item.typeId as string;
  const applicableCustomFields = await tx.customField.findMany({
    where: {
      spaceId: plan.spaceId,
      entity: "work_item",
      defaultValue: { not: null },
      OR: [{ workItemTypes: { none: {} } }, { workItemTypes: { some: { workItemTypeId: typeId } } }],
    },
    select: { id: true, defaultValue: true },
  });
  if (applicableCustomFields.length > 0) {
    await tx.customFieldValue.createMany({
      data: applicableCustomFields
        .filter((f) => f.defaultValue != null)
        .map((f) => ({ customFieldId: f.id, workItemId: item.id, value: f.defaultValue as string })),
      skipDuplicates: true,
    });
  }

  // If type is "Bug", auto-create a linked Bug record
  if (!isBugWorkItemTypeName(plan.typeName)) return;
  await tx.bug.create({
    data: {
      title: plan.title,
      description: plan.description ?? "",
      environment: "BETA",
      severity: "MAJOR",
      status: "NEW",
      spaceId: plan.spaceId,
      workItemId: item.id,
      reporterId: plan.session.user.id,
      assigneeId: item.assigneeId,
    },
  });
}

/**
 * Bước 3 (sau khi giao dịch đã ghi xong): mốc lead (Deal), automation, SLA, thông báo trong OS theo luật space, làm mới trang.
 * `opts.ruleNotified` (OGS-370 — đợt giao đồng loạt): người đã nhận thông báo "item_created" của luật space ở việc trước trong cùng đợt → không
 * báo lại (Chuông không lặp); hàm thêm người vừa nhận vào tập này. Thông báo "được giao" của PIC vẫn theo từng việc (mỗi người 1 việc).
 */
export async function finishWorkItemCreate(plan: WorkItemCreatePlan, item: WorkItem, opts: { ruleNotified?: Set<string> } = {}): Promise<void> {
  const { session, spaceId } = plan;
  if (plan.joinAssignee) {
    await invalidateCache(`spaceMembers:${spaceId}`);
    revalidatePath(`/spaces/${spaceId}/settings`);
  }
  if (item.leadDate && item.stageId) await syncLeadMilestones(item.id, item.stageId);
  if (isBugWorkItemTypeName(plan.typeName)) revalidatePath(`/spaces/${spaceId}/bugs`);

  // OGS-180: thông báo mặc định ở mọi space — người được giao + người duyệt (tạo thẳng ở Chờ duyệt; OGS-301: ô Người duyệt trống ở việc
  // Tài chính / Nhân sự → mọi CEO). Đề xuất Discovery chưa quyết định
  // làm thì chưa báo. Người đã nhận thông báo này không nhận thêm thông báo "item_created" của luật space.
  const notified =
    item.intake === "ACCEPTED"
      ? await notifyTaskChange({
          actor: { id: session.user.id, name: session.user.name },
          item,
          assign: { prevAssigneeId: null, nextAssigneeId: item.assigneeId },
          review: { prevStatus: null, nextStatus: item.status, prevReviewerId: null, nextReviewerId: item.reviewerId },
        })
      : [];

  // Fire events for new work item
  const enterprise = await import("@/lib/enterprise-engine");
  await Promise.all([
    enterprise.runAutomation("work_item_created", spaceId, item.id, {
      status: item.status, priority: item.priority, typeId: item.typeId,
    }).catch(() => {}),
    enterprise.handleSlaStatusChange(item.id, item.status, spaceId, item.typeId, item.priority).catch(() => {}),
    enterprise.emitNotifications("item_created", spaceId, item.id, {
      actorId: session.user.id,
      assigneeId: item.assigneeId,
      reporterId: item.reporterId,
      title: `New work item: ${item.title}`,
      summary: item.title,
      skipUserIds: opts.ruleNotified ? [...notified, ...opts.ruleNotified] : notified,
    }).then((sent) => sent.forEach((id) => opts.ruleNotified?.add(id))).catch(() => {}),
  ]);

  // OGS-217: việc có hạn → sự kiện trên Google Calendar của PIC (chạy nền, Google lỗi không ảnh hưởng việc vừa tạo).
  schedulePush([{ kind: "work_item", id: item.id }]);

  revalidatePath("/backlog");
  if (item.parentId) revalidatePath(`/work-items/${item.parentId}`);
  revalidatePath(`/spaces/${spaceId}`);
}
