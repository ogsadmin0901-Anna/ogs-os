import { Prisma, type PrismaClient } from "@prisma/client";
import {
  ANNEX_MSG,
  ISSUED_CONTRACT_STATUS,
  annexIssueDecision,
  annexNotFound,
  annexStepProblem,
  annexUnprocessable,
  annexConflict,
  contractIssueDecision,
  contractNotFound,
  issuedProjectName,
  submitProblem,
  AnnexError,
  type AnnexRowSource,
  type AnnexStatusValue,
  type AnnexStepAction,
  type ProjectRefSource,
} from "@/lib/annexes/annex-model";

// OGS-177 — kho ghi phụ lục V6.3 + Cấp PRJ (phụ lục / hợp đồng). Nhận PrismaClient từ nơi gọi (máy chủ: db chung; test DB: client riêng)
// → KHÔNG "server-only", không import @/lib/db. Quyền kiểm ở nơi gọi (annex-server.ts). Luật thuần: annex-model.ts.
//
// Chống ghi đè / cấp trùng:
//  - Bước chuyển = UPDATE … WHERE status = <trạng thái cũ> (0 dòng → đọc lại, báo 422 sai trạng thái).
//  - Cấp PRJ: 1 giao dịch — khoá dòng phụ lục / hợp đồng (SELECT … FOR UPDATE) → lượt gọi sau chờ lượt đầu xong rồi thấy PRJ đã có → trả
//    lại PRJ đó. Khoá duy nhất trên DB (space_project.annex_id / contract_id, annexes.project_id) là chốt chặn cuối: lỗi trùng khoá →
//    giao dịch huỷ, đọc lại và trả PRJ đã có (spec mục 9).

type Tx = Prisma.TransactionClient;
export type AnnexDb = PrismaClient;

export const ISSUE_TX = { timeout: 20_000, maxWait: 10_000 } as const;

const PERSON = { select: { id: true, name: true } } as const;
export const PROJECT_REF_SELECT = { id: true, spaceId: true, name: true, projectCode: true, contractStatus: true } as const;
export const ANNEX_INCLUDE = {
  client: { select: { id: true, name: true, code: true } },
  brand: { select: { id: true, name: true } },
  quote: { select: { id: true, version: true, fileUrl: true } },
  sourceTask: { select: { id: true, title: true, taskCode: true, taskNumber: true, space: { select: { key: true } } } },
  ceoApprovedBy: PERSON,
  createdBy: PERSON,
  project: { select: PROJECT_REF_SELECT },
} as const;

type AnnexRow = Prisma.AnnexGetPayload<{ include: typeof ANNEX_INCLUDE }>;

const taskCodeOf = (t: { taskCode: string | null; taskNumber: number | null; space: { key: string } | null }): string | null =>
  t.taskCode ?? (t.space && t.taskNumber != null ? `${t.space.key}-${t.taskNumber}` : null);

const toSource = (a: AnnexRow): AnnexRowSource => ({
  ...a,
  status: a.status as AnnexStatusValue,
  sourceTask: a.sourceTask ? { id: a.sourceTask.id, title: a.sourceTask.title, code: taskCodeOf(a.sourceTask) } : null,
});

export const isUniqueViolation = (err: unknown, field?: string): boolean => {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") return false;
  if (!field) return true;
  const target = (err.meta as { target?: unknown } | undefined)?.target;
  return Array.isArray(target) ? target.some((t) => String(t).includes(field)) : typeof target === "string" ? target.includes(field) : true;
};

// ---------- Đọc ----------

export async function readAnnex(db: AnnexDb | Tx, id: string): Promise<AnnexRowSource | null> {
  const row = await db.annex.findUnique({ where: { id }, include: ANNEX_INCLUDE });
  return row ? toSource(row) : null;
}

async function readAnnexOrThrow(db: AnnexDb | Tx, id: string): Promise<AnnexRowSource> {
  const a = await readAnnex(db, id);
  if (!a) throw annexNotFound();
  return a;
}

/** Danh sách phụ lục (mới nhất trước), lọc theo trạng thái / Nhãn (tab Phụ lục & PRJ của trang Nhãn — OGS-216) nếu có. */
export async function listAnnexes(
  db: AnnexDb,
  filter: { status?: AnnexStatusValue | null; brandId?: string | null; take?: number } = {},
): Promise<AnnexRowSource[]> {
  const rows = await db.annex.findMany({
    where: { ...(filter.status ? { status: filter.status } : {}), ...(filter.brandId ? { brandId: filter.brandId } : {}) },
    include: ANNEX_INCLUDE,
    orderBy: [{ updatedAt: "desc" }],
    take: filter.take ?? 500,
  });
  return rows.map(toSource);
}

export async function readProjectRef(db: AnnexDb | Tx, projectId: string): Promise<ProjectRefSource | null> {
  return db.spaceProject.findUnique({ where: { id: projectId }, select: PROJECT_REF_SELECT });
}

// ---------- Soạn nháp ----------

export interface AnnexDraftData {
  number: string;
  clientId: string;
  brandId: string;
  quoteId: string | null;
  sourceTaskId: string | null;
  finalFileUrl: string | null;
}

function numberTakenOr(err: unknown): never {
  if (isUniqueViolation(err, "number")) throw annexConflict(ANNEX_MSG.numberTaken);
  throw err;
}

/** Tạo phụ lục Nháp. Số trùng → 409 "Số phụ lục đã tồn tại". */
export async function createAnnex(db: AnnexDb, input: AnnexDraftData & { userId: string }): Promise<AnnexRowSource> {
  try {
    const row = await db.annex.create({
      data: {
        number: input.number,
        clientId: input.clientId,
        brandId: input.brandId,
        quoteId: input.quoteId,
        sourceTaskId: input.sourceTaskId,
        finalFileUrl: input.finalFileUrl,
        createdById: input.userId,
      },
      include: ANNEX_INCLUDE,
    });
    return toSource(row);
  } catch (err) {
    return numberTakenOr(err);
  }
}

/** Sửa nháp (chỉ trường gửi lên). Ngoài Nháp → 422 chỉ đọc. */
export async function updateAnnexDraft(db: AnnexDb, input: { annexId: string; patch: Partial<AnnexDraftData> }): Promise<AnnexRowSource> {
  const data = Object.fromEntries(Object.entries(input.patch).filter(([, v]) => v !== undefined));
  if (Object.keys(data).length > 0) {
    let count = 0;
    try {
      ({ count } = await db.annex.updateMany({ where: { id: input.annexId, status: "DRAFT" }, data }));
    } catch (err) {
      numberTakenOr(err);
    }
    if (count === 0) {
      await readAnnexOrThrow(db, input.annexId);
      throw annexUnprocessable(ANNEX_MSG.readOnly);
    }
  }
  return readAnnexOrThrow(db, input.annexId);
}

// ---------- Trình / CEO duyệt / File ký ----------

/** submit (Nháp → Chờ CEO duyệt, cần số + khách + nhãn + file final) · ceo-approve (Chờ CEO duyệt → CEO đã duyệt, ghi người + lúc duyệt). */
export async function stepAnnex(db: AnnexDb, input: { annexId: string; action: AnnexStepAction; userId: string }): Promise<AnnexRowSource> {
  const current = await readAnnexOrThrow(db, input.annexId);
  const problem = input.action === "submit" ? submitProblem(current) : annexStepProblem(current.status, input.action);
  if (problem) throw annexUnprocessable(problem);
  const { count } =
    input.action === "submit"
      ? await db.annex.updateMany({ where: { id: current.id, status: "DRAFT", finalFileUrl: { not: null } }, data: { status: "SUBMITTED" } })
      : await db.annex.updateMany({
          where: { id: current.id, status: "SUBMITTED" },
          data: { status: "CEO_APPROVED", ceoApprovedAt: new Date(), ceoApprovedById: input.userId },
        });
  if (count === 0) {
    const now = await readAnnexOrThrow(db, current.id);
    throw annexUnprocessable(annexStepProblem(now.status, input.action) ?? ANNEX_MSG.readOnly);
  }
  return readAnnexOrThrow(db, current.id);
}

/**
 * Trả sửa (OGS-179 — nút "Chờ tôi duyệt"): phụ lục chưa có bước trả về → dùng trạng thái sẵn có Nháp (Chờ CEO duyệt → Nháp, sửa được lại
 * rồi trình lại). Đổi có điều kiện `status = SUBMITTED` (đã đổi → 422 sai trạng thái); lý do ghi audit_log trong cùng giao dịch.
 */
export async function returnAnnexToDraft(db: AnnexDb, input: { annexId: string; userId: string; reason: string; action: string }): Promise<AnnexRowSource> {
  return db.$transaction(async (tx) => {
    const { count } = await tx.annex.updateMany({ where: { id: input.annexId, status: "SUBMITTED" }, data: { status: "DRAFT" } });
    if (count === 0) {
      const now = await readAnnexOrThrow(tx, input.annexId);
      throw annexUnprocessable(annexStepProblem(now.status, "ceo-approve") ?? ANNEX_MSG.readOnly);
    }
    await tx.auditLog.create({
      data: { actorId: input.userId, action: input.action, entityType: "annex", entityId: input.annexId, before: { status: "SUBMITTED" }, after: { status: "DRAFT", reason: input.reason } },
    });
    return readAnnexOrThrow(tx, input.annexId);
  });
}

/** Tải file hai bên ký (CEO đã duyệt → Đã ký). */
export async function setAnnexSignedFile(db: AnnexDb, input: { annexId: string; signedFileUrl: string }): Promise<AnnexRowSource> {
  const current = await readAnnexOrThrow(db, input.annexId);
  const problem = annexStepProblem(current.status, "signed-file");
  if (problem) throw annexUnprocessable(problem);
  const { count } = await db.annex.updateMany({
    where: { id: current.id, status: "CEO_APPROVED" },
    data: { status: "SIGNED", signedFileUrl: input.signedFileUrl, signedAt: new Date() },
  });
  if (count === 0) {
    const now = await readAnnexOrThrow(db, current.id);
    throw annexUnprocessable(annexStepProblem(now.status, "signed-file") ?? ANNEX_MSG.readOnly);
  }
  return readAnnexOrThrow(db, current.id);
}

/** Tải file hợp đồng hai bên ký (hợp đồng thường — loại Phụ lục cũ → 422). Tải lại được (thay file) tới khi cấp PRJ. */
export async function setContractSignedFile(db: AnnexDb, input: { contractId: string; signedFileUrl: string }): Promise<void> {
  const c = await db.finContract.findUnique({ where: { id: input.contractId }, select: { id: true, kind: true } });
  if (!c) throw contractNotFound();
  if (c.kind !== "CONTRACT") throw annexUnprocessable(ANNEX_MSG.oldAnnexContract);
  await db.finContract.update({ where: { id: c.id }, data: { signedFileUrl: input.signedFileUrl, signedAt: new Date() } });
}

// ---------- Cấp PRJ ----------

/** Dữ kiện nơi gọi cần để tạo PRJ + gắn việc trước ký (trong CÙNG giao dịch). */
export interface IssueContext {
  source: { kind: "annex"; annexId: string } | { kind: "contract"; contractId: string };
  customer: { id: string; name: string; spaceId: string; ownerId: string | null };
  brand: { id: string; name: string };
  projectName: string;
  /** Ngày bắt đầu dự án = ngày ký (UTC-midnight của ngày VN) — null nếu chưa có. */
  startDate: Date | null;
  userId: string;
}

export interface IssueHooks {
  /** Tạo PRJ (mã PRJ, người tham gia, nhóm chat, nối khách — createCustomerProject). Kho ghi tự ghi annex_id / contract_id + Status HĐ. */
  createProject(tx: Tx, ctx: IssueContext): Promise<{ id: string }>;
  /** Gắn việc trước ký vào PRJ (đổi việc cha = Epic chung). Trả số việc đã gắn. */
  attachTasks(tx: Tx, ctx: IssueContext & { projectId: string }): Promise<number>;
}

export interface IssueOutcome {
  created: boolean;
  projectId: string;
  attachedTasks: number;
}

const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
/** Ngày VN của 1 thời điểm → Date UTC-midnight (cột @db.Date). */
const vnDateOf = (at: Date): Date => new Date(`${new Date(at.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10)}T00:00:00Z`);

async function withIssueRetry(run: () => Promise<IssueOutcome>, reread: () => Promise<string | null>): Promise<IssueOutcome> {
  try {
    return await run();
  } catch (err) {
    // Hai lượt cấp chồng nhau lọt qua khoá dòng (vd khác đường gọi): khoá duy nhất chặn lượt sau → trả PRJ đã có.
    if (!isUniqueViolation(err) || err instanceof AnnexError) throw err;
    const existing = await reread();
    if (existing) return { created: false, projectId: existing, attachedTasks: 0 };
    throw err;
  }
}

/**
 * Thân giao dịch Cấp PRJ theo phụ lục (khoá dòng phụ lục → kiểm → tạo PRJ → Đã cấp PRJ → gắn việc trước ký). Dùng chung cho issue-project
 * và Gia hạn dự án (OGS-212 — chạy trong CÙNG giao dịch với nối PRJ tiền nhiệm + chép dịch vụ).
 */
export async function issueAnnexProjectInTx(tx: Tx, input: { annexId: string; userId: string }, hooks: IssueHooks): Promise<IssueOutcome> {
  await tx.$queryRaw`SELECT "id" FROM "annexes" WHERE "id" = ${input.annexId} FOR UPDATE`;
  const a = await tx.annex.findUnique({
    where: { id: input.annexId },
    select: {
      id: true,
      number: true,
      status: true,
      signedFileUrl: true,
      signedAt: true,
      projectId: true,
      client: { select: { id: true, name: true, spaceId: true, ownerId: true } },
      brand: { select: { id: true, name: true } },
    },
  });
  if (!a) throw annexNotFound();
  // Dự án đã cấp bị xoá (project_id về NULL) nhưng trạng thái vẫn Đã cấp PRJ → báo sai trạng thái, không cấp lại.
  const decision = annexIssueDecision({ status: a.status as AnnexStatusValue, signedFileUrl: a.signedFileUrl, projectId: a.projectId });
  if (decision.kind === "existing") return { created: false, projectId: decision.projectId, attachedTasks: 0 };
  if (decision.kind === "error") throw new AnnexError(decision.message, decision.status);
  const ctx: IssueContext = {
    source: { kind: "annex", annexId: a.id },
    customer: a.client,
    brand: a.brand,
    projectName: issuedProjectName(a.client.name, a.brand.name, { annexNumber: a.number }),
    startDate: a.signedAt ? vnDateOf(a.signedAt) : null,
    userId: input.userId,
  };
  const project = await hooks.createProject(tx, ctx);
  // OGS-218: PRJ lưu Nhãn của phụ lục (trang Nhãn hàng + kiểm gia hạn đọc cột này).
  await tx.spaceProject.update({ where: { id: project.id }, data: { annexId: a.id, brandId: a.brand.id, contractStatus: ISSUED_CONTRACT_STATUS } });
  const moved = await tx.annex.updateMany({ where: { id: a.id, status: "SIGNED", projectId: null }, data: { status: "PROJECT_ISSUED", projectId: project.id } });
  if (moved.count === 0) throw annexUnprocessable(ANNEX_MSG.readOnly);
  const attachedTasks = await hooks.attachTasks(tx, { ...ctx, projectId: project.id });
  return { created: true, projectId: project.id, attachedTasks };
}

/** POST /annexes/<id>/issue-project — Đã ký → Đã cấp PRJ (AC2, AC3). */
export async function issueAnnexProject(db: AnnexDb, input: { annexId: string; userId: string }, hooks: IssueHooks): Promise<IssueOutcome> {
  const run = () => db.$transaction((tx) => issueAnnexProjectInTx(tx, input, hooks), ISSUE_TX);
  const reread = async () => {
    const [a, p] = await Promise.all([
      db.annex.findUnique({ where: { id: input.annexId }, select: { projectId: true } }),
      db.spaceProject.findUnique({ where: { annexId: input.annexId }, select: { id: true } }),
    ]);
    return a?.projectId ?? p?.id ?? null;
  };
  return withIssueRetry(run, reread);
}

/** POST /contracts/<id>/issue-project — hợp đồng không có phụ lục, đã có file hai bên ký (AC4). `brandId` khi hợp đồng chưa có Nhãn. */
export async function issueContractProject(
  db: AnnexDb,
  input: { contractId: string; brandId: string | null; userId: string },
  hooks: IssueHooks,
): Promise<IssueOutcome> {
  const run = () =>
    db.$transaction(async (tx): Promise<IssueOutcome> => {
      await tx.$queryRaw`SELECT "id" FROM "fin_contract" WHERE "id" = ${input.contractId} FOR UPDATE`;
      const c = await tx.finContract.findUnique({
        where: { id: input.contractId },
        select: { id: true, kind: true, title: true, projectId: true, signedFileUrl: true, signedAt: true, issuedProject: { select: { id: true } } },
      });
      if (!c) throw contractNotFound();
      const decision = contractIssueDecision(
        { kind: c.kind, projectId: c.projectId, issuedProjectId: c.issuedProject?.id ?? null, signedFileUrl: c.signedFileUrl },
        input.brandId,
      );
      if (decision.kind === "existing") return { created: false, projectId: decision.projectId, attachedTasks: 0 };
      if (decision.kind === "error") throw new AnnexError(decision.message, decision.status);
      const brand = await tx.customerBrand.findUnique({
        where: { id: input.brandId as string },
        select: { id: true, name: true, customer: { select: { id: true, name: true, spaceId: true, ownerId: true } } },
      });
      if (!brand) throw new AnnexError(ANNEX_MSG.brandNotFound, 404);
      const ctx: IssueContext = {
        source: { kind: "contract", contractId: c.id },
        customer: brand.customer,
        brand: { id: brand.id, name: brand.name },
        projectName: issuedProjectName(brand.customer.name, brand.name, { contractTitle: c.title }),
        startDate: c.signedAt ? vnDateOf(c.signedAt) : null,
        userId: input.userId,
      };
      const project = await hooks.createProject(tx, ctx);
      // OGS-218: PRJ lưu Nhãn chọn ở form cấp (W20) — trước đây không lưu ở đâu cả.
      await tx.spaceProject.update({ where: { id: project.id }, data: { contractId: c.id, brandId: brand.id, contractStatus: ISSUED_CONTRACT_STATUS } });
      // Hợp đồng trỏ về PRJ vừa cấp (cột dự án cũ của hợp đồng) → các màn Finance / tab khách đang đọc theo cột này thấy ngay.
      const linked = await tx.finContract.updateMany({ where: { id: c.id, projectId: null }, data: { projectId: project.id } });
      if (linked.count === 0) throw annexConflict(ANNEX_MSG.contractIssuedLocked);
      const attachedTasks = await hooks.attachTasks(tx, { ...ctx, projectId: project.id });
      return { created: true, projectId: project.id, attachedTasks };
    }, ISSUE_TX);
  const reread = async () => {
    const [p, c] = await Promise.all([
      db.spaceProject.findUnique({ where: { contractId: input.contractId }, select: { id: true } }),
      db.finContract.findUnique({ where: { id: input.contractId }, select: { projectId: true } }),
    ]);
    return p?.id ?? c?.projectId ?? null;
  };
  return withIssueRetry(run, reread);
}
