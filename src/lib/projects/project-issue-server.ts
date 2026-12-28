import "server-only";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import type { AuthSession } from "@/lib/require-auth";
import { canIssueProjects, issueHooks } from "@/lib/annexes/annex-server";
import { appendixTaskHook } from "@/lib/quotes/quote-server";
import { projectHrefOf } from "@/lib/annexes/annex-model";
import { issueQuoteProject } from "@/lib/projects/project-issue-store";
import {
  PROJECT_ISSUE_MSG,
  isQuoteCeoApproved,
  parseClientProjectBody,
  projectIssueError,
  rightQuoteVersion,
} from "@/lib/projects/project-issue-model";

// OGS-368 — lớp máy chủ Tạo Project có Client theo luật mới (báo giá CEO đã duyệt + link email khách đồng ý): kiểm quyền (CEO + Finance — giữ
// quyền Cấp PRJ hiện có: canIssueProjects), đọc thân yêu cầu, kiểm Client / Brand / dịch vụ / PIC, rồi gọi kho ghi (project-issue-store.ts) với
// bộ móc tạo PRJ + gắn việc trước ký (annex-server.ts issueHooks) và tạo việc «Soạn phụ lục» (quote-server.ts appendixTaskHook). Dùng chung
// cho API POST /api/v1/projects (có client_id) và form Tạo Project của Create Studio. Server-only, KHÔNG "use server".

const toDate = (ymd: string): Date => new Date(`${ymd}T00:00:00Z`);

export async function assertCanIssueClientProject(session: AuthSession): Promise<void> {
  if (!(await canIssueProjects(session))) throw projectIssueError(PROJECT_ISSUE_MSG.forbidden, 403);
}

/** Client + Brand đúng cặp (Brand của Client đó, chưa ẩn). */
async function loadClientBrand(clientId: string, brandId: string) {
  const [customer, brand] = await Promise.all([
    db.crmCustomer.findUnique({ where: { id: clientId }, select: { id: true, name: true, spaceId: true, ownerId: true } }),
    db.customerBrand.findUnique({ where: { id: brandId }, select: { id: true, name: true, customerId: true, archivedAt: true } }),
  ]);
  if (!customer) throw projectIssueError(PROJECT_ISSUE_MSG.clientNotFound, 404, "client_id");
  if (!brand || brand.archivedAt) throw projectIssueError(PROJECT_ISSUE_MSG.brandNotFound, 404, "brand_id");
  if (brand.customerId !== customer.id) throw projectIssueError(PROJECT_ISSUE_MSG.brandOtherClient, 422, "brand_id");
  return { customer, brand: { id: brand.id, name: brand.name } };
}

/** PIC = người thật đang hoạt động, thành viên space của Client (nơi PRJ nằm). */
export async function assertProjectPic(spaceId: string, userId: string): Promise<void> {
  const member = await db.spaceMember.findFirst({ where: { spaceId, userId, user: { role: { not: "SYSTEM" }, locked: false } }, select: { userId: true } });
  if (!member) throw projectIssueError(PROJECT_ISSUE_MSG.picNotFound, 422, "owner_id");
}

/** Dịch vụ đang dùng, thuộc danh mục dịch vụ của space nơi PRJ nằm (space của Client). */
export async function assertServiceExists(spaceId: string, serviceId: string): Promise<void> {
  const service = await db.crmServiceCategory.findFirst({ where: { id: serviceId, spaceId, active: true }, select: { id: true } });
  if (!service) throw projectIssueError(PROJECT_ISSUE_MSG.serviceNotFound, 422, "service_category_id");
}

export interface ClientProjectCreated {
  project: { id: string; space_id: string; code: string | null; name: string; contract_status: string | null; href: string };
  annex_id: string;
  appendix_task: { id: string; code: string | null; created: boolean };
  attached_tasks: number;
  /** v3: true = xác nhận báo giá đã cấp PRJ trước đó → không tạo mới, `project` là PRJ cũ; `message` = «Xác nhận này đã cấp PRJ…». */
  already_issued: boolean;
  message: string | null;
}

/** Sau giao dịch: tự động hoá / thông báo của Epic + việc Soạn phụ lục (lỗi ở đây không huỷ PRJ đã cấp), làm mới các màn. */
export async function finishQuoteIssue(
  steps: { finishEpic: () => Promise<void>; finishAppendix: () => Promise<{ id: string; code: string | null } | null> },
  outcome: {
    projectId: string;
    annexId: string;
    appendixTaskId: string;
    appendixCreated: boolean;
    attachedTasks: number;
    alreadyIssued?: boolean;
    issuedMessage?: string | null;
  },
  customer: { id: string; spaceId: string },
): Promise<ClientProjectCreated> {
  if (!outcome.alreadyIssued) await steps.finishEpic();
  const finished = outcome.appendixCreated ? await steps.finishAppendix() : null;
  const [project, task] = await Promise.all([
    db.spaceProject.findUnique({ where: { id: outcome.projectId }, select: { id: true, spaceId: true, projectCode: true, name: true, contractStatus: true } }),
    finished || !outcome.appendixTaskId ? Promise.resolve(null) : db.workItem.findUnique({ where: { id: outcome.appendixTaskId }, select: { taskCode: true } }),
  ]);
  if (!project) throw projectIssueError(PROJECT_ISSUE_MSG.clientNotFound, 404);
  revalidatePath(`/spaces/${project.spaceId}/projects`, "layout");
  revalidatePath(`/spaces/${customer.spaceId}/customers/${customer.id}`);
  revalidatePath("/finance", "layout");
  revalidatePath("/chat", "layout");
  return {
    project: { id: project.id, space_id: project.spaceId, code: project.projectCode, name: project.name, contract_status: project.contractStatus, href: projectHrefOf(project) },
    annex_id: outcome.annexId,
    appendix_task: { id: outcome.appendixTaskId, code: finished?.code ?? task?.taskCode ?? null, created: outcome.appendixCreated },
    attached_tasks: outcome.attachedTasks,
    already_issued: !!outcome.alreadyIssued,
    message: outcome.issuedMessage ?? null,
  };
}

/**
 * POST /api/v1/projects có client_id + form Tạo dự án (Create Studio) — Tạo Project theo luật mới (AC1): PRJ mới, Status HĐ «Chuẩn bị», phụ
 * lục «Chưa soạn», đúng 1 việc «Soạn phụ lục». Thiếu email / sai phiên bản / Đã thay thế / báo giá chưa duyệt / thiếu ngày → 422, không có
 * PRJ (AC2). Xác nhận đã cấp PRJ → trả về PRJ cũ, already_issued (AC3). Không phải CEO / Finance → 403 (AC7). PIC bỏ trống = người tạo.
 */
export async function createClientProjectFor(session: AuthSession, body: Record<string, unknown>): Promise<ClientProjectCreated> {
  await assertCanIssueClientProject(session);
  const parsed = parseClientProjectBody(body);
  if ("error" in parsed) throw projectIssueError(parsed.error, parsed.error === PROJECT_ISSUE_MSG.bodyInvalid ? 400 : 422, parsed.field);
  const input = parsed.value;
  const { customer, brand } = await loadClientBrand(input.clientId, input.brandId);
  await assertServiceExists(customer.spaceId, input.serviceId);
  const ownerId = input.ownerId ?? session.user.id;
  await assertProjectPic(customer.spaceId, ownerId);
  const now = new Date();
  const { hooks, finish } = issueHooks(session);
  const appendix = appendixTaskHook(session, now);
  const outcome = await issueQuoteProject(
    db,
    {
      customer,
      brand,
      name: input.name,
      ownerId,
      startDate: toDate(input.startDate),
      endDate: toDate(input.endDate),
      quoteId: input.quoteId,
      quoteVersion: input.quoteVersion,
      emailUrl: input.emailUrl,
      goalNote: input.note,
      workingLink: input.workingLink,
      services: [{ serviceId: input.serviceId, picUserId: ownerId }],
      userId: session.user.id,
      now,
    },
    { ...hooks, createAppendixTask: appendix.create },
  );
  return finishQuoteIssue({ finishEpic: finish, finishAppendix: appendix.finish }, outcome, customer);
}

export interface ApprovedQuoteOption {
  id: string;
  version: number;
  file_url: string;
  ceo_approved_at: string | null;
  /** Xác nhận báo giá đã ghi sẵn link email (OGS-176) → form cho chọn «(xác nhận đã ghi)» thay vì dán link. */
  recorded_email: boolean;
  /** PRJ đã cấp theo xác nhận của báo giá này (bấm Tạo → mở PRJ cũ, không tạo mới). */
  issued_project: { id: string; code: string | null; href: string } | null;
}

/** Báo giá CEO đã duyệt đúng phiên bản của 1 Brand (ô "Báo giá đã duyệt" của form Tạo Project / Gia hạn). null = Brand chưa có. */
export async function approvedQuoteOfBrand(session: AuthSession, brandId: unknown): Promise<ApprovedQuoteOption | null> {
  await assertCanIssueClientProject(session);
  if (!isId(brandId)) throw projectIssueError(PROJECT_ISSUE_MSG.brandNotFound, 404, "brand_id");
  const quotes = await db.quote.findMany({
    where: { brandId },
    select: {
      id: true,
      version: true,
      status: true,
      fileUrl: true,
      ceoApprovedAt: true,
      confirmation: { select: { evidenceUrl: true, project: { select: { id: true, spaceId: true, projectCode: true } } } },
    },
  });
  const right = rightQuoteVersion(quotes.map((q) => ({ ...q, status: q.status as string })));
  const q = quotes.find((x) => x.version === right && isQuoteCeoApproved({ ...x, status: x.status as string }));
  if (!q) return null;
  const p = q.confirmation?.project ?? null;
  return {
    id: q.id,
    version: q.version,
    file_url: q.fileUrl,
    ceo_approved_at: q.ceoApprovedAt ? q.ceoApprovedAt.toISOString() : null,
    recorded_email: !!q.confirmation?.evidenceUrl,
    issued_project: p ? { id: p.id, code: p.projectCode, href: projectHrefOf(p) } : null,
  };
}
