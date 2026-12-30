import "server-only";
import { revalidatePath } from "next/cache";
import type { Prisma, WorkItem } from "@prisma/client";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { R2_PUBLIC_URL } from "@/lib/r2";
import type { AuthSession } from "@/lib/require-auth";
import { financeViewerOf, ensureFinanceSeeded } from "@/lib/finance/finance-access";
import { createCustomerProject } from "@/lib/crm/customer-project-server";
import { EPIC_TYPE_DEFAULTS, EPIC_TYPE_NAME } from "@/lib/epic-type";
import { finishWorkItemCreate, writeWorkItem, type WorkItemCreatePlan } from "@/lib/work-item-create";
import { defaultEpicTitle } from "@/lib/projects/project-default-epic-model";
import { loadProjectAccess } from "@/lib/projects/project-access";
import {
  ANNEX_MSG,
  AnnexError,
  annexAbilities,
  annexActorOf,
  annexBadRequest,
  annexCan,
  annexDto,
  annexForbidden,
  annexNotFound,
  annexUnprocessable,
  annexUploadKeyPrefix,
  contractNotFound,
  contractSignedKeyPrefix,
  isAnnexStatus,
  parseAnnexTrackBody,
  parseSignedFileBody,
  preSignTaskWhere,
  projectRefDto,
  type AnnexAbilities,
  type AnnexAction,
  type AnnexActor,
  type AnnexDto,
  type IssueResult,
  type Parsed,
  type ProjectRefDto,
} from "@/lib/annexes/annex-model";
import {
  approveAnnex,
  issueAnnexProject,
  issueContractProject,
  listAnnexes,
  readAnnex,
  readAnnexHistory,
  readProjectRef,
  setContractSignedFile,
  updateAnnexTrack,
  type IssueContext,
  type IssueHooks,
  type IssueOutcome,
} from "@/lib/annexes/annex-store";

// OGS-177 — lớp máy chủ của Phụ lục V6.3 + Tải file ký của hợp đồng; OGS-368 — nhóm Hợp đồng & Phụ lục (6 trạng thái, PIC soạn, ngày, link,
// CEO duyệt, lịch sử) + Cấp PRJ cũ chỉ cho phụ lục cũ «Đã ký» chưa có PRJ. Kiểm quyền (annex-model.ts annexCan — Finance = finance.manage,
// CEO / Quản trị theo phạm vi xem "all" của OGS-174; phụ lục gắn PRJ: thêm người sửa được Project), đọc thân yêu cầu, gọi kho ghi
// (annex-store.ts). Bộ móc tạo PRJ (createCustomerProject — mã PRJ + người tham gia + nhóm chat + nối khách) và gắn việc trước ký vào Epic
// chung của PRJ dùng chung cho cấp PRJ theo báo giá (project-issue-server.ts). Dùng chung cho API /api/v1 và server action màn Finance /
// trang Project (src/actions/finance-annexes.ts). Server-only, KHÔNG "use server".

type Tx = Prisma.TransactionClient;

// ---------- Người gọi + quyền ----------

async function actorOf(session: AuthSession): Promise<AnnexActor> {
  const viewer = await financeViewerOf(session.user.id);
  return annexActorOf({
    userId: session.user.id,
    ceoScope: session.user.workScope.kind === "all",
    isBot: session.user.role === "SYSTEM",
    financeView: viewer.canView,
    financeManage: viewer.canManage,
  });
}

/** Không đủ quyền → 403 (duyệt mà không phải CEO → "Chỉ CEO duyệt được phụ lục"). */
async function assertCan(session: AuthSession, action: AnnexAction): Promise<AnnexActor> {
  const actor = await actorOf(session);
  if (!annexCan(actor, action)) throw action === "ceo-approve" ? new AnnexError(ANNEX_MSG.ceoOnly, 403) : annexForbidden();
  await ensureFinanceSeeded();
  return actor;
}

/** Người này sửa được Project không (quyền sửa Project hiện hành — loadProjectAccess). Bot / lỗi → không. */
async function canEditProject(session: AuthSession, actor: AnnexActor, projectId: string): Promise<boolean> {
  if (actor.bot) return false;
  return loadProjectAccess(session, projectId)
    .then((p) => p.canEdit)
    .catch(() => false);
}

/**
 * Sửa được nhóm Hợp đồng & Phụ lục của phụ lục này không (OGS-368 mục 8): CEO / Finance (annexCan "edit"); phụ lục gắn PRJ → thêm người sửa
 * được Project đó (quyền sửa Project hiện hành). Bot không.
 */
async function canEditAnnexWith(session: AuthSession, actor: AnnexActor, annex: { projectId: string | null }): Promise<boolean> {
  if (actor.bot) return false;
  if (annexCan(actor, "edit")) return true;
  return annex.projectId ? canEditProject(session, actor, annex.projectId) : false;
}

function value<T>(parsed: Parsed<T>): T {
  if ("error" in parsed) throw annexBadRequest(parsed.error);
  return parsed.value;
}

const r2Base = () => R2_PUBLIC_URL ?? "";

function refresh(annexId?: string, project?: { id: string; spaceId: string } | null): void {
  revalidatePath("/finance", "layout");
  if (annexId) revalidatePath(`/finance/annexes/${annexId}`);
  if (project) revalidatePath(`/spaces/${project.spaceId}/projects/${project.id}`);
}

// ---------- Đọc ----------

/** GET /annexes/<id> — Finance, CEO, Quản trị. */
export async function getAnnexFor(session: AuthSession, annexId: unknown): Promise<AnnexDto> {
  await assertCan(session, "view");
  if (!isId(annexId)) throw annexNotFound();
  const a = await readAnnex(db, annexId);
  if (!a) throw annexNotFound();
  return annexDto(a);
}

export interface AnnexHistoryItem {
  id: string;
  field: string;
  old_value: string | null;
  new_value: string | null;
  at: string;
  by: { id: string; name: string } | null;
}

export interface AnnexDetailView {
  annex: AnnexDto;
  can: AnnexAbilities;
  /** Sửa được nhóm Hợp đồng & Phụ lục (canEditAnnexWith). */
  canEdit: boolean;
  history: AnnexHistoryItem[];
  /** Người chọn làm PIC soạn (người thật đang hoạt động) — chỉ khi sửa được. */
  people: { id: string; name: string }[];
}

const PEOPLE_MAX = 3000;

async function activePeople(): Promise<{ id: string; name: string }[]> {
  return db.user.findMany({ where: { role: { not: "SYSTEM" }, locked: false }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: PEOPLE_MAX });
}

async function detailOf(session: AuthSession, actor: AnnexActor, annexId: string): Promise<AnnexDetailView> {
  const a = await readAnnex(db, annexId);
  if (!a) throw annexNotFound();
  const canEdit = await canEditAnnexWith(session, actor, a);
  const [history, people] = await Promise.all([readAnnexHistory(db, a.id), canEdit ? activePeople() : Promise.resolve([])]);
  return {
    annex: annexDto(a),
    can: annexAbilities(actor),
    canEdit,
    history: history.map((h) => ({ id: h.id, field: h.field, old_value: h.oldValue, new_value: h.newValue, at: h.createdAt.toISOString(), by: h.user })),
    people,
  };
}

/** Chi tiết phụ lục (màn Finance /finance/annexes/<id> + nhóm Hợp đồng & Phụ lục của Project). */
export async function annexDetailFor(session: AuthSession, annexId: unknown): Promise<AnnexDetailView> {
  const actor = await assertCan(session, "view");
  if (!isId(annexId)) throw annexNotFound();
  return detailOf(session, actor, annexId);
}

/** Ai thấy gì ở tab Phụ lục & file của 1 Project: `finance` = bảng file + Hợp đồng & Thanh toán (CEO / Finance — annexCan "view");
 *  `annexGroup` = nhóm Hợp đồng & Phụ lục (CEO / Finance hoặc người sửa được Project — OGS-368 mục 8). */
export interface ProjectAnnexAccess {
  finance: boolean;
  annexGroup: boolean;
}

export async function projectAnnexAccessFor(session: AuthSession, projectId: string): Promise<ProjectAnnexAccess> {
  const actor = await actorOf(session);
  const finance = annexCan(actor, "view");
  return { finance, annexGroup: finance || (await canEditProject(session, actor, projectId)) };
}

/** Nhóm Hợp đồng & Phụ lục của 1 Project (tab Phụ lục & file): phụ lục gắn PRJ (null = PRJ chưa có phụ lục). Không thấy nhóm này → null. */
export async function projectAnnexDetailFor(session: AuthSession, projectId: string, access?: ProjectAnnexAccess): Promise<AnnexDetailView | null> {
  const actor = await actorOf(session);
  const allowed = access ? access.annexGroup : annexCan(actor, "view") || (await canEditProject(session, actor, projectId));
  if (!allowed) return null;
  const row = await db.spaceProject.findUnique({ where: { id: projectId }, select: { annexId: true, issuedAnnex: { select: { id: true } } } });
  const annexId = row?.issuedAnnex?.id ?? row?.annexId ?? null;
  return annexId ? detailOf(session, actor, annexId) : null;
}

export interface AnnexListView {
  annexes: AnnexDto[];
  can: AnnexAbilities;
}

/** Tab "Phụ lục" của /finance. */
export async function annexListFor(session: AuthSession, status?: unknown): Promise<AnnexListView> {
  const actor = await assertCan(session, "view");
  const rows = await listAnnexes(db, { status: isAnnexStatus(status) ? status : null });
  return { annexes: rows.map(annexDto), can: annexAbilities(actor) };
}

/** Người này xem được phụ lục ở Tài chính không (tab Phụ lục & PRJ của trang Nhãn — OGS-216: không → tab khoá). */
export async function canViewAnnexes(session: AuthSession): Promise<boolean> {
  return annexCan(await actorOf(session), "view");
}

/**
 * Người này được Cấp PRJ không (CEO / Finance — annexCan "issue-project"). OGS-212: cùng quyền Đóng / Gia hạn dự án khách; OGS-368: cùng quyền
 * Tạo Project có Client (cả giao diện lẫn API).
 */
export async function canIssueProjects(session: AuthSession): Promise<boolean> {
  return annexCan(await actorOf(session), "issue-project");
}

/**
 * Tab "Phụ lục & PRJ" của trang Nhãn (OGS-216): cùng quyền với tab Phụ lục của /finance (không đủ quyền → 403), chỉ phụ lục của 1 Nhãn.
 * Nơi gọi đã kiểm Nhãn thuộc khách người xem được xem (OGS-174).
 */
export async function annexListForBrand(session: AuthSession, brandId: string): Promise<AnnexListView> {
  const actor = await assertCan(session, "view");
  if (!isId(brandId)) throw annexNotFound();
  const rows = await listAnnexes(db, { brandId });
  return { annexes: rows.map(annexDto), can: annexAbilities(actor) };
}

// ---------- Nhóm Hợp đồng & Phụ lục ----------

/** Tạo phụ lục riêng (không gắn PRJ) — OGS-368: không còn; phụ lục mới sinh cùng Project. */
export async function createAnnexFor(session: AuthSession): Promise<never> {
  await assertCan(session, "view");
  throw annexUnprocessable(ANNEX_MSG.createRetired);
}

/**
 * PATCH /annexes/<id> { status?, number?, draft_pic_id?, sent_date?, follow_up_date?, signed_date?, draft_url?, signed_url? } — nhóm Hợp đồng &
 * Phụ lục. «Đã gửi khách» khi CEO chưa duyệt → 422. Không sửa được → 403.
 */
export async function updateAnnexFor(session: AuthSession, annexId: unknown, body: Record<string, unknown>): Promise<AnnexDto> {
  const actor = await actorOf(session);
  if (!isId(annexId)) throw annexNotFound();
  const current = await db.annex.findUnique({ where: { id: annexId }, select: { id: true, projectId: true, project: { select: { id: true, spaceId: true } } } });
  if (!current) throw annexNotFound();
  if (!(await canEditAnnexWith(session, actor, current))) throw annexForbidden();
  const patch = value(parseAnnexTrackBody(body, { r2Base: r2Base(), filePrefix: annexUploadKeyPrefix(current.id) }));
  const updated = await updateAnnexTrack(db, { annexId: current.id, patch, userId: session.user.id });
  refresh(updated.id, current.project);
  return annexDto(updated);
}

/** POST /annexes/<id>/ceo-approve — CEO duyệt phụ lục (ghi người + lúc; không đổi trạng thái). Đã duyệt → 409. */
export async function approveAnnexFor(session: AuthSession, annexId: unknown): Promise<AnnexDto> {
  await assertCan(session, "ceo-approve");
  if (!isId(annexId)) throw annexNotFound();
  const approved = await approveAnnex(db, { annexId, userId: session.user.id });
  refresh(approved.id, approved.project);
  return annexDto(approved);
}

/** /api/upload-annex: người sửa được nhóm Hợp đồng & Phụ lục của phụ lục này → trả id phụ lục. */
export async function assertCanUploadAnnexFile(session: AuthSession, annexId: string): Promise<string> {
  const actor = await actorOf(session);
  const a = isId(annexId) ? await db.annex.findUnique({ where: { id: annexId }, select: { id: true, projectId: true } }) : null;
  if (!a) throw annexNotFound();
  if (!(await canEditAnnexWith(session, actor, a))) throw annexForbidden();
  return a.id;
}

// ---------- Cấp PRJ ----------

/**
 * Bộ móc tạo PRJ + gắn việc trước ký trong giao dịch cấp PRJ. Epic chung tạo trong giao dịch; tự động hoá / thông báo của Epic chạy SAU
 * giao dịch (finish) — lỗi ở đó không huỷ PRJ đã cấp.
 */
export function issueHooks(session: AuthSession): { hooks: IssueHooks; finish: () => Promise<void> } {
  let epic: { plan: WorkItemCreatePlan; item: WorkItem } | null = null;
  const hooks: IssueHooks = {
    createProject: (tx, ctx) =>
      createCustomerProject(tx, {
        spaceId: ctx.customer.spaceId,
        name: ctx.projectName,
        createdById: ctx.userId,
        ownerId: ctx.ownerId !== undefined ? ctx.ownerId : ctx.customer.ownerId,
        startDate: ctx.startDate,
        customerId: ctx.customer.id,
        serviceCategoryId: ctx.serviceId ?? null,
      }),
    attachTasks: async (tx, ctx) => attachPreSignTasks(tx, session, ctx, (plan, item) => (epic = { plan, item })),
  };
  const finish = async () => {
    const done = epic as { plan: WorkItemCreatePlan; item: WorkItem } | null;
    if (!done) return;
    await finishWorkItemCreate(done.plan, done.item).catch((err: unknown) => console.error("[annex-issue] finish epic", err));
  };
  return { hooks, finish };
}

/**
 * Gắn việc trước ký (cùng Khách + Nhãn, chưa thuộc dự án — preSignTaskWhere) vào PRJ vừa cấp: tạo Epic chung tên = tên PRJ (như OGS-163) rồi
 * đổi việc cha của các việc đó sang Epic này. Không đổi mã việc, file, lịch sử duyệt, Không gian, mức bảo mật.
 */
async function attachPreSignTasks(
  tx: Tx,
  session: AuthSession,
  ctx: IssueContext & { projectId: string },
  onEpic: (plan: WorkItemCreatePlan, item: WorkItem) => void,
): Promise<number> {
  const spaceId = ctx.customer.spaceId;
  const tasks = await tx.workItem.findMany({ where: preSignTaskWhere({ spaceId, customerId: ctx.customer.id, brandId: ctx.brand.id }), select: { id: true } });
  if (tasks.length === 0) return 0;
  const epicType = await tx.workItemType.upsert({
    where: { spaceId_name: { spaceId, name: EPIC_TYPE_NAME } },
    create: { ...EPIC_TYPE_DEFAULTS, sortOrder: 0, spaceId },
    update: {},
    select: { id: true },
  });
  const title = defaultEpicTitle(ctx.projectName);
  const plan: WorkItemCreatePlan = {
    session,
    spaceId,
    title,
    typeName: EPIC_TYPE_NAME,
    description: null,
    isDeal: false,
    data: { title, spaceId, reporterId: ctx.userId, intake: "ACCEPTED", typeId: epicType.id, status: "TODO", priority: "MEDIUM" },
  };
  const epic = await writeWorkItem(tx, plan);
  await tx.spaceProjectEpic.create({ data: { workItemId: epic.id, projectId: ctx.projectId, sortOrder: 0 } });
  const moved = await tx.workItem.updateMany({ where: { id: { in: tasks.map((t) => t.id) }, parentId: null }, data: { parentId: epic.id } });
  onEpic(plan, epic);
  return moved.count;
}

async function issueResult(outcome: IssueOutcome): Promise<IssueResult> {
  const ref = await readProjectRef(db, outcome.projectId);
  if (!ref) throw new AnnexError(ANNEX_MSG.notFound, 404);
  revalidatePath(`/spaces/${ref.spaceId}/projects`, "layout");
  return { created: outcome.created, project: projectRefDto(ref), attached_tasks: outcome.attachedTasks };
}

/** POST /annexes/<id>/issue-project — chỉ phụ lục cũ «Đã ký» chưa có PRJ (khác → 422); cấp lại → trả PRJ đã có. */
export async function issueAnnexProjectFor(session: AuthSession, annexId: unknown): Promise<IssueResult> {
  await assertCan(session, "issue-project");
  if (!isId(annexId)) throw annexNotFound();
  const { hooks, finish } = issueHooks(session);
  const outcome = await issueAnnexProject(db, { annexId, userId: session.user.id }, hooks);
  if (outcome.created) await finish();
  refresh(annexId);
  return issueResult(outcome);
}

// ---------- Hợp đồng ----------

export interface ContractIssueView {
  contractId: string;
  /** Hợp đồng loại Phụ lục cũ: ẩn khối Tải file ký. */
  oldAnnex: boolean;
  signedFileUrl: string | null;
  signedAt: string | null;
  /** PRJ đã cấp theo hợp đồng, hoặc dự án gắn theo cách cũ. OGS-368: không còn cấp PRJ mới từ hợp đồng. */
  project: ProjectRefDto | null;
  can: { signedFile: boolean };
}

/** Khối "File hai bên ký" ở chi tiết hợp đồng. */
export async function contractIssueViewFor(session: AuthSession, contractId: unknown): Promise<ContractIssueView> {
  const actor = await assertCan(session, "view");
  if (!isId(contractId)) throw contractNotFound();
  const c = await db.finContract.findUnique({
    where: { id: contractId },
    select: { id: true, kind: true, signedFileUrl: true, signedAt: true, projectId: true, issuedProject: { select: { id: true } } },
  });
  if (!c) throw contractNotFound();
  const projectId = c.issuedProject?.id ?? c.projectId;
  const ref = projectId ? await readProjectRef(db, projectId) : null;
  return {
    contractId: c.id,
    oldAnnex: c.kind !== "CONTRACT",
    signedFileUrl: c.signedFileUrl,
    signedAt: c.signedAt ? c.signedAt.toISOString() : null,
    project: ref ? projectRefDto(ref) : null,
    can: { signedFile: annexCan(actor, "edit") },
  };
}

/** Tải file hợp đồng hai bên ký { signed_file_url } (server action màn hợp đồng). */
export async function contractSignedFileFor(session: AuthSession, contractId: unknown, body: Record<string, unknown>): Promise<void> {
  await assertCan(session, "edit");
  if (!isId(contractId)) throw contractNotFound();
  const parsed = parseSignedFileBody(body, { r2Base: r2Base(), prefix: contractSignedKeyPrefix(contractId) });
  if ("error" in parsed) throw parsed.error === ANNEX_MSG.signedFileRequired ? annexUnprocessable(parsed.error) : annexBadRequest(parsed.error);
  await setContractSignedFile(db, { contractId, signedFileUrl: parsed.value.signedFileUrl });
  revalidatePath(`/finance/contracts/${contractId}`);
}

/** POST /contracts/<id>/issue-project — OGS-368: không còn cấp PRJ mới từ hợp đồng (422); đã cấp / đã gắn dự án cũ → trả dự án đó (200). */
export async function issueContractProjectFor(session: AuthSession, contractId: unknown): Promise<IssueResult> {
  await assertCan(session, "issue-project");
  if (!isId(contractId)) throw contractNotFound();
  const outcome = await issueContractProject(db, { contractId });
  return issueResult(outcome);
}

// ---------- Upload ----------

/** /api/upload-contract-signed: người được tải file ký hợp đồng → trả id hợp đồng. */
export async function assertCanUploadContractSigned(session: AuthSession, contractId: string): Promise<string> {
  await assertCan(session, "edit");
  const c = isId(contractId) ? await db.finContract.findUnique({ where: { id: contractId }, select: { id: true } }) : null;
  if (!c) throw contractNotFound();
  return c.id;
}
