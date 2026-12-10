// ImportStore trên DB thật (PostgreSQL qua Prisma) — dùng cho lệnh npm run import:legacy / import:rollback (OGS-70).
// Không "server-only": chạy bằng tsx ngoài Next. Client Prisma do script tạo và truyền vào.
//
// Ghi khách / deal theo đúng cách nhập Sale Funnel (src/actions/crm-deal-import.ts): khoá số việc theo space, khoá tên khách,
// trạng thái hồ sơ mặc định, Deal Status theo stage, mốc lead theo ngày trong file. Mã giữ nguyên theo Sheet; bộ đếm
// crm_code_counter đẩy lên số lớn nhất đã nhập (không bao giờ lùi).
// Hoàn tác: khoá các dòng của lô (FOR UPDATE), so md5 nội dung với lúc nhập, tra MỌI khoá ngoại trỏ vào các bảng đó (đọc từ
// pg_constraint — bảng mới thêm sau này cũng được kiểm) → có chặn thì không xoá gì.

import { Prisma, type PrismaClient } from "@prisma/client";
import { defaultProfileStatusId } from "@/lib/crm/customer-catalog-model";
import { lockCustomerNames } from "@/lib/crm/customer-name-db";
import { normalizeCustomerName } from "@/lib/crm/customer-name";
import { importMilestones } from "@/lib/crm/deal-import";
import { humanUserWhere } from "@/lib/system-users";
import { vnDateFromYMD } from "@/lib/vn-time";
import { batchCodePrefix, formatBatchCode, nextBatchSeq } from "@/lib/import/import-model";
import {
  ROLLBACK_ORDER,
  type BatchRow,
  type CrmSpaceRef,
  type ImportStore,
  type ImportTx,
  type RollbackBlocker,
  type RollbackOutcome,
  type StagePhase,
} from "@/lib/import/store";
import type { BatchStatus, BatchSummary, EntityType, SourceKey } from "@/lib/import/types";

type Tx = Prisma.TransactionClient;

/** Bảng DB của từng loại bản ghi (danh sách cố định — chỉ những tên này được ghép vào câu SQL). */
export const ENTITY_TABLE: Record<EntityType, string> = {
  CUSTOMER: "crm_customer",
  CUSTOMER_CONTACT: "crm_customer_contact",
  DEAL: "work_item",
  EMPLOYEE: "hr_employee",
  EMPLOYEE_CONTRACT: "hr_employee_contract",
  PROJECT: "space_project",
  PROJECT_CUSTOMER: "crm_customer_project",
};

/**
 * Cột mà ImportRecord.entityId trỏ tới — mặc định "id". Bảng nối không có cột id (crm_customer_project, khoá 2 cột) → entityId = id dự án:
 * dấu nội dung (md5) tính trên MỌI dòng nối của dự án đó (thêm / bớt khách sau khi nhập → khác dấu → chặn hoàn tác), hoàn tác xoá theo cột này.
 */
export const ENTITY_KEY: Partial<Record<EntityType, string>> = { PROJECT_CUSTOMER: "projectId" };

/**
 * Câu SQL (cố định, không có dữ liệu người dùng) cho dấu nội dung các bản ghi `ids` ($1) của 1 loại: trả (id, hash). Bảng có cột id: md5 của
 * dòng; bảng nối: md5 các dòng cùng khoá (sắp theo nội dung) — 1 dòng thì trùng công thức md5(row_to_json(t)::text).
 */
export function entityHashSql(type: EntityType): string {
  const table = ident(ENTITY_TABLE[type]);
  const key = ident(ENTITY_KEY[type] ?? "id");
  return `SELECT t.${key}::text AS "id", md5(string_agg(row_to_json(t)::text, '|' ORDER BY row_to_json(t)::text)) AS "hash"
            FROM ${table} t WHERE t.${key} = ANY($1::text[]) GROUP BY 1`;
}

/** Tên bảng / cột lấy từ catalog Postgres → đặt trong ngoặc kép an toàn. */
const ident = (name: string) => `"${name.replace(/"/g, '""')}"`;

const TX_OPTIONS = { timeout: 30 * 60_000, maxWait: 60_000 };

const ymdOf = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

function toBatchRow(b: {
  id: string; code: string; sources: string[]; status: BatchStatus; startedAt: Date; finishedAt: Date | null;
  rolledBackAt: Date | null; createdBy: string; summary: Prisma.JsonValue | null; kind?: string | null; spaceId?: string | null;
}): BatchRow {
  return {
    id: b.id, code: b.code, sources: b.sources, status: b.status, startedAt: b.startedAt, finishedAt: b.finishedAt,
    rolledBackAt: b.rolledBackAt, createdBy: b.createdBy, kind: b.kind ?? null, spaceId: b.spaceId ?? null,
    summary: (b.summary as unknown as BatchSummary | null) ?? null,
  };
}

export class PrismaImportStore implements ImportStore {
  constructor(private db: PrismaClient) {}

  async resolveCrmSpace(ref: string | null): Promise<CrmSpaceRef | string> {
    const spaces = await this.db.space.findMany({
      where: { type: "CRM", ...(ref ? { OR: [{ id: ref }, { key: { equals: ref, mode: "insensitive" } }] } : {}) },
      select: { id: true, key: true, name: true },
    });
    if (spaces.length !== 1) {
      if (ref) return `không có space CRM "${ref}"`;
      return spaces.length === 0 ? "chưa có space CRM nào" : `có ${spaces.length} space CRM (${spaces.map((s) => s.key).join(", ")}) — chọn bằng --crm-space <key>`;
    }
    const space = spaces[0];
    const dealType = await this.db.workItemType.findFirst({ where: { spaceId: space.id, name: "Deal" }, select: { id: true } });
    if (!dealType) return `space ${space.key} chưa có loại work item "Deal"`;
    return { spaceId: space.id, label: `${space.key} – ${space.name}`, dealTypeId: dealType.id };
  }

  async createBatch(input: { sources: readonly SourceKey[]; createdBy: string; now: Date }): Promise<BatchRow> {
    for (let attempt = 0; attempt < 20; attempt++) {
      const existing = await this.db.importBatch.findMany({ where: { code: { startsWith: batchCodePrefix(input.now) } }, select: { code: true } });
      const code = formatBatchCode(input.now, nextBatchSeq(existing.map((e) => e.code), input.now) + attempt);
      try {
        const b = await this.db.importBatch.create({
          data: { code, sources: [...input.sources], status: "RUNNING", startedAt: input.now, createdBy: input.createdBy.slice(0, 120) },
        });
        return toBatchRow(b);
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
        throw err;
      }
    }
    throw new Error("Không cấp được mã lô — thử lại");
  }

  async updateBatch(id: string, patch: { status: BatchStatus; finishedAt?: Date | null; rolledBackAt?: Date | null; summary?: BatchSummary }): Promise<void> {
    await this.db.importBatch.update({
      where: { id },
      data: {
        status: patch.status,
        ...(patch.finishedAt !== undefined ? { finishedAt: patch.finishedAt } : {}),
        ...(patch.rolledBackAt !== undefined ? { rolledBackAt: patch.rolledBackAt } : {}),
        ...(patch.summary !== undefined ? { summary: patch.summary as unknown as Prisma.InputJsonValue } : {}),
      },
    });
  }

  async findBatch(code: string): Promise<BatchRow | null> {
    const b = await this.db.importBatch.findUnique({ where: { code } });
    return b ? toBatchRow(b) : null;
  }

  async transaction<T>(fn: (tx: ImportTx) => Promise<T>): Promise<T> {
    return this.db.$transaction((tx) => fn(new PrismaImportTx(tx)), TX_OPTIONS);
  }

  async rollback(batchId: string, now: Date, by: string | null = null): Promise<RollbackOutcome> {
    return this.db.$transaction(async (tx) => {
      // Khoá lô: 2 lệnh hoàn tác cùng lúc → lệnh sau chờ rồi thấy lô đã hoàn tác.
      const locked = await tx.$queryRaw<{ status: string }[]>`SELECT "status"::text AS "status" FROM "import_batch" WHERE "id" = ${batchId} FOR UPDATE`;
      if (locked[0]?.status === "ROLLED_BACK") throw new Error("Lô đã hoàn tác");
      const recs = await tx.importRecord.findMany({
        where: { batchId, rolledBackAt: null },
        select: { entityType: true, entityId: true, source: true, sheet: true, sourceKey: true, rowHash: true },
      });
      const byType = new Map<EntityType, typeof recs>();
      for (const r of recs) {
        const t = r.entityType as EntityType;
        if (!ENTITY_TABLE[t]) throw new Error(`Loại bản ghi lạ trong lô: ${r.entityType}`);
        byType.set(t, [...(byType.get(t) ?? []), r]);
      }
      const allIds = recs.map((r) => r.entityId);
      const blockers: RollbackBlocker[] = [];
      let alreadyGone = 0;

      // Bảng nối của lô (không có cột id): dòng nối của chính lô không tính là "dữ liệu ngoài lô trỏ tới".
      const batchLinks = new Map<string, { column: string; ids: string[] }>();
      for (const [type, list] of byType) {
        const key = ENTITY_KEY[type];
        if (key) batchLinks.set(ENTITY_TABLE[type], { column: key, ids: list.map((r) => r.entityId) });
      }

      for (const [type, list] of byType) {
        const table = ident(ENTITY_TABLE[type]);
        const key = ident(ENTITY_KEY[type] ?? "id");
        const ids = list.map((r) => r.entityId);
        // Khoá dòng rồi tính md5 nội dung hiện tại (cùng công thức với sealRecords).
        await tx.$queryRawUnsafe(`SELECT 1 AS "ok" FROM ${table} t WHERE t.${key} = ANY($1::text[]) FOR UPDATE`, ids);
        const rows = await tx.$queryRawUnsafe<{ id: string; hash: string }[]>(entityHashSql(type), ids);
        const hashOf = new Map(rows.map((r) => [r.id, r.hash]));
        for (const r of list) {
          const base = { entityType: type, entityId: r.entityId, source: r.source, sheet: r.sheet, sourceKey: r.sourceKey };
          const h = hashOf.get(r.entityId);
          if (h === undefined) alreadyGone++;
          else if (h !== r.rowHash) blockers.push({ ...base, reason: "Đã bị sửa sau khi import" });
        }
        for (const ref of await outsideRefs(tx, ENTITY_TABLE[type], ids, allIds, batchLinks)) {
          const r = list.find((x) => x.entityId === ref.target)!;
          blockers.push({
            entityType: type, entityId: r.entityId, source: r.source, sheet: r.sheet, sourceKey: r.sourceKey,
            reason: `Đang được dữ liệu ngoài lô trỏ tới: ${ref.table}.${ref.column} (${ref.count} dòng)`,
          });
        }
      }
      if (blockers.length) return { blockers, deleted: {}, alreadyGone: 0 };

      const deleted: Partial<Record<EntityType, number>> = {};
      for (const type of ROLLBACK_ORDER) {
        const ids = (byType.get(type) ?? []).map((r) => r.entityId);
        if (!ids.length) continue;
        const n = await tx.$executeRawUnsafe(`DELETE FROM ${ident(ENTITY_TABLE[type])} WHERE ${ident(ENTITY_KEY[type] ?? "id")} = ANY($1::text[])`, ids);
        if (n) deleted[type] = n;
      }
      await tx.importRecord.updateMany({ where: { batchId, rolledBackAt: null }, data: { rolledBackAt: now } });
      await tx.importBatch.update({ where: { id: batchId }, data: { status: "ROLLED_BACK", rolledBackAt: now, rolledBackById: by } });
      return { blockers: [], deleted, alreadyGone };
    }, TX_OPTIONS);
  }
}

/**
 * Dòng NGOÀI lô đang trỏ (khoá ngoại 1 cột) tới các bản ghi `ids` của bảng `table`. Dòng có cột "id" nằm trong `batchIds` (bản ghi
 * cùng lô, vd deal của khách cùng lô) không tính; bảng nối không có cột id thì bỏ dòng nối của lô (`batchLinks`: bảng → cột khoá + giá
 * trị — OGS-112). Đọc khoá ngoại từ pg_constraint nên bảng thêm sau này cũng được kiểm.
 */
async function outsideRefs(
  tx: Tx,
  table: string,
  ids: readonly string[],
  batchIds: readonly string[],
  batchLinks: ReadonlyMap<string, { column: string; ids: readonly string[] }> = new Map(),
): Promise<{ table: string; column: string; target: string; count: number }[]> {
  const fks = await tx.$queryRaw<{ tbl: string; col: string; hasId: boolean }[]>`
    SELECT cl.relname AS "tbl", att.attname AS "col",
           EXISTS (SELECT 1 FROM pg_attribute a2 WHERE a2.attrelid = cl.oid AND a2.attname = 'id' AND NOT a2.attisdropped) AS "hasId"
    FROM pg_constraint c
    JOIN pg_class cl ON cl.oid = c.conrelid
    JOIN pg_class rcl ON rcl.oid = c.confrelid
    JOIN pg_namespace n ON n.oid = rcl.relnamespace
    JOIN pg_attribute att ON att.attrelid = c.conrelid AND att.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND rcl.relname = ${table} AND n.nspname = current_schema() AND array_length(c.conkey, 1) = 1`;
  const out: { table: string; column: string; target: string; count: number }[] = [];
  for (const fk of fks) {
    const col = ident(fk.col);
    const link = fk.hasId ? undefined : batchLinks.get(fk.tbl);
    const sql = fk.hasId
      ? `SELECT t.${col}::text AS "target", count(*)::int AS "count" FROM ${ident(fk.tbl)} t
           WHERE t.${col} = ANY($1::text[]) AND NOT (t."id"::text = ANY($2::text[])) GROUP BY 1`
      : link
        ? `SELECT t.${col}::text AS "target", count(*)::int AS "count" FROM ${ident(fk.tbl)} t
           WHERE t.${col} = ANY($1::text[]) AND NOT (t.${ident(link.column)}::text = ANY($2::text[])) GROUP BY 1`
        : `SELECT t.${col}::text AS "target", count(*)::int AS "count" FROM ${ident(fk.tbl)} t
           WHERE t.${col} = ANY($1::text[]) AND cardinality($2::text[]) >= 0 GROUP BY 1`;
    const rows = await tx.$queryRawUnsafe<{ target: string; count: number }[]>(sql, ids, link ? [...link.ids] : batchIds);
    for (const r of rows) out.push({ table: fk.tbl, column: fk.col, target: r.target, count: Number(r.count) });
  }
  return out;
}

class PrismaImportTx implements ImportTx {
  constructor(private tx: Tx) {}
  private counters: { spaceId: string; taskNumber: number; backlogOrder: number } | null = null;
  private profileStatus = new Map<string, string | null>();

  async activeKeys(source: SourceKey, sheet: string, entityType: EntityType): Promise<Map<string, string>> {
    const rows = await this.tx.importRecord.findMany({ where: { source, sheet, entityType, rolledBackAt: null }, select: { sourceKey: true, entityId: true } });
    return new Map(rows.map((r) => [r.sourceKey, r.entityId]));
  }

  async addRecords(batchId: string, records: readonly { source: SourceKey; sheet: string; sourceKey: string; entityType: EntityType; entityId: string }[]): Promise<void> {
    if (records.length) await this.tx.importRecord.createMany({ data: records.map((r) => ({ ...r, batchId })) });
  }

  async sealRecords(batchId: string, source: SourceKey): Promise<void> {
    for (const [type, table] of Object.entries(ENTITY_TABLE)) {
      if (ENTITY_KEY[type as EntityType]) continue; // bảng nối — lệnh OGS-70 không tạo loại này (màn Nhập dự án tự chụp dấu)
      await this.tx.$executeRawUnsafe(
        `UPDATE "import_record" r SET "rowHash" = md5(row_to_json(t)::text) FROM ${ident(table)} t
           WHERE t."id" = r."entityId" AND r."batchId" = $1 AND r."source" = $2 AND r."entityType" = $3`,
        batchId, source, type,
      );
    }
  }

  async salesContext(space: CrmSpaceRef) {
    const sid = space.spaceId;
    // Cùng khoá với form Thêm khách / nhập Excel (trùng tên) và tạo việc (số việc theo space) — giữ tới hết transaction.
    await lockCustomerNames(this.tx, sid);
    await this.tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`task-number:${sid}`}))`;
    const [stages, members, customers, deals] = await Promise.all([
      this.tx.crmPipelineStage.findMany({ where: { spaceId: sid }, select: { id: true, name: true, phase: true }, orderBy: { order: "asc" } }),
      this.tx.spaceMember.findMany({ where: { spaceId: sid, user: humanUserWhere() }, select: { user: { select: { id: true, username: true, name: true } } } }),
      this.tx.crmCustomer.findMany({ where: { spaceId: sid }, select: { id: true, code: true, name: true } }),
      this.tx.workItem.findMany({ where: { spaceId: sid, dealCode: { not: null } }, select: { dealCode: true } }),
    ]);
    return {
      stages: stages.map((s) => ({ ...s, phase: s.phase as StagePhase })),
      // Bảng User không có email — ghép người phụ trách theo username / tên.
      members: members.map((m) => ({ id: m.user.id, username: m.user.username, email: null, name: m.user.name })),
      customers,
      dealCodes: deals.map((d) => d.dealCode as string),
    };
  }

  private async defaultProfileStatus(spaceId: string): Promise<string | null> {
    if (!this.profileStatus.has(spaceId)) {
      const statuses = await this.tx.crmProfileStatus.findMany({ where: { spaceId }, select: { id: true, name: true, active: true }, orderBy: [{ order: "asc" }, { name: "asc" }] });
      this.profileStatus.set(spaceId, defaultProfileStatusId(statuses));
    }
    return this.profileStatus.get(spaceId) ?? null;
  }

  async createCustomer(input: Parameters<ImportTx["createCustomer"]>[0]): Promise<string> {
    const c = await this.tx.crmCustomer.create({
      data: {
        spaceId: input.spaceId, code: input.code, name: input.name, normalizedName: normalizeCustomerName(input.name),
        profileStatusId: await this.defaultProfileStatus(input.spaceId),
        phone: input.phone, email: input.email, company: input.company, address: input.address, province: input.province,
        ownerId: input.ownerId,
      },
      select: { id: true },
    });
    return c.id;
  }

  async createDeal(input: Parameters<ImportTx["createDeal"]>[0]): Promise<string> {
    const sid = input.spaceId;
    if (this.counters?.spaceId !== sid) {
      const [maxItem, maxSub, maxOrder] = await Promise.all([
        this.tx.workItem.aggregate({ where: { spaceId: sid }, _max: { taskNumber: true } }),
        this.tx.subtask.aggregate({ where: { workItem: { spaceId: sid } }, _max: { taskNumber: true } }),
        this.tx.workItem.aggregate({ _max: { backlogOrder: true } }),
      ]);
      this.counters = {
        spaceId: sid,
        taskNumber: Math.max(maxItem._max.taskNumber ?? 0, maxSub._max.taskNumber ?? 0),
        backlogOrder: maxOrder._max.backlogOrder ?? 0,
      };
    }
    const now = new Date();
    const d = await this.tx.workItem.create({
      data: {
        spaceId: sid, typeId: input.dealTypeId, taskNumber: ++this.counters.taskNumber, backlogOrder: ++this.counters.backlogOrder,
        title: input.title, description: input.description, intake: "ACCEPTED", currency: "VND",
        dealCode: input.code, dealValue: input.value, customerId: input.customerId,
        stageId: input.stageId, stageChangedAt: now, lossReason: input.lossReason,
        status: input.phase === "WON" ? "DONE" : "TODO",
        leadById: input.ownerId, ownerId: input.ownerId, assigneeId: input.ownerId,
        leadDate: vnDateFromYMD(input.leadDate),
        ...importMilestones(input.phase, { leadDate: input.leadDate, depositDate: null, setupDate: null }),
      },
      select: { id: true },
    });
    return d.id;
  }

  async raiseCounter(spaceId: string, key: "CUS" | "DEAL", value: number): Promise<void> {
    await this.tx.$executeRaw`
      INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt") VALUES (${spaceId}, ${key}, ${value}, now())
      ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = GREATEST("crm_code_counter"."value", EXCLUDED."value"), "updatedAt" = now()`;
  }

  async dealValues(ids: readonly string[]) {
    const rows = await this.tx.workItem.findMany({ where: { id: { in: [...ids] } }, select: { leadDate: true, dealValue: true } });
    return rows.map((r) => ({ leadDate: ymdOf(r.leadDate), value: r.dealValue == null ? null : Number(r.dealValue) }));
  }

  async hrContext() {
    const [departments, jobTitles, employees] = await Promise.all([
      this.tx.hrDepartment.findMany({ select: { id: true, name: true }, orderBy: { sortOrder: "asc" } }),
      this.tx.hrJobTitle.findMany({ select: { id: true, name: true } }),
      this.tx.employee.findMany({ select: { code: true, workEmail: true } }),
    ]);
    return { departments, jobTitles, employees };
  }

  async createEmployee(input: Parameters<ImportTx["createEmployee"]>[0]): Promise<string> {
    const e = await this.tx.employee.create({
      data: {
        code: input.code, fullName: input.fullName, workEmail: input.workEmail, departmentId: input.departmentId,
        jobTitleId: input.jobTitleId, status: input.status, startDate: input.startDate ? vnDateFromYMD(input.startDate) : null,
      },
      select: { id: true },
    });
    return e.id;
  }

  async createContract(input: Parameters<ImportTx["createContract"]>[0]): Promise<string> {
    const c = await this.tx.employeeContract.create({
      data: {
        employeeId: input.employeeId, type: input.type, number: input.number, note: input.note,
        startDate: vnDateFromYMD(input.startDate), endDate: input.endDate ? vnDateFromYMD(input.endDate) : null,
      },
      select: { id: true },
    });
    return c.id;
  }
}
