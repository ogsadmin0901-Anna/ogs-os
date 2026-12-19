// DataFixStore trên DB thật (PostgreSQL qua Prisma) cho lệnh `npm run data:v63` (OGS-182). Không "server-only": chạy bằng tsx ngoài Next.
// - Xem trước: transaction READ ONLY — Postgres từ chối mọi lệnh ghi, kể cả nếu câu đề xuất có lỗi.
// - Áp / hoàn tác: 1 transaction, khoá cả lượt (advisory lock) + khoá dòng (FOR UPDATE). Tên bảng / cột / kiểu chỉ lấy từ
//   data-fix-conversions.ts (FieldSpec), giá trị luôn truyền bằng tham số.

import { Prisma, type PrismaClient } from "@prisma/client";
import { batchCodePrefix, formatBatchCode, nextBatchSeq } from "@/lib/import/import-model";
import { DATA_FIX_ENTITY, DATA_FIX_KIND, DATA_FIX_SOURCE, type CurrentValue, type DataFixSummary } from "@/lib/import/data-fix-model";
import type { DataFixConversion, FieldSpec } from "@/lib/import/data-fix-conversions";
import type { DataFixBatch, DataFixReader, DataFixStore, DataFixTx, ProposalSqlRow } from "@/lib/import/data-fix";

type Tx = Prisma.TransactionClient;

const TX_OPTIONS = { timeout: 30 * 60_000, maxWait: 60_000 };

/** Tên bảng / cột từ FieldSpec → đặt trong ngoặc kép an toàn. */
const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;
/** Kiểu Postgres từ FieldSpec: enum có ngoặc kép ("FinRevenueType") hoặc kiểu dựng sẵn chữ thường (text, integer…). */
function typeOf(pgType: string): string {
  if (/^"[A-Za-z0-9_]+"$/.test(pgType) || /^[a-z][a-z0-9 ]*$/.test(pgType)) return pgType;
  throw new Error(`Kiểu cột lạ trong danh sách chuyển dữ liệu: ${pgType}`);
}

class Reader implements DataFixReader {
  constructor(private tx: Tx) {}

  async hasColumn(table: string, column: string): Promise<boolean> {
    const rows = await this.tx.$queryRaw<{ ok: number }[]>`
      SELECT 1 AS "ok" FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = ${table} AND column_name = ${column}`;
    return rows.length > 0;
  }

  async propose(conv: DataFixConversion, beforePush = false): Promise<ProposalSqlRow[]> {
    const sql = beforePush ? conv.proposalSqlBeforePush : conv.proposalSql;
    if (!sql) throw new Error(`Lần chuyển ${conv.key} không có câu đề xuất khi DB chưa có cột`);
    const rows = await this.tx.$queryRawUnsafe<ProposalSqlRow[]>(sql);
    return rows.map((r) => ({ id: String(r.id), code: r.code ?? null, old: r.old ?? null, new: r.new ?? null, note: r.note ?? null }));
  }
}

class WriteTx implements DataFixTx {
  constructor(private tx: Tx) {}

  async lockRun(): Promise<void> {
    await this.tx.$queryRaw`SELECT 1 AS "ok" FROM pg_advisory_xact_lock(hashtext('ogs-data-fix-v63'))`;
  }

  async lockValues(field: FieldSpec, ids: readonly string[]): Promise<Map<string, CurrentValue>> {
    if (!ids.length) return new Map();
    const code = field.codeColumn ? `t.${ident(field.codeColumn)}::text` : "NULL::text";
    const rows = await this.tx.$queryRawUnsafe<{ id: string; code: string | null; value: string | null }[]>(
      `SELECT t."id"::text AS "id", ${code} AS "code", t.${ident(field.column)}::text AS "value"
         FROM ${ident(field.table)} t WHERE t."id" = ANY($1::text[]) FOR UPDATE`,
      [...ids],
    );
    return new Map(rows.map((r) => [r.id, { code: r.code, value: r.value }]));
  }

  async setValue(field: FieldSpec, id: string, value: string | null): Promise<void> {
    const n = await this.tx.$executeRawUnsafe(
      `UPDATE ${ident(field.table)} SET ${ident(field.column)} = $1::${typeOf(field.pgType)} WHERE "id" = $2`,
      value,
      id,
    );
    if (n !== 1) throw new Error(`Không ghi được ${field.table}.${field.column} của ${id}`);
  }

  async countRows(table: string): Promise<number> {
    const rows = await this.tx.$queryRawUnsafe<{ n: bigint | number }[]>(`SELECT count(*) AS "n" FROM ${ident(table)}`);
    return Number(rows[0]?.n ?? 0);
  }

  async createBatch(input: Parameters<DataFixTx["createBatch"]>[0]): Promise<{ id: string; code: string }> {
    // Đã giữ advisory lock của lượt chuyển; lệnh import khác cùng ngày có thể tranh mã → lỗi trùng thì cả transaction huỷ, chạy lại.
    const existing = await this.tx.importBatch.findMany({ where: { code: { startsWith: batchCodePrefix(input.now) } }, select: { code: true } });
    const code = formatBatchCode(input.now, nextBatchSeq(existing.map((e) => e.code), input.now));
    const summary: DataFixSummary = { ...input.summary, code };
    const b = await this.tx.importBatch.create({
      data: {
        code,
        sources: [DATA_FIX_SOURCE],
        status: "DONE",
        startedAt: input.now,
        finishedAt: input.now,
        createdBy: input.runBy.slice(0, 120),
        kind: DATA_FIX_KIND,
        fileName: input.fileName.slice(0, 255),
        fileHash: input.fileHash,
        confirmedAt: input.approvedAt,
        summary: summary as unknown as Prisma.InputJsonValue,
      },
      select: { id: true, code: true },
    });
    return b;
  }

  async addRecords(batchId: string, records: readonly { sheet: string; sourceKey: string; entityId: string }[]): Promise<void> {
    if (!records.length) return;
    await this.tx.importRecord.createMany({
      data: records.map((r) => ({ batchId, source: DATA_FIX_SOURCE, entityType: DATA_FIX_ENTITY, sheet: r.sheet, sourceKey: r.sourceKey, entityId: r.entityId })),
    });
  }

  async lockBatch(batchId: string): Promise<string | null> {
    const rows = await this.tx.$queryRaw<{ status: string }[]>`SELECT "status"::text AS "status" FROM "import_batch" WHERE "id" = ${batchId} FOR UPDATE`;
    return rows[0]?.status ?? null;
  }

  async markRolledBack(batchId: string, now: Date, summary: DataFixSummary): Promise<void> {
    await this.tx.importRecord.updateMany({ where: { batchId, rolledBackAt: null }, data: { rolledBackAt: now } });
    await this.tx.importBatch.update({
      where: { id: batchId },
      data: { status: "ROLLED_BACK", rolledBackAt: now, summary: summary as unknown as Prisma.InputJsonValue },
    });
  }

  async audit(entry: { action: string; entityId: string; after: unknown }): Promise<void> {
    await this.tx.auditLog.create({
      data: { actorId: null, action: entry.action, entityType: "import_batch", entityId: entry.entityId, after: entry.after as Prisma.InputJsonValue },
    });
  }
}

export class PrismaDataFixStore implements DataFixStore {
  constructor(private db: PrismaClient) {}

  async readOnly<T>(fn: (r: DataFixReader) => Promise<T>): Promise<T> {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
      return fn(new Reader(tx));
    }, TX_OPTIONS);
  }

  async transaction<T>(fn: (tx: DataFixTx) => Promise<T>): Promise<T> {
    return this.db.$transaction((tx) => fn(new WriteTx(tx)), TX_OPTIONS);
  }

  async findBatch(code: string): Promise<DataFixBatch | null> {
    const b = await this.db.importBatch.findUnique({ where: { code }, select: { id: true, code: true, kind: true, status: true, summary: true } });
    if (!b) return null;
    return { id: b.id, code: b.code, kind: b.kind, status: b.status, summary: b.kind === DATA_FIX_KIND ? (b.summary as unknown as DataFixSummary) : null };
  }
}
