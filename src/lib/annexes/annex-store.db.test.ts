import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import { AnnexError, ANNEX_MSG, preSignTaskWhere } from "./annex-model";
import { approveAnnex, issueAnnexProject, issueContractProject, setContractSignedFile, updateAnnexTrack, type IssueHooks } from "./annex-store";

// OGS-177 / OGS-368 trên Postgres THẬT với dữ liệu giả — nhóm Hợp đồng & Phụ lục (6 trạng thái, chuyển tự do trừ «Đã gửi khách» khi CEO
// chưa duyệt, mỗi lần đổi 1 dòng lịch sử, số trùng → 409), CEO duyệt (trường riêng, 2 lần → 409), nút Cấp PRJ cũ (chỉ phụ lục cũ «Đã ký»:
// 2 lần / GỬI CÙNG LÚC → đúng 1 PRJ, việc trước ký vào PRJ giữ mã), hợp đồng không còn cấp PRJ mới.
// Chỉ chạy khi có DB thử (đã prisma db push + prisma/sql/2026-12-19-ogs177-annexes.sql + 2026-12-29-ogs368-prj-quote-annex.sql):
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

/** Phụ lục ghi thẳng ở trạng thái mong muốn (dữ liệu cũ: phụ lục không gắn PRJ). */
async function annexAt(label: string, status: "DRAFTING" | "SIGNED", signedFileUrl: string | null = status === "SIGNED" ? file(`ky-${label}`) : null) {
  const { customer, brand } = await makeBrand(label);
  const annex = await db.annex.create({
    data: { number: `PL-${label}-${TAG}`, clientId: customer.id, brandId: brand.id, status, signedFileUrl, finalFileUrl: file(`pl-${label}`), createdById: financeId },
  });
  return { annex, customer, brand };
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

test("AC4: đổi trạng thái tự do + ghi lịch sử; «Đã gửi khách» cần CEO duyệt; số trùng → 409; không đổi gì → không ghi", { skip }, async () => {
  const { annex } = await annexAt("track", "DRAFTING");
  const other = await annexAt("track-khac", "DRAFTING");
  await assert.rejects(
    updateAnnexTrack(db, { annexId: annex.id, patch: { status: "SENT" }, userId: financeId }),
    (err) => statusOf(err) === 422 && (err as Error).message === ANNEX_MSG.sentNeedsCeo,
  );
  await assert.rejects(
    updateAnnexTrack(db, { annexId: annex.id, patch: { number: other.annex.number }, userId: financeId }),
    (err) => statusOf(err) === 409 && (err as Error).message === ANNEX_MSG.numberTaken,
  );
  const waiting = await updateAnnexTrack(db, { annexId: annex.id, patch: { status: "WAITING_SIGN", draftPicId: financeId, followUpDate: "2027-01-05" }, userId: financeId });
  assert.equal(waiting.status, "WAITING_SIGN");
  assert.equal(waiting.draftPic?.id, financeId);
  const back = await updateAnnexTrack(db, { annexId: annex.id, patch: { status: "NOT_STARTED" }, userId: financeId });
  assert.equal(back.status, "NOT_STARTED", "lùi bước được");
  await updateAnnexTrack(db, { annexId: annex.id, patch: { status: "NOT_STARTED" }, userId: financeId });
  const approved = await approveAnnex(db, { annexId: annex.id, userId: ceoId });
  assert.equal(approved.ceoApprovedBy?.id, ceoId);
  assert.equal(approved.status, "NOT_STARTED", "CEO duyệt không đổi trạng thái");
  await assert.rejects(approveAnnex(db, { annexId: annex.id, userId: ceoId }), (err) => statusOf(err) === 409);
  const sent = await updateAnnexTrack(db, { annexId: annex.id, patch: { status: "SENT", sentDate: "2027-01-06", number: null }, userId: financeId });
  assert.equal(sent.status, "SENT");
  assert.equal(sent.number, null, "số trống = chưa có số");
  const history = await db.annexHistory.findMany({ where: { annexId: annex.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { field: true, oldValue: true, newValue: true, userId: true } });
  // Cùng 1 lần lưu ghi cùng giờ → so không theo thứ tự.
  assert.deepEqual(
    history.map((h) => h.field).sort(),
    ["status", "draftPicId", "followUpDate", "status", "ceoApproved", "status", "number", "sentDate"].sort(),
  );
  assert.ok(history.some((h) => h.field === "status" && h.oldValue === "DRAFTING" && h.newValue === "WAITING_SIGN" && h.userId === financeId));
  assert.ok(history.some((h) => h.field === "ceoApproved" && h.userId === ceoId));
  // Trigger mới: khách / nhãn không đổi được bằng đường ghi khác.
  await assert.rejects(db.annex.update({ where: { id: annex.id }, data: { brandId: other.brand.id } }));
});

test("Q3: nút Cấp PRJ cũ — phụ lục chưa «Đã ký» → 422, không có PRJ", { skip }, async () => {
  const { annex } = await annexAt("q3", "DRAFTING");
  await assert.rejects(
    issueAnnexProject(db, { annexId: annex.id, userId: financeId }, hooks),
    (err) => statusOf(err) === 422 && (err as Error).message === ANNEX_MSG.legacyIssueOnly,
  );
  assert.equal(await db.spaceProject.count({ where: { annexId: annex.id } }), 0);
});

test("Phụ lục cũ «Đã ký» — cấp 2 lần nối tiếp → 1 PRJ, lần 2 trả đúng PRJ đó; việc trước ký vào PRJ giữ mã", { skip }, async () => {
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
  assert.equal(project.brandId, brand.id);
  const a = await db.annex.findUniqueOrThrow({ where: { id: annex.id } });
  assert.equal(a.status, "SIGNED", "OGS-368: không còn trạng thái Đã cấp PRJ");
  assert.equal(a.projectId, first.projectId);
  const moved = await db.workItem.findUniqueOrThrow({ where: { id: task.id }, select: { taskNumber: true, parent: { select: { projectGroup: { select: { projectId: true } } } } } });
  assert.equal(moved.parent?.projectGroup?.projectId, first.projectId, "việc trước ký hiện trong PRJ");
  assert.equal(moved.taskNumber, 4242, "mã việc giữ nguyên");
  assert.equal((await db.workItem.findUniqueOrThrow({ where: { id: foreign.id } })).parentId, null, "việc của nhãn khác không bị gắn");
});

test("Phụ lục cũ «Đã ký» — hai lần Cấp PRJ GỬI CÙNG LÚC → đúng 1 PRJ", { skip }, async () => {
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

test("Q3: hợp đồng không còn cấp PRJ mới (422, không có PRJ); hợp đồng đã gắn dự án cũ → trả dự án đó", { skip }, async () => {
  const c = await contract("A");
  await setContractSignedFile(db, { contractId: c.id, signedFileUrl: file("hd-ky") });
  await assert.rejects(
    issueContractProject(db, { contractId: c.id }),
    (err) => statusOf(err) === 422 && (err as Error).message === ANNEX_MSG.contractIssueRetired,
  );
  assert.equal(await db.spaceProject.count({ where: { contractId: c.id } }), 0);
  const old = await db.spaceProject.create({ data: { spaceId: crmSpaceId, name: `Dự án cũ ${TAG}` } });
  const linked = await contract("B", old.id);
  assert.deepEqual(await issueContractProject(db, { contractId: linked.id }), { created: false, projectId: old.id, attachedTasks: 0 });
});
