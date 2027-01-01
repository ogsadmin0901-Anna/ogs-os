import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { readableWorkItemWhere } from "@/lib/authz";
import type { AuthSession } from "@/lib/require-auth";
import { hrFinHiddenWhere } from "@/lib/hr-fin/hr-fin-access";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { getAgentUserIds } from "@/lib/system-users-server";
import { createNotification } from "@/lib/notify";
import { decideTaskReview } from "@/actions/work-items";
import { approveCode, getAiPipeline, requestCodeChanges } from "@/actions/code-review";
import { ceoFlagsOf } from "@/lib/task-approval-server";
import { currentRoundRecords, pendingApprovalLevel } from "@/lib/task-approval-model";
import { reviewItemCode, reviewItemHref } from "@/lib/task-review-server";
import { loadMyCodeReviewWaiting, type WaitingRow } from "@/lib/waiting/waiting-load";
import { parseCodeReview, type ReviewComment } from "@/lib/agent/code-review-view";
import { htmlToText } from "@/lib/agent/markdown";
import { QUOTE_STATUS_LABEL, quoteLogText, quoteProfileHref, CUSTOMER_QUOTE_FIELD } from "@/lib/quotes/quote-model";
import { returnQuoteFor, stepQuoteFor } from "@/lib/quotes/quote-server";
import { approveAnnexFor } from "@/lib/annexes/annex-server";
import { annexStoredStatuses } from "@/lib/annexes/annex-model";
import { approveBudgetFor, approvePlanFor, returnBudgetFor, returnPlanFor } from "@/lib/budgets/budget-server";
import { BUDGET_MSG, budgetNotFound } from "@/lib/budgets/budget-model";
import { OtError } from "@/lib/attendance/ot-model";
import { decideOt, listPendingOt, otActorOf } from "@/lib/attendance/ot-server";
import { decideCorrection, listPendingCorrections } from "@/lib/attendance/attendance-correction-server";
import { attendanceApprovalItems } from "@/lib/approvals/approval-attendance-model";
import {
  APPROVAL_NOTICE,
  RETURN_LOG,
  annexWaitsFor,
  approvalBadRequest,
  approvalForbidden,
  approvalIdInvalid,
  approvalItemId,
  approvalList,
  approvalNoReturnStep,
  approvalStale,
  ApprovalError,
  approvalViewerOf,
  budgetWaitStatus,
  budgetWaitsFor,
  canRequestChangesAt,
  codeReviewItemsFor,
  codeReviewTargetOf,
  parseApprovalItemId,
  parseChangeReason,
  quoteApproveAction,
  quoteWaitStatus,
  quoteWaitsFor,
  taskWaitsFor,
  viewerLevel,
  type ApprovalItem,
  type ApprovalKind,
  type ApprovalPerson,
  type ApprovalViewer,
} from "@/lib/approvals/approval-model";

// OGS-179 — lớp gộp "Chờ tôi duyệt" (luật thuần: approval-model.ts). Mỗi nguồn có 1 bộ đọc; Duyệt / Trả sửa gọi hàm sẵn có của nguồn
// (stepQuoteFor, stepAnnexFor, approvePlanFor, approveBudgetFor, decideTaskReview…) — các hàm đó tự kiểm lại quyền + trạng thái, không tin
// việc mục đã có trong danh sách. Dùng cho GET /api/v1/approvals/mine, POST /api/v1/approvals/:id/{approve,request-changes}.
// Server-only, KHÔNG "use server".

/** Trần mỗi nguồn (an toàn — hàng chờ thật nhỏ hơn nhiều). */
const SOURCE_CAP = 200;

const PERSON = { select: { id: true, name: true } } as const;
const CUSTOMER = { select: { id: true, name: true, spaceId: true, ownerId: true, teamId: true } } as const;

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
const person = (p: { id: string; name: string } | null | undefined): ApprovalPerson | null => (p ? { id: p.id, name: p.name } : null);
const customerHref = (c: { id: string; spaceId: string }) => `/spaces/${c.spaceId}/customers/${c.id}`;
/** Phần chung của dòng Duyệt kết quả (OGS-323): không có PR. */
const RESULT_REVIEW = { reviewKind: "result_review", prUrl: null, prLinks: [] } as const satisfies Pick<ApprovalItem, "reviewKind" | "prUrl" | "prLinks">;

/** Người xem có hàng chờ duyệt (nút "Chờ tôi duyệt") — null = không thấy nút. */
export function approvalViewerOfSession(session: AuthSession): ApprovalViewer | null {
  return approvalViewerOf(session.user.id, session.user.workScope, session.user.role === "SYSTEM");
}

function viewerOrThrow(session: AuthSession): ApprovalViewer {
  const viewer = approvalViewerOfSession(session);
  if (!viewer) throw approvalForbidden();
  return viewer;
}

/** Điều kiện khách thuộc team của Manager (người phụ trách hoặc team_id trong team của mình) — lọc sơ ở DB, luật đúng ở approval-model. */
function managerCustomerWhere(viewer: ApprovalViewer): Prisma.CrmCustomerWhereInput {
  const or: Prisma.CrmCustomerWhereInput[] = [{ ownerId: viewer.userId }];
  if (viewer.quote.clientTeamIds.length > 0 || viewer.budget.clientTeamIds.length > 0) {
    or.push({ teamId: { in: [...new Set([...viewer.quote.clientTeamIds, ...viewer.budget.clientTeamIds])] } });
  }
  return { OR: or };
}

/** Manager còn phải xem được space CRM của khách (như hồ sơ khách — quote-server assertCan). CEO / Quản trị bỏ qua. */
async function visibleCustomerSpaces(session: AuthSession, viewer: ApprovalViewer, spaceIds: readonly string[]): Promise<Set<string>> {
  const unique = [...new Set(spaceIds)];
  if (viewer.kind === "ceo") return new Set(unique);
  const checks = await Promise.all(unique.map(async (id) => ((await loadCustomerPolicy(session, id)) ? id : null)));
  return new Set(checks.filter((id): id is string => id !== null));
}

// ---------- Bộ đọc từng nguồn ----------

async function readQuotes(session: AuthSession, viewer: ApprovalViewer): Promise<ApprovalItem[]> {
  const status = quoteWaitStatus(viewer);
  const rows = await db.quote.findMany({
    where: { status, ...(viewer.kind === "manager" ? { client: managerCustomerWhere(viewer) } : {}) },
    select: {
      id: true,
      version: true,
      status: true,
      createdAt: true,
      mgrApprovedAt: true,
      createdBy: PERSON,
      mgrApprovedBy: PERSON,
      brand: { select: { name: true } },
      client: CUSTOMER,
    },
    orderBy: { createdAt: "asc" },
    take: SOURCE_CAP,
  });
  const spaces = await visibleCustomerSpaces(session, viewer, rows.map((r) => r.client.spaceId));
  const waiting = rows.filter((r) => spaces.has(r.client.spaceId) && quoteWaitsFor(viewer, { status: r.status, customer: r.client }));
  // Người nộp (Chờ quản lý rà): dòng lịch sử khách "<nhãn> v<n> — Chờ quản lý rà" mới nhất; Chờ CEO duyệt: Manager đã rà.
  const submitLogs =
    status === "PENDING_MANAGER" && waiting.length > 0
      ? await db.customerChangeLog.findMany({
          where: {
            field: CUSTOMER_QUOTE_FIELD,
            customerId: { in: [...new Set(waiting.map((r) => r.client.id))] },
            newValue: { in: waiting.map((r) => quoteLogText(r.brand.name, r.version, QUOTE_STATUS_LABEL.PENDING_MANAGER)) },
          },
          select: { customerId: true, newValue: true, createdAt: true, user: PERSON },
          orderBy: { createdAt: "desc" },
          take: SOURCE_CAP * 5,
        })
      : [];
  return waiting.map((r) => {
    const log = submitLogs.find((l) => l.customerId === r.client.id && l.newValue === quoteLogText(r.brand.name, r.version, QUOTE_STATUS_LABEL.PENDING_MANAGER));
    const submittedBy = status === "PENDING_CEO" ? (r.mgrApprovedBy ?? r.createdBy) : (log?.user ?? r.createdBy);
    const submittedAt = status === "PENDING_CEO" ? (r.mgrApprovedAt ?? r.createdAt) : (log?.createdAt ?? r.createdAt);
    return {
      id: approvalItemId("quote", r.id),
      kind: "quote",
      title: `${r.client.name} · ${r.brand.name}`,
      code: `v${r.version}`,
      context: null,
      level: viewerLevel(viewer),
      submittedBy: person(submittedBy),
      submittedAt: iso(submittedAt),
      href: quoteProfileHref(r.client.spaceId, r.client.id, r.id),
      canRequestChanges: canRequestChangesAt(viewer, "quote"),
      ...RESULT_REVIEW,
    } satisfies ApprovalItem;
  });
}

async function readAnnexes(viewer: ApprovalViewer): Promise<ApprovalItem[]> {
  if (viewer.kind !== "ceo") return [];
  const rows = await db.annex.findMany({
    // OGS-368: chờ CEO = «Đang soạn» (gồm trạng thái cũ chưa chuyển) + có link bản nháp + CEO chưa duyệt (annexWaitsFor lọc lại).
    where: { status: { in: annexStoredStatuses("DRAFTING") as Prisma.EnumAnnexStatusFilter["in"] }, ceoApprovedAt: null, finalFileUrl: { not: null } },
    select: { id: true, number: true, status: true, finalFileUrl: true, ceoApprovedAt: true, updatedAt: true, createdBy: PERSON, client: { select: { name: true } }, brand: { select: { name: true } } },
    orderBy: { updatedAt: "asc" },
    take: SOURCE_CAP,
  });
  return rows
    .filter((r) => annexWaitsFor(viewer, r))
    .map((r) => ({
      id: approvalItemId("annex", r.id),
      kind: "annex",
      title: `${r.client.name} · ${r.brand.name}`,
      code: r.number ?? "—",
      context: null,
      level: viewerLevel(viewer),
      submittedBy: person(r.createdBy),
      // Phụ lục không lưu giờ trình riêng: lần sửa cuối (thường là lúc dán link bản nháp).
      submittedAt: iso(r.updatedAt),
      href: `/finance/annexes/${r.id}`,
      canRequestChanges: canRequestChangesAt(viewer, "annex"),
      ...RESULT_REVIEW,
    }));
}

const BRAND_CUSTOMER = { select: { name: true, customer: CUSTOMER } } as const;

async function readPlans(session: AuthSession, viewer: ApprovalViewer): Promise<ApprovalItem[]> {
  const status = budgetWaitStatus(viewer);
  const rows = await db.budgetPlan.findMany({
    where: { status, ...(viewer.kind === "manager" ? { brand: { customer: managerCustomerWhere(viewer) } } : {}) },
    select: { id: true, period: true, status: true, createdAt: true, submittedAt: true, createdBy: PERSON, submittedBy: PERSON, brand: BRAND_CUSTOMER },
    orderBy: { createdAt: "asc" },
    take: SOURCE_CAP,
  });
  const spaces = await visibleCustomerSpaces(session, viewer, rows.map((r) => r.brand.customer.spaceId));
  return rows
    .filter((r) => spaces.has(r.brand.customer.spaceId) && budgetWaitsFor(viewer, { status: r.status, customer: r.brand.customer }))
    .map((r) => ({
      id: approvalItemId("plan", r.id),
      kind: "plan",
      title: `${r.brand.customer.name} · ${r.brand.name}`,
      code: r.period,
      context: null,
      level: viewerLevel(viewer),
      submittedBy: person(r.submittedBy ?? r.createdBy),
      submittedAt: iso(r.submittedAt ?? r.createdAt),
      href: customerHref(r.brand.customer),
      canRequestChanges: canRequestChangesAt(viewer, "plan"),
      ...RESULT_REVIEW,
    }));
}

async function readBudgets(session: AuthSession, viewer: ApprovalViewer): Promise<ApprovalItem[]> {
  const status = budgetWaitStatus(viewer);
  const rows = await db.budget.findMany({
    where: { status, ...(viewer.kind === "manager" ? { plan: { brand: { customer: managerCustomerWhere(viewer) } } } : {}) },
    select: {
      id: true,
      period: true,
      status: true,
      createdAt: true,
      submittedAt: true,
      submittedBy: PERSON,
      project: { select: { name: true, projectCode: true } },
      plan: { select: { createdBy: PERSON, brand: BRAND_CUSTOMER } },
    },
    orderBy: { createdAt: "asc" },
    take: SOURCE_CAP,
  });
  const spaces = await visibleCustomerSpaces(session, viewer, rows.map((r) => r.plan.brand.customer.spaceId));
  return rows
    .filter((r) => spaces.has(r.plan.brand.customer.spaceId) && budgetWaitsFor(viewer, { status: r.status, customer: r.plan.brand.customer }))
    .map((r) => ({
      id: approvalItemId("budget", r.id),
      kind: "budget",
      title: r.project.projectCode ? `${r.project.projectCode} ${r.project.name}` : r.project.name,
      code: r.period,
      context: `${r.plan.brand.customer.name} · ${r.plan.brand.name}`,
      level: viewerLevel(viewer),
      submittedBy: person(r.submittedBy ?? r.plan.createdBy),
      submittedAt: iso(r.submittedAt ?? r.createdAt),
      href: customerHref(r.plan.brand.customer),
      canRequestChanges: canRequestChangesAt(viewer, "budget"),
      ...RESULT_REVIEW,
    }));
}

/**
 * Việc chờ duyệt người xem XEM ĐƯỢC (cùng lớp đọc với chi tiết việc + chặn HR & FIN như màn Công việc). Cấp đang chờ suy từ task_approvals
 * của vòng hiện tại (luật OGS-172) — chỉ giữ việc đúng cấp của người xem (taskWaitsFor).
 */
async function readTasks(session: AuthSession, viewer: ApprovalViewer): Promise<ApprovalItem[]> {
  const uid = viewer.userId;
  const who: Prisma.WorkItemWhereInput =
    viewer.kind === "manager"
      ? { reviewerId: uid }
      : {
          OR: [
            { reviewerId: uid },
            { space: { type: "HR_FIN" } },
            { area: { in: ["FINANCE", "PEOPLE"] } },
            { workspace: { in: ["finance_legal", "people"] } },
          ],
        };
  const rows = await db.workItem.findMany({
    where: {
      AND: [
        readableWorkItemWhere(session),
        hrFinHiddenWhere(session),
        { status: "IN_REVIEW", spaceId: { not: null } },
        { OR: [{ assigneeId: null }, { assigneeId: { not: uid } }] },
        who,
      ],
    },
    select: {
      id: true,
      title: true,
      status: true,
      spaceId: true,
      assigneeId: true,
      reviewerId: true,
      taskCode: true,
      taskNumber: true,
      area: true,
      workspace: true,
      space: { select: { key: true, type: true, name: true } },
    },
    orderBy: { updatedAt: "asc" },
    take: SOURCE_CAP,
  });
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [records, submissions, agentIds, ceoFlags] = await Promise.all([
    db.taskApproval.findMany({
      where: { taskId: { in: ids } },
      select: { taskId: true, level: true, decision: true, approverId: true, decidedAt: true },
      orderBy: { decidedAt: "asc" },
      take: SOURCE_CAP * 50,
    }),
    db.taskActivity.findMany({
      where: { workItemId: { in: ids }, field: "status", newValue: "IN_REVIEW" },
      select: { workItemId: true, createdAt: true, user: PERSON },
      orderBy: { createdAt: "desc" },
      take: SOURCE_CAP * 20,
    }),
    getAgentUserIds(),
    ceoFlagsOf(rows.map((r) => r.reviewerId)),
  ]);
  const out: ApprovalItem[] = [];
  for (const r of rows) {
    const submission = submissions.find((s) => s.workItemId === r.id) ?? null;
    const round = currentRoundRecords(
      records.filter((x) => x.taskId === r.id),
      submission?.createdAt,
    );
    const pending = pendingApprovalLevel(
      { status: r.status, spaceType: r.space?.type, reviewerId: r.reviewerId, reviewerIsCeo: !!r.reviewerId && (ceoFlags.get(r.reviewerId) ?? false) },
      round,
    );
    const waits = taskWaitsFor(viewer, {
      pending,
      assigneeId: r.assigneeId,
      reviewerId: r.reviewerId,
      assigneeIsAgent: !!r.assigneeId && agentIds.has(r.assigneeId),
      spaceType: r.space?.type,
      area: r.area,
      workspace: r.workspace,
    });
    if (!waits || pending === null) continue;
    out.push({
      id: approvalItemId("task", r.id),
      kind: "task",
      title: r.title,
      code: reviewItemCode(r) || null,
      context: r.space?.name ?? null,
      level: pending,
      submittedBy: person(submission?.user),
      submittedAt: iso(submission?.createdAt),
      href: reviewItemHref(r),
      canRequestChanges: canRequestChangesAt(viewer, "task"),
      ...RESULT_REVIEW,
    });
  }
  return out;
}

/** Số bình luận Dev (bot) tối đa đọc để tìm PR — mỗi việc chỉ vài lần gửi. */
const PR_COMMENT_CAP = 1000;

/** PR của lần Dev gửi cuối cho từng dòng chờ duyệt code (cùng cách đọc với khối Duyệt code của trang việc — parseCodeReview). */
async function prsOfRows(rows: readonly WaitingRow[]): Promise<Map<string, { repo: string; url: string }[]>> {
  const itemIds = rows.filter((r) => r.key.startsWith("w:")).map((r) => r.key.slice(2));
  const subIds = rows.filter((r) => r.key.startsWith("s:")).map((r) => r.key.slice(2));
  const out = new Map<string, { repo: string; url: string }[]>();
  if (itemIds.length + subIds.length === 0) return out;
  const comments = await db.comment.findMany({
    where: {
      OR: [...(itemIds.length ? [{ workItemId: { in: itemIds }, subtaskId: null }] : []), ...(subIds.length ? [{ subtaskId: { in: subIds } }] : [])],
      content: { contains: "DEV-AI" },
      author: { agentTokens: { some: {} } },
    },
    orderBy: { createdAt: "desc" },
    take: PR_COMMENT_CAP,
    select: { content: true, createdAt: true, workItemId: true, subtaskId: true },
  });
  const byKey = new Map<string, ReviewComment[]>();
  for (const c of comments) {
    const key = c.subtaskId ? `s:${c.subtaskId}` : `w:${c.workItemId}`;
    const list = byKey.get(key) ?? [];
    list.push({ text: htmlToText(c.content), authorIsBot: true, createdAt: c.createdAt });
    byKey.set(key, list);
  }
  for (const [key, list] of byKey) out.set(key, parseCodeReview(list, []).prs);
  return out;
}

/**
 * OGS-323 — dòng "Duyệt code": việc chờ duyệt code mà người xem là người chịu trách nhiệm duyệt (waiting-load.ts — cùng nguồn tab AI cần
 * tôi + chuông), kèm link PR.
 */
async function readCodeReviews(session: AuthSession): Promise<ApprovalItem[]> {
  const mine = await loadMyCodeReviewWaiting(session);
  if (mine.length === 0) return [];
  const prs = await prsOfRows(mine.map((m) => m.row));
  return codeReviewItemsFor(
    session.user.id,
    mine.map(({ row, responsibleId }) => ({ ...row, responsibleId, prs: prs.get(row.key) ?? [] })),
  );
}

/**
 * OGS-423 — phiếu OT + đề nghị chỉnh công đang chờ ĐÚNG người xem (cùng nguồn màn Duyệt OT: listPendingOt / listPendingCorrections —
 * quản lý trực tiếp theo hồ sơ, Nhân sự, CEO). Không phải người duyệt nào → không có dòng. Bot → không có dòng.
 */
async function readAttendance(session: AuthSession): Promise<ApprovalItem[]> {
  if (session.user.role === "SYSTEM") return [];
  const actor = await otActorOf(session.user.id);
  const ot = await listPendingOt(actor).catch((err: unknown) => {
    if (err instanceof OtError && err.status === 403) return { items: [] };
    throw err;
  });
  const corrections = await listPendingCorrections(actor);
  return attendanceApprovalItems(ot.items, corrections.items);
}

/** Lỗi nghiệp vụ OT / chỉnh công → lỗi của lớp gộp (đúng mã HTTP, giữ câu báo). */
async function asApprovalError<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof OtError) throw err.code === "forbidden" ? approvalForbidden() : new ApprovalError(err.message, err.status);
    throw err;
  }
}

// ---------- GET /approvals/mine ----------

/** Dòng Duyệt kết quả (5 nguồn của OGS-179) của người xem có hàng chờ duyệt. */
async function readResultReviews(session: AuthSession, viewer: ApprovalViewer): Promise<ApprovalItem[]> {
  const groups = await Promise.all([
    readQuotes(session, viewer),
    readAnnexes(viewer),
    readPlans(session, viewer),
    readBudgets(session, viewer),
    readTasks(session, viewer),
  ]);
  return groups.flat();
}

/**
 * Nguồn chung "đang chờ tôi duyệt" (OGS-323 — nút / chip "Chờ tôi duyệt", sau này Hộp xử lý TASK-0368): dòng Duyệt kết quả (CEO / Quản trị
 * / Manager — luật OGS-179) + (includeCodeReview) dòng Duyệt code của người chịu trách nhiệm duyệt. Số đếm = số dòng. Không có hàng chờ
 * Duyệt kết quả: không gồm Duyệt code → 403 (như cũ); gồm Duyệt code → chỉ dòng Duyệt code (bot → 403).
 */
export async function listMyPendingReviews(
  session: AuthSession,
  opts: { includeCodeReview: boolean },
): Promise<{ count: number; items: ApprovalItem[] }> {
  const viewer = approvalViewerOfSession(session);
  if (!viewer && (!opts.includeCodeReview || session.user.role === "SYSTEM")) throw approvalForbidden();
  const groups = await Promise.all([
    viewer ? readResultReviews(session, viewer) : [],
    readAttendance(session),
    opts.includeCodeReview ? readCodeReviews(session) : [],
  ]);
  return approvalList(groups.flat());
}

/** Mục chờ duyệt kết quả của người xem (KHÔNG gồm Duyệt code) — khối "Chờ CEO duyệt" + cảnh báo CEO giữ số như trước. Vai khác → 403. */
export async function listMyApprovals(session: AuthSession): Promise<{ count: number; items: ApprovalItem[] }> {
  return listMyPendingReviews(session, { includeCodeReview: false });
}

// ---------- POST /approvals/:id/approve ----------

function parseIdOrThrow(raw: unknown): { kind: ApprovalKind; sourceId: string } {
  const parsed = parseApprovalItemId(raw);
  if (!parsed) throw approvalIdInvalid();
  return parsed;
}

/** Kế hoạch / ngân sách còn đúng trạng thái người xem đang thấy chờ (CEO: Đã trình, Manager: Nháp) — khác → 409 "đã đổi, tải lại". */
async function assertBudgetStatus(kind: "plan" | "budget", id: string, viewer: ApprovalViewer): Promise<void> {
  const row =
    kind === "plan"
      ? await db.budgetPlan.findUnique({ where: { id }, select: { status: true } })
      : await db.budget.findUnique({ where: { id }, select: { status: true } });
  if (!row) throw budgetNotFound(kind === "plan" ? BUDGET_MSG.planNotFound : BUDGET_MSG.budgetNotFound);
  if (row.status !== budgetWaitStatus(viewer)) throw approvalStale();
}

/** Việc / việc con của dòng Duyệt code — id gốc sai dạng → 404 như id sai. */
function codeTargetOrThrow(sourceId: string): { workItemId: string } | { subtaskId: string } {
  const target = codeReviewTargetOf(sourceId);
  if (!target) throw approvalIdInvalid();
  return target;
}

/** Bước dây chuyền AI sau khi duyệt / trả sửa (vd ai:dang-gop, ai:dang-code) — "" nếu không còn. */
async function aiStateAfter(target: { workItemId: string } | { subtaskId: string }): Promise<string> {
  return (await getAiPipeline(target)).state ?? "";
}

export interface ApprovalDecisionResult {
  id: string;
  kind: ApprovalKind;
  /** Trạng thái sau của nguồn (mã gốc của nguồn). */
  status: string;
}

/**
 * Duyệt ở bước đang chờ người xem — gọi đúng hàm duyệt của nguồn: báo giá mgr-approve / ceo-approve theo vai, phụ lục ceo-approve, kế hoạch
 * / ngân sách approve (Manager → Đã trình, CEO → Đã duyệt), việc decideTaskReview với cấp đang thấy (khác cấp → 409).
 */
export async function approveApprovalFor(session: AuthSession, rawId: unknown): Promise<ApprovalDecisionResult> {
  const { kind, sourceId } = parseIdOrThrow(rawId);
  // OGS-318: Duyệt mã ngay trên thẻ Hộp xử lý — đúng luồng Duyệt code của việc (approveCode tự kiểm ai bấm được + việc còn chờ duyệt;
  // bước kế theo quy trình, thường Đang gộp → bộ chạy gộp vào develop). Không cần vai CEO / Manager (người duyệt code có thể là Staff).
  if (kind === "code") {
    const target = codeTargetOrThrow(sourceId);
    await approveCode(target);
    return { id: approvalItemId(kind, sourceId), kind, status: await aiStateAfter(target) };
  }
  // OGS-423: phiếu OT / đề nghị chỉnh công — hàm duyệt của nguồn tự kiểm người bấm có đúng cấp không (quản lý trực tiếp / Nhân sự / CEO).
  if (kind === "ot" || kind === "correction") {
    const actor = await otActorOf(session.user.id);
    const status = await asApprovalError(async () =>
      kind === "ot" ? (await decideOt(actor, { ids: [sourceId], decision: "approve" })).status : (await decideCorrection(actor, sourceId, { decision: "approve" })).status,
    );
    return { id: approvalItemId(kind, sourceId), kind, status };
  }
  const viewer = viewerOrThrow(session);
  const id = approvalItemId(kind, sourceId);
  switch (kind) {
    case "quote": {
      const q = await stepQuoteFor(session, sourceId, quoteApproveAction(viewer));
      return { id, kind, status: q.status };
    }
    case "annex": {
      const a = await approveAnnexFor(session, sourceId);
      return { id, kind, status: a.status };
    }
    case "plan": {
      await assertBudgetStatus("plan", sourceId, viewer);
      const p = await approvePlanFor(session, sourceId);
      return { id, kind, status: p.status };
    }
    case "budget": {
      await assertBudgetStatus("budget", sourceId, viewer);
      const b = await approveBudgetFor(session, sourceId);
      return { id, kind, status: b.status };
    }
    case "task": {
      const t = await decideTaskReview({ workItemId: sourceId, decision: "approve", expectedLevel: viewerLevel(viewer) });
      return { id, kind, status: t.status };
    }
  }
}

// ---------- POST /approvals/:id/request-changes ----------

async function notifyReturned(userId: string | null | undefined, session: AuthSession, title: string, reason: string, link: string | null): Promise<void> {
  if (!userId || userId === session.user.id) return;
  try {
    const actor = await db.user.findUnique({ where: { id: session.user.id }, select: { name: true } });
    await createNotification({
      userId,
      type: "task_review_changes",
      title: APPROVAL_NOTICE.returnedTitle(title),
      message: APPROVAL_NOTICE.returnedMessage(actor?.name ?? "", reason),
      link,
    });
  } catch (err) {
    console.error("[approvals] báo trả sửa lỗi", err);
  }
}

/**
 * Trả sửa (lý do bắt buộc — rỗng → 400, không đổi gì). Gọi bước trả về sẵn có của nguồn (spec mục 12): việc → Trả sửa của duyệt 2 cấp (về
 * Đang làm); báo giá → Phiên bản mới (bản đang chờ → Đã thay thế, bản mới ở Nháp); kế hoạch / ngân sách → về Nháp (phụ lục: không Trả sửa — OGS-368). Lý do lưu ở
 * chỗ ghi chú sẵn có (bình luận việc / lịch sử khách / audit_log) và báo người đã trình.
 */
export async function requestChangesFor(session: AuthSession, rawId: unknown, body: Record<string, unknown>): Promise<ApprovalDecisionResult> {
  const { kind, sourceId } = parseIdOrThrow(rawId);
  const parsed = parseChangeReason(body.reason);
  if ("error" in parsed) throw approvalBadRequest(parsed.error);
  const reason = parsed.value;
  // OGS-318: Trả sửa thẻ Duyệt mã = Góp ý của khối Duyệt code (requestCodeChanges: về Agent Dev sửa tiếp, lý do là góp ý).
  if (kind === "code") {
    const target = codeTargetOrThrow(sourceId);
    await requestCodeChanges({ ...target, note: reason });
    return { id: approvalItemId(kind, sourceId), kind, status: await aiStateAfter(target) };
  }
  // OGS-423: Trả sửa phiếu OT (về người gửi sửa và gửi lại) / Từ chối đề nghị chỉnh công — lý do bắt buộc, ghi vào lịch sử + báo người gửi.
  if (kind === "ot" || kind === "correction") {
    const actor = await otActorOf(session.user.id);
    const status = await asApprovalError(async () =>
      kind === "ot"
        ? (await decideOt(actor, { ids: [sourceId], decision: "return", reason })).status
        : (await decideCorrection(actor, sourceId, { decision: "reject", reason })).status,
    );
    return { id: approvalItemId(kind, sourceId), kind, status };
  }
  const viewer = viewerOrThrow(session);
  if (!canRequestChangesAt(viewer, kind)) throw approvalNoReturnStep();
  const id = approvalItemId(kind, sourceId);
  switch (kind) {
    case "task": {
      const t = await decideTaskReview({ workItemId: sourceId, decision: "changes", reason, expectedLevel: viewerLevel(viewer) });
      return { id, kind, status: t.status };
    }
    case "quote": {
      const before = await db.quote.findUnique({ where: { id: sourceId }, select: { createdById: true, version: true, brand: { select: { name: true } }, client: { select: { name: true } } } });
      const out = await returnQuoteFor(session, sourceId, { action: quoteApproveAction(viewer), expectStatus: quoteWaitStatus(viewer), reason });
      if (before) {
        const title = `${before.client.name} · ${before.brand.name} v${before.version}`;
        await notifyReturned(before.createdById, session, title, reason, quoteProfileHref(out.customer.spaceId, out.customer.id, out.quote.id));
      }
      return { id, kind, status: out.quote.status };
    }
    case "plan": {
      await assertBudgetStatus("plan", sourceId, viewer);
      const out = await returnPlanFor(session, sourceId, reason, RETURN_LOG.action);
      await notifyReturned(out.notifyUserId, session, out.plan.period, reason, null);
      return { id, kind, status: out.plan.status };
    }
    case "budget": {
      await assertBudgetStatus("budget", sourceId, viewer);
      const out = await returnBudgetFor(session, sourceId, reason, RETURN_LOG.action);
      await notifyReturned(out.notifyUserId, session, out.budget.period, reason, null);
      return { id, kind, status: out.budget.status };
    }
    // OGS-368: phụ lục không còn bước trả về (canRequestChangesAt "annex" = false — đã chặn ở trên).
    case "annex":
      throw approvalNoReturnStep();
  }
}
