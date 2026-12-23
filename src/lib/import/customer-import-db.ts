// ReferenceStore trên DB thật (Prisma) — màn Nhập khách (OGS-92). Đọc OS + khoá: dùng lại của OGS-91 (sales-reference-db.ts).
// Chỉ gọi từ server action đã kiểm Admin (src/actions/crm-customer-import.ts). Ghi khách như OGS-70 (prisma-store.ts): mã giữ nguyên
// theo file, tên chuẩn hoá, trạng thái hồ sơ mặc định; bộ đếm crm_code_counter chỉ tăng (GREATEST). Lô / liên kết dòng: bảng import_batch / import_record có sẵn —
// lô ghi thêm loại "CUSTOMERS_ONLY", space, tên file, mã băm file, người / lúc xác nhận (OGS-92).

import { Prisma, type PrismaClient } from "@prisma/client";
import { defaultProfileStatusId } from "@/lib/crm/customer-catalog-model";
import { normalizeCustomerName } from "@/lib/crm/customer-name";
import { CUSTOMER_CODE_KEY } from "@/lib/crm/codes";
import { batchCodePrefix, formatBatchCode, nextBatchSeq } from "@/lib/import/import-model";
import type { ReferenceContext } from "@/lib/import/customer-import-model";
import { lockAndReadContext, readContext } from "@/lib/import/sales-reference-db";
import { REFERENCE_RECORD_SOURCE, referenceRecordSheet, type NewBatchInput, type ReferenceStore, type ReferenceTx } from "@/lib/import/customer-import";
import { CUSTOMER_IMPORT_KIND, type CustomerImportSummary } from "@/lib/import/customer-import-view";

type Tx = Prisma.TransactionClient;

const TX_OPTIONS = { timeout: 5 * 60_000, maxWait: 30_000 };

export class PrismaCustomerImportStore implements ReferenceStore {
  constructor(private db: PrismaClient) {}

  readContext(spaceId: string): Promise<ReferenceContext> {
    return readContext(this.db, spaceId);
  }

  transaction<T>(fn: (tx: ReferenceTx) => Promise<T>): Promise<T> {
    return this.db.$transaction((tx) => fn(new PrismaReferenceTx(tx)), TX_OPTIONS);
  }
}

/** Dùng lại ở Nhập dữ liệu lần đầu (OGS-206 — first-import-db.ts): ghi khách / đầu mối / liên kết dòng / chụp dấu / bộ đếm CUS. */
export class PrismaReferenceTx implements ReferenceTx {
  constructor(private tx: Tx) {}
  private profileStatus: string | null | undefined;

  lockAndReadContext(spaceId: string): Promise<ReferenceContext> {
    return lockAndReadContext(this.tx, spaceId);
  }

  async createBatch(input: NewBatchInput): Promise<{ id: string; code: string }> {
    // Cấp mã lô trong transaction: khoá theo ngày rồi lấy số kế tiếp (không thử lại bằng bắt lỗi trùng — lỗi làm hỏng transaction).
    const prefix = batchCodePrefix(input.now);
    await this.tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`import-batch:${prefix}`}))`;
    const existing = await this.tx.importBatch.findMany({ where: { code: { startsWith: prefix } }, select: { code: true } });
    const code = formatBatchCode(input.now, nextBatchSeq(existing.map((e) => e.code), input.now));
    return this.tx.importBatch.create({
      data: {
        code, sources: [REFERENCE_RECORD_SOURCE], status: "RUNNING", startedAt: input.now, createdBy: input.confirmedByName.slice(0, 120),
        kind: CUSTOMER_IMPORT_KIND, spaceId: input.spaceId, fileName: input.fileName.slice(0, 255), fileHash: input.fileHash,
        confirmedById: input.confirmedById, confirmedAt: input.now,
      },
      select: { id: true, code: true },
    });
  }

  async retireDeadRecords(spaceId: string, codes: readonly string[], now: Date): Promise<void> {
    // Chỉ gọi cho mã KHÔNG có khách trên OS (mã có khách → Bỏ qua) → liên kết còn hiệu lực của mã đó đã trỏ vào khách bị xoá tay.
    if (!codes.length) return;
    await this.tx.importRecord.updateMany({
      where: { source: REFERENCE_RECORD_SOURCE, sheet: referenceRecordSheet(spaceId), sourceKey: { in: [...codes] }, rolledBackAt: null },
      data: { rolledBackAt: now },
    });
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

  async createPrimaryContact(customerId: string, fullName: string): Promise<string> {
    const c = await this.tx.crmCustomerContact.create({ data: { customerId, fullName: fullName.slice(0, 200), isPrimary: true }, select: { id: true } });
    return c.id;
  }

  async addRecords(batchId: string, spaceId: string, records: readonly { code: string; entityType: string; entityId: string }[]): Promise<void> {
    if (!records.length) return;
    await this.tx.importRecord.createMany({
      data: records.map((r) => ({
        batchId, source: REFERENCE_RECORD_SOURCE, sheet: referenceRecordSheet(spaceId), sourceKey: r.code, entityType: r.entityType, entityId: r.entityId,
      })),
    });
  }

  async sealRecords(batchId: string): Promise<void> {
    // Cùng công thức với prisma-store.ts (OGS-70) — hoàn tác so lại md5 để biết bản ghi đã bị sửa sau khi nhập.
    await this.tx.$executeRaw`
      UPDATE "import_record" r SET "rowHash" = md5(row_to_json(t)::text) FROM "crm_customer" t
      WHERE t."id" = r."entityId" AND r."batchId" = ${batchId} AND r."entityType" = 'CUSTOMER'`;
    await this.tx.$executeRaw`
      UPDATE "import_record" r SET "rowHash" = md5(row_to_json(t)::text) FROM "crm_customer_contact" t
      WHERE t."id" = r."entityId" AND r."batchId" = ${batchId} AND r."entityType" = 'CUSTOMER_CONTACT'`;
  }

  async raiseCustomerCounter(spaceId: string, value: number): Promise<void> {
    await this.tx.$executeRaw`
      INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt") VALUES (${spaceId}, ${CUSTOMER_CODE_KEY}, ${value}, now())
      ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = GREATEST("crm_code_counter"."value", EXCLUDED."value"), "updatedAt" = now()`;
  }

  async finishBatch(batchId: string, summary: CustomerImportSummary, now: Date): Promise<void> {
    await this.tx.importBatch.update({
      where: { id: batchId },
      data: { status: "DONE", finishedAt: now, summary: summary as unknown as Prisma.InputJsonValue },
    });
  }
}
