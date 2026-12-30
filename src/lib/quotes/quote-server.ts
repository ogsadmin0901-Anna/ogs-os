import "server-only";
import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { isId } from "@/lib/ids";
import { R2_PUBLIC_URL } from "@/lib/r2";
import type { AuthSession } from "@/lib/require-auth";
import { loadCustomerPolicy } from "@/lib/crm/customer-access";
import { finishTaskCore, planAutoTaskCore, writeTaskCore, type TaskCorePlan, type TaskCoreWritten } from "@/lib/tasks/create-task-core";
import { FIN_WORK_TYPE_NAME } from "@/lib/tasks/task-area-model";
import {
  APPENDIX_DUE_WORKING_DAYS,
  QUOTE_MSG,
  QuoteError,
  addWorkingDays,
  appendixTaskDescription,
  appendixTaskTitle,
  parseConfirmBody,
  parseQuoteFileBody,
  quoteAbilities,
  quoteActorOf,
  quoteBadRequest,
  quoteCan,
  quoteDto,
  quoteForbidden,
  quoteNotFound,
  quoteProfileHref,
  quoteUnprocessable,
  vnYmdOf,
  type Parsed,
  type QuoteAction,
  type QuoteCustomerFacts,
  type QuoteDto,
  type QuoteStepAction,
} from "@/lib/quotes/quote-model";
import {
  confirmQuote,
  createFirstQuote,
  createNextVersion,
  findAppendixAssignee,
  listQuotesOfBrands,
  stepQuote,
  updateQuoteFile,
  type ActiveOutcome,
  type AppendixContext,
} from "@/lib/quotes/quote-store";

// OGS-176 — lớp máy chủ của Báo giá: kiểm quyền theo vai trò (quote-model.ts quoteCan, nhóm vai trò OGS-174 trong session.user.workScope),
// đọc thân yêu cầu, gọi kho ghi (quote-store.ts), tạo việc Soạn phụ lục bằng hàm tạo việc lõi (create-task-core.ts — writeTaskCore trong
// CÙNG giao dịch lưu xác nhận). Dùng chung cho API /api/v1 và server action của khối "Báo giá" (src/actions/crm-customer-quotes.ts).
// Server-only, KHÔNG "use server".

type Tx = Prisma.TransactionClient;

// ---------- Khách + quyền ----------

/** Nhóm vai trò của người gọi; bot (enum SYSTEM) chỉ xem. */
const actorOf = (session: AuthSession) => quoteActorOf(session.user.id, session.user.workScope, session.user.role === "SYSTEM");

interface CustomerRef extends QuoteCustomerFacts {
  id: string;
  name: string;
  spaceId: string;
}

const CUSTOMER_SELECT = { id: true, name: true, spaceId: true, ownerId: true, teamId: true } as const;

function customerRef(c: { id: string; name: string; spaceId: string; ownerId: string | null; teamId: string | null }): CustomerRef {
  return { id: c.id, name: c.name, spaceId: c.spaceId, ownerId: c.ownerId, teamId: c.teamId };
}

/**
 * Người gọi được làm `action` trên báo giá của khách: luật vai trò (quoteCan) + vẫn phải xem được space CRM của khách (như hồ sơ khách)
 * trừ CEO / Quản trị. Không đủ → 403.
 */
async function assertCan(session: AuthSession, customer: CustomerRef, action: QuoteAction, deny: () => Error = quoteForbidden): Promise<void> {
  const actor = actorOf(session);
  if (!quoteCan(actor, customer, action)) throw deny();
  if (!actor.ceo && !(await loadCustomerPolicy(session, customer.spaceId))) throw deny();
}

/**
 * OGS-200 (khối "Bản DRAFT" của tab Brief đề xuất): người gọi là người rà báo giá cấp Quản lý của khách — đúng assertCan(…, "mgr-approve"):
 * CEO / Admin (scope all), Manager của nhóm khách hoặc phụ trách khách; Staff, Finance, bot không. Không đủ → ném `deny()` (mặc định 403
 * của Báo giá).
 */
export async function assertQuoteReviewer(session: AuthSession, customer: CustomerRef, deny: () => Error = quoteForbidden): Promise<void> {
  await assertCan(session, customer, "mgr-approve", deny);
}

/**
 * Cờ can_draft của GET brief (OGS-200): quoteActorOf + quoteCan(…, "mgr-approve"). Nơi gọi đã qua loadBriefBrand (đã kiểm quyền space CRM của
 * khách với người không phải scope all) nên khớp assertQuoteReviewer.
 */
export function isQuoteReviewer(session: AuthSession, customer: QuoteCustomerFacts): boolean {
  return quoteCan(actorOf(session), customer, "mgr-approve");
}

async function brandOrThrow(brandId: unknown) {
  const brand = isId(brandId)
    ? await db.customerBrand.findUnique({
        where: { id: brandId },
        select: { id: true, name: true, archivedAt: true, customerId: true, customer: { select: CUSTOMER_SELECT } },
      })
    : null;
  if (!brand) throw new QuoteError(QUOTE_MSG.brandNotFound, 404);
  return { id: brand.id, name: brand.name, archived: !!brand.archivedAt, customerId: brand.customerId, customer: customerRef(brand.customer) };
}

async function loadQuoteWithCustomer(quoteId: unknown) {
  if (!isId(quoteId)) throw quoteNotFound();
  const row = await db.quote.findUnique({
    where: { id: quoteId },
    select: { id: true, brandId: true, client: { select: CUSTOMER_SELECT } },
  });
  if (!row) throw quoteNotFound();
  return { id: row.id, brandId: row.brandId, customer: customerRef(row.client) };
}

function value<T>(parsed: Parsed<T>): T {
  if ("error" in parsed) throw quoteBadRequest(parsed.error);
  return parsed.value;
}

const fileCtx = (brandId: string) => ({ r2Base: R2_PUBLIC_URL ?? "", brandId });

/** Làm mới hồ sơ khách sau khi ghi báo giá (dùng cả ngoài file này — OGS-200: Đưa file DRAFT vào Báo giá). */
export function refreshCustomerQuotes(customer: { id: string; spaceId: string }): void {
  revalidatePath(`/spaces/${customer.spaceId}/customers/${customer.id}`);
}

const refresh = (customer: CustomerRef): void => refreshCustomerQuotes(customer);

// ---------- Đọc ----------

export type QuoteAbilities = ReturnType<typeof quoteAbilities>;

/** GET /brands/<id>/quotes — báo giá của 1 nhãn (mới nhất trước). */
export async function listBrandQuotesFor(session: AuthSession, brandId: unknown): Promise<{ brand: { id: string; name: string; client_id: string }; quotes: QuoteDto[] }> {
  const brand = await brandOrThrow(brandId);
  await assertCan(session, brand.customer, "view");
  const quotes = await listQuotesOfBrands(db, [brand.id]);
  return { brand: { id: brand.id, name: brand.name, client_id: brand.customerId }, quotes: quotes.map(quoteDto) };
}

export interface CustomerQuotesView {
  brands: { id: string; name: string; archived: boolean; quotes: QuoteDto[] }[];
  can: QuoteAbilities;
}

/** Khối "Báo giá" ở hồ sơ khách: mọi nhãn của khách + báo giá của từng nhãn + các nút người gọi thấy. */
export async function customerQuotesFor(session: AuthSession, customerId: unknown): Promise<CustomerQuotesView> {
  if (!isId(customerId)) throw quoteNotFound();
  const row = await db.crmCustomer.findUnique({ where: { id: customerId }, select: CUSTOMER_SELECT });
  if (!row) throw quoteNotFound();
  const customer = customerRef(row);
  await assertCan(session, customer, "view");
  const brands = await db.customerBrand.findMany({
    where: { customerId: customer.id },
    select: { id: true, name: true, archivedAt: true },
    orderBy: [{ archivedAt: { sort: "desc", nulls: "first" } }, { name: "asc" }],
  });
  const quotes = await listQuotesOfBrands(db, brands.map((b) => b.id));
  const actor = actorOf(session);
  return {
    brands: brands.map((b) => ({ id: b.id, name: b.name, archived: !!b.archivedAt, quotes: quotes.filter((q) => q.brandId === b.id).map(quoteDto) })),
    can: quoteAbilities(actor, customer),
  };
}

// ---------- Ghi ----------

/** POST /brands/<id>/quotes — báo giá đầu tiên (v1, Nháp) của nhãn. */
export async function createQuoteFor(session: AuthSession, brandId: unknown, body: Record<string, unknown>): Promise<QuoteDto> {
  const brand = await brandOrThrow(brandId);
  await assertCan(session, brand.customer, "create");
  if (brand.archived) throw quoteUnprocessable(QUOTE_MSG.brandArchived);
  const { fileUrl } = value(parseQuoteFileBody(body, fileCtx(brand.id)));
  const created = await createFirstQuote(db, { brand: { id: brand.id, customerId: brand.customerId, name: brand.name }, fileUrl: fileUrl as string, userId: session.user.id });
  refresh(brand.customer);
  return quoteDto(created);
}

/** POST /quotes/<id>/new-version — { file_url } tuỳ chọn (không gửi → dùng lại file bản cũ). */
export async function newVersionFor(session: AuthSession, quoteId: unknown, body: Record<string, unknown>): Promise<QuoteDto> {
  const q = await loadQuoteWithCustomer(quoteId);
  await assertCan(session, q.customer, "new-version");
  const { fileUrl } = value(parseQuoteFileBody(body, fileCtx(q.brandId), { optional: true }));
  const created = await createNextVersion(db, { quoteId: q.id, fileUrl, userId: session.user.id });
  refresh(q.customer);
  return quoteDto(created);
}

/** PATCH /quotes/<id> — đổi file (chỉ ở Nháp; đã nộp → 409, muốn sửa thì tạo Phiên bản mới). */
export async function updateQuoteFileFor(session: AuthSession, quoteId: unknown, body: Record<string, unknown>): Promise<QuoteDto> {
  const q = await loadQuoteWithCustomer(quoteId);
  await assertCan(session, q.customer, "edit");
  const { fileUrl } = value(parseQuoteFileBody(body, fileCtx(q.brandId)));
  const updated = await updateQuoteFile(db, { quoteId: q.id, fileUrl: fileUrl as string, userId: session.user.id });
  refresh(q.customer);
  return quoteDto(updated);
}

/**
 * Trả sửa báo giá (OGS-179 — nút "Chờ tôi duyệt"): báo giá chưa có bước trả về riêng → dùng bước sẵn có "Phiên bản mới" (bản đang chờ →
 * Đã thay thế, bản mới = version + 1 ở Nháp, cùng file) để người soạn sửa rồi nộp lại; lý do ghi vào lịch sử khách. Chỉ người được duyệt
 * ở bước đang chờ (`action` — mgr-approve / ceo-approve) và báo giá còn đúng `expectStatus` (khác → 409). Trả về bản Nháp mới + người
 * đã nộp bản cũ (để báo).
 */
export async function returnQuoteFor(
  session: AuthSession,
  quoteId: unknown,
  input: { action: "mgr-approve" | "ceo-approve"; expectStatus: "PENDING_MANAGER" | "PENDING_CEO"; reason: string },
): Promise<{ quote: QuoteDto; customer: { id: string; name: string; spaceId: string } }> {
  const q = await loadQuoteWithCustomer(quoteId);
  await assertCan(session, q.customer, input.action);
  const created = await createNextVersion(db, { quoteId: q.id, fileUrl: null, userId: session.user.id, expectStatus: input.expectStatus, returnReason: input.reason });
  refresh(q.customer);
  return { quote: quoteDto(created), customer: { id: q.customer.id, name: q.customer.name, spaceId: q.customer.spaceId } };
}

/** POST /quotes/<id>/{submit,mgr-approve,ceo-approve,send}. */
export async function stepQuoteFor(session: AuthSession, quoteId: unknown, action: QuoteStepAction): Promise<QuoteDto> {
  const q = await loadQuoteWithCustomer(quoteId);
  await assertCan(session, q.customer, action);
  const moved = await stepQuote(db, { quoteId: q.id, action, userId: session.user.id });
  refresh(q.customer);
  return quoteDto(moved);
}

// ---------- Xác nhận của khách ----------

/** Space HR & FIN nhận việc Soạn phụ lục (space HR & FIN tạo sớm nhất) + loại "Việc FIN". */
async function appendixTarget(tx: Tx): Promise<{ spaceId: string; typeId: string | null }> {
  const space = await tx.space.findFirst({
    where: { type: "HR_FIN" },
    orderBy: { createdAt: "asc" },
    select: { id: true, workItemTypes: { select: { id: true, name: true }, orderBy: { sortOrder: "asc" } } },
  });
  if (!space) throw quoteUnprocessable(QUOTE_MSG.noHrFinSpace);
  const type = space.workItemTypes.find((t) => t.name === FIN_WORK_TYPE_NAME) ?? space.workItemTypes[0] ?? null;
  return { spaceId: space.id, typeId: type?.id ?? null };
}

/**
 * Kế hoạch việc Soạn phụ lục: space HR & FIN, Không gian Clients + workspace finance_legal, gắn khách + nhãn, người làm = Finance (OGS-218;
 * không có ai → chưa giao), hạn 3 ngày làm việc.
 */
async function planAppendixTask(tx: Tx, session: AuthSession, ctx: AppendixContext, now: Date): Promise<TaskCorePlan> {
  const [target, assigneeId] = await Promise.all([appendixTarget(tx), findAppendixAssignee(tx)]);
  const today = vnYmdOf(now);
  return planAutoTaskCore(session, {
    spaceId: target.spaceId,
    typeId: target.typeId,
    title: appendixTaskTitle(ctx.customer.name, ctx.brand.name, ctx.quote.version),
    description: appendixTaskDescription({
      customerName: ctx.customer.name,
      brandName: ctx.brand.name,
      version: ctx.quote.version,
      quoteHref: quoteProfileHref(ctx.customer.spaceId, ctx.customer.id, ctx.quote.id),
      fileUrl: ctx.quote.fileUrl,
      confirmedYmd: vnYmdOf(ctx.confirmation.confirmedAt),
      confirmerName: ctx.confirmation.confirmerName,
      evidenceUrl: ctx.confirmation.evidenceUrl,
    }),
    area: "CLIENTS",
    workspace: "finance_legal",
    customerId: ctx.customer.id,
    brandId: ctx.brand.id,
    opsGroup: "FIN",
    deadline: addWorkingDays(today, APPENDIX_DUE_WORKING_DAYS),
    docUrl: ctx.quote.fileUrl,
    assigneeId,
  });
}

/**
 * Bộ móc tạo việc Soạn phụ lục trong giao dịch có sẵn (lưu xác nhận báo giá — OGS-176; cấp PRJ theo báo giá + email — OGS-368). Tự động hoá /
 * SLA / thông báo của việc chạy SAU giao dịch (`finish`) — lỗi ở đó không huỷ phần đã lưu.
 */
export function appendixTaskHook(session: AuthSession, now: Date) {
  let written: { plan: TaskCorePlan; item: TaskCoreWritten } | null = null;
  return {
    create: async (tx: Tx, ctx: AppendixContext): Promise<{ id: string }> => {
      const plan = await planAppendixTask(tx, session, ctx, now);
      const item = await writeTaskCore(tx, plan);
      written = { plan, item };
      return { id: item.id };
    },
    finish: async (): Promise<{ id: string; code: string | null } | null> => {
      const done = written as { plan: TaskCorePlan; item: TaskCoreWritten } | null;
      if (!done) return null;
      return finishTaskCore(done.plan, done.item).catch((err) => {
        console.error("[appendix-task] finish task", err);
        return null;
      });
    },
  };
}

export interface ConfirmResult {
  /** true = lần lưu đầu (201); false = trả lại xác nhận đã có (200). */
  created: boolean;
  quote: QuoteDto;
  appendixTask: { id: string; code: string | null } | null;
  customerActive: boolean;
  warning: string | null;
}

function activeView(active: ActiveOutcome | null): { customerActive: boolean; warning: string | null } {
  if (!active) return { customerActive: false, warning: null };
  if (active.kind === "activated" || active.kind === "already") return { customerActive: true, warning: null };
  // OGS-394: khách Tạm hoãn / Ngưng hoạt động / Đã hủy — không tự đổi, không cảnh báo.
  if (active.kind === "skipped") return { customerActive: false, warning: null };
  return { customerActive: false, warning: active.warning };
}

async function taskCodeOf(id: string | null): Promise<{ id: string; code: string | null } | null> {
  if (!id) return null;
  const row = await db.workItem.findUnique({ where: { id }, select: { id: true, taskCode: true, taskNumber: true, space: { select: { key: true } } } });
  if (!row) return { id, code: null };
  return { id: row.id, code: row.taskCode ?? null };
}

/** POST /quotes/<id>/confirm — lưu xác nhận của khách (xem confirmQuote ở quote-store.ts). */
export async function confirmQuoteFor(session: AuthSession, quoteId: unknown, body: Record<string, unknown>): Promise<ConfirmResult> {
  const q = await loadQuoteWithCustomer(quoteId);
  await assertCan(session, q.customer, "confirm");
  const parsed = value(parseConfirmBody(body, fileCtx(q.brandId)));
  const hook = appendixTaskHook(session, new Date());
  const outcome = await confirmQuote(db, { quoteId: q.id, body: parsed, userId: session.user.id }, { createAppendixTask: hook.create });
  let appendixTask: ConfirmResult["appendixTask"] = null;
  if (outcome.kind === "created") {
    // Sau giao dịch: tự động hoá / SLA / thông báo của việc mới. Lỗi ở đây không huỷ xác nhận đã lưu.
    const created = await hook.finish();
    appendixTask = created ? { id: created.id, code: created.code } : await taskCodeOf(outcome.taskId);
    refresh(q.customer);
    return { created: true, quote: quoteDto(outcome.quote), appendixTask, ...activeView(outcome.active) };
  }
  const existing = outcome.quote.confirmation;
  return {
    created: false,
    quote: quoteDto(outcome.quote),
    appendixTask: await taskCodeOf(existing?.appendixTaskId ?? null),
    customerActive: await isCustomerActive(q.customer.id),
    warning: null,
  };
}

async function isCustomerActive(customerId: string): Promise<boolean> {
  // OGS-169: trạng thái khách 5 giá trị là nguồn đúng.
  const row = await db.crmCustomer.findUnique({ where: { id: customerId }, select: { status: true } });
  return row?.status === "ACTIVE";
}

/** /api/upload-quote: người gọi soạn được báo giá hoặc lưu được xác nhận cho khách của nhãn → trả id nhãn. */
export async function assertCanUploadQuoteFile(session: AuthSession, brandId: string): Promise<string> {
  const brand = await brandOrThrow(brandId);
  const actor = actorOf(session);
  const action: QuoteAction = quoteCan(actor, brand.customer, "create") ? "create" : "confirm";
  await assertCan(session, brand.customer, action);
  return brand.id;
}
