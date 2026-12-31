import { Prisma, type PrismaClient } from "@prisma/client";
import { customerActiveMissing } from "@/lib/crm/customer-active-check";
import { APPENDIX_ASSIGNEE_ORDER, appendixAssigneeWhere } from "@/lib/quotes/appendix-assignee-model";
import { autoAdvanceCustomerStatus } from "@/lib/crm/customer-status-db";
import { autoStatusTarget } from "@/lib/crm/client-status-model";
import {
  CUSTOMER_QUOTE_FIELD,
  QUOTE_LOG,
  QUOTE_MSG,
  QUOTE_STATUS_LABEL,
  QUOTE_STEPS,
  canSupersede,
  confirmProblem,
  canEditQuoteFile,
  quoteActiveMissingMessage,
  quoteConflict,
  quoteFileLockedMessage,
  quoteLogText,
  quoteNotFound,
  quoteUnprocessable,
  quoteWrongStatusMessage,
  quoteWrongVersionMessage,
  type ConfirmBody,
  type QuoteRowSource,
  type QuoteStatusValue,
  type QuoteStepAction,
} from "@/lib/quotes/quote-model";

// OGS-176 — kho ghi báo giá: mọi lần ghi bảng quotes / quote_confirmations đi qua đây. Nhận PrismaClient từ nơi gọi (máy chủ: db chung;
// test DB: client riêng) → KHÔNG "server-only", không import @/lib/db. Quyền kiểm ở nơi gọi (quote-server.ts). Luật thuần: quote-model.ts.
//
// Chống ghi đè khi gọi song song: mọi bước chuyển là UPDATE … WHERE status = <trạng thái cũ> (0 dòng → 409). Xác nhận của khách: khoá dòng
// báo giá (SELECT … FOR UPDATE) → lần gọi sau chờ lần đầu xong rồi thấy xác nhận đã có → trả lại (không sinh thêm việc); thêm khoá duy nhất
// quote_id làm lớp chặn cuối (P2002 → đọc lại bản đã có).

type Tx = Prisma.TransactionClient;
export type QuoteDb = PrismaClient;

const PERSON = { select: { id: true, name: true } } as const;
export const QUOTE_INCLUDE = {
  createdBy: PERSON,
  mgrApprovedBy: PERSON,
  ceoApprovedBy: PERSON,
  confirmation: { include: { recordedBy: PERSON } },
} as const;

type QuoteRow = Prisma.QuoteGetPayload<{ include: typeof QUOTE_INCLUDE }>;
const toSource = (q: QuoteRow): QuoteRowSource => ({ ...q, status: q.status as QuoteStatusValue });

export const isUniqueViolation = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";

/** 1 dòng lịch sử của khách cho báo giá (dùng cả ngoài file — OGS-368: cấp PRJ theo báo giá + email ghi xác nhận). */
export async function logQuoteChange(tx: Tx, customerId: string, userId: string, brandName: string, version: number, text: string): Promise<void> {
  await tx.customerChangeLog.create({
    data: { customerId, userId, field: CUSTOMER_QUOTE_FIELD, oldValue: null, newValue: quoteLogText(brandName, version, text) },
  });
}
const log = logQuoteChange;

async function readQuote(db: QuoteDb | Tx, id: string): Promise<QuoteRowSource | null> {
  const row = await db.quote.findUnique({ where: { id }, include: QUOTE_INCLUDE });
  return row ? toSource(row) : null;
}

// ---------- Đọc ----------

/** Báo giá của các nhãn (mới nhất trước trong từng nhãn). */
export async function listQuotesOfBrands(db: QuoteDb, brandIds: readonly string[]): Promise<QuoteRowSource[]> {
  if (brandIds.length === 0) return [];
  const rows = await db.quote.findMany({
    where: { brandId: { in: [...brandIds] } },
    include: QUOTE_INCLUDE,
    orderBy: [{ brandId: "asc" }, { version: "desc" }],
  });
  return rows.map(toSource);
}

export async function getQuote(db: QuoteDb, id: string): Promise<QuoteRowSource | null> {
  return readQuote(db, id);
}

// ---------- Tạo ----------

type FirstQuoteInput = { brand: { id: string; customerId: string; name: string }; fileUrl: string; userId: string };

/**
 * Thân giao dịch của createFirstQuote — nhận `tx` để nơi gọi ghi thêm trong CÙNG giao dịch (OGS-200: Đưa file DRAFT vào Báo giá ghi
 * quote_id của file). Nhãn đã có báo giá → 409. Khoá duy nhất (brand_id, version) ném P2002 → nơi mở giao dịch đổi thành 409.
 */
export async function createFirstQuoteTx(tx: Tx, input: FirstQuoteInput): Promise<QuoteRowSource> {
  if ((await tx.quote.count({ where: { brandId: input.brand.id } })) > 0) throw quoteConflict(QUOTE_MSG.brandHasQuote);
  const row = await tx.quote.create({
    data: { clientId: input.brand.customerId, brandId: input.brand.id, version: 1, fileUrl: input.fileUrl, createdById: input.userId },
    include: QUOTE_INCLUDE,
  });
  await log(tx, input.brand.customerId, input.userId, input.brand.name, 1, QUOTE_LOG.created);
  return toSource(row);
}

/** Báo giá đầu tiên (v1, Nháp) của nhãn. Nhãn đã có báo giá → 409 (dùng Phiên bản mới). */
export async function createFirstQuote(db: QuoteDb, input: FirstQuoteInput): Promise<QuoteRowSource> {
  try {
    return await db.$transaction((tx) => createFirstQuoteTx(tx, input));
  } catch (err) {
    // 2 người bấm Tạo cùng lúc: khoá duy nhất (brand_id, version) chặn bản thứ 2.
    if (isUniqueViolation(err)) throw quoteConflict(QUOTE_MSG.brandHasQuote);
    throw err;
  }
}

type NextVersionInput = { quoteId: string; fileUrl: string | null; userId: string; expectStatus?: QuoteStatusValue; returnReason?: string };

/**
 * Thân giao dịch của createNextVersion — nhận `tx` (OGS-200: Đưa file DRAFT vào Báo giá ghi quote_id của file trong CÙNG giao dịch).
 * Khoá duy nhất (brand_id, version) ném P2002 → nơi mở giao dịch đổi thành 409.
 */
export async function createNextVersionTx(tx: Tx, input: NextVersionInput): Promise<QuoteRowSource> {
  const old = await tx.quote.findUnique({ where: { id: input.quoteId }, select: { id: true, brandId: true, clientId: true, version: true, status: true, fileUrl: true, brand: { select: { name: true } } } });
  if (!old) throw quoteNotFound();
  if (input.expectStatus && old.status !== input.expectStatus) throw quoteConflict(quoteWrongStatusMessage(old.status as QuoteStatusValue));
  if (old.status === "CONFIRMED") throw quoteConflict(QUOTE_MSG.confirmedNoNewVersion);
  const latest = await tx.quote.findFirst({ where: { brandId: old.brandId }, orderBy: { version: "desc" }, select: { id: true } });
  if (latest?.id !== old.id || !canSupersede(old.status as QuoteStatusValue)) throw quoteConflict(QUOTE_MSG.notLatest);
  const moved = await tx.quote.updateMany({ where: { id: old.id, status: old.status }, data: { status: "SUPERSEDED" } });
  if (moved.count !== 1) throw quoteConflict(QUOTE_MSG.versionTaken);
  if (input.returnReason) await log(tx, old.clientId, input.userId, old.brand.name, old.version, `trả sửa: ${input.returnReason}`);
  const version = old.version + 1;
  const row = await tx.quote.create({
    data: { clientId: old.clientId, brandId: old.brandId, version, fileUrl: input.fileUrl ?? old.fileUrl, createdById: input.userId },
    include: QUOTE_INCLUDE,
  });
  await log(tx, old.clientId, input.userId, old.brand.name, version, QUOTE_LOG.newVersion.replace("{old}", String(old.version)));
  return toSource(row);
}

/**
 * Phiên bản mới từ bản MỚI NHẤT của nhãn (trừ bản Khách xác nhận): bản cũ → Đã thay thế, bản mới = version + 1 ở Nháp. Không gửi file
 * → dùng lại file của bản cũ. Chuyển bản cũ có điều kiện trạng thái + khoá duy nhất (brand_id, version) → gọi song song chỉ 1 lượt qua.
 * OGS-179 (Trả sửa từ nút "Chờ tôi duyệt"): `expectStatus` = bản cũ phải còn đúng trạng thái người duyệt đang thấy (khác → 409);
 * `returnReason` = ghi thêm 1 dòng "trả sửa: <lý do>" vào lịch sử khách của bản cũ (cùng giao dịch).
 */
export async function createNextVersion(db: QuoteDb, input: NextVersionInput): Promise<QuoteRowSource> {
  try {
    return await db.$transaction((tx) => createNextVersionTx(tx, input));
  } catch (err) {
    if (isUniqueViolation(err)) throw quoteConflict(QUOTE_MSG.versionTaken);
    throw err;
  }
}

/**
 * Đổi file — CHỈ ở Nháp (đã nộp thì Quản lý / CEO duyệt đúng file đã nộp; muốn sửa thì tạo Phiên bản mới) → trạng thái khác 409. Đổi có
 * điều kiện `status = DRAFT` → nộp cùng lúc thì lượt đổi file nhận 409.
 */
export async function updateQuoteFile(db: QuoteDb, input: { quoteId: string; fileUrl: string; userId: string }): Promise<QuoteRowSource> {
  return db.$transaction(async (tx) => {
    const q = await tx.quote.findUnique({ where: { id: input.quoteId }, select: { status: true, clientId: true, version: true, brand: { select: { name: true } } } });
    if (!q) throw quoteNotFound();
    const status = q.status as QuoteStatusValue;
    if (!canEditQuoteFile(status)) throw quoteConflict(quoteFileLockedMessage(status));
    const moved = await tx.quote.updateMany({ where: { id: input.quoteId, status: "DRAFT" }, data: { fileUrl: input.fileUrl } });
    if (moved.count !== 1) {
      const now = await tx.quote.findUnique({ where: { id: input.quoteId }, select: { status: true } });
      throw quoteConflict(quoteFileLockedMessage((now?.status ?? status) as QuoteStatusValue));
    }
    await log(tx, q.clientId, input.userId, q.brand.name, q.version, QUOTE_LOG.fileChanged);
    return toSource((await tx.quote.findUnique({ where: { id: input.quoteId }, include: QUOTE_INCLUDE }))!);
  });
}

// ---------- Bước duyệt ----------

/**
 * Nộp / duyệt để trình / duyệt cuối / gửi khách: UPDATE … WHERE status = trạng thái cũ; sai trạng thái → 409. OGS-394: gửi khách (CEO đã duyệt
 * → Đã gửi khách) → khách Đang chào dịch vụ tự sang Đang đàm phán HĐ (cùng giao dịch; không tự lùi, khách Tạm hoãn / Ngưng / Hủy giữ nguyên).
 */
export async function stepQuote(db: QuoteDb, input: { quoteId: string; action: QuoteStepAction; userId: string; now?: Date }): Promise<QuoteRowSource> {
  const step = QUOTE_STEPS[input.action];
  const now = input.now ?? new Date();
  const stamp: Prisma.QuoteUncheckedUpdateManyInput =
    input.action === "mgr-approve"
      ? { mgrApprovedById: input.userId, mgrApprovedAt: now }
      : input.action === "ceo-approve"
        ? { ceoApprovedById: input.userId, ceoApprovedAt: now }
        : input.action === "send"
          ? { sentAt: now }
          : {};
  return db.$transaction(async (tx) => {
    const moved = await tx.quote.updateMany({ where: { id: input.quoteId, status: step.from }, data: { status: step.to, ...stamp } });
    const q = await tx.quote.findUnique({ where: { id: input.quoteId }, include: { ...QUOTE_INCLUDE, brand: { select: { name: true } } } });
    if (!q) throw quoteNotFound();
    if (moved.count !== 1) throw quoteConflict(quoteWrongStatusMessage(q.status as QuoteStatusValue));
    await log(tx, q.clientId, input.userId, q.brand.name, q.version, QUOTE_STATUS_LABEL[step.to]);
    if (input.action === "send") await autoAdvanceCustomerStatus(tx, { customerId: q.clientId, step: "quote_sent", userId: input.userId });
    return toSource(q);
  });
}

// ---------- Xác nhận của khách ----------

/** Dữ kiện cho nơi gọi tạo việc Soạn phụ lục trong CÙNG giao dịch. */
export interface AppendixContext {
  quote: { id: string; version: number; fileUrl: string };
  customer: { id: string; name: string; spaceId: string };
  brand: { id: string; name: string };
  confirmation: ConfirmBody;
  recordedById: string;
}

export interface ConfirmHooks {
  /** Tạo việc Soạn phụ lục trong giao dịch `tx` — trả id việc. Lỗi → cả giao dịch huỷ (không có dòng xác nhận). */
  createAppendixTask: (tx: Tx, ctx: AppendixContext) => Promise<{ id: string }>;
}

/**
 * Người làm việc Soạn phụ lục (OGS-218): Finance V6.3 tạo tài khoản sớm nhất (appendix-assignee-model.ts); không có → null (chưa giao ai).
 * `within` chỉ để test DB khoanh vùng dữ liệu giả (DB thử có thể có sẵn người Finance khác).
 */
export async function findAppendixAssignee(db: QuoteDb | Tx, within?: Prisma.UserWhereInput): Promise<string | null> {
  const where = within ? { AND: [appendixAssigneeWhere(), within] } : appendixAssigneeWhere();
  const user = await db.user.findFirst({ where, orderBy: APPENDIX_ASSIGNEE_ORDER, select: { id: true } });
  return user?.id ?? null;
}

export type ActiveOutcome =
  | { kind: "activated" }
  | { kind: "already" }
  /** OGS-394: khách Tạm hoãn / Ngưng hoạt động / Đã hủy — không tự đổi. */
  | { kind: "skipped" }
  | { kind: "missing"; missing: string[]; warning: string };

export type ConfirmOutcome =
  | { kind: "created"; quote: QuoteRowSource; taskId: string; active: ActiveOutcome }
  | { kind: "replayed"; quote: QuoteRowSource };

/**
 * Thử chuyển khách sang Đang hoạt động (ACTIVE) khi khách xác nhận báo giá (OGS-176, `step` = quote_confirmed) hoặc nộp link email khách đồng
 * ý ở bước Approval cấp PRJ (OGS-368, `step` = approval_email). Không ném. OGS-394: chỉ tiến lên — khách đã ACTIVE → giữ nguyên ("already");
 * khách Tạm hoãn / Ngưng hoạt động / Đã hủy → không tự đổi ("skipped"). Vẫn kiểm luật Active hiện có (customerActiveMissing —
 * customer-active-check.ts): thiếu thông tin → giữ trạng thái cũ + ghi lịch sử + trả cảnh báo. Ghi qua hàm chung (autoAdvanceCustomerStatus →
 * setCustomerStatus): status mới + "Trạng thái hồ sơ" cũ theo ánh xạ ngược + Lịch sử thay đổi (kèm "cách đổi" = bước tự đổi).
 */
export async function tryActivateCustomer(
  tx: Tx,
  input: { customerId: string; userId: string; step: "quote_confirmed" | "approval_email"; logPrefix: { brandName: string; version: number } },
): Promise<ActiveOutcome> {
  const c = await tx.crmCustomer.findUnique({
    where: { id: input.customerId },
    select: { legalEntity: true, ownerId: true, contactUnknownReason: true, status: true },
  });
  if (!c || c.status === "ACTIVE") return { kind: "already" };
  if (!autoStatusTarget(c.status, input.step)) return { kind: "skipped" };
  const facts = { legalEntity: c.legalEntity, ownerId: c.ownerId, contactUnknownReason: c.contactUnknownReason };
  const missing = await customerActiveMissing(tx, { customerId: input.customerId, ...facts });
  if (missing.length > 0) {
    const { brandName, version } = input.logPrefix;
    const warning = quoteActiveMissingMessage(missing);
    await log(tx, input.customerId, input.userId, brandName, version, QUOTE_LOG.notActive.replace("{reason}", warning));
    return { kind: "missing", missing, warning };
  }
  const plan = await autoAdvanceCustomerStatus(tx, { customerId: input.customerId, step: input.step, userId: input.userId });
  return plan?.changed ? { kind: "activated" } : { kind: "skipped" };
}

/** Lần lưu bị từ chối (sai phiên bản / chưa gửi / đã thay thế): chỉ ghi lịch sử của khách, rồi báo 422. */
class Rejected {
  constructor(readonly message: string) {}
}

/**
 * Lưu xác nhận của khách — 1 giao dịch: khoá dòng báo giá → đã có xác nhận thì trả lại (không sinh việc) → kiểm trạng thái / phiên bản
 * (sai → 422, không ghi xác nhận, không đổi trạng thái, không sinh việc, chỉ ghi lịch sử) → thêm dòng xác nhận → tạo việc Soạn phụ lục
 * (hooks, cùng giao dịch) → gắn appendix_task_id, báo giá → Khách xác nhận → thử chuyển khách sang Active.
 */
export async function confirmQuote(
  db: QuoteDb,
  input: { quoteId: string; body: ConfirmBody; userId: string },
  hooks: ConfirmHooks,
): Promise<ConfirmOutcome> {
  let outcome: ConfirmOutcome | Rejected;
  try {
    outcome = await db.$transaction(
      async (tx): Promise<ConfirmOutcome | Rejected> => {
        const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "quotes" WHERE "id" = ${input.quoteId} FOR UPDATE`;
        if (locked.length === 0) throw quoteNotFound();
        const q = await tx.quote.findUnique({
          where: { id: input.quoteId },
          include: { ...QUOTE_INCLUDE, brand: { select: { id: true, name: true } }, client: { select: { id: true, name: true, spaceId: true } } },
        });
        if (!q) throw quoteNotFound();
        const status = q.status as QuoteStatusValue;
        const { body } = input;
        const reject = async (message: string) => {
          await log(tx, q.clientId, input.userId, q.brand.name, q.version, QUOTE_LOG.rejected.replace("{reason}", message));
          return new Rejected(message);
        };
        if (q.confirmation) {
          // Lần 2 trở đi (kể cả song song): trả lại xác nhận đã có. Phiên bản gửi lên khác bản đã xác nhận → vẫn là sai phiên bản.
          if (q.confirmation.confirmedVersion === body.confirmedVersion) return { kind: "replayed", quote: toSource(q) };
          return reject(quoteWrongVersionMessage());
        }
        const problem = confirmProblem({ status, version: q.version, sentAt: q.sentAt }, body.confirmedVersion, body.confirmedAt);
        if (problem) return reject(problem);

        const confirmation = await tx.quoteConfirmation.create({
          data: {
            quoteId: q.id,
            confirmedVersion: body.confirmedVersion,
            confirmedAt: body.confirmedAt,
            confirmerName: body.confirmerName,
            evidenceUrl: body.evidenceUrl,
            recordedById: input.userId,
            result: "VALID",
          },
        });
        const task = await hooks.createAppendixTask(tx, {
          quote: { id: q.id, version: q.version, fileUrl: q.fileUrl },
          customer: q.client,
          brand: q.brand,
          confirmation: body,
          recordedById: input.userId,
        });
        await tx.quoteConfirmation.update({ where: { id: confirmation.id }, data: { appendixTaskId: task.id } });
        const moved = await tx.quote.updateMany({ where: { id: q.id, status: "SENT" }, data: { status: "CONFIRMED" } });
        if (moved.count !== 1) throw quoteConflict(quoteWrongStatusMessage(status));
        await log(tx, q.clientId, input.userId, q.brand.name, q.version, QUOTE_LOG.confirmed.replace("{name}", body.confirmerName));
        const active = await tryActivateCustomer(tx, {
          customerId: q.clientId,
          userId: input.userId,
          step: "quote_confirmed",
          logPrefix: { brandName: q.brand.name, version: q.version },
        });
        const fresh = await readQuote(tx, q.id);
        return { kind: "created", quote: fresh!, taskId: task.id, active };
      },
      { timeout: 20_000, maxWait: 10_000 },
    );
  } catch (err) {
    // Lớp chặn cuối: khoá duy nhất quote_id → đọc lại xác nhận đã có.
    if (isUniqueViolation(err)) {
      const existing = await readQuote(db, input.quoteId);
      if (existing?.confirmation) {
        if (existing.confirmation.confirmedVersion === input.body.confirmedVersion) return { kind: "replayed", quote: existing };
        throw quoteUnprocessable(quoteWrongVersionMessage());
      }
    }
    throw err;
  }
  if (outcome instanceof Rejected) throw quoteUnprocessable(outcome.message);
  return outcome;
}
