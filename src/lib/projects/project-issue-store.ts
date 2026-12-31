import { Prisma, type PrismaClient } from "@prisma/client";
import { ANNEX_DEFAULT_STATUS } from "@/lib/annexes/annex-model";
import { ISSUE_TX, isUniqueViolation, type IssueContext, type IssueHooks } from "@/lib/annexes/annex-store";
import { logQuoteChange, tryActivateCustomer, type AppendixContext } from "@/lib/quotes/quote-store";
import {
  EMAIL_CONFIRMER_NAME,
  PROJECT_PREPARING_STATUS,
  ProjectIssueError,
  alreadyIssuedMessage,
  issuedBeforeMessage,
  projectIssueError,
  quoteIssueDecision,
} from "@/lib/projects/project-issue-model";

// OGS-368 — kho ghi cấp PRJ theo báo giá CEO đã duyệt + link email khách đồng ý. Nhận PrismaClient từ nơi gọi (máy chủ: db chung; test DB:
// client riêng) → KHÔNG "server-only", không import @/lib/db. Quyền + kiểm Client / Brand / PIC / dịch vụ ở nơi gọi (project-issue-server.ts).
// Luật thuần: project-issue-model.ts.
//
// 1 giao dịch: khoá dòng báo giá (SELECT … FOR UPDATE) → kiểm báo giá (CEO đã duyệt, đúng phiên bản, xác nhận chưa cấp PRJ) → xác nhận báo
// giá (chưa có → tạo bằng link email, báo giá → Khách xác nhận) → việc «Soạn phụ lục» (đã có → dùng lại, KHÔNG tạo thêm) → tạo PRJ (Status
// HĐ «Chuẩn bị», nối xác nhận) → dịch vụ → phụ lục «Chưa soạn» → gắn việc trước ký cùng Client + Brand (mã TASK giữ nguyên). Lỗi bất kỳ →
// huỷ hết. Bấm Tạo 2 lần / gọi song song: lượt sau chờ khoá rồi thấy PRJ đã cấp → trả về PRJ cũ (alreadyIssued, v3 — Gia hạn: 409); khoá
// duy nhất quote_confirmation_id là chốt cuối (lọt khoá dòng → đọc lại PRJ đã cấp).

type Tx = Prisma.TransactionClient;
export type ProjectIssueDb = PrismaClient;

export interface QuoteIssueInput {
  customer: { id: string; name: string; spaceId: string; ownerId: string | null };
  brand: { id: string; name: string };
  name: string;
  ownerId: string;
  /** Ngày bắt đầu / kết thúc (UTC-midnight của ngày VN). */
  startDate: Date;
  endDate: Date | null;
  quoteId: string;
  quoteVersion: number;
  /** null = dùng link email đã ghi ở xác nhận báo giá (không có → 422). */
  emailUrl: string | null;
  /** Ghi chú triển khai (goalNote) + Working link (1 dòng File dự án) — form Tạo dự án, chế độ Đầy đủ. */
  goalNote?: string;
  workingLink?: string | null;
  /** Xác nhận đã cấp PRJ: "return" = trả về PRJ cũ (Tạo dự án — v3), "error" = 409 (Gia hạn). Mặc định "error". */
  onIssued?: "return" | "error";
  /** Danh mục dịch vụ của PRJ (Dịch vụ · PIC). Dòng đầu = dịch vụ chính (serviceCategoryId). */
  services: { serviceId: string; picUserId: string | null }[];
  /** Gia hạn: PRJ tiền nhiệm (khoá duy nhất predecessor_project_id). */
  predecessorId?: string | null;
  userId: string;
  now?: Date;
}

export interface QuoteIssueHooks extends IssueHooks {
  /** Tạo việc «Soạn phụ lục» trong CÙNG giao dịch — trả id việc. */
  createAppendixTask(tx: Tx, ctx: AppendixContext): Promise<{ id: string }>;
}

export interface QuoteIssueOutcome {
  projectId: string;
  annexId: string;
  confirmationId: string;
  appendixTaskId: string;
  /** true = việc «Soạn phụ lục» vừa tạo; false = dùng lại việc đã có (spec mục 9). */
  appendixCreated: boolean;
  attachedTasks: number;
  /** true = xác nhận đã cấp PRJ trước đó → không tạo gì, trả về PRJ cũ (`issuedMessage` = «Xác nhận này đã cấp PRJ…»). */
  alreadyIssued: boolean;
  issuedMessage: string | null;
}

/** Tên dòng File dự án lưu Working link nhập ở form Tạo dự án. */
export const WORKING_LINK_FILE_NAME = "Working link";

/** PRJ cũ của 1 xác nhận báo giá (trả về thay vì tạo PRJ thứ 2). */
async function existingOutcome(
  db: Tx | ProjectIssueDb,
  confirmation: { id: string; appendixTaskId: string | null; project: { id: string; projectCode: string | null; name: string } },
): Promise<QuoteIssueOutcome> {
  const annex = await db.annex.findUnique({ where: { projectId: confirmation.project.id }, select: { id: true } });
  return {
    projectId: confirmation.project.id,
    annexId: annex?.id ?? "",
    confirmationId: confirmation.id,
    appendixTaskId: confirmation.appendixTaskId ?? "",
    appendixCreated: false,
    attachedTasks: 0,
    alreadyIssued: true,
    issuedMessage: issuedBeforeMessage(confirmation.project.projectCode ?? confirmation.project.name),
  };
}

/** Ghi cấp PRJ trong giao dịch có sẵn (Tạo Project + Gia hạn dùng chung). */
export async function issueQuoteProjectInTx(tx: Tx, input: QuoteIssueInput, hooks: QuoteIssueHooks): Promise<QuoteIssueOutcome> {
  const now = input.now ?? new Date();
  const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "quotes" WHERE "id" = ${input.quoteId} FOR UPDATE`;
  const q =
    locked.length === 0
      ? null
      : await tx.quote.findUnique({
          where: { id: input.quoteId },
          select: {
            id: true,
            version: true,
            status: true,
            ceoApprovedAt: true,
            brandId: true,
            clientId: true,
            fileUrl: true,
            sentAt: true,
            confirmation: {
              select: { id: true, confirmedVersion: true, confirmedAt: true, confirmerName: true, evidenceUrl: true, appendixTaskId: true, project: { select: { id: true, projectCode: true, name: true } } },
            },
          },
        });
  const brandQuotes = await tx.quote.findMany({ where: { brandId: input.brand.id }, select: { version: true, status: true, ceoApprovedAt: true } });
  const issued = q?.confirmation?.project ?? null;
  const decision = quoteIssueDecision({
    quote: q ? { ...q, status: q.status as string } : null,
    brandId: input.brand.id,
    requestedVersion: input.quoteVersion,
    brandQuotes: brandQuotes.map((b) => ({ ...b, status: b.status as string })),
    issuedProject: issued ? { code: issued.projectCode, name: issued.name } : null,
    emailUrl: input.emailUrl,
    recordedEmailUrl: q?.confirmation?.evidenceUrl ?? null,
  });
  if (decision.kind === "error") throw projectIssueError(decision.message, decision.status, decision.field);
  const quote = q!;
  if (decision.kind === "issued") {
    if (input.onIssued !== "return") throw projectIssueError(alreadyIssuedMessage(quote.version, issued!.projectCode ?? issued!.name), 409, "quote_id");
    return existingOutcome(tx, { ...quote.confirmation!, project: issued! });
  }
  // Link email của lần cấp: gửi lên, không thì link đã ghi ở xác nhận (quoteIssueDecision đã chặn khi không có cả hai).
  const emailUrl = (input.emailUrl ?? quote.confirmation?.evidenceUrl)!;

  // Xác nhận báo giá: chưa có → ghi bằng link email (ai gửi cũng được), báo giá → Khách xác nhận.
  let confirmation = quote.confirmation;
  if (!confirmation) {
    const created = await tx.quoteConfirmation.create({
      data: {
        quoteId: quote.id,
        confirmedVersion: quote.version,
        confirmedAt: now,
        confirmerName: EMAIL_CONFIRMER_NAME,
        evidenceUrl: emailUrl,
        recordedById: input.userId,
        result: "VALID",
      },
      select: { id: true, confirmedVersion: true, confirmedAt: true, confirmerName: true, evidenceUrl: true, appendixTaskId: true },
    });
    confirmation = { ...created, project: null };
    await tx.quote.updateMany({
      where: { id: quote.id, status: { in: ["CEO_APPROVED", "SENT"] } },
      data: { status: "CONFIRMED", ...(quote.sentAt ? {} : { sentAt: now }) },
    });
    await logQuoteChange(tx, input.customer.id, input.userId, input.brand.name, quote.version, "khách đồng ý qua email (Tạo dự án)");
  } else if (!confirmation.evidenceUrl) {
    // Xác nhận ghi trước đó chưa có link email → lưu link vừa dán làm bằng chứng.
    await tx.quoteConfirmation.update({ where: { id: confirmation.id }, data: { evidenceUrl: emailUrl } });
    confirmation = { ...confirmation, evidenceUrl: emailUrl };
  }
  // OGS-394: nộp link email khách đồng ý báo giá ở bước Approval cấp PRJ → khách Đang chào dịch vụ / Đang đàm phán HĐ tự sang Đang hoạt động
  // (kể cả xác nhận đã ghi từ trước mà lúc đó khách chưa đủ thông tin). Không tự lùi; khách Tạm hoãn / Ngưng / Hủy giữ nguyên.
  await tryActivateCustomer(tx, {
    customerId: input.customer.id,
    userId: input.userId,
    step: "approval_email",
    logPrefix: { brandName: input.brand.name, version: quote.version },
  });

  // Việc «Soạn phụ lục»: đã có (sinh lúc lưu xác nhận — OGS-176, hoặc lần cấp trước bị huỷ) → dùng lại; không thì tạo đúng 1 việc.
  let appendixTaskId = confirmation.appendixTaskId;
  if (appendixTaskId && !(await tx.workItem.findUnique({ where: { id: appendixTaskId }, select: { id: true } }))) appendixTaskId = null;
  const appendixCreated = !appendixTaskId;
  if (!appendixTaskId) {
    const task = await hooks.createAppendixTask(tx, {
      quote: { id: quote.id, version: quote.version, fileUrl: quote.fileUrl },
      customer: input.customer,
      brand: input.brand,
      confirmation: {
        confirmedVersion: confirmation.confirmedVersion,
        confirmedAt: confirmation.confirmedAt,
        confirmerName: confirmation.confirmerName,
        evidenceUrl: confirmation.evidenceUrl ?? emailUrl,
      },
      recordedById: input.userId,
    });
    appendixTaskId = task.id;
    await tx.quoteConfirmation.update({ where: { id: confirmation.id }, data: { appendixTaskId } });
  }

  const ctx: IssueContext = {
    customer: input.customer,
    brand: input.brand,
    projectName: input.name,
    ownerId: input.ownerId,
    startDate: input.startDate,
    serviceId: input.services[0]?.serviceId ?? null,
    userId: input.userId,
  };
  const project = await hooks.createProject(tx, ctx);
  await tx.spaceProject.update({
    where: { id: project.id },
    data: {
      brandId: input.brand.id,
      endDate: input.endDate,
      contractStatus: PROJECT_PREPARING_STATUS,
      quoteConfirmationId: confirmation.id,
      quoteVersion: quote.version,
      customerEmailUrl: emailUrl,
      serviceCategoryId: input.services[0]?.serviceId ?? null,
      ...(input.goalNote ? { goalNote: input.goalNote } : {}),
      ...(input.predecessorId ? { predecessorProjectId: input.predecessorId } : {}),
    },
  });
  if (input.workingLink) {
    await tx.spaceProjectFile.create({ data: { projectId: project.id, name: WORKING_LINK_FILE_NAME, url: input.workingLink, createdById: input.userId } });
  }
  if (input.services.length > 0) {
    await tx.spaceProjectService.createMany({ data: input.services.map((s) => ({ projectId: project.id, serviceId: s.serviceId, picUserId: s.picUserId })) });
  }
  const annex = await tx.annex.create({
    data: {
      clientId: input.customer.id,
      brandId: input.brand.id,
      quoteId: quote.id,
      sourceTaskId: appendixTaskId,
      status: ANNEX_DEFAULT_STATUS,
      projectId: project.id,
      createdById: input.userId,
    },
    select: { id: true },
  });
  await tx.annexHistory.create({ data: { annexId: annex.id, userId: input.userId, field: "status", oldValue: null, newValue: ANNEX_DEFAULT_STATUS } });
  const attachedTasks = await hooks.attachTasks(tx, { ...ctx, projectId: project.id });
  await tx.auditLog.create({
    data: {
      actorId: input.userId,
      action: input.predecessorId ? "project.renew" : "project.issue_quote",
      entityType: "space_project",
      entityId: project.id,
      before: input.predecessorId ? { predecessorProjectId: input.predecessorId } : Prisma.JsonNull,
      after: {
        quoteId: quote.id,
        quoteVersion: quote.version,
        confirmationId: confirmation.id,
        emailUrl,
        appendixTaskId,
        appendixCreated,
        services: input.services.map((s) => ({ serviceId: s.serviceId, picUserId: s.picUserId })),
      },
    },
  });
  return { projectId: project.id, annexId: annex.id, confirmationId: confirmation.id, appendixTaskId, appendixCreated, attachedTasks, alreadyIssued: false, issuedMessage: null };
}

/** PRJ đã cấp theo xác nhận của báo giá (đọc lại sau khi khoá duy nhất chặn lượt gọi song song). */
async function issuedOfQuote(db: ProjectIssueDb, quoteId: string): Promise<{ version: number; label: string } | null> {
  const c = await db.quoteConfirmation.findUnique({
    where: { quoteId },
    select: { confirmedVersion: true, project: { select: { projectCode: true, name: true } } },
  });
  return c?.project ? { version: c.confirmedVersion, label: c.project.projectCode ?? c.project.name } : null;
}

/** Lỗi trùng khoá (bấm 2 lần lọt qua khoá dòng) → 409 kèm PRJ đã cấp; lỗi khác giữ nguyên. */
export async function issueConflictOr(db: ProjectIssueDb, quoteId: string, err: unknown): Promise<never> {
  if (err instanceof ProjectIssueError || !isUniqueViolation(err)) throw err;
  const issued = await issuedOfQuote(db, quoteId);
  if (issued) throw projectIssueError(alreadyIssuedMessage(issued.version, issued.label), 409, "quote_id");
  throw err;
}

/**
 * Tạo Project có Client theo luật mới (AC1–AC3, AC5). Xác nhận đã cấp PRJ (kể cả bấm 2 lần / gọi song song) → trả về PRJ cũ, alreadyIssued.
 */
export async function issueQuoteProject(db: ProjectIssueDb, input: QuoteIssueInput, hooks: QuoteIssueHooks): Promise<QuoteIssueOutcome> {
  const createInput: QuoteIssueInput = { ...input, onIssued: "return" };
  try {
    return await db.$transaction((tx) => issueQuoteProjectInTx(tx, createInput, hooks), ISSUE_TX);
  } catch (err) {
    if (err instanceof ProjectIssueError || !isUniqueViolation(err)) throw err;
    // Lọt khoá dòng (hiếm): khoá duy nhất chặn PRJ thứ 2 → đọc lại PRJ đã cấp và trả về.
    const c = await db.quoteConfirmation.findUnique({
      where: { quoteId: input.quoteId },
      select: { id: true, appendixTaskId: true, project: { select: { id: true, projectCode: true, name: true } } },
    });
    if (c?.project) return existingOutcome(db, { ...c, project: c.project });
    throw err;
  }
}
