import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireSystemCeo } from "@/lib/data-hub/data-hub-access";
import { batchCodePrefix, formatBatchCode, nextBatchSeq } from "@/lib/import/import-model";
import { maxCustomerNumber, parseReferenceFile } from "@/lib/import/customer-import-model";
import { PrismaReferenceTx } from "@/lib/import/customer-import-db";
import { readContext } from "@/lib/import/sales-reference-db";
import { REFERENCE_RECORD_SOURCE } from "@/lib/import/sales-reference";
import { rollbackBatch } from "@/lib/import/engine";
import { PrismaImportStore } from "@/lib/import/prisma-store";
import {
  fileIssueOf,
  FIRST_IMPORT_KIND,
  firstEntryView,
  planFirstImport,
  type FirstImportIssue,
  type FirstImportSummary,
  type FirstImportTotals,
  type FirstImportView,
  type UndoBlockerView,
} from "@/lib/import/first-import-model";
import type { EntityType } from "@/lib/import/types";

// Hệ thống → Nhập dữ liệu lần đầu, loại Khách hàng (OGS-206). Server-only; action đã kiểm quyền (actions/data-hub-import.ts);
// loadFirstImport tự kiểm requireSystemCeo (OGS-257 — chỉ CEO V6.3).
// Luồng lô (import_batch, kind "CUSTOMER"): Tải file → PENDING (Chờ xác nhận, lưu dòng đọc được + kết quả xem trước) → CEO xác nhận → DONE
// (Đã nhập) / Huỷ → CANCELLED. DONE → CEO hoàn tác → ROLLED_BACK (luật OGS-70 rollbackBatch: khách đã bị sửa / đã có dữ liệu gắn → chặn,
// liệt kê). Mỗi loại chỉ 1 lô DONE: khoá tư vấn "first-import:CUSTOMER" + kiểm trong transaction (+ index duy nhất trong DB). CEO xác nhận
// lô nào trước thì lô đó được nhập; các lô Chờ còn lại tự Huỷ (không thể nhập nữa). Khách tạo từ lô gắn id lô qua import_record (cùng cách
// OGS-92 — dùng chung khoá liên kết nên màn Nhập khách / Khách hàng cũng thấy "đã có").

const TX_OPTIONS = { timeout: 5 * 60_000, maxWait: 30_000 };

export class FirstImportError extends Error {
  constructor(public issue: FirstImportIssue) {
    super(issue.key);
    this.name = "FirstImportError";
  }
}

const lockKind = (tx: Prisma.TransactionClient) => tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`first-import:${FIRST_IMPORT_KIND}`}))`;

/** Space CRM nhận khách: space CRM tạo sớm nhất (V6.3 Clients gộp mọi space CRM — lô nhập vào space chính). */
export async function targetCrmSpace(): Promise<{ id: string; name: string } | null> {
  return db.space.findFirst({ where: { type: "CRM" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, name: true } });
}

async function nameOf(ids: readonly (string | null | undefined)[]): Promise<Map<string, string>> {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  if (!list.length) return new Map();
  const users = await db.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true, username: true } });
  return new Map(users.map((u) => [u.id, u.name || u.username]));
}

async function doneBatch(tx: Prisma.TransactionClient | typeof db) {
  return tx.importBatch.findFirst({ where: { kind: FIRST_IMPORT_KIND, status: "DONE" }, select: { id: true, code: true, confirmedAt: true, confirmedById: true, createdBy: true } });
}

async function alreadyImportedIssue(b: { confirmedAt: Date | null; confirmedById: string | null; createdBy: string }): Promise<FirstImportIssue> {
  const names = await nameOf([b.confirmedById]);
  return { key: "alreadyImported", vars: { time: b.confirmedAt?.toISOString() ?? "", name: (b.confirmedById && names.get(b.confirmedById)) || b.createdBy } };
}

/** Tải file: đọc + xem trước (đọc OS, không ghi khách) → tạo lô Chờ xác nhận. Đã có lô Đã nhập → chặn. File sai mẫu → lỗi, không tạo lô. */
export async function createPendingBatch(input: { fileName: string; buf: Uint8Array; fileHash: string; userId: string; userName: string; now: Date }): Promise<{ code: string; totals: FirstImportTotals }> {
  const space = await targetCrmSpace();
  if (!space) throw new FirstImportError({ key: "noCrmSpace" });
  const read = parseReferenceFile(input.fileName, input.buf);
  if (read.error) throw new FirstImportError(fileIssueOf(read.error));
  if (read.rows.length === 0) throw new FirstImportError({ key: "fileNoRows" });
  const plan = planFirstImport(read.rows, await readContext(db, space.id));
  return db.$transaction(async (tx) => {
    await lockKind(tx);
    const done = await doneBatch(tx);
    if (done) throw new FirstImportError(await alreadyImportedIssue(done));
    const prefix = batchCodePrefix(input.now);
    await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`import-batch:${prefix}`}))`;
    const existing = await tx.importBatch.findMany({ where: { code: { startsWith: prefix } }, select: { code: true } });
    const code = formatBatchCode(input.now, nextBatchSeq(existing.map((e) => e.code), input.now));
    const summary: FirstImportSummary = {
      kind: FIRST_IMPORT_KIND,
      spaceId: space.id,
      rows: read.rows,
      entries: plan.entries.map(firstEntryView),
      totals: plan.totals,
      uploadedById: input.userId,
    };
    await tx.importBatch.create({
      data: {
        code, sources: [REFERENCE_RECORD_SOURCE], status: "PENDING", startedAt: input.now, createdBy: input.userName.slice(0, 120),
        kind: FIRST_IMPORT_KIND, spaceId: space.id, fileName: input.fileName.slice(0, 255), fileHash: input.fileHash,
        summary: summary as unknown as Prisma.InputJsonValue,
      },
      select: { id: true },
    });
    return { code, totals: plan.totals };
  }, TX_OPTIONS);
}

async function lockBatch(tx: Prisma.TransactionClient, code: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "import_batch" WHERE "code" = ${code} AND "kind" = ${FIRST_IMPORT_KIND} FOR UPDATE`;
  if (!rows[0]) throw new FirstImportError({ key: "notFound", vars: { code } });
  const b = await tx.importBatch.findUniqueOrThrow({ where: { id: rows[0].id }, select: { id: true, code: true, status: true, spaceId: true, summary: true } });
  return { ...b, summary: b.summary as unknown as FirstImportSummary };
}

/**
 * CEO xác nhận: 1 transaction — khoá loại → chưa có lô Đã nhập → khoá lô (phải Chờ xác nhận) → khoá + đọc lại OS → phân loại lại dòng
 * đã lưu → tạo khách cho dòng hợp lệ (mã = Customer_ID) + đầu mối chính → liên kết dòng ↔ khách (id lô) → chụp dấu → bộ đếm CUS → lô
 * Đã nhập; lô Chờ khác cùng loại → Đã huỷ. Lỗi bất kỳ → không ghi gì.
 */
export async function confirmBatch(code: string, user: { id: string; now: Date }): Promise<{ created: number; skipped: number }> {
  return db.$transaction(async (tx) => {
    await lockKind(tx);
    const done = await doneBatch(tx);
    if (done) throw new FirstImportError(await alreadyImportedIssue(done));
    const batch = await lockBatch(tx, code);
    if (batch.status !== "PENDING") throw new FirstImportError({ key: "notPending", vars: { code } });
    const spaceId = batch.summary.spaceId;
    const rtx = new PrismaReferenceTx(tx);
    const plan = planFirstImport(batch.summary.rows, await rtx.lockAndReadContext(spaceId));
    const valid = plan.entries.filter((e) => e.valid && e.data);
    if (!valid.length) throw new FirstImportError({ key: "nothingValid" });
    await rtx.retireDeadRecords(spaceId, valid.map((e) => e.data!.code), user.now);
    const records: { code: string; entityType: EntityType; entityId: string }[] = [];
    for (const e of valid) {
      const d = e.data!;
      const customerId = await rtx.createCustomer({ spaceId, createdById: user.id, ...d });
      records.push({ code: d.code, entityType: "CUSTOMER", entityId: customerId });
      if (d.contactName) records.push({ code: d.code, entityType: "CUSTOMER_CONTACT", entityId: await rtx.createPrimaryContact(customerId, d.contactName) });
    }
    await rtx.addRecords(batch.id, spaceId, records);
    await rtx.sealRecords(batch.id);
    const max = maxCustomerNumber(valid.map((e) => e.data!.code));
    if (max > 0) await rtx.raiseCustomerCounter(spaceId, max);
    const summary: FirstImportSummary = { ...batch.summary, entries: plan.entries.map(firstEntryView), totals: plan.totals, created: valid.length };
    await tx.importBatch.update({
      where: { id: batch.id },
      data: { status: "DONE", finishedAt: user.now, confirmedById: user.id, confirmedAt: user.now, summary: summary as unknown as Prisma.InputJsonValue },
    });
    // Lô Chờ khác cùng loại không bao giờ nhập được nữa (đã có lô Đã nhập) → Đã huỷ.
    const others = await tx.importBatch.findMany({ where: { kind: FIRST_IMPORT_KIND, status: "PENDING", id: { not: batch.id } }, select: { id: true, summary: true } });
    for (const o of others) {
      const s = { ...(o.summary as unknown as FirstImportSummary), autoCancelled: true, cancelledById: null };
      await tx.importBatch.update({ where: { id: o.id }, data: { status: "CANCELLED", finishedAt: user.now, summary: s as unknown as Prisma.InputJsonValue } });
    }
    return { created: valid.length, skipped: plan.totals.invalid };
  }, TX_OPTIONS);
}

/** Huỷ lô Chờ xác nhận. */
export async function cancelBatch(code: string, user: { id: string; now: Date }): Promise<void> {
  await db.$transaction(async (tx) => {
    const batch = await lockBatch(tx, code);
    if (batch.status !== "PENDING") throw new FirstImportError({ key: "notPending", vars: { code } });
    const summary: FirstImportSummary = { ...batch.summary, cancelledById: user.id };
    await tx.importBatch.update({ where: { id: batch.id }, data: { status: "CANCELLED", finishedAt: user.now, summary: summary as unknown as Prisma.InputJsonValue } });
  });
}

/** CEO hoàn tác lô Đã nhập (luật OGS-70): khách đã bị sửa / có dữ liệu gắn (dự án, hợp đồng…) → chặn, liệt kê, không xoá gì. */
export async function undoBatch(code: string, user: { id: string; now: Date }): Promise<{ ok: true; deleted: number } | { ok: false; issue: FirstImportIssue; blockers: UndoBlockerView[] }> {
  const batch = await db.importBatch.findFirst({ where: { code, kind: FIRST_IMPORT_KIND }, select: { status: true, summary: true } });
  if (!batch) return { ok: false, issue: { key: "notFound", vars: { code } }, blockers: [] };
  if (batch.status === "ROLLED_BACK") return { ok: false, issue: { key: "alreadyUndone", vars: { code } }, blockers: [] };
  if (batch.status !== "DONE") return { ok: false, issue: { key: "notImported", vars: { code } }, blockers: [] };
  let r;
  try {
    r = await rollbackBatch(new PrismaImportStore(db), code, user.now, user.id);
  } catch (err) {
    if (err instanceof Error && err.message === "Lô đã hoàn tác") return { ok: false, issue: { key: "alreadyUndone", vars: { code } }, blockers: [] };
    throw err;
  }
  if (r.ok) return { ok: true, deleted: r.deleted.CUSTOMER ?? 0 };
  const entries = (batch.summary as unknown as FirstImportSummary | null)?.entries ?? [];
  const nameByCode = new Map(entries.map((e) => [e.code, e.name]));
  const byCode = new Map<string, UndoBlockerView>();
  for (const b of r.blockers) {
    const edited = /bị sửa/.test(b.reason);
    const detail = edited ? "edited" : b.reason.replace(/^.*trỏ tới:\s*/, "");
    const cur = byCode.get(b.sourceKey);
    if (cur) cur.detail = `${cur.detail}; ${detail}`;
    else byCode.set(b.sourceKey, { code: b.sourceKey, name: nameByCode.get(b.sourceKey) ?? "", detail });
  }
  const blockers = [...byCode.values()];
  return { ok: false, issue: blockers.length ? { key: "undoBlocked", vars: { count: blockers.length } } : { key: "undoFailed" }, blockers };
}

// ---------- Màn hình ----------

/** Trạng thái tab: lô Đã nhập (nếu có) + các lô Chờ xác nhận (mới nhất trước). */
export async function loadFirstImport(): Promise<FirstImportView> {
  await requireSystemCeo();
  const [space, done, pending] = await Promise.all([
    targetCrmSpace(),
    db.importBatch.findFirst({
      where: { kind: FIRST_IMPORT_KIND, status: "DONE" },
      select: { code: true, fileName: true, confirmedAt: true, confirmedById: true, createdBy: true, summary: true },
    }),
    db.importBatch.findMany({
      where: { kind: FIRST_IMPORT_KIND, status: "PENDING" },
      orderBy: { startedAt: "desc" },
      take: 20,
      select: { code: true, fileName: true, startedAt: true, createdBy: true, summary: true },
    }),
  ]);
  const names = await nameOf([done?.confirmedById]);
  const ds = done?.summary as unknown as FirstImportSummary | null;
  return {
    space,
    imported: done
      ? {
          code: done.code,
          fileName: done.fileName ?? "",
          at: done.confirmedAt?.toISOString() ?? "",
          by: (done.confirmedById && names.get(done.confirmedById)) || done.createdBy,
          totals: ds?.totals ?? { rows: 0, valid: 0, invalid: 0 },
          created: ds?.created ?? 0,
        }
      : null,
    pending: pending.map((b) => {
      const s = b.summary as unknown as FirstImportSummary | null;
      return {
        code: b.code,
        fileName: b.fileName ?? "",
        uploadedAt: b.startedAt.toISOString(),
        uploadedBy: b.createdBy,
        totals: s?.totals ?? { rows: 0, valid: 0, invalid: 0 },
        entries: s?.entries ?? [],
      };
    }),
  };
}

/** Lỗi unique (index import_batch_first_import_done_uq) khi 2 lô cùng lúc lọt khoá → coi như "đã nhập". */
export function isDoneUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002";
}
