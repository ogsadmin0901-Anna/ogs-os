import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import { confirmProjects, previewProjects, ProjectImportError } from "@/lib/import/project-import";
import { PrismaProjectImportStore } from "@/lib/import/project-import-db";
import { rollbackBatch } from "@/lib/import/engine";
import { PrismaImportStore } from "@/lib/import/prisma-store";
import { referenceXlsx, SAMPLE_LINES, SAMPLE_SERVICES, sampleCustomers } from "@/lib/import/project-import-fixtures";
import { nextProjectCode } from "@/lib/projects/project-code-db";

// OGS-112 AC1–AC5 trên Postgres THẬT với dữ liệu GIẢ (không làm trên production): xung đột PRJ001 không ghi gì · mẫu không xung đột
// đối soát 21/21 · dự án tạo mới kế tiếp lấy PRJ022 · nhập lại bị chặn · PIC chưa là thành viên bị chặn · hoàn tác cả lô.
// Chỉ chạy khi có DB thử (đã prisma db push + prisma/sql/bootstrap.sql):
//   PROJECT_IMPORT_TEST_DATABASE_URL=postgresql://…/agt_x node --import tsx --test src/lib/import/project-import.db.test.ts
// Từ chối DB thật (tên bắt đầu bằng "ogs_os"). Dữ liệu tạo trong test có hậu tố riêng, xoá sau khi chạy.

const URL = process.env.PROJECT_IMPORT_TEST_DATABASE_URL;
const name = dbNameOf(URL) ?? "";
const skip = !URL ? "không có PROJECT_IMPORT_TEST_DATABASE_URL" : name.toLowerCase().startsWith(PROD_DB_NAME) ? `DB "${name}" là DB thật` : false;

const db = skip ? (null as unknown as PrismaClient) : new PrismaClient({ datasourceUrl: URL });
const TAG = Date.now().toString(36).slice(-5).toUpperCase();
const ids = { users: [] as string[], spaces: [] as string[], batches: [] as string[] };
let crmId = "";
let adminId = "";
let trangId = "";

async function space(type: "CRM" | "SCRUM", key: string) {
  const s = await db.space.create({ data: { name: `Test ${key}`, key: `${key}${TAG}`.slice(0, 10), type }, select: { id: true } });
  ids.spaces.push(s.id);
  return s.id;
}

async function addMember(spaceId: string, userId: string) {
  await db.spaceMember.create({ data: { spaceId, userId } });
}

const store = () => new PrismaProjectImportStore(db);
const file = referenceXlsx(SAMPLE_LINES);

async function run(spaceId: string, buf: Uint8Array = file) {
  const p = await previewProjects(store(), { spaceId, crmSpaceId: crmId, fileName: "SALES.xlsx", buf });
  assert.ok(p.ok);
  const confirm = () =>
    confirmProjects(store(), {
      spaceId, crmSpaceId: crmId, fileName: "SALES.xlsx", buf, expectedFileHash: p.preview.fileHash, expectedPlanHash: p.preview.planHash,
      confirmedById: adminId, confirmedByName: "Admin test", now: new Date(),
    });
  return { preview: p.preview, confirm };
}

/** Mã dự án tạo tay kế tiếp — gọi đúng hàm cấp mã của app trong 1 transaction rồi huỷ (không tạo gì, bộ đếm không đổi). */
async function peekNextCode(spaceId: string): Promise<string> {
  let code = "";
  await db.$transaction(async (tx) => {
    code = await nextProjectCode(tx, spaceId);
    throw new Error("rollback");
  }).catch((e: unknown) => { if (!(e instanceof Error && e.message === "rollback")) throw e; });
  return code;
}

const counterOf = async (spaceId: string) =>
  (await db.crmCodeCounter.findUnique({ where: { spaceId_key: { spaceId, key: "PRJ" } }, select: { value: true } }))?.value ?? null;

before(async () => {
  if (skip) return;
  const mk = async (username: string, fullName: string, role: "ADMIN" | "OPERATION" = "OPERATION") => {
    const u = await db.user.create({ data: { username: `${username}.${TAG}`.toLowerCase(), name: fullName, password: "x", role }, select: { id: true } });
    ids.users.push(u.id);
    return u.id;
  };
  adminId = await mk("admin.test", `Admin ${TAG}`, "ADMIN");
  trangId = await mk("trang.test", `Nguyễn Thu Trang`);
  crmId = await space("CRM", "C");
  await db.crmServiceCategory.createMany({ data: SAMPLE_SERVICES.map((n, i) => ({ spaceId: crmId, name: n, order: i })) });
  await db.crmCustomer.createMany({ data: sampleCustomers().map((c) => ({ spaceId: crmId, code: c.code, name: c.name })) });
});

after(async () => {
  if (skip) return;
  try {
    await db.importRecord.deleteMany({ where: { batch: { spaceId: { in: ids.spaces } } } });
    await db.importBatch.deleteMany({ where: { spaceId: { in: ids.spaces } } });
    await db.space.deleteMany({ where: { id: { in: ids.spaces } } });
    await db.user.deleteMany({ where: { id: { in: ids.users } } });
  } finally {
    await db.$disconnect();
  }
});

test("AC1: space đích có dự án nội bộ PRJ001 → xem trước báo xung đột PRJ001, bấm Nhập bị chặn, không ghi gì", { skip }, async () => {
  const target = await space("SCRUM", "A");
  await addMember(target, trangId);
  const internal = await db.spaceProject.create({ data: { spaceId: target, name: "OGS AI OS", projectCode: "PRJ001", isInternal: true }, select: { id: true, updatedAt: true } });
  const { preview, confirm } = await run(target);
  assert.equal(preview.totals.error, 1);
  assert.equal(preview.entries[0].reasons[0].key, "project.codeExistsInternal");
  await assert.rejects(confirm(), (e: unknown) => e instanceof ProjectImportError && e.issue.key === "step2.blocked");
  assert.equal(await db.spaceProject.count({ where: { spaceId: target } }), 1);
  assert.equal(await db.importBatch.count({ where: { spaceId: target } }), 0);
  const still = await db.spaceProject.findUniqueOrThrow({ where: { id: internal.id }, select: { projectCode: true, updatedAt: true } });
  assert.deepEqual(still, { projectCode: "PRJ001", updatedAt: internal.updatedAt });
});

test("AC2–AC4: mẫu không xung đột (dự án nội bộ đã là INT001) → 21/21, đúng khách / dịch vụ / PIC, kế tiếp PRJ022, nhập lại bị chặn, hoàn tác cả lô", { skip }, async () => {
  const target = await space("SCRUM", "B");
  await addMember(target, trangId);
  const internal = await db.spaceProject.create({ data: { spaceId: target, name: "OGS AI OS", projectCode: "INT001", isInternal: true }, select: { id: true } });
  const customersBefore = await db.crmCustomer.count({ where: { spaceId: crmId } });
  const dealsBefore = await db.workItem.count({ where: { spaceId: crmId } });

  const { confirm } = await run(target);
  const r = await confirm();
  ids.batches.push(r.code);
  assert.equal(r.created, 21);
  assert.deepEqual(r.reconcile, { expected: 21, matched: 21 });
  assert.equal(r.counterAfter, 21);

  // Đối soát độc lập: đọc lại từ DB.
  const rows = await db.spaceProject.findMany({
    where: { spaceId: target, isInternal: false },
    select: { projectCode: true, name: true, ownerId: true, status: true, startDate: true, endDate: true, serviceCategory: { select: { name: true } }, crmCustomerLinks: { select: { customer: { select: { code: true } } } } },
    orderBy: { projectCode: "asc" },
  });
  assert.equal(rows.length, 21);
  for (const [i, l] of SAMPLE_LINES.entries()) {
    const p = rows[i];
    assert.equal(p.projectCode, l[1]);
    assert.equal(p.name, `${l[2]} – ${l[4]}`);
    assert.equal(p.serviceCategory?.name, l[4]);
    assert.equal(p.ownerId, trangId);
    assert.deepEqual(p.crmCustomerLinks.map((x) => x.customer.code), [l[0]]);
    assert.equal(p.status, "PENDING");
    assert.equal(p.startDate, null);
    assert.equal(p.endDate, null);
  }
  // Bản ghi cũ còn nguyên, không sinh khách / deal mới.
  assert.equal((await db.spaceProject.findUniqueOrThrow({ where: { id: internal.id }, select: { projectCode: true } })).projectCode, "INT001");
  assert.equal(await db.crmCustomer.count({ where: { spaceId: crmId } }), customersBefore);
  assert.equal(await db.workItem.count({ where: { spaceId: crmId } }), dealsBefore);

  // AC3: dự án tạo mới tiếp theo lấy PRJ022.
  assert.equal(await counterOf(target), 21);
  assert.equal(await peekNextCode(target), "PRJ022");

  // AC4: nhập lại cùng file → mọi dòng trùng, bị chặn.
  const again = await run(target);
  assert.deepEqual(again.preview.totals, { rows: 21, create: 0, error: 21 });
  await assert.rejects(again.confirm(), (e: unknown) => e instanceof ProjectImportError && e.issue.key === "step2.blocked");
  assert.equal(await db.spaceProject.count({ where: { spaceId: target } }), 22);

  // Hoàn tác: dự án sửa sau khi nhập → chặn, không xoá gì.
  const prj5 = await db.spaceProject.findFirstOrThrow({ where: { spaceId: target, projectCode: "PRJ005" }, select: { id: true, name: true, updatedAt: true } });
  await db.spaceProject.update({ where: { id: prj5.id }, data: { name: "Đã sửa tay" } });
  const blocked = await rollbackBatch(new PrismaImportStore(db), r.code, new Date(), adminId);
  assert.equal(blocked.ok, false);
  assert.ok(!blocked.ok && blocked.blockers.some((b) => b.entityType === "PROJECT" && b.sourceKey === "PRJ005" && /bị sửa/.test(b.reason)));
  assert.equal(await db.spaceProject.count({ where: { spaceId: target } }), 22);
  // Trả lại đúng nội dung lúc nhập (cả updatedAt) để thử tiếp các ca sau.
  await db.$executeRaw`UPDATE "space_project" SET "name" = ${prj5.name}, "updatedAt" = ${prj5.updatedAt} WHERE "id" = ${prj5.id}`;

  // Hoàn tác: thêm khách thứ 2 vào 1 dự án của lô → liên kết đã đổi → chặn.
  const prj6 = await db.spaceProject.findFirstOrThrow({ where: { spaceId: target, projectCode: "PRJ006" }, select: { id: true } });
  const extra = await db.crmCustomer.findFirstOrThrow({ where: { spaceId: crmId, code: "CUS001" }, select: { id: true } });
  await db.crmCustomerProject.create({ data: { customerId: extra.id, projectId: prj6.id } });
  const blocked2 = await rollbackBatch(new PrismaImportStore(db), r.code, new Date(), adminId);
  assert.equal(blocked2.ok, false);
  assert.ok(!blocked2.ok && blocked2.blockers.some((b) => b.entityType === "PROJECT_CUSTOMER" && b.sourceKey === "PRJ006"));
  await db.crmCustomerProject.delete({ where: { customerId_projectId: { customerId: extra.id, projectId: prj6.id } } });

  // Hoàn tác được: xoá 21 dự án + 21 liên kết, khách giữ nguyên, dự án nội bộ giữ nguyên, bộ đếm không lùi.
  const undone = await rollbackBatch(new PrismaImportStore(db), r.code, new Date(), adminId);
  assert.ok(undone.ok, JSON.stringify(!undone.ok && undone.blockers));
  assert.equal(undone.ok && undone.deleted.PROJECT, 21);
  assert.equal(undone.ok && undone.deleted.PROJECT_CUSTOMER, 21);
  assert.equal(await db.spaceProject.count({ where: { spaceId: target } }), 1);
  assert.equal(await db.crmCustomer.count({ where: { spaceId: crmId } }), customersBefore);
  assert.equal(await counterOf(target), 21);

  // Sau hoàn tác nhập lại được (liên kết cũ đã hết hiệu lực).
  const third = await run(target);
  assert.equal(third.preview.totals.error, 0);
  const r3 = await third.confirm();
  assert.equal(r3.created, 21);
});

test("AC5: PIC chưa là thành viên space đích → xem trước Lỗi mọi dòng, bấm Nhập bị chặn, không ghi gì", { skip }, async () => {
  const target = await space("SCRUM", "D");
  const { preview, confirm } = await run(target);
  assert.equal(preview.totals.error, 21);
  assert.ok(preview.entries.every((e) => e.reasons.some((x) => x.key === "owner.notMember")));
  await assert.rejects(confirm(), (e: unknown) => e instanceof ProjectImportError && e.issue.key === "step2.blocked");
  assert.equal(await db.spaceProject.count({ where: { spaceId: target } }), 0);
  assert.equal(await counterOf(target), null);
});

test("2 lượt bấm Nhập cùng lúc → đúng 1 lượt ghi, lượt kia bị chặn (không trùng mã)", { skip }, async () => {
  const target = await space("SCRUM", "E");
  await addMember(target, trangId);
  const a = await run(target);
  const b = await run(target);
  const results = await Promise.allSettled([a.confirm(), b.confirm()]);
  assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
  const failed = results.find((x) => x.status === "rejected") as PromiseRejectedResult;
  assert.ok(failed.reason instanceof ProjectImportError);
  assert.equal(await db.spaceProject.count({ where: { spaceId: target } }), 21);
});
