import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import { AnnexError, ANNEX_MSG, preSignTaskWhere } from "./annex-model";
import {
  createAnnex,
  issueAnnexProject,
  issueContractProject,
  setAnnexSignedFile,
  setContractSignedFile,
  stepAnnex,
  updateAnnexDraft,
  type IssueHooks,
} from "./annex-store";

// OGS-177 trên Postgres THẬT với dữ liệu giả — AC2 (chưa có file ký → 422, không có PRJ), AC3 (cấp 2 lần, kể cả GỬI CÙNG LÚC → đúng
// 1 PRJ, lần 2 trả đúng PRJ đó), AC4 (hợp đồng không phụ lục), AC5 (việc trước ký vào PRJ, giữ mã việc; Status HĐ = Đang thực hiện),
// số phụ lục trùng → 409, sai trạng thái → 422.
// Chỉ chạy khi có DB thử (đã prisma db push + prisma/sql/2026-12-19-ogs177-annexes.sql):
//   ANNEX_TEST_DATABASE_URL=postgresql://…/agt_x node --import tsx --test src/lib/annexes/annex-store.db.test.ts
// Từ chối DB thật (tên bắt đầu bằng "ogs_os"). Dữ liệu thử mang hậu tố riêng, xoá sau khi chạy.

const URL = process.env.ANNEX_TEST_DATABASE_URL;
const name = dbNameOf(URL) ?? "";
const skip = !URL ? "không có ANNEX_TEST_DATABASE_URL" : name.toLowerCase().startsWith(PROD_DB_NAME) ? `DB "${name}" là DB thật` : false;

const db = skip ? (null as unknown as PrismaClient) : new PrismaClient({ datasourceUrl: URL });
const TAG = `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
const ids = { users: [] as string[], spaces: [] as string[] };
let financeId = "";
let ceoId = "";
let crmSpaceId = "";
let seq = 0;

const file = (n: string) => `https://drive.example.test/${n}.pdf`;
const statusOf = (err: unknown) => (err instanceof AnnexError ? err.httpStatus : null);

/**
 * Bản thử của móc máy chủ: tạo PRJ tối giản (chậm cố ý để 2 lượt chồng nhau) + gắn việc trước ký vào 1 Epic của PRJ — cùng điều kiện lọc
 * preSignTaskWhere như máy chủ.
 */
const hooks: IssueHooks = {
  createProject: async (tx, ctx) => {
    await new Promise((r) => setTimeout(r, 60));
    seq += 1;
    return tx.spaceProject.create({ data: { spaceId: ctx.customer.spaceId, name: ctx.projectName, projectCode: `T${TAG}${seq}`.slice(0, 20) }, select: { id: true } });
  },
  attachTasks: async (tx, ctx) => {
    const tasks = await tx.workItem.findMany({ where: preSignTaskWhere({ spaceId: ctx.customer.spaceId, customerId: ctx.customer.id, brandId: ctx.brand.id }), select: { id: true } });
    if (tasks.length === 0) return 0;
    const epic = await tx.workItem.create({ data: { title: ctx.projectName, spaceId: ctx.customer.spaceId, reporterId: ctx.userId } });
    await tx.spaceProjectEpic.create({ data: { workItemId: epic.id, projectId: ctx.projectId } });
    const moved = await tx.workItem.updateMany({ where: { id: { in: tasks.map((t) => t.id) }, parentId: null }, data: { parentId: epic.id } });
    return moved.count;
  },
};

async function makeBrand(label: string) {
  const customer = await db.crmCustomer.create({ data: { name: `ZZTEST Annex ${label} ${TAG}`, spaceId: crmSpaceId } });
  const brand = await db.customerBrand.create({ data: { customerId: customer.id, name: `Nhãn ${label}` } });
  return { customer, brand };
}

/** Phụ lục đi đúng luồng tới trạng thái mong muốn. */
async function annexAt(label: string, until: "DRAFT" | "SUBMITTED" | "CEO_APPROVED" | "SIGNED") {
  const { customer, brand } = await makeBrand(label);
  const a = await createAnnex(db, {
    number: `PL-${label}-${TAG}`,
    clientId: customer.id,
    brandId: brand.id,
    quoteId: null,
    sourceTaskId: null,
    finalFileUrl: file(`pl-${label}`),
    userId: financeId,
  });
  if (until !== "DRAFT") await stepAnnex(db, { annexId: a.id, action: "submit", userId: financeId });
  if (until === "CEO_APPROVED" || until === "SIGNED") await stepAnnex(db, { annexId: a.id, action: "ceo-approve", userId: ceoId });
  if (until === "SIGNED") await setAnnexSignedFile(db, { annexId: a.id, signedFileUrl: file(`ky-${label}`) });
  return { annex: a, customer, brand };
}

async function contract(label: string, projectId: string | null = null) {
  const cc = await db.finCostCenter.upsert({ where: { code: "ZZ1" }, create: { code: "ZZ1", name: "Thử" }, update: {}, select: { id: true } });
  return db.finContract.create({
    data: { code: `ZZ${TAG}${label}`.slice(0, 20), title: `HĐ ${label}`, status: "Đang review HD", billingFrequency: "Chưa nhập", costCenterId: cc.id, projectId },
  });
}

before(async () => {
  if (skip) return;
  const mk = async (label: string) => {
    const u = await db.user.create({ data: { name: `ZZTEST ${label} ${TAG}`, username: `zztest-annex-${label}-${TAG}`.toLowerCase(), password: "x" } });
    ids.users.push(u.id);
    return u.id;
  };
  financeId = await mk("finance");
  ceoId = await mk("ceo");
  const crm = await db.space.create({ data: { name: `ZZTEST CRM ${TAG}`, key: `A${TAG}`.slice(0, 10), type: "CRM" } });
  crmSpaceId = crm.id;
  ids.spaces.push(crm.id);
});

after(async () => {
  if (skip) return;
  await db.annex.deleteMany({ where: { createdById: { in: ids.users } } });
  await db.finContract.deleteMany({ where: { code: { startsWith: `ZZ${TAG}` } } });
  await db.workItem.deleteMany({ where: { spaceId: { in: ids.spaces } } });
  await db.crmCustomer.deleteMany({ where: { spaceId: { in: ids.spaces } } });
  await db.space.deleteMany({ where: { id: { in: ids.spaces } } });
  await db.user.deleteMany({ where: { id: { in: ids.users } } });
  await db.$disconnect();
});

test("Luồng phụ lục: số trùng → 409; duyệt khi chưa trình → 422; chỉ sửa khi Nháp; file ký chỉ sau CEO duyệt", { skip }, async () => {
  const { annex, customer, brand } = await annexAt("flow", "DRAFT");
  await assert.rejects(
    createAnnex(db, { number: annex.number, clientId: customer.id, brandId: brand.id, quoteId: null, sourceTaskId: null, finalFileUrl: null, userId: financeId }),
    (err) => statusOf(err) === 409 && (err as Error).message === ANNEX_MSG.numberTaken,
  );
  await assert.rejects(stepAnnex(db, { annexId: annex.id, action: "ceo-approve", userId: ceoId }), (err) => statusOf(err) === 422, "duyệt khi chưa trình");
  await assert.rejects(setAnnexSignedFile(db, { annexId: annex.id, signedFileUrl: file("x") }), (err) => statusOf(err) === 422);
  assert.equal((await stepAnnex(db, { annexId: annex.id, action: "submit", userId: financeId })).status, "SUBMITTED");
  await assert.rejects(updateAnnexDraft(db, { annexId: annex.id, patch: { number: "PL-khac" } }), (err) => statusOf(err) === 422, "đã trình → chỉ đọc");
  // Trigger chỉ đọc chặn cả đường ghi khác.
  await assert.rejects(db.annex.update({ where: { id: annex.id }, data: { finalFileUrl: file("lach") } }));
  const approved = await stepAnnex(db, { annexId: annex.id, action: "ceo-approve", userId: ceoId });
  assert.equal(approved.status, "CEO_APPROVED");
  assert.equal(approved.ceoApprovedBy?.id, ceoId);
  assert.ok(approved.ceoApprovedAt);
  const signed = await setAnnexSignedFile(db, { annexId: annex.id, signedFileUrl: file("ky") });
  assert.equal(signed.status, "SIGNED");
  assert.ok(signed.signedAt);
});

test("AC2: phụ lục chưa có file ký → issue-project 422, không có PRJ nào được tạo", { skip }, async () => {
  const { annex } = await annexAt("ac2", "CEO_APPROVED");
  await assert.rejects(
    issueAnnexProject(db, { annexId: annex.id, userId: financeId }, hooks),
    (err) => statusOf(err) === 422 && (err as Error).message === ANNEX_MSG.signedFileRequired,
  );
  assert.equal(await db.spaceProject.count({ where: { annexId: annex.id } }), 0);
  assert.equal((await db.annex.findUniqueOrThrow({ where: { id: annex.id } })).projectId, null);
});

test("AC3: phụ lục Đã ký — cấp 2 lần nối tiếp → 1 PRJ, lần 2 trả đúng PRJ đó; AC5: Status HĐ = Đang thực hiện, việc trước ký vào PRJ giữ mã", { skip }, async () => {
  const { annex, customer, brand } = await annexAt("ac3", "SIGNED");
  const task = await db.workItem.create({ data: { title: `Việc trước ký ${TAG}`, spaceId: crmSpaceId, reporterId: financeId, brandId: brand.id, taskNumber: 4242 } });
  await db.crmCustomerWorkItem.create({ data: { customerId: customer.id, workItemId: task.id, createdById: financeId } });
  const other = await makeBrand("ac3-khac");
  const foreign = await db.workItem.create({ data: { title: `Việc nhãn khác ${TAG}`, spaceId: crmSpaceId, reporterId: financeId, brandId: other.brand.id } });
  await db.crmCustomerWorkItem.create({ data: { customerId: other.customer.id, workItemId: foreign.id, createdById: financeId } });

  const first = await issueAnnexProject(db, { annexId: annex.id, userId: financeId }, hooks);
  assert.equal(first.created, true);
  assert.equal(first.attachedTasks, 1);
  const second = await issueAnnexProject(db, { annexId: annex.id, userId: financeId }, hooks);
  assert.deepEqual(second, { created: false, projectId: first.projectId, attachedTasks: 0 });
  assert.equal(await db.spaceProject.count({ where: { annexId: annex.id } }), 1);

  const project = await db.spaceProject.findUniqueOrThrow({ where: { id: first.projectId } });
  assert.equal(project.contractStatus, "Đang thực hiện");
  assert.equal(project.annexId, annex.id);
  assert.equal(project.brandId, brand.id, "OGS-218: PRJ lưu Nhãn của phụ lục");
  const a = await db.annex.findUniqueOrThrow({ where: { id: annex.id } });
  assert.equal(a.status, "PROJECT_ISSUED");
  assert.equal(a.projectId, first.projectId);
  const moved = await db.workItem.findUniqueOrThrow({ where: { id: task.id }, select: { taskNumber: true, parent: { select: { projectGroup: { select: { projectId: true } } } } } });
  assert.equal(moved.parent?.projectGroup?.projectId, first.projectId, "việc trước ký hiện trong PRJ");
  assert.equal(moved.taskNumber, 4242, "mã việc giữ nguyên");
  assert.equal((await db.workItem.findUniqueOrThrow({ where: { id: foreign.id } })).parentId, null, "việc của nhãn khác không bị gắn");
});

test("AC3: hai lần Cấp PRJ GỬI CÙNG LÚC → đúng 1 PRJ, cả hai trả cùng PRJ", { skip }, async () => {
  const { annex } = await annexAt("song", "SIGNED");
  const [r1, r2] = await Promise.all([
    issueAnnexProject(db, { annexId: annex.id, userId: financeId }, hooks),
    issueAnnexProject(db, { annexId: annex.id, userId: ceoId }, hooks),
  ]);
  assert.equal(r1.projectId, r2.projectId);
  assert.deepEqual([r1.created, r2.created].sort(), [false, true]);
  assert.equal(await db.spaceProject.count({ where: { annexId: annex.id } }), 1);
});

test("Khoá duy nhất là chốt chặn cuối: PRJ thứ hai trỏ cùng phụ lục bị DB từ chối", { skip }, async () => {
  const { annex } = await annexAt("khoa", "SIGNED");
  const r = await issueAnnexProject(db, { annexId: annex.id, userId: financeId }, hooks);
  await assert.rejects(db.spaceProject.create({ data: { spaceId: crmSpaceId, name: "lách", annexId: annex.id } }));
  await assert.rejects(db.annex.update({ where: { id: annex.id }, data: { projectId: (await db.spaceProject.create({ data: { spaceId: crmSpaceId, name: "khác" } })).id } }));
  assert.equal((await db.annex.findUniqueOrThrow({ where: { id: annex.id } })).projectId, r.projectId);
});

test("AC4: hợp đồng không phụ lục — chưa có file ký → 422; có file → đúng 1 PRJ (kể cả gửi cùng lúc); bấm lại không tạo thêm", { skip }, async () => {
  const { brand, customer } = await makeBrand("hd");
  const c = await contract("A");
  await assert.rejects(
    issueContractProject(db, { contractId: c.id, brandId: brand.id, userId: financeId }, hooks),
    (err) => statusOf(err) === 422 && (err as Error).message === ANNEX_MSG.signedFileRequired,
  );
  assert.equal(await db.spaceProject.count({ where: { contractId: c.id } }), 0);
  await setContractSignedFile(db, { contractId: c.id, signedFileUrl: file("hd-ky") });
  await assert.rejects(issueContractProject(db, { contractId: c.id, brandId: null, userId: financeId }, hooks), (err) => statusOf(err) === 422, "chưa chọn Nhãn");
  const [r1, r2] = await Promise.all([
    issueContractProject(db, { contractId: c.id, brandId: brand.id, userId: financeId }, hooks),
    issueContractProject(db, { contractId: c.id, brandId: brand.id, userId: ceoId }, hooks),
  ]);
  assert.equal(r1.projectId, r2.projectId);
  const again = await issueContractProject(db, { contractId: c.id, brandId: null, userId: financeId }, hooks);
  assert.deepEqual(again, { created: false, projectId: r1.projectId, attachedTasks: 0 });
  assert.equal(await db.spaceProject.count({ where: { contractId: c.id } }), 1);
  const after = await db.finContract.findUniqueOrThrow({ where: { id: c.id }, select: { projectId: true } });
  assert.equal(after.projectId, r1.projectId, "hợp đồng trỏ về PRJ vừa cấp");
  const p = await db.spaceProject.findUniqueOrThrow({ where: { id: r1.projectId } });
  assert.equal(p.contractStatus, "Đang thực hiện");
  assert.equal(p.spaceId, customer.spaceId);
  assert.equal(p.brandId, brand.id, "OGS-218: PRJ cấp từ hợp đồng lưu Nhãn chọn ở form cấp");
  // Nhãn bị xoá → cột Nhãn của PRJ về trống, PRJ còn nguyên.
  await db.customerBrand.delete({ where: { id: brand.id } });
  const orphan = await db.spaceProject.findUniqueOrThrow({ where: { id: r1.projectId }, select: { brandId: true, contractId: true } });
  assert.deepEqual(orphan, { brandId: null, contractId: c.id });
});

test("Hợp đồng đã gắn dự án theo cách cũ → coi như đã cấp, trả dự án đó; Phụ lục cũ → 422", { skip }, async () => {
  const old = await db.spaceProject.create({ data: { spaceId: crmSpaceId, name: `Dự án cũ ${TAG}` } });
  const c = await contract("B", old.id);
  const r = await issueContractProject(db, { contractId: c.id, brandId: null, userId: financeId }, hooks);
  assert.deepEqual(r, { created: false, projectId: old.id, attachedTasks: 0 });
  const annexContract = await db.finContract.create({
    data: { code: `ZZ${TAG}C`.slice(0, 20), kind: "ANNEX", parentContractId: c.id, projectId: old.id, title: "PL cũ", status: "Đã ký", billingFrequency: "Chưa nhập", costCenterId: c.costCenterId, signedFileUrl: file("pl-cu") },
  });
  await assert.rejects(issueContractProject(db, { contractId: annexContract.id, brandId: null, userId: financeId }, hooks), (err) => statusOf(err) === 422);
  await db.finContract.delete({ where: { id: annexContract.id } });
});
