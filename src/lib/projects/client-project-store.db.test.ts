import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import { issueAnnexProject } from "@/lib/annexes/annex-store";
import type { QuoteIssueHooks } from "./project-issue-store";
import { PROJECT_PREPARING_STATUS, ProjectIssueError } from "./project-issue-model";
import { createPlan } from "@/lib/budgets/budget-store";
import { BudgetError } from "@/lib/budgets/budget-model";
import { PROJECT_ENDED_STATUS, PROJECT_LIFECYCLE_MSG, ProjectLifecycleError } from "./client-project-model";
import { closeClientProject, renewClientProject } from "./client-project-store";

// OGS-212 trên Postgres THẬT với dữ liệu giả — Gia hạn (OGS-368: theo báo giá CEO đã duyệt + link email, KHÔNG cần phụ lục đã ký): báo giá khác
// Nhãn / chưa CEO duyệt → không lưu, không có PRJ nháp; đủ → PRJ mới nối PRJ cũ («Chuẩn bị», phụ lục «Chưa soạn»), chỉ có Dịch vụ + PIC, không
// có việc / hợp đồng của PRJ cũ; gia hạn lần 2 → 409. AC4 (Đóng → Đã kết thúc; đóng lần 2 → 409; thêm ngân sách tháng mới cho PRJ đó → 422).
// PRJ cũ trống Nhãn → chỉ kiểm cùng Khách.
// Chỉ chạy khi có DB thử (đã prisma db push + các file prisma/sql, gồm 2026-12-23-ogs212-project-close-renew.sql và 2026-12-23-ogs218-project-brand.sql):
//   CLIENT_PROJECT_TEST_DATABASE_URL=postgresql://…/agt_x node --import tsx --test src/lib/projects/client-project-store.db.test.ts
// Từ chối DB thật (tên bắt đầu bằng "ogs_os"). Dữ liệu thử mang hậu tố riêng, xoá sau khi chạy.

const URL = process.env.CLIENT_PROJECT_TEST_DATABASE_URL;
const name = dbNameOf(URL) ?? "";
const skip = !URL ? "không có CLIENT_PROJECT_TEST_DATABASE_URL" : name.toLowerCase().startsWith(PROD_DB_NAME) ? `DB "${name}" là DB thật` : false;

const db = skip ? (null as unknown as PrismaClient) : new PrismaClient({ datasourceUrl: URL });
const TAG = `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
const ids = { users: [] as string[], spaces: [] as string[] };
let financeId = "";
let ceoId = "";
let crmSpaceId = "";
let seq = 0;

const file = (n: string) => `https://drive.example.test/${n}.pdf`;
const statusOf = (err: unknown) => (err instanceof ProjectLifecycleError || err instanceof BudgetError || err instanceof ProjectIssueError ? err.httpStatus : null);
const EMAIL = "https://mail.example.test/thread/ok";

/** Móc máy chủ tối giản: tạo PRJ + nối khách (như createCustomerProject); không gắn việc trước ký; việc Soạn phụ lục tối giản. */
const hooks: QuoteIssueHooks = {
  createProject: async (tx, ctx) => {
    seq += 1;
    const p = await tx.spaceProject.create({
      data: { spaceId: ctx.customer.spaceId, name: ctx.projectName, projectCode: `T${TAG}${seq}`.slice(0, 20), startDate: ctx.startDate },
      select: { id: true },
    });
    await tx.crmCustomerProject.create({ data: { customerId: ctx.customer.id, projectId: p.id } });
    return p;
  },
  attachTasks: async () => 0,
  createAppendixTask: async (tx, ctx) => tx.workItem.create({ data: { title: `Soạn phụ lục v${ctx.quote.version}`, spaceId: ctx.customer.spaceId, reporterId: ctx.recordedById }, select: { id: true } }),
};

/** Phụ lục cũ «Đã ký» (dữ liệu trước OGS-368) — để dựng PRJ cũ bằng nút Cấp PRJ cũ. */
async function signedAnnex(customerId: string, brandId: string, label: string) {
  return db.annex.create({
    data: { number: `PL-${label}-${TAG}`, clientId: customerId, brandId, status: "SIGNED", finalFileUrl: file(label), signedFileUrl: file(`ky-${label}`), createdById: financeId },
  });
}

let quoteSeq = 0;
/** Báo giá của Nhãn ở trạng thái mong muốn (mặc định CEO đã duyệt). */
async function quoteOf(customerId: string, brandId: string, status: "CEO_APPROVED" | "PENDING_CEO" = "CEO_APPROVED") {
  quoteSeq += 1;
  return db.quote.create({
    data: {
      clientId: customerId,
      brandId,
      version: quoteSeq,
      fileUrl: file(`bg-${quoteSeq}`),
      status,
      createdById: financeId,
      ...(status === "CEO_APPROVED" ? { ceoApprovedAt: new Date(), ceoApprovedById: ceoId } : {}),
    },
  });
}

const renewOf = (quote: { id: string; version: number }, rest: Partial<{ startDate: string | null; endDate: string | null; services: { serviceId: string; picUserId: string | null }[] }> = {}) => ({
  quoteId: quote.id,
  quoteVersion: quote.version,
  emailUrl: EMAIL,
  startDate: null,
  endDate: null,
  services: [],
  ...rest,
});
const TODAY = "2027-01-02";

/** PRJ cũ cấp từ phụ lục, có 1 dịch vụ (có Giá trị), 1 việc, 1 hợp đồng. */
async function issuedProject(label: string) {
  const customer = await db.crmCustomer.create({ data: { name: `ZZTEST PRJ ${label} ${TAG}`, spaceId: crmSpaceId } });
  const brand = await db.customerBrand.create({ data: { customerId: customer.id, name: `Nhãn ${label}` } });
  const annex = await signedAnnex(customer.id, brand.id, `${label}-old`);
  const issued = await issueAnnexProject(db, { annexId: annex.id, userId: financeId }, hooks);
  const service = await db.crmServiceCategory.create({ data: { spaceId: crmSpaceId, name: `DV ${label} ${TAG}` } });
  await db.spaceProjectService.create({ data: { projectId: issued.projectId, serviceId: service.id, picUserId: financeId, value: 5_000_000 } });
  const epic = await db.workItem.create({ data: { title: `Epic ${label}`, spaceId: crmSpaceId, reporterId: financeId } });
  await db.spaceProjectEpic.create({ data: { workItemId: epic.id, projectId: issued.projectId } });
  await db.workItem.create({ data: { title: `Việc ${label}`, spaceId: crmSpaceId, reporterId: financeId, parentId: epic.id } });
  const cc = await db.finCostCenter.upsert({ where: { code: "ZZ1" }, create: { code: "ZZ1", name: "Thử" }, update: {}, select: { id: true } });
  await db.finContract.create({
    data: { code: `ZZ${TAG}${label}`.slice(0, 20), title: `HĐ ${label}`, status: "Đang thực hiện", billingFrequency: "Chưa nhập", costCenterId: cc.id, projectId: issued.projectId },
  });
  return { customer, brand, service, projectId: issued.projectId };
}

before(async () => {
  if (skip) return;
  const mk = async (label: string) => {
    const u = await db.user.create({ data: { name: `ZZTEST ${label} ${TAG}`, username: `zztest-prj-${label}-${TAG}`.toLowerCase(), password: "x" } });
    ids.users.push(u.id);
    return u.id;
  };
  financeId = await mk("finance");
  ceoId = await mk("ceo");
  const crm = await db.space.create({ data: { name: `ZZTEST CRM ${TAG}`, key: `P${TAG}`.slice(0, 10), type: "CRM" } });
  crmSpaceId = crm.id;
  ids.spaces.push(crm.id);
});

after(async () => {
  if (skip) return;
  await db.finContract.deleteMany({ where: { code: { startsWith: `ZZ${TAG}` } } });
  await db.annex.deleteMany({ where: { createdById: { in: ids.users } } });
  await db.workItem.deleteMany({ where: { spaceId: { in: ids.spaces } } });
  await db.spaceProject.deleteMany({ where: { spaceId: { in: ids.spaces } } });
  // Xác nhận báo giá chặn xoá khách (onDelete Restrict) → xoá trước.
  await db.quoteConfirmation.deleteMany({ where: { recordedById: { in: ids.users } } });
  await db.crmCustomer.deleteMany({ where: { spaceId: { in: ids.spaces } } });
  await db.space.deleteMany({ where: { id: { in: ids.spaces } } });
  await db.user.deleteMany({ where: { id: { in: ids.users } } });
  await db.$disconnect();
});

test("AC4: Đóng → Đã kết thúc (việc giữ nguyên); đóng lần 2 → 409; thêm ngân sách tháng mới cho PRJ đó → 422", { skip }, async () => {
  const { brand, projectId } = await issuedProject("close");
  const out = await closeClientProject(db, { projectId, userId: ceoId });
  assert.equal(out.contractStatus, PROJECT_ENDED_STATUS);
  const row = await db.spaceProject.findUniqueOrThrow({ where: { id: projectId }, select: { contractStatus: true } });
  assert.equal(row.contractStatus, PROJECT_ENDED_STATUS);
  assert.equal(await db.workItem.count({ where: { title: "Việc close", spaceId: crmSpaceId, status: "TODO" } }), 1, "việc còn mở giữ nguyên");
  await assert.rejects(closeClientProject(db, { projectId, userId: ceoId }), (err) => statusOf(err) === 409 && (err as Error).message === PROJECT_LIFECYCLE_MSG.alreadyEnded);
  await assert.rejects(
    createPlan(db, { brandId: brand.id, plan: { period: "2027-01", budgets: [{ projectId, amountLimit: 1_000_000 }] }, userId: ceoId }),
    (err) => statusOf(err) === 422,
  );
  assert.equal(await db.budgetPlan.count({ where: { brandId: brand.id } }), 0, "không có kế hoạch nào được tạo");
  assert.ok(await db.auditLog.findFirst({ where: { entityId: projectId, action: "project.close" } }));
});

test("Gia hạn: báo giá chưa CEO duyệt / khác Nhãn → 422, không có PRJ nháp", { skip }, async () => {
  const { customer, brand, projectId } = await issuedProject("bad");
  const before = await db.spaceProject.count({ where: { spaceId: crmSpaceId } });
  const pending = await quoteOf(customer.id, brand.id, "PENDING_CEO");
  await assert.rejects(renewClientProject(db, { projectId, userId: financeId, renew: renewOf(pending), today: TODAY }, hooks), (err) => statusOf(err) === 422);
  const otherBrand = await db.customerBrand.create({ data: { customerId: customer.id, name: "Nhãn khác" } });
  const other = await quoteOf(customer.id, otherBrand.id);
  await assert.rejects(
    renewClientProject(db, { projectId, userId: financeId, renew: renewOf(other), today: TODAY }, hooks),
    (err) => statusOf(err) === 422 && (err as Error).message === PROJECT_LIFECYCLE_MSG.quoteOtherBrand,
  );
  assert.equal(await db.spaceProject.count({ where: { spaceId: crmSpaceId } }), before, "không có PRJ nào được tạo");
});

test("Gia hạn đủ (báo giá CEO duyệt + email) → PRJ mới «Chuẩn bị» nối PRJ cũ, phụ lục «Chưa soạn», chỉ Dịch vụ + PIC; lần 2 → 409", { skip }, async () => {
  const { customer, brand, service, projectId } = await issuedProject("ok");
  const quote = await quoteOf(customer.id, brand.id);
  const out = await renewClientProject(
    db,
    { projectId, userId: financeId, renew: renewOf(quote, { startDate: "2027-01-01", endDate: "2027-12-31", services: [{ serviceId: service.id, picUserId: financeId }] }), today: TODAY },
    hooks,
  );
  const created = await db.spaceProject.findUniqueOrThrow({
    where: { id: out.projectId },
    select: {
      predecessorProjectId: true,
      contractStatus: true,
      quoteConfirmationId: true,
      quoteVersion: true,
      customerEmailUrl: true,
      startDate: true,
      services: { select: { serviceId: true, picUserId: true, value: true } },
      finContracts: { select: { id: true } },
      epics: { select: { workItemId: true } },
    },
  });
  assert.equal(created.predecessorProjectId, projectId);
  assert.equal(created.contractStatus, PROJECT_PREPARING_STATUS);
  assert.equal(created.quoteVersion, quote.version);
  assert.equal(created.customerEmailUrl, EMAIL);
  assert.equal(created.quoteConfirmationId, out.confirmationId);
  assert.equal(created.startDate?.toISOString().slice(0, 10), "2027-01-01");
  assert.deepEqual(created.services.map((s) => [s.serviceId, s.picUserId, s.value]), [[service.id, financeId, null]], "không chép Giá trị");
  assert.equal(created.finContracts.length, 0, "không chép hợp đồng");
  assert.equal(created.epics.length, 0, "không chép việc");
  const annex = await db.annex.findUniqueOrThrow({ where: { id: out.annexId }, select: { status: true, projectId: true, number: true } });
  assert.deepEqual(annex, { status: "NOT_STARTED", projectId: out.projectId, number: null });
  const old = await db.spaceProject.findUniqueOrThrow({ where: { id: projectId }, select: { contractStatus: true } });
  assert.equal(old.contractStatus, "Đang thực hiện", "gia hạn không đổi Status PRJ cũ");

  const again = await quoteOf(customer.id, brand.id);
  await assert.rejects(
    renewClientProject(db, { projectId, userId: financeId, renew: renewOf(again), today: TODAY }, hooks),
    (err) => statusOf(err) === 409 && (err as Error).message === PROJECT_LIFECYCLE_MSG.alreadyRenewed,
  );
  assert.equal(await db.quoteConfirmation.count({ where: { quoteId: again.id } }), 0, "báo giá lần 2 không bị ghi xác nhận");
});

test("PRJ cũ cấp từ hợp đồng, trống Nhãn → gia hạn chỉ kiểm cùng Khách", { skip }, async () => {
  const customer = await db.crmCustomer.create({ data: { name: `ZZTEST PRJ hd-cu ${TAG}`, spaceId: crmSpaceId } });
  const otherBrand = await db.customerBrand.create({ data: { customerId: customer.id, name: "Nhãn cũ khác" } });
  const cc = await db.finCostCenter.upsert({ where: { code: "ZZ1" }, create: { code: "ZZ1", name: "Thử" }, update: {}, select: { id: true } });
  const c = await db.finContract.create({
    data: { code: `ZZ${TAG}hd`.slice(0, 20), title: "HĐ cũ", status: "Đã ký", billingFrequency: "Chưa nhập", costCenterId: cc.id },
  });
  // Như dữ liệu trước OGS-218: PRJ cấp từ hợp đồng, cột Nhãn trống.
  const old = await db.spaceProject.create({ data: { spaceId: crmSpaceId, name: `PRJ HĐ cũ ${TAG}`, contractId: c.id, contractStatus: "Đang thực hiện" } });
  await db.crmCustomerProject.create({ data: { customerId: customer.id, projectId: old.id } });

  const foreignCustomer = await db.crmCustomer.create({ data: { name: `ZZTEST PRJ hd-cu2 ${TAG}`, spaceId: crmSpaceId } });
  const foreignBrand = await db.customerBrand.create({ data: { customerId: foreignCustomer.id, name: "Nhãn khách khác" } });
  const foreign = await quoteOf(foreignCustomer.id, foreignBrand.id);
  await assert.rejects(
    renewClientProject(db, { projectId: old.id, userId: financeId, renew: renewOf(foreign), today: TODAY }, hooks),
    (err) => statusOf(err) === 422 && (err as Error).message === PROJECT_LIFECYCLE_MSG.quoteOtherClient,
    "khác Khách vẫn bị chặn",
  );
  const quote = await quoteOf(customer.id, otherBrand.id);
  const out = await renewClientProject(db, { projectId: old.id, userId: financeId, renew: renewOf(quote), today: TODAY }, hooks);
  const created = await db.spaceProject.findUniqueOrThrow({ where: { id: out.projectId }, select: { brandId: true, predecessorProjectId: true } });
  assert.deepEqual(created, { brandId: otherBrand.id, predecessorProjectId: old.id }, "trống Nhãn → không kiểm Nhãn; PRJ mới lưu Nhãn của báo giá");
});
