// ReferenceStore trên DB thật (Prisma) — luồng nhập khách từ SALES Sheet (OGS-91). Chỉ gọi từ server action đã kiểm Admin hệ thống
// (src/actions/crm-sales-sheet-import.ts). Ghi khách như OGS-70 (prisma-store.ts): mã giữ nguyên theo Sheet, tên chuẩn hoá, trạng thái
// hồ sơ mặc định; bộ đếm crm_code_counter chỉ tăng (GREATEST). Lô / liên kết dòng: bảng import_batch / import_record có sẵn.

import { Prisma, type PrismaClient } from "@prisma/client";
import { defaultProfileStatusId } from "@/lib/crm/customer-catalog-model";
import { lockCustomerNames } from "@/lib/crm/customer-name-db";
import { normalizeCustomerName } from "@/lib/crm/customer-name";
import { CUSTOMER_CODE_KEY } from "@/lib/crm/codes";
import { DEFAULT_LEAD_SOURCES, LEAD_SOURCE_PALETTE } from "@/lib/crm/lead-sources";
import { humanUserWhere } from "@/lib/system-users";
import { batchCodePrefix, formatBatchCode, nextBatchSeq } from "@/lib/import/import-model";
import type { ReferenceContext } from "@/lib/import/sales-reference-model";
import { REFERENCE_RECORD_SOURCE, referenceRecordSheet, type ReferenceStore, type ReferenceTx } from "@/lib/import/sales-reference";
import type { ReferenceBatchSummary } from "@/lib/import/sales-reference-view";

type Tx = Prisma.TransactionClient;

const TX_OPTIONS = { timeout: 5 * 60_000, maxWait: 30_000 };

/**
 * Đọc OS cho bộ phân loại (dùng chung với màn Nhập khách OGS-92 — customer-import-db.ts). Thứ tự cố định (có id phá hoà) để cùng dữ liệu
 * → cùng kết quả (OGS-92 so mã băm kết quả lúc xem trước với lúc bấm Nhập).
 */
export async function readContext(db: Tx | PrismaClient, spaceId: string): Promise<ReferenceContext> {
  const [customers, users, members, industries, leadSources] = await Promise.all([
    db.crmCustomer.findMany({ where: { spaceId }, select: { id: true, code: true, name: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    db.user.findMany({ where: { ...humanUserWhere(), locked: false }, select: { id: true, username: true, name: true }, orderBy: { username: "asc" } }),
    db.spaceMember.findMany({ where: { spaceId }, select: { userId: true } }),
    db.crmIndustry.findMany({ where: { spaceId }, select: { id: true, name: true, active: true }, orderBy: [{ order: "asc" }, { id: "asc" }] }),
    db.crmLeadSource.findMany({ where: { spaceId }, select: { id: true, name: true, active: true }, orderBy: [{ order: "asc" }, { id: "asc" }] }),
  ]);
  const memberIds = new Set(members.map((m) => m.userId));
  return { customers, users: users.map((u) => ({ ...u, isMember: memberIds.has(u.id) })), industries, leadSources };
}

/**
 * Khoá tới hết transaction rồi đọc OS. Cùng khoá với form Thêm khách / nhập Excel (trùng tên); thêm khoá riêng của luồng nhập từ SALES
 * Sheet (chung cho màn OGS-91 và màn Nhập khách OGS-92): 2 lượt nhập cùng lúc → lượt sau chờ rồi thấy khách đã có.
 */
export async function lockAndReadContext(tx: Tx, spaceId: string): Promise<ReferenceContext> {
  await lockCustomerNames(tx, spaceId);
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`crm-sales-reference:${spaceId}`}))`;
  return readContext(tx, spaceId);
}

export class PrismaReferenceStore implements ReferenceStore {
  constructor(private db: PrismaClient) {}

  readContext(spaceId: string): Promise<ReferenceContext> {
    return readContext(this.db, spaceId);
  }

  transaction<T>(fn: (tx: ReferenceTx) => Promise<T>): Promise<T> {
    return this.db.$transaction((tx) => fn(new PrismaReferenceTx(tx)), TX_OPTIONS);
  }
}

class PrismaReferenceTx implements ReferenceTx {
  constructor(private tx: Tx) {}
  private profileStatus: string | null | undefined;

  lockAndReadContext(spaceId: string): Promise<ReferenceContext> {
    return lockAndReadContext(this.tx, spaceId);
  }

  async addLeadSources(spaceId: string, names: readonly string[]): Promise<string[]> {
    const max = await this.tx.crmLeadSource.aggregate({ where: { spaceId }, _max: { order: true } });
    let order = (max._max.order ?? -1) + 1;
    const added: string[] = [];
    for (const name of names) {
      const color = DEFAULT_LEAD_SOURCES.find((s) => s.name === name)?.color ?? LEAD_SOURCE_PALETTE[0];
      const r = await this.tx.crmLeadSource.createMany({ data: [{ spaceId, name, color, order: order++ }], skipDuplicates: true });
      if (r.count) added.push(name);
    }
    return added;
  }

  async createBatch(input: { createdBy: string; now: Date }): Promise<{ id: string; code: string }> {
    // Cấp mã lô trong transaction: khoá theo ngày rồi lấy số kế tiếp (không thử lại bằng bắt lỗi trùng — lỗi làm hỏng transaction).
    const prefix = batchCodePrefix(input.now);
    await this.tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`import-batch:${prefix}`}))`;
    const existing = await this.tx.importBatch.findMany({ where: { code: { startsWith: prefix } }, select: { code: true } });
    const code = formatBatchCode(input.now, nextBatchSeq(existing.map((e) => e.code), input.now));
    const b = await this.tx.importBatch.create({
      data: { code, sources: [REFERENCE_RECORD_SOURCE], status: "RUNNING", startedAt: input.now, createdBy: input.createdBy.slice(0, 120) },
      select: { id: true, code: true },
    });
    return b;
  }

  async retireDeadRecords(spaceId: string, codes: readonly string[], now: Date): Promise<void> {
    if (!codes.length) return;
    const recs = await this.tx.importRecord.findMany({
      where: { source: REFERENCE_RECORD_SOURCE, sheet: referenceRecordSheet(spaceId), entityType: "CUSTOMER", sourceKey: { in: [...codes] }, rolledBackAt: null },
      select: { id: true, entityId: true },
    });
    if (!recs.length) return;
    const alive = new Set(
      (await this.tx.crmCustomer.findMany({ where: { id: { in: recs.map((r) => r.entityId) } }, select: { id: true } })).map((c) => c.id),
    );
    const dead = recs.filter((r) => !alive.has(r.entityId)).map((r) => r.id);
    if (dead.length) await this.tx.importRecord.updateMany({ where: { id: { in: dead } }, data: { rolledBackAt: now } });
  }

  private async defaultProfileStatus(spaceId: string): Promise<string | null> {
    if (this.profileStatus === undefined) {
      const statuses = await this.tx.crmProfileStatus.findMany({ where: { spaceId }, select: { id: true, name: true, active: true }, orderBy: [{ order: "asc" }, { name: "asc" }] });
      this.profileStatus = defaultProfileStatusId(statuses);
    }
    return this.profileStatus;
  }

  async createCustomer(input: Parameters<ReferenceTx["createCustomer"]>[0]): Promise<string> {
    const c = await this.tx.crmCustomer.create({
      data: {
        spaceId: input.spaceId,
        code: input.code,
        legacyCode: null,
        name: input.name,
        normalizedName: normalizeCustomerName(input.name),
        profileStatusId: await this.defaultProfileStatus(input.spaceId),
        industryId: input.industryId,
        leadSourceId: input.leadSourceId,
        ownerId: input.ownerId,
        createdById: input.createdById,
      },
      select: { id: true },
    });
    return c.id;
  }

  async createPrimaryContact(customerId: string, fullName: string): Promise<void> {
    await this.tx.crmCustomerContact.create({ data: { customerId, fullName: fullName.slice(0, 200), isPrimary: true } });
  }

  async addRecords(batchId: string, spaceId: string, records: readonly { code: string; customerId: string }[]): Promise<void> {
    if (!records.length) return;
    await this.tx.importRecord.createMany({
      data: records.map((r) => ({
        batchId, source: REFERENCE_RECORD_SOURCE, sheet: referenceRecordSheet(spaceId), sourceKey: r.code, entityType: "CUSTOMER", entityId: r.customerId,
      })),
    });
  }

  async sealRecords(batchId: string): Promise<void> {
    await this.tx.$executeRaw`
      UPDATE "import_record" r SET "rowHash" = md5(row_to_json(t)::text) FROM "crm_customer" t
      WHERE t."id" = r."entityId" AND r."batchId" = ${batchId} AND r."entityType" = 'CUSTOMER'`;
  }

  async raiseCustomerCounter(spaceId: string, value: number): Promise<void> {
    await this.tx.$executeRaw`
      INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt") VALUES (${spaceId}, ${CUSTOMER_CODE_KEY}, ${value}, now())
      ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = GREATEST("crm_code_counter"."value", EXCLUDED."value"), "updatedAt" = now()`;
  }

  async finishBatch(batchId: string, summary: ReferenceBatchSummary, now: Date): Promise<void> {
    await this.tx.importBatch.update({
      where: { id: batchId },
      data: { status: "DONE", finishedAt: now, summary: summary as unknown as Prisma.InputJsonValue },
    });
  }
}
