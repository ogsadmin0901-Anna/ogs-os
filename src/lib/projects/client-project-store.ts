import { Prisma, type PrismaClient } from "@prisma/client";
import { ISSUE_TX, isUniqueViolation } from "@/lib/annexes/annex-store";
import { issuedProjectName } from "@/lib/annexes/annex-model";
import { issueConflictOr, issueQuoteProjectInTx, type QuoteIssueHooks, type QuoteIssueOutcome } from "@/lib/projects/project-issue-store";
import { PROJECT_ISSUE_MSG, ProjectIssueError, projectIssueError } from "@/lib/projects/project-issue-model";
import { projectIssuedFrom } from "@/lib/projects/project-tabs";
import {
  PROJECT_ENDED_STATUS,
  PROJECT_LIFECYCLE_MSG,
  closeDecision,
  effectiveServiceRows,
  lifecycleError,
  renewDecision,
  ProjectLifecycleError,
  type RenewInput,
} from "@/lib/projects/client-project-model";

// OGS-212 — kho ghi Đóng / Gia hạn dự án khách. Nhận PrismaClient từ nơi gọi (máy chủ: db chung; test DB: client riêng) → KHÔNG "server-only",
// không import @/lib/db. Quyền kiểm ở nơi gọi (client-project-server.ts). Luật thuần: client-project-model.ts.
//
// Chống ghi đè / gia hạn trùng:
//  - Cả 2 thao tác khoá dòng dự án (SELECT … FOR UPDATE) rồi đọc lại trong CÙNG giao dịch → bấm 2 lần / 2 người cùng lúc chạy lần lượt,
//    lượt sau thấy Đã kết thúc / đã có PRJ kế nhiệm.
//  - Gia hạn (OGS-368): cấp PRJ theo báo giá CEO đã duyệt + email (issueQuoteProjectInTx — khoá dòng báo giá), nối PRJ tiền nhiệm, chép
//    Dịch vụ + PIC trong 1 giao dịch; lỗi bất kỳ → huỷ hết, không có PRJ nháp. Khoá duy nhất predecessor_project_id /
//    space_project.quote_confirmation_id là chốt chặn cuối (→ 409).

type Tx = Prisma.TransactionClient;
export type ClientProjectDb = PrismaClient;

const CLIENT_SELECT = {
  id: true,
  spaceId: true,
  name: true,
  projectCode: true,
  ownerId: true,
  serviceCategoryId: true,
  contractStatus: true,
  annexId: true,
  contractId: true,
  brandId: true,
  annex: { select: { brandId: true, clientId: true } },
  issuedAnnex: { select: { id: true, brandId: true, clientId: true } },
  successorProject: { select: { id: true } },
  crmCustomerLinks: { select: { customerId: true }, orderBy: [{ createdAt: "asc" }, { customerId: "asc" }], take: 1 },
} satisfies Prisma.SpaceProjectSelect;

type ClientRow = Prisma.SpaceProjectGetPayload<{ select: typeof CLIENT_SELECT }>;

async function lockProject(tx: Tx, projectId: string): Promise<ClientRow> {
  await tx.$queryRaw`SELECT "id" FROM "space_project" WHERE "id" = ${projectId} FOR UPDATE`;
  const row = await tx.spaceProject.findUnique({ where: { id: projectId }, select: CLIENT_SELECT });
  if (!row) throw lifecycleError(PROJECT_LIFECYCLE_MSG.notFound, 404);
  return row;
}

const issuedFromOf = (row: ClientRow) =>
  projectIssuedFrom({ annexId: row.annexId, contractId: row.contractId, issuedAnnexId: row.issuedAnnex?.id ?? null });

/**
 * Nhãn / Khách của PRJ. Nhãn = cột Nhãn của dự án (OGS-218, ghi lúc cấp PRJ); dự án cũ trống cột → Nhãn của phụ lục đã cấp; vẫn không có
 * (PRJ cũ cấp từ hợp đồng) → null: gia hạn chỉ kiểm cùng Khách như trước.
 */
export function projectBrandCustomer(
  row: Pick<ClientRow, "brandId" | "annex" | "issuedAnnex" | "crmCustomerLinks">,
): { brandId: string | null; customerId: string | null } {
  const annex = row.annex ?? row.issuedAnnex;
  return { brandId: row.brandId ?? annex?.brandId ?? null, customerId: row.crmCustomerLinks[0]?.customerId ?? annex?.clientId ?? null };
}

export interface CloseOutcome {
  projectId: string;
  spaceId: string;
  contractStatus: string;
}

/** Đóng dự án: Status HĐ → Đã kết thúc (việc còn mở giữ nguyên). Ghi audit_log trong cùng giao dịch. */
export async function closeClientProject(db: ClientProjectDb, input: { projectId: string; userId: string }): Promise<CloseOutcome> {
  return db.$transaction(async (tx) => {
    const row = await lockProject(tx, input.projectId);
    const decision = closeDecision({ issuedFrom: issuedFromOf(row), contractStatus: row.contractStatus });
    if (decision.kind === "error") throw lifecycleError(decision.message, decision.status);
    const moved = await tx.spaceProject.updateMany({
      where: { id: row.id, contractStatus: row.contractStatus },
      data: { contractStatus: PROJECT_ENDED_STATUS },
    });
    if (moved.count !== 1) throw lifecycleError(PROJECT_LIFECYCLE_MSG.alreadyEnded, 409);
    await tx.auditLog.create({
      data: {
        actorId: input.userId,
        action: "project.close",
        entityType: "space_project",
        entityId: row.id,
        before: { contractStatus: row.contractStatus },
        after: { contractStatus: PROJECT_ENDED_STATUS },
      },
    });
    return { projectId: row.id, spaceId: row.spaceId, contractStatus: PROJECT_ENDED_STATUS };
  });
}

export interface RenewOutcome extends QuoteIssueOutcome {
  predecessorId: string;
  services: number;
}

const toDate = (ymd: string): Date => new Date(`${ymd}T00:00:00Z`);

/**
 * Gia hạn: PRJ cũ (khoá dòng) → kiểm (dự án khách, chưa có PRJ kế nhiệm, báo giá cùng Nhãn / Khách) → cấp PRJ theo báo giá CEO đã duyệt + link
 * email (đúng luật Tạo Project), nối PRJ tiền nhiệm, Kỳ, dịch vụ (Dịch vụ + PIC). Không chép Giá trị, việc, công nợ, thu chi, hợp đồng, hóa
 * đơn. Không đổi Status của PRJ cũ. `today` = ngày bắt đầu khi không gửi (YYYY-MM-DD giờ VN).
 */
export async function renewClientProject(
  db: ClientProjectDb,
  input: { projectId: string; userId: string; renew: RenewInput; today: string; now?: Date },
  hooks: QuoteIssueHooks,
): Promise<RenewOutcome> {
  const { renew } = input;
  try {
    return await db.$transaction(async (tx): Promise<RenewOutcome> => {
      const old = await lockProject(tx, input.projectId);
      const { brandId, customerId } = projectBrandCustomer(old);
      const quote = await tx.quote.findUnique({
        where: { id: renew.quoteId },
        select: { clientId: true, brandId: true, version: true, client: { select: { id: true, name: true, spaceId: true, ownerId: true } }, brand: { select: { id: true, name: true } } },
      });
      if (!quote) throw projectIssueError(PROJECT_ISSUE_MSG.quoteNotFound, 404, "quote_id");
      const decision = renewDecision({ issuedFrom: issuedFromOf(old), successorId: old.successorProject?.id ?? null, brandId, customerId }, quote);
      if (decision.kind === "error") throw lifecycleError(decision.message, decision.status);

      const serviceIds = renew.services.map((s) => s.serviceId);
      const picIds = [...new Set(renew.services.flatMap((s) => (s.picUserId ? [s.picUserId] : [])))];
      const [services, pics] = await Promise.all([
        serviceIds.length ? tx.crmServiceCategory.findMany({ where: { id: { in: serviceIds } }, select: { id: true } }) : Promise.resolve([]),
        picIds.length ? tx.user.findMany({ where: { id: { in: picIds } }, select: { id: true } }) : Promise.resolve([]),
      ]);
      if (services.length !== serviceIds.length) throw lifecycleError(PROJECT_LIFECYCLE_MSG.serviceNotFound, 422);
      if (pics.length !== picIds.length) throw lifecycleError(PROJECT_LIFECYCLE_MSG.picNotFound, 422);

      const outcome = await issueQuoteProjectInTx(
        tx,
        {
          customer: quote.client,
          brand: quote.brand,
          name: issuedProjectName(quote.client.name, quote.brand.name, { quoteVersion: quote.version }),
          ownerId: old.ownerId ?? quote.client.ownerId ?? input.userId,
          startDate: toDate(renew.startDate ?? input.today),
          endDate: renew.endDate ? toDate(renew.endDate) : null,
          quoteId: renew.quoteId,
          quoteVersion: renew.quoteVersion,
          emailUrl: renew.emailUrl,
          services: renew.services,
          predecessorId: old.id,
          userId: input.userId,
          now: input.now,
        },
        hooks,
      );
      return { ...outcome, predecessorId: old.id, services: renew.services.length };
    }, ISSUE_TX);
  } catch (err) {
    if (err instanceof ProjectLifecycleError || err instanceof ProjectIssueError || !isUniqueViolation(err)) throw err;
    // Bấm 2 lần / 2 người cùng lúc lọt qua khoá dòng: khoá duy nhất chặn lượt sau.
    if (isUniqueViolation(err, "predecessor")) throw lifecycleError(PROJECT_LIFECYCLE_MSG.alreadyRenewed, 409);
    return issueConflictOr(db, renew.quoteId, err);
  }
}

/** Danh mục dịch vụ hiện có của PRJ (dòng đã lưu; chưa có dòng nào mà dự án có dịch vụ → 1 dòng theo dịch vụ + PIC dự án). */
export async function readProjectServices(db: ClientProjectDb | Tx, projectId: string) {
  const [project, rows] = await Promise.all([
    db.spaceProject.findUnique({
      where: { id: projectId },
      select: { ownerId: true, owner: { select: { id: true, name: true, avatarUrl: true } }, serviceCategory: { select: { id: true, name: true } } },
    }),
    db.spaceProjectService.findMany({
      where: { projectId },
      select: {
        id: true,
        serviceId: true,
        picUserId: true,
        value: true,
        service: { select: { id: true, name: true } },
        pic: { select: { id: true, name: true, avatarUrl: true } },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
  ]);
  if (!project) return [];
  return effectiveServiceRows(
    rows.map((r) => ({ id: r.id, serviceId: r.serviceId, serviceName: r.service.name, pic: r.pic, value: r.value == null ? null : Number(r.value) })),
    project.serviceCategory ? { serviceId: project.serviceCategory.id, serviceName: project.serviceCategory.name, pic: project.owner } : null,
  );
}
