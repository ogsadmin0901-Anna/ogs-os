import { Prisma, type PrismaClient } from "@prisma/client";
import {
  ANNEX_MSG,
  ISSUED_CONTRACT_STATUS,
  annexIssueDecision,
  annexNotFound,
  annexStatusChangeProblem,
  annexStoredStatuses,
  annexTrackChanges,
  annexTrackValuesOf,
  annexUnprocessable,
  annexConflict,
  contractIssueDecision,
  contractNotFound,
  issuedProjectName,
  AnnexError,
  type AnnexRowSource,
  type AnnexStatusValue,
  type AnnexTrackPatch,
  type ProjectRefSource,
} from "@/lib/annexes/annex-model";

// OGS-177 — kho ghi phụ lục V6.3 + Cấp PRJ theo cách cũ; OGS-368 — nhóm Hợp đồng & Phụ lục (6 trạng thái, PIC soạn, 3 ngày, 2 link, CEO duyệt,
// lịch sử). Nhận PrismaClient từ nơi gọi (máy chủ: db chung; test DB: client riêng) → KHÔNG "server-only", không import @/lib/db. Quyền kiểm ở
// nơi gọi (annex-server.ts). Luật thuần: annex-model.ts.
//
// Chống ghi đè / cấp trùng:
//  - Sửa nhóm Hợp đồng & Phụ lục / CEO duyệt: 1 giao dịch — khoá dòng phụ lục (SELECT … FOR UPDATE) → kiểm (luật «Đã gửi khách» cần CEO đã
//    duyệt) → ghi + lịch sử (annex_history) cùng giao dịch.
//  - Cấp PRJ (phụ lục cũ «Đã ký»): 1 giao dịch — khoá dòng phụ lục → lượt gọi sau chờ lượt đầu xong rồi thấy PRJ đã có → trả lại PRJ đó.
//    Khoá duy nhất trên DB (space_project.annex_id / contract_id, annexes.project_id) là chốt chặn cuối.

type Tx = Prisma.TransactionClient;
export type AnnexDb = PrismaClient;

export const ISSUE_TX = { timeout: 20_000, maxWait: 10_000 } as const;

const PERSON = { select: { id: true, name: true } } as const;
export const PROJECT_REF_SELECT = { id: true, spaceId: true, name: true, projectCode: true, contractStatus: true } as const;
export const ANNEX_INCLUDE = {
  client: { select: { id: true, name: true, code: true } },
  brand: { select: { id: true, name: true } },
  quote: { select: { id: true, version: true, fileUrl: true } },
  sourceTask: { select: { id: true, title: true, taskCode: true } },
  ceoApprovedBy: PERSON,
  draftPic: PERSON,
  createdBy: PERSON,
  project: { select: PROJECT_REF_SELECT },
} as const;

type AnnexRow = Prisma.AnnexGetPayload<{ include: typeof ANNEX_INCLUDE }>;

const toSource = (a: AnnexRow): AnnexRowSource => ({
  ...a,
  status: a.status as string,
  sourceTask: a.sourceTask ? { id: a.sourceTask.id, title: a.sourceTask.title, code: a.sourceTask.taskCode ?? null } : null,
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

/** Danh sách phụ lục (mới nhất trước), lọc theo trạng thái (gồm giá trị cũ cùng nghĩa) / Nhãn (tab Phụ lục & PRJ của trang Nhãn — OGS-216). */
export async function listAnnexes(
  db: AnnexDb,
  filter: { status?: AnnexStatusValue | null; brandId?: string | null; take?: number } = {},
): Promise<AnnexRowSource[]> {
  const rows = await db.annex.findMany({
    where: {
      ...(filter.status ? { status: { in: annexStoredStatuses(filter.status) as Prisma.EnumAnnexStatusFilter["in"] } } : {}),
      ...(filter.brandId ? { brandId: filter.brandId } : {}),
    },
    include: ANNEX_INCLUDE,
    orderBy: [{ updatedAt: "desc" }],
    take: filter.take ?? 500,
  });
  return rows.map(toSource);
}

export async function readProjectRef(db: AnnexDb | Tx, projectId: string): Promise<ProjectRefSource | null> {
  return db.spaceProject.findUnique({ where: { id: projectId }, select: PROJECT_REF_SELECT });
}

// ---------- Nhóm Hợp đồng & Phụ lục (OGS-368) ----------

const toDate = (ymd: string | null): Date | null => (ymd ? new Date(`${ymd}T00:00:00Z`) : null);

async function lockAnnex(tx: Tx, annexId: string) {
  await tx.$queryRaw`SELECT "id" FROM "annexes" WHERE "id" = ${annexId} FOR UPDATE`;
  const a = await tx.annex.findUnique({
    where: { id: annexId },
    select: {
      id: true,
      status: true,
      number: true,
      draftPicId: true,
      sentDate: true,
      followUpDate: true,
      signedDate: true,
      finalFileUrl: true,
      signedFileUrl: true,
      ceoApprovedAt: true,
    },
  });
  if (!a) throw annexNotFound();
  return a;
}

function numberTakenOr(err: unknown): never {
  if (isUniqueViolation(err, "number")) throw annexConflict(ANNEX_MSG.numberTaken);
  throw err;
}

/**
 * Sửa nhóm Hợp đồng & Phụ lục (trạng thái, số, PIC soạn, ngày gửi / follow-up / ký, link nháp / bản ký) — chỉ trường gửi lên. «Đã gửi khách»
 * khi CEO chưa duyệt → 422. PIC soạn phải là người đang hoạt động. Mỗi trường đổi 1 dòng lịch sử, cùng giao dịch. Không đổi gì → trả nguyên.
 * Mã PRJ không đổi (AC4 — không đụng dự án).
 */
export async function updateAnnexTrack(db: AnnexDb, input: { annexId: string; patch: AnnexTrackPatch; userId: string }): Promise<AnnexRowSource> {
  try {
    return await db.$transaction(async (tx) => {
      const a = await lockAnnex(tx, input.annexId);
      const before = annexTrackValuesOf(a);
      const changes = annexTrackChanges(before, input.patch);
      if (changes.length === 0) return readAnnexOrThrow(tx, a.id);
      const statusChange = changes.find((c) => c.field === "status");
      if (statusChange) {
        const problem = annexStatusChangeProblem(statusChange.newValue as AnnexStatusValue, !!a.ceoApprovedAt);
        if (problem) throw annexUnprocessable(problem);
      }
      const picChange = changes.find((c) => c.field === "draftPicId");
      if (picChange?.newValue) {
        const pic = await tx.user.findFirst({ where: { id: picChange.newValue, role: { not: "SYSTEM" }, locked: false }, select: { id: true } });
        if (!pic) throw annexUnprocessable(ANNEX_MSG.picNotFound);
      }
      const data: Prisma.AnnexUncheckedUpdateInput = {};
      for (const c of changes) {
        if (c.field === "sentDate" || c.field === "followUpDate" || c.field === "signedDate") data[c.field] = toDate(c.newValue);
        else if (c.field === "status") data.status = c.newValue as AnnexStatusValue;
        else data[c.field] = c.newValue;
      }
      await tx.annex.update({ where: { id: a.id }, data });
      await tx.annexHistory.createMany({
        data: changes.map((c) => ({ annexId: a.id, userId: input.userId, field: c.field, oldValue: c.oldValue, newValue: c.newValue })),
      });
      return readAnnexOrThrow(tx, a.id);
    });
  } catch (err) {
    return numberTakenOr(err);
  }
}

/** CEO duyệt phụ lục (trường riêng: người + lúc — không đổi trạng thái). Đã duyệt → 409. Ghi 1 dòng lịch sử. */
export async function approveAnnex(db: AnnexDb, input: { annexId: string; userId: string; now?: Date }): Promise<AnnexRowSource> {
  return db.$transaction(async (tx) => {
    const a = await lockAnnex(tx, input.annexId);
    if (a.ceoApprovedAt) throw annexConflict(ANNEX_MSG.alreadyApproved);
    const at = input.now ?? new Date();
    await tx.annex.update({ where: { id: a.id }, data: { ceoApprovedAt: at, ceoApprovedById: input.userId } });
    await tx.annexHistory.create({ data: { annexId: a.id, userId: input.userId, field: "ceoApproved", oldValue: null, newValue: at.toISOString() } });
    return readAnnexOrThrow(tx, a.id);
  });
}

export interface AnnexHistoryRow {
  id: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: Date;
  user: { id: string; name: string } | null;
}

/** Lịch sử đổi của phụ lục (mới nhất trước). */
export async function readAnnexHistory(db: AnnexDb | Tx, annexId: string, take = 200): Promise<AnnexHistoryRow[]> {
  return db.annexHistory.findMany({
    where: { annexId },
    select: { id: true, field: true, oldValue: true, newValue: true, createdAt: true, user: PERSON },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });
}

/** Tải file hợp đồng hai bên ký (hợp đồng thường — loại Phụ lục cũ → 422). */
export async function setContractSignedFile(db: AnnexDb, input: { contractId: string; signedFileUrl: string }): Promise<void> {
  const c = await db.finContract.findUnique({ where: { id: input.contractId }, select: { id: true, kind: true } });
  if (!c) throw contractNotFound();
  if (c.kind !== "CONTRACT") throw annexUnprocessable(ANNEX_MSG.oldAnnexContract);
  await db.finContract.update({ where: { id: c.id }, data: { signedFileUrl: input.signedFileUrl, signedAt: new Date() } });
}

// ---------- Cấp PRJ (cách cũ — chỉ phụ lục cũ «Đã ký» chưa có PRJ) ----------

/** Dữ kiện nơi gọi cần để tạo PRJ + gắn việc trước ký (trong CÙNG giao dịch). */
export interface IssueContext {
  customer: { id: string; name: string; spaceId: string; ownerId: string | null };
  brand: { id: string; name: string };
  projectName: string;
  /** PIC của PRJ (null = người phụ trách khách). */
  ownerId?: string | null;
  /** Ngày bắt đầu dự án (UTC-midnight của ngày VN) — null nếu chưa có. */
  startDate: Date | null;
  /** Dịch vụ của PRJ (OGS-368 — form Tạo Project). */
  serviceId?: string | null;
  userId: string;
}

export interface IssueHooks {
  /** Tạo PRJ (mã PRJ, người tham gia, nhóm chat, nối khách — createCustomerProject). Kho ghi tự ghi nguồn cấp + Status HĐ. */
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
export const vnDateOf = (at: Date): Date => new Date(`${new Date(at.getTime() + VN_OFFSET_MS).toISOString().slice(0, 10)}T00:00:00Z`);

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

/** Thân giao dịch Cấp PRJ theo phụ lục cũ «Đã ký» (khoá dòng phụ lục → kiểm → tạo PRJ → nối phụ lục → gắn việc trước ký). */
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
      signedDate: true,
      projectId: true,
      client: { select: { id: true, name: true, spaceId: true, ownerId: true } },
      brand: { select: { id: true, name: true } },
    },
  });
  if (!a) throw annexNotFound();
  const decision = annexIssueDecision({ status: a.status, signedFileUrl: a.signedFileUrl, projectId: a.projectId });
  if (decision.kind === "existing") return { created: false, projectId: decision.projectId, attachedTasks: 0 };
  if (decision.kind === "error") throw new AnnexError(decision.message, decision.status);
  const ctx: IssueContext = {
    customer: a.client,
    brand: a.brand,
    projectName: issuedProjectName(a.client.name, a.brand.name, { annexNumber: a.number ?? "" }),
    startDate: a.signedDate ?? (a.signedAt ? vnDateOf(a.signedAt) : null),
    userId: input.userId,
  };
  const project = await hooks.createProject(tx, ctx);
  // OGS-218: PRJ lưu Nhãn của phụ lục (trang Nhãn hàng + kiểm gia hạn đọc cột này).
  await tx.spaceProject.update({ where: { id: project.id }, data: { annexId: a.id, brandId: a.brand.id, contractStatus: ISSUED_CONTRACT_STATUS } });
  const moved = await tx.annex.updateMany({ where: { id: a.id, projectId: null }, data: { status: "SIGNED", projectId: project.id } });
  if (moved.count === 0) throw annexUnprocessable(ANNEX_MSG.legacyIssueOnly);
  const attachedTasks = await hooks.attachTasks(tx, { ...ctx, projectId: project.id });
  return { created: true, projectId: project.id, attachedTasks };
}

/** POST /annexes/<id>/issue-project — phụ lục cũ «Đã ký» chưa có PRJ → cấp PRJ (bấm lại → trả PRJ đã có). */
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

/**
 * POST /contracts/<id>/issue-project — OGS-368: không còn cấp PRJ mới từ hợp đồng. Hợp đồng đã cấp / đã gắn dự án theo cách cũ → trả lại
 * dự án đó (200); còn lại → 422.
 */
export async function issueContractProject(db: AnnexDb, input: { contractId: string }): Promise<IssueOutcome> {
  const c = await db.finContract.findUnique({ where: { id: input.contractId }, select: { id: true, projectId: true, issuedProject: { select: { id: true } } } });
  if (!c) throw contractNotFound();
  const decision = contractIssueDecision({ projectId: c.projectId, issuedProjectId: c.issuedProject?.id ?? null });
  if (decision.kind === "existing") return { created: false, projectId: decision.projectId, attachedTasks: 0 };
  if (decision.kind === "error") throw new AnnexError(decision.message, decision.status);
  throw new AnnexError(ANNEX_MSG.contractIssueRetired, 422);
}
