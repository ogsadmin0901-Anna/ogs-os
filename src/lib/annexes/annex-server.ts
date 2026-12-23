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
  parseAnnexDraftBody,
  parseContractIssueBody,
  parseSignedFileBody,
  preSignTaskWhere,
  projectRefDto,
  type AnnexAbilities,
  type AnnexAction,
  type AnnexActor,
  type AnnexDraftInput,
  type AnnexDto,
  type AnnexStepAction,
  type IssueResult,
  type Parsed,
  type ProjectRefDto,
} from "@/lib/annexes/annex-model";
import {
  createAnnex,
  issueAnnexProject,
  issueContractProject,
  listAnnexes,
  readAnnex,
  readProjectRef,
  returnAnnexToDraft,
  setAnnexSignedFile,
  setContractSignedFile,
  stepAnnex,
  updateAnnexDraft,
  type AnnexDraftData,
  type IssueContext,
  type IssueHooks,
  type IssueOutcome,
} from "@/lib/annexes/annex-store";

// OGS-177 — lớp máy chủ của Phụ lục V6.3 + Tải file ký / Cấp PRJ của hợp đồng: kiểm quyền (annex-model.ts annexCan — Finance = finance.manage,
// CEO / Quản trị theo phạm vi xem "all" của OGS-174), đọc thân yêu cầu, gọi kho ghi (annex-store.ts). Tạo PRJ bằng createCustomerProject
// (mã PRJ + người tham gia + nhóm chat + nối khách) và gắn việc trước ký vào Epic chung của PRJ — CÙNG giao dịch cấp PRJ. Dùng chung cho
// API /api/v1 và server action màn Finance (src/actions/finance-annexes.ts). Server-only, KHÔNG "use server".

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

function value<T>(parsed: Parsed<T>): T {
  if ("error" in parsed) throw annexBadRequest(parsed.error);
  return parsed.value;
}

const r2Base = () => R2_PUBLIC_URL ?? "";

function refresh(annexId?: string): void {
  revalidatePath("/finance", "layout");
  if (annexId) revalidatePath(`/finance/annexes/${annexId}`);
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

export interface AnnexDetailView {
  annex: AnnexDto;
  can: AnnexAbilities;
}

export async function annexDetailFor(session: AuthSession, annexId: unknown): Promise<AnnexDetailView> {
  const actor = await assertCan(session, "view");
  if (!isId(annexId)) throw annexNotFound();
  const a = await readAnnex(db, annexId);
  if (!a) throw annexNotFound();
  return { annex: annexDto(a), can: annexAbilities(actor) };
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

/** Người này được Cấp PRJ không (CEO / Finance — annexCan "issue-project"). OGS-212: cùng quyền Đóng / Gia hạn dự án khách. */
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

export interface BrandOption {
  id: string;
  name: string;
  customerId: string;
  customerName: string;
  customerCode: string | null;
}

export interface SourceTaskOption {
  id: string;
  code: string | null;
  title: string;
  customerId: string;
  brandId: string;
  quoteId: string;
}

export interface AnnexFormOptions {
  brands: BrandOption[];
  sourceTasks: SourceTaskOption[];
}

const BRAND_OPTIONS_MAX = 3000;

/** Ô chọn Nhãn (Khách · Nhãn) cho form phụ lục / Cấp PRJ hợp đồng. */
async function brandOptions(): Promise<BrandOption[]> {
  const rows = await db.customerBrand.findMany({
    where: { archivedAt: null },
    select: { id: true, name: true, customer: { select: { id: true, name: true, code: true } } },
    orderBy: [{ customer: { name: "asc" } }, { name: "asc" }],
    take: BRAND_OPTIONS_MAX,
  });
  return rows.map((b) => ({ id: b.id, name: b.name, customerId: b.customer.id, customerName: b.customer.name, customerCode: b.customer.code }));
}

/** Việc "Soạn phụ lục" (sinh khi khách xác nhận báo giá — OGS-176) chưa có phụ lục V6.3 nào. */
async function openSourceTasks(): Promise<SourceTaskOption[]> {
  const confirmations = await db.quoteConfirmation.findMany({
    where: { appendixTaskId: { not: null } },
    select: { appendixTaskId: true, quote: { select: { id: true, clientId: true, brandId: true } } },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const taskIds = confirmations.map((c) => c.appendixTaskId as string);
  if (taskIds.length === 0) return [];
  const [tasks, used] = await Promise.all([
    db.workItem.findMany({ where: { id: { in: taskIds } }, select: { id: true, title: true, taskCode: true, taskNumber: true, space: { select: { key: true } } } }),
    db.annex.findMany({ where: { sourceTaskId: { in: taskIds } }, select: { sourceTaskId: true } }),
  ]);
  const usedIds = new Set(used.map((u) => u.sourceTaskId));
  const byId = new Map(tasks.map((t) => [t.id, t]));
  return confirmations.flatMap((c) => {
    const t = byId.get(c.appendixTaskId as string);
    if (!t || usedIds.has(t.id)) return [];
    const code = t.taskCode ?? (t.space && t.taskNumber != null ? `${t.space.key}-${t.taskNumber}` : null);
    return [{ id: t.id, code, title: t.title, customerId: c.quote.clientId, brandId: c.quote.brandId, quoteId: c.quote.id }];
  });
}

export async function annexFormOptionsFor(session: AuthSession): Promise<AnnexFormOptions> {
  await assertCan(session, "create");
  const [brands, sourceTasks] = await Promise.all([brandOptions(), openSourceTasks()]);
  return { brands, sourceTasks };
}

// ---------- Soạn nháp ----------

/**
 * Khách / Nhãn / Báo giá cuối cùng của nháp: lấy theo việc nguồn khi không gửi (việc Soạn phụ lục → báo giá khách đã xác nhận), kiểm nhãn
 * thuộc khách, báo giá thuộc nhãn, việc nguồn đúng khách + nhãn. Không gửi báo giá → bản khách đã xác nhận mới nhất của nhãn (nếu có).
 */
async function resolveDraft(input: AnnexDraftInput, current: AnnexDraftData | null): Promise<AnnexDraftData> {
  let sourceTaskId = input.sourceTaskId !== undefined ? input.sourceTaskId : (current?.sourceTaskId ?? null);
  let fromTask: { customerId: string | null; brandId: string | null; quoteId: string | null } | null = null;
  if (input.sourceTaskId) {
    const task = await db.workItem.findUnique({
      where: { id: input.sourceTaskId },
      select: { id: true, brandId: true, crmCustomerLinks: { select: { customerId: true }, orderBy: { createdAt: "asc" }, take: 1 } },
    });
    if (!task) throw new AnnexError(ANNEX_MSG.sourceTaskNotFound, 404);
    const confirmation = await db.quoteConfirmation.findFirst({
      where: { appendixTaskId: task.id },
      select: { quote: { select: { id: true, clientId: true, brandId: true } } },
    });
    fromTask = {
      customerId: confirmation?.quote.clientId ?? task.crmCustomerLinks[0]?.customerId ?? null,
      brandId: confirmation?.quote.brandId ?? task.brandId,
      quoteId: confirmation?.quote.id ?? null,
    };
    sourceTaskId = task.id;
  }
  const brandId = input.brandId ?? fromTask?.brandId ?? current?.brandId ?? null;
  if (!brandId) throw annexUnprocessable(ANNEX_MSG.brandRequired);
  const brand = await db.customerBrand.findUnique({ where: { id: brandId }, select: { id: true, customerId: true, archivedAt: true } });
  if (!brand) throw new AnnexError(ANNEX_MSG.brandNotFound, 404);
  if (brand.archivedAt && brand.id !== current?.brandId) throw annexUnprocessable(ANNEX_MSG.brandArchived);
  const clientId = input.clientId ?? brand.customerId;
  if (clientId !== brand.customerId) throw annexUnprocessable(ANNEX_MSG.clientMismatch);
  if (fromTask && ((fromTask.customerId && fromTask.customerId !== clientId) || (fromTask.brandId && fromTask.brandId !== brand.id))) {
    throw annexUnprocessable(ANNEX_MSG.sourceTaskMismatch);
  }
  let quoteId: string | null;
  if (input.quoteId !== undefined) quoteId = input.quoteId;
  else if (fromTask?.quoteId) quoteId = fromTask.quoteId;
  else if (current && current.brandId === brand.id) quoteId = current.quoteId;
  else {
    const latest = await db.quote.findFirst({ where: { brandId: brand.id, status: "CONFIRMED" }, orderBy: { version: "desc" }, select: { id: true } });
    quoteId = latest?.id ?? null;
  }
  if (quoteId) {
    const quote = await db.quote.findUnique({ where: { id: quoteId }, select: { brandId: true } });
    if (!quote) throw new AnnexError(ANNEX_MSG.quoteNotFound, 404);
    if (quote.brandId !== brand.id) throw annexUnprocessable(ANNEX_MSG.quoteMismatch);
  }
  return {
    number: input.number ?? current?.number ?? "",
    clientId,
    brandId: brand.id,
    quoteId,
    sourceTaskId,
    finalFileUrl: input.finalFileUrl !== undefined ? input.finalFileUrl : (current?.finalFileUrl ?? null),
  };
}

/** Tạo phụ lục Nháp (từ việc Soạn phụ lục hoặc màn Finance). */
export async function createAnnexFor(session: AuthSession, body: Record<string, unknown>): Promise<AnnexDto> {
  await assertCan(session, "create");
  const input = value(parseAnnexDraftBody(body, { r2Base: r2Base(), filePrefix: null }, { partial: false }));
  const data = await resolveDraft(input, null);
  const created = await createAnnex(db, { ...data, userId: session.user.id });
  refresh(created.id);
  return annexDto(created);
}

/** Sửa nháp — chỉ khi Nháp (ngoài Nháp → 422). */
export async function updateAnnexFor(session: AuthSession, annexId: unknown, body: Record<string, unknown>): Promise<AnnexDto> {
  await assertCan(session, "edit");
  if (!isId(annexId)) throw annexNotFound();
  const current = await readAnnex(db, annexId);
  if (!current) throw annexNotFound();
  if (current.status !== "DRAFT") throw annexUnprocessable(ANNEX_MSG.readOnly);
  const input = value(parseAnnexDraftBody(body, { r2Base: r2Base(), filePrefix: annexUploadKeyPrefix(current.id) }, { partial: true }));
  const data = await resolveDraft(input, current);
  const updated = await updateAnnexDraft(db, { annexId: current.id, patch: data });
  refresh(updated.id);
  return annexDto(updated);
}

/** POST /annexes/<id>/{submit,ceo-approve}. */
export async function stepAnnexFor(session: AuthSession, annexId: unknown, action: AnnexStepAction): Promise<AnnexDto> {
  await assertCan(session, action);
  if (!isId(annexId)) throw annexNotFound();
  const moved = await stepAnnex(db, { annexId, action, userId: session.user.id });
  refresh(moved.id);
  return annexDto(moved);
}

/** Trả sửa phụ lục (OGS-179): chỉ người duyệt được (CEO / Quản trị — annexCan "ceo-approve"), Chờ CEO duyệt → Nháp, lý do vào audit_log. */
export async function returnAnnexFor(session: AuthSession, annexId: unknown, reason: string, action: string): Promise<AnnexDto> {
  await assertCan(session, "ceo-approve");
  if (!isId(annexId)) throw annexNotFound();
  const moved = await returnAnnexToDraft(db, { annexId, userId: session.user.id, reason, action });
  refresh(moved.id);
  return annexDto(moved);
}

/** POST /annexes/<id>/signed-file { signed_file_url }. */
export async function annexSignedFileFor(session: AuthSession, annexId: unknown, body: Record<string, unknown>): Promise<AnnexDto> {
  await assertCan(session, "signed-file");
  if (!isId(annexId)) throw annexNotFound();
  const parsed = parseSignedFileBody(body, { r2Base: r2Base(), prefix: annexUploadKeyPrefix(annexId) });
  if ("error" in parsed) throw parsed.error === ANNEX_MSG.signedFileRequired ? annexUnprocessable(parsed.error) : annexBadRequest(parsed.error);
  const updated = await setAnnexSignedFile(db, { annexId, signedFileUrl: parsed.value.signedFileUrl });
  refresh(updated.id);
  return annexDto(updated);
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
        ownerId: ctx.customer.ownerId,
        startDate: ctx.startDate,
        customerId: ctx.customer.id,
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

/** POST /annexes/<id>/issue-project — chưa có file ký → 422; cấp lại → trả PRJ đã có. */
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
  /** Hợp đồng loại Phụ lục cũ: ẩn khối Tải file ký / Cấp PRJ. */
  oldAnnex: boolean;
  signedFileUrl: string | null;
  signedAt: string | null;
  /** PRJ đã cấp theo hợp đồng, hoặc dự án gắn theo cách cũ (coi như đã cấp). */
  project: ProjectRefDto | null;
  can: { signedFile: boolean; issue: boolean };
  brands: BrandOption[] | null;
}

/** Khối "File hai bên ký · Cấp PRJ" ở chi tiết hợp đồng. */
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
  const canIssue = annexCan(actor, "issue-project");
  return {
    contractId: c.id,
    oldAnnex: c.kind !== "CONTRACT",
    signedFileUrl: c.signedFileUrl,
    signedAt: c.signedAt ? c.signedAt.toISOString() : null,
    project: ref ? projectRefDto(ref) : null,
    can: { signedFile: annexCan(actor, "signed-file"), issue: canIssue },
    brands: canIssue && !ref && c.kind === "CONTRACT" ? await brandOptions() : null,
  };
}

/** Tải file hợp đồng hai bên ký { signed_file_url } (server action màn hợp đồng). */
export async function contractSignedFileFor(session: AuthSession, contractId: unknown, body: Record<string, unknown>): Promise<void> {
  await assertCan(session, "signed-file");
  if (!isId(contractId)) throw contractNotFound();
  const parsed = parseSignedFileBody(body, { r2Base: r2Base(), prefix: contractSignedKeyPrefix(contractId) });
  if ("error" in parsed) throw parsed.error === ANNEX_MSG.signedFileRequired ? annexUnprocessable(parsed.error) : annexBadRequest(parsed.error);
  await setContractSignedFile(db, { contractId, signedFileUrl: parsed.value.signedFileUrl });
  revalidatePath(`/finance/contracts/${contractId}`);
}

/** POST /contracts/<id>/issue-project { brand_id } — chưa có file ký → 422; cấp lại / đã gắn dự án cũ → trả dự án đó. */
export async function issueContractProjectFor(session: AuthSession, contractId: unknown, body: Record<string, unknown>): Promise<IssueResult> {
  await assertCan(session, "issue-project");
  if (!isId(contractId)) throw contractNotFound();
  const { brandId } = value(parseContractIssueBody(body));
  const { hooks, finish } = issueHooks(session);
  const outcome = await issueContractProject(db, { contractId, brandId, userId: session.user.id }, hooks);
  if (outcome.created) await finish();
  revalidatePath("/finance", "layout");
  revalidatePath(`/finance/contracts/${contractId}`);
  return issueResult(outcome);
}

// ---------- Upload ----------

/** /api/upload-annex: người được soạn / tải file ký phụ lục này → trả id phụ lục. */
export async function assertCanUploadAnnexFile(session: AuthSession, annexId: string): Promise<string> {
  await assertCan(session, "edit");
  const a = isId(annexId) ? await db.annex.findUnique({ where: { id: annexId }, select: { id: true } }) : null;
  if (!a) throw annexNotFound();
  return a.id;
}

/** /api/upload-contract-signed: người được tải file ký hợp đồng → trả id hợp đồng. */
export async function assertCanUploadContractSigned(session: AuthSession, contractId: string): Promise<string> {
  await assertCan(session, "signed-file");
  const c = isId(contractId) ? await db.finContract.findUnique({ where: { id: contractId }, select: { id: true } }) : null;
  if (!c) throw contractNotFound();
  return c.id;
}
