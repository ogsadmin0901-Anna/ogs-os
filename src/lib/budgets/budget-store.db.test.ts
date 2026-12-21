import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { dbNameOf, PROD_DB_NAME } from "../../../prisma/db-guard";
import { BudgetError, type BudgetActor, type BudgetCustomerFacts } from "./budget-model";
import { approveBudget, approvePlan, createPlan, createSpendRequest, getBudget, updateBudgetLimit } from "./budget-store";

// OGS-178 trên Postgres THẬT với dữ liệu giả — luồng ra tiền: AC1 (chưa duyệt → Bị chặn), AC2 (vượt Còn được dùng → trình lại), AC3 (2 yêu
// cầu chi GỌI SONG SONG → đúng 1 Được chi), AC4 / AC5 (duyệt 2 cấp, kế hoạch chưa duyệt → 422), AC8 (sửa Hạn mức → về Nháp → Bị chặn).
// Chỉ chạy khi có DB thử (đã prisma db push + prisma/sql/2026-12-19-ogs178-budgets.sql):
//   BUDGET_TEST_DATABASE_URL=postgresql://…/agt_x node --import tsx --test src/lib/budgets/budget-store.db.test.ts
// Từ chối DB thật (tên bắt đầu bằng "ogs_os"). Dữ liệu thử mang hậu tố riêng, xoá sau khi chạy.

const URL = process.env.BUDGET_TEST_DATABASE_URL;
const name = dbNameOf(URL) ?? "";
const skip = !URL ? "không có BUDGET_TEST_DATABASE_URL" : name.toLowerCase().startsWith(PROD_DB_NAME) ? `DB "${name}" là DB thật` : false;

const db = skip ? (null as unknown as PrismaClient) : new PrismaClient({ datasourceUrl: URL });
const TAG = `${Date.now().toString(36).slice(-5)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
const ids = { users: [] as string[], spaces: [] as string[] };
let spaceId = "";
let ceo: BudgetActor;
let manager: BudgetActor;
const TEAM = `team-${TAG}`;
const customer: BudgetCustomerFacts = { ownerId: null, teamId: TEAM };
let seq = 0;

const actor = (userId: string, over: Partial<BudgetActor>): BudgetActor => ({
  userId,
  ceo: false,
  finance: false,
  manager: false,
  staff: false,
  clientTeamIds: [],
  ...over,
});

const httpStatusOf = (err: unknown) => (err instanceof BudgetError ? err.httpStatus : null);

/** Nhãn mới + 1 dự án + kế hoạch Nháp có 1 ngân sách (Hạn mức `limit`). */
async function draftBudget(limit: number) {
  seq += 1;
  const c = await db.crmCustomer.create({ data: { name: `ZZTEST Budget ${seq} ${TAG}`, spaceId } });
  const brand = await db.customerBrand.create({ data: { customerId: c.id, name: `Nhãn ${seq}` } });
  const project = await db.spaceProject.create({ data: { spaceId, name: `ZZTEST PRJ ${seq} ${TAG}` } });
  const created = await createPlan(db, { brandId: brand.id, plan: { period: "2026-12", budgets: [{ projectId: project.id, amountLimit: limit }] }, userId: manager.userId });
  return { planId: created.plan.id, budgetId: created.budgets[0].id, brandId: brand.id, projectId: project.id };
}

/** Kế hoạch + ngân sách đã qua đủ 2 cấp (Manager trình → CEO duyệt). */
async function approvedBudget(limit: number) {
  const b = await draftBudget(limit);
  await approvePlan(db, { planId: b.planId, actor: manager, customer });
  await approvePlan(db, { planId: b.planId, actor: ceo, customer });
  await approveBudget(db, { budgetId: b.budgetId, actor: manager, customer });
  await approveBudget(db, { budgetId: b.budgetId, actor: ceo, customer });
  return b;
}

const spend = (budgetId: string, amount: number, userId = manager.userId) => createSpendRequest(db, { budgetId, item: `Khoản chi ${amount}`, amount, userId });
const committedOf = async (budgetId: string) => (await getBudget(db, budgetId))!.committed;

before(async () => {
  if (skip) return;
  const mk = async (label: string) => {
    const u = await db.user.create({ data: { name: `ZZTEST ${label} ${TAG}`, username: `zztest-budget-${label}-${TAG}`.toLowerCase(), password: "x" } });
    ids.users.push(u.id);
    return u.id;
  };
  ceo = actor(await mk("ceo"), { ceo: true });
  manager = actor(await mk("manager"), { manager: true, clientTeamIds: [TEAM] });
  const space = await db.space.create({ data: { name: `ZZTEST CRM ${TAG}`, key: `B${TAG}`.slice(0, 10), type: "CRM" } });
  spaceId = space.id;
  ids.spaces.push(space.id);
});

after(async () => {
  if (skip) return;
  // Xoá nhãn → kế hoạch → ngân sách → yêu cầu chi (cascade); dự án / khách đi theo space.
  await db.budgetPlan.deleteMany({ where: { createdById: { in: ids.users } } });
  await db.spendRequest.deleteMany({ where: { requestedById: { in: ids.users } } });
  await db.crmCustomer.deleteMany({ where: { spaceId: { in: ids.spaces } } });
  await db.space.deleteMany({ where: { id: { in: ids.spaces } } });
  await db.user.deleteMany({ where: { id: { in: ids.users } } });
  await db.$disconnect();
});

test("AC4 + AC5: Manager trình (Đã trình) → Manager duyệt lần nữa 403 → CEO duyệt khi kế hoạch chưa duyệt 422 → duyệt kế hoạch → CEO duyệt", { skip }, async () => {
  const b = await draftBudget(10_000_000);
  const submitted = await approveBudget(db, { budgetId: b.budgetId, actor: manager, customer });
  assert.equal(submitted.status, "SUBMITTED");
  assert.equal(submitted.submittedById, manager.userId);
  await assert.rejects(approveBudget(db, { budgetId: b.budgetId, actor: manager, customer }), (err) => httpStatusOf(err) === 403);
  await assert.rejects(approveBudget(db, { budgetId: b.budgetId, actor: ceo, customer }), (err) => httpStatusOf(err) === 422, "AC5");
  assert.equal((await getBudget(db, b.budgetId))!.status, "SUBMITTED");

  const finance = actor(ids.users[0], { finance: true });
  await assert.rejects(approvePlan(db, { planId: b.planId, actor: finance, customer }), (err) => httpStatusOf(err) === 403, "Finance không duyệt");
  const outsider = actor(ids.users[1], { manager: true, clientTeamIds: ["team-khac"] });
  await assert.rejects(approvePlan(db, { planId: b.planId, actor: outsider, customer }), (err) => httpStatusOf(err) === 403, "Manager ngoài team");

  const planApproved = await approvePlan(db, { planId: b.planId, actor: ceo, customer });
  assert.equal(planApproved.plan.status, "APPROVED", "CEO duyệt thẳng kế hoạch từ Nháp");
  assert.equal(planApproved.plan.approvedById, ceo.userId);
  await assert.rejects(approvePlan(db, { planId: b.planId, actor: ceo, customer }), (err) => httpStatusOf(err) === 409);

  const approved = await approveBudget(db, { budgetId: b.budgetId, actor: ceo, customer });
  assert.equal(approved.status, "APPROVED");
  assert.equal(approved.approvedById, ceo.userId);
});

test("Kế hoạch trùng Nhãn + kỳ → 409; dự án không có → 404 (không ghi gì)", { skip }, async () => {
  const b = await draftBudget(1_000_000);
  await assert.rejects(
    createPlan(db, { brandId: b.brandId, plan: { period: "2026-12", budgets: [{ projectId: b.projectId, amountLimit: 5 }] }, userId: ceo.userId }),
    (err) => httpStatusOf(err) === 409,
  );
  await assert.rejects(
    createPlan(db, { brandId: b.brandId, plan: { period: "2027-01", budgets: [{ projectId: "khong-co-du-an", amountLimit: 5 }] }, userId: ceo.userId }),
    (err) => httpStatusOf(err) === 404,
  );
  assert.equal(await db.budgetPlan.count({ where: { brandId: b.brandId } }), 1);
});

test("AC1: ngân sách Nháp / Đã trình, hoặc Đã duyệt mà kế hoạch chưa duyệt → Bị chặn, Đã cam kết không đổi, vẫn ghi 1 dòng", { skip }, async () => {
  const b = await draftBudget(10_000_000);
  assert.equal((await spend(b.budgetId, 1_000)).request.result, "BLOCKED", "Nháp");
  await approveBudget(db, { budgetId: b.budgetId, actor: manager, customer });
  assert.equal((await spend(b.budgetId, 1_000)).request.result, "BLOCKED", "Đã trình");
  // Ngân sách Đã duyệt nhưng kế hoạch còn Nháp (dữ liệu đi đường khác) → vẫn Bị chặn.
  await db.budget.update({ where: { id: b.budgetId }, data: { status: "APPROVED" } });
  const r = await spend(b.budgetId, 1_000, ceo.userId);
  assert.equal(r.request.result, "BLOCKED", "kế hoạch chưa duyệt");
  assert.equal(await committedOf(b.budgetId), 0);
  assert.equal(await db.spendRequest.count({ where: { budgetId: b.budgetId } }), 3);
  const rows = await db.spendRequest.findMany({ where: { budgetId: b.budgetId } });
  assert.ok(rows.every((x) => x.decidedAt instanceof Date && x.result === "BLOCKED"));
});

test("AC2: Hạn mức 10.000.000, Đã cam kết 8.000.000 → xin 3.000.000 Vượt hạn mức (giữ 8tr) → xin 2.000.000 Được chi (10tr)", { skip }, async () => {
  const b = await approvedBudget(10_000_000);
  assert.equal((await spend(b.budgetId, 8_000_000)).request.result, "APPROVED");
  assert.equal(await committedOf(b.budgetId), 8_000_000);
  const over = await spend(b.budgetId, 3_000_000);
  assert.equal(over.request.result, "OVER_LIMIT");
  assert.equal(await committedOf(b.budgetId), 8_000_000);
  const ok = await spend(b.budgetId, 2_000_000, ceo.userId);
  assert.equal(ok.request.result, "APPROVED");
  assert.deepEqual(ok.budget, { amountLimit: 10_000_000, committed: 10_000_000, used: 0 });
  assert.equal(await committedOf(b.budgetId), 10_000_000);
  assert.equal(await db.spendRequest.count({ where: { budgetId: b.budgetId } }), 3, "mọi kết quả đều ghi 1 dòng");
});

test("AC3: Còn được dùng 1.000.000, 2 yêu cầu 1.000.000 GỌI SONG SONG → đúng 1 Được chi, 1 Vượt hạn mức", { skip }, async () => {
  const b = await approvedBudget(10_000_000);
  await spend(b.budgetId, 9_000_000);
  const results = await Promise.all([spend(b.budgetId, 1_000_000), spend(b.budgetId, 1_000_000, ceo.userId)]);
  assert.deepEqual(results.map((r) => r.request.result).sort(), ["APPROVED", "OVER_LIMIT"]);
  assert.equal(await committedOf(b.budgetId), 10_000_000);
});

test("Đồng thời nhiều hơn: Còn được dùng 5.000.000, 12 yêu cầu 1.000.000 song song → đúng 5 Được chi, không vượt Hạn mức", { skip }, async () => {
  const b = await approvedBudget(5_000_000);
  const results = await Promise.all(Array.from({ length: 12 }, () => spend(b.budgetId, 1_000_000)));
  assert.equal(results.filter((r) => r.request.result === "APPROVED").length, 5);
  assert.equal(results.filter((r) => r.request.result === "OVER_LIMIT").length, 7);
  assert.equal(await committedOf(b.budgetId), 5_000_000);
  assert.equal(await db.spendRequest.count({ where: { budgetId: b.budgetId } }), 12);
});

test("AC8: ngân sách Đã duyệt, sửa Hạn mức → Nháp (xoá dấu duyệt) → yêu cầu chi tiếp theo Bị chặn; hạ dưới Đã cam kết → 422", { skip }, async () => {
  const b = await approvedBudget(10_000_000);
  await spend(b.budgetId, 4_000_000);
  await assert.rejects(updateBudgetLimit(db, { budgetId: b.budgetId, amountLimit: 3_999_999 }), (err) => httpStatusOf(err) === 422);
  assert.equal((await getBudget(db, b.budgetId))!.status, "APPROVED", "422 không lưu gì");

  const same = await updateBudgetLimit(db, { budgetId: b.budgetId, amountLimit: 10_000_000 });
  assert.equal(same.status, "APPROVED", "trùng số cũ → giữ trạng thái");

  const edited = await updateBudgetLimit(db, { budgetId: b.budgetId, amountLimit: 12_000_000 });
  assert.equal(edited.status, "DRAFT");
  assert.equal(edited.amountLimit, 12_000_000);
  assert.equal(edited.approvedById, null);
  assert.equal(edited.submittedById, null);
  assert.equal((await spend(b.budgetId, 1_000)).request.result, "BLOCKED");
  assert.equal(await committedOf(b.budgetId), 4_000_000);

  // Duyệt lại đủ 2 cấp → chi tiếp được.
  await approveBudget(db, { budgetId: b.budgetId, actor: manager, customer });
  await approveBudget(db, { budgetId: b.budgetId, actor: ceo, customer });
  assert.equal((await spend(b.budgetId, 8_000_000)).request.result, "APPROVED");
  assert.equal(await committedOf(b.budgetId), 12_000_000);
});

test("CHECK trên DB chặn cả đường ghi khác: Đã cam kết vượt Hạn mức, số tiền ≤ 0, kỳ sai dạng", { skip }, async () => {
  const b = await approvedBudget(1_000_000);
  await assert.rejects(db.budget.update({ where: { id: b.budgetId }, data: { committed: BigInt(1_000_001) } }));
  await assert.rejects(db.budget.update({ where: { id: b.budgetId }, data: { amountLimit: BigInt(0) } }));
  await assert.rejects(
    db.spendRequest.create({ data: { budgetId: b.budgetId, item: "x", amount: BigInt(0), result: "BLOCKED", requestedById: ceo.userId, decidedAt: new Date() } }),
  );
  await assert.rejects(db.budgetPlan.update({ where: { id: b.planId }, data: { period: "2026-13" } }));
});
