// ProjectImportStore trên DB thật (Prisma) — màn Nhập dự án (OGS-112). Chỉ gọi từ server action đã kiểm Admin (src/actions/project-import.ts).
// Không "server-only": test DB (project-import.db.test.ts) chạy bằng tsx ngoài Next.
// Chỉ tạo dự án (space_project) + liên kết khách–dự án (crm_customer_project). KHÔNG tạo / sửa khách, không tạo deal, không tạo nhóm chat /
// thư mục Bộ nhớ / người tham gia (thư mục Bộ nhớ tự tạo khi mở dự án lần đầu — PO chấp nhận, để hoàn tác cả lô gọn).
// Bộ đếm crm_code_counter (space, "PRJ"): khoá dòng ngay đầu transaction (dự án tạo tay cùng lúc phải chờ → không trùng mã), cuối lô đẩy
// lên GREATEST(hiện tại, số lớn nhất vừa nhập) — không bao giờ hạ (cùng bộ đếm với src/lib/projects/project-code.ts).

import { Prisma, type PrismaClient } from "@prisma/client";
import { humanUserWhere } from "@/lib/system-users";
import { batchCodePrefix, formatBatchCode, nextBatchSeq } from "@/lib/import/import-model";
import { PROJECT_CODE_KEY } from "@/lib/projects/project-code-model";
import { entityHashSql } from "@/lib/import/prisma-store";
import type { ProjectImportContext } from "@/lib/import/project-import-model";
import {
  PROJECT_RECORD_SOURCE,
  ProjectImportError,
  projectRecordSheet,
  type NewProjectBatchInput,
  type ProjectImportStore,
  type ProjectImportTx,
} from "@/lib/import/project-import";
import { PROJECT_IMPORT_KIND, type ProjectImportSummary } from "@/lib/import/project-import-view";
import type { EntityType } from "@/lib/import/types";

type Tx = Prisma.TransactionClient;

const TX_OPTIONS = { timeout: 5 * 60_000, maxWait: 30_000 };

/** Đọc OS cho bộ phân loại. Thứ tự cố định (có id phá hoà) để cùng dữ liệu → cùng kết quả (so mã băm xem trước ↔ bấm Nhập). */
export async function readProjectContext(db: Tx | PrismaClient, spaceId: string, crmSpaceId: string): Promise<ProjectImportContext> {
  const crm = await db.space.findUnique({ where: { id: crmSpaceId }, select: { id: true, key: true, name: true, type: true } });
  if (!crm || crm.type !== "CRM") throw new ProjectImportError({ key: "step1.needCrm" });
  const [projects, customers, services, users, members] = await Promise.all([
    db.spaceProject.findMany({
      where: { spaceId, projectCode: { not: null } },
      select: { id: true, projectCode: true, name: true, isInternal: true },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    db.crmCustomer.findMany({ where: { spaceId: crm.id }, select: { id: true, code: true, name: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }),
    db.crmServiceCategory.findMany({ where: { spaceId: crm.id }, select: { id: true, name: true, active: true }, orderBy: [{ order: "asc" }, { id: "asc" }] }),
    db.user.findMany({ where: { ...humanUserWhere(), locked: false }, select: { id: true, username: true, name: true }, orderBy: [{ username: "asc" }, { id: "asc" }] }),
    db.spaceMember.findMany({ where: { spaceId }, select: { userId: true } }),
  ]);
  const memberIds = new Set(members.map((m) => m.userId));
  return {
    crmSpace: { id: crm.id, label: `${crm.key} – ${crm.name}` },
    projects: projects.map((p) => ({ ...p, projectCode: p.projectCode as string })),
    customers,
    services,
    users: users.map((u) => ({ ...u, isMember: memberIds.has(u.id) })),
  };
}

export class PrismaProjectImportStore implements ProjectImportStore {
  constructor(private db: PrismaClient) {}

  readContext(spaceId: string, crmSpaceId: string): Promise<ProjectImportContext> {
    return readProjectContext(this.db, spaceId, crmSpaceId);
  }

  transaction<T>(fn: (tx: ProjectImportTx) => Promise<T>): Promise<T> {
    return this.db.$transaction((tx) => fn(new PrismaProjectImportTx(tx)), TX_OPTIONS);
  }
}

class PrismaProjectImportTx implements ProjectImportTx {
  constructor(private tx: Tx) {}

  async lockAndReadContext(spaceId: string, crmSpaceId: string): Promise<ProjectImportContext> {
    // 2 lượt nhập cùng lúc → lượt sau chờ rồi thấy mã đã có (Lỗi "đã có trên OS").
    await this.tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`project-import:${spaceId}`}))`;
    // Khoá dòng bộ đếm PRJ (tạo nếu chưa có, giá trị = số PRJ lớn nhất hiện có — như nextProjectCode): "Tạo dự án" cùng lúc chờ tới khi lô xong.
    const pattern = `^${PROJECT_CODE_KEY}[0-9]+$`;
    await this.tx.$queryRaw`
      INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt")
      VALUES (
        ${spaceId}, ${PROJECT_CODE_KEY},
        COALESCE((SELECT MAX(CAST(substr("projectCode", ${PROJECT_CODE_KEY.length + 1}::int) AS BIGINT))::int FROM "space_project"
                  WHERE "spaceId" = ${spaceId} AND "projectCode" ~ ${pattern}), 0),
        now()
      )
      ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = "crm_code_counter"."value"
      RETURNING "value"`;
    return readProjectContext(this.tx, spaceId, crmSpaceId);
  }

  async createBatch(input: NewProjectBatchInput): Promise<{ id: string; code: string }> {
    // Cấp mã lô trong transaction: khoá theo ngày rồi lấy số kế tiếp (như màn Nhập khách).
    const prefix = batchCodePrefix(input.now);
    await this.tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(hashtext(${`import-batch:${prefix}`}))`;
    const existing = await this.tx.importBatch.findMany({ where: { code: { startsWith: prefix } }, select: { code: true } });
    const code = formatBatchCode(input.now, nextBatchSeq(existing.map((e) => e.code), input.now));
    return this.tx.importBatch.create({
      data: {
        code, sources: [PROJECT_RECORD_SOURCE], status: "RUNNING", startedAt: input.now, createdBy: input.confirmedByName.slice(0, 120),
        kind: PROJECT_IMPORT_KIND, spaceId: input.spaceId, fileName: input.fileName.slice(0, 255), fileHash: input.fileHash,
        confirmedById: input.confirmedById, confirmedAt: input.now,
      },
      select: { id: true, code: true },
    });
  }

  async retireDeadRecords(spaceId: string, codes: readonly string[], now: Date): Promise<void> {
    // Chỉ gọi khi mọi mã CHƯA có dự án trên OS (có → Lỗi) → liên kết còn hiệu lực của mã đó đã trỏ vào dự án bị xoá tay.
    if (!codes.length) return;
    await this.tx.importRecord.updateMany({
      where: { source: PROJECT_RECORD_SOURCE, sheet: projectRecordSheet(spaceId), sourceKey: { in: [...codes] }, rolledBackAt: null },
      data: { rolledBackAt: now },
    });
  }

  async createProject(input: Parameters<ProjectImportTx["createProject"]>[0]): Promise<string> {
    const p = await this.tx.spaceProject.create({
      data: {
        spaceId: input.spaceId,
        name: input.name,
        projectCode: input.projectCode,
        // Ngày trống, trạng thái mặc định (PENDING — "Chưa check-in"), chế độ xem mặc định: nguồn không có.
        startDate: null,
        endDate: null,
        ownerId: input.ownerId,
        serviceCategoryId: input.serviceCategoryId,
        isInternal: false,
        createdById: input.createdById,
        crmCustomerLinks: { create: { customerId: input.customerId, createdById: input.createdById } },
      },
      select: { id: true },
    });
    return p.id;
  }

  async addRecords(batchId: string, spaceId: string, records: readonly { code: string; entityType: EntityType; entityId: string }[]): Promise<void> {
    if (!records.length) return;
    await this.tx.importRecord.createMany({
      data: records.map((r) => ({
        batchId, source: PROJECT_RECORD_SOURCE, sheet: projectRecordSheet(spaceId), sourceKey: r.code, entityType: r.entityType, entityId: r.entityId,
      })),
    });
  }

  async sealRecords(batchId: string): Promise<void> {
    // Cùng công thức với hoàn tác (prisma-store.ts entityHashSql) — so lại để biết bản ghi đã bị sửa sau khi nhập.
    for (const type of ["PROJECT", "PROJECT_CUSTOMER"] as const) {
      const recs = await this.tx.importRecord.findMany({ where: { batchId, entityType: type }, select: { id: true, entityId: true } });
      if (!recs.length) continue;
      const rows = await this.tx.$queryRawUnsafe<{ id: string; hash: string }[]>(entityHashSql(type), recs.map((r) => r.entityId));
      const hashOf = new Map(rows.map((r) => [r.id, r.hash]));
      for (const r of recs) {
        await this.tx.importRecord.update({ where: { id: r.id }, data: { rowHash: hashOf.get(r.entityId) ?? null } });
      }
    }
  }

  async readBack(projectIds: readonly string[]) {
    const rows = await this.tx.spaceProject.findMany({
      where: { id: { in: [...projectIds] } },
      select: { projectCode: true, serviceCategoryId: true, ownerId: true, crmCustomerLinks: { select: { customerId: true } } },
    });
    return rows.map((r) => ({ projectCode: r.projectCode, serviceCategoryId: r.serviceCategoryId, ownerId: r.ownerId, customerIds: r.crmCustomerLinks.map((l) => l.customerId) }));
  }

  async raiseProjectCounter(spaceId: string, value: number): Promise<number> {
    const rows = await this.tx.$queryRaw<{ value: number }[]>`
      INSERT INTO "crm_code_counter" ("spaceId", "key", "value", "updatedAt") VALUES (${spaceId}, ${PROJECT_CODE_KEY}, ${value}, now())
      ON CONFLICT ("spaceId", "key") DO UPDATE SET "value" = GREATEST("crm_code_counter"."value", EXCLUDED."value"), "updatedAt" = now()
      RETURNING "value"`;
    return Number(rows[0].value);
  }

  async finishBatch(batchId: string, summary: ProjectImportSummary, now: Date): Promise<void> {
    await this.tx.importBatch.update({
      where: { id: batchId },
      data: { status: "DONE", finishedAt: now, summary: summary as unknown as Prisma.InputJsonValue },
    });
  }
}
