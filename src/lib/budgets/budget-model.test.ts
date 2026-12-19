import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BUDGET_MSG,
  BudgetError,
  approveStep,
  budgetActorOf,
  budgetCan,
  budgetDto,
  budgetRemaining,
  decideSpend,
  limitCoversSpent,
  parseLimitBody,
  parsePeriod,
  parsePlanBody,
  parseSpendBody,
  seesBudgetNumbers,
  spendDto,
  statusAfterLimitEdit,
  type BudgetAction,
  type BudgetActor,
  type BudgetRow,
  type BudgetStatusValue,
  type SpendFacts,
} from "./budget-model";

// OGS-178 — luật thuần của Ngân sách và yêu cầu chi.

const actor = (over: Partial<BudgetActor> = {}): BudgetActor => ({
  userId: "u1",
  ceo: false,
  finance: false,
  manager: false,
  staff: false,
  clientTeamIds: [],
  ...over,
});
const ceo = actor({ ceo: true });
const finance = actor({ finance: true });
const managerIn = actor({ manager: true, clientTeamIds: ["d1", "d1a"] });
const managerOut = actor({ manager: true, clientTeamIds: ["d2"] });
const staffIn = actor({ staff: true, clientTeamIds: ["d1"] });
const staffOut = actor({ staff: true, clientTeamIds: ["d2"] });
const customer = { ownerId: "owner", teamId: "d1" };

const approved = (over: Partial<SpendFacts> = {}): SpendFacts => ({
  budgetStatus: "APPROVED",
  planStatus: "APPROVED",
  amountLimit: 10_000_000,
  committed: 8_000_000,
  used: 0,
  ...over,
});

test("Còn được dùng = Hạn mức − Đã cam kết − Đã dùng", () => {
  assert.equal(budgetRemaining({ amountLimit: 10_000_000, committed: 8_000_000, used: 500_000 }), 1_500_000);
  assert.equal(budgetRemaining({ amountLimit: 5, committed: 0, used: 0 }), 5);
});

test("AC1: ngân sách Nháp / Đã trình hoặc kế hoạch chưa duyệt → Bị chặn, Đã cam kết không đổi", () => {
  for (const budgetStatus of ["DRAFT", "SUBMITTED"] as BudgetStatusValue[]) {
    assert.deepEqual(decideSpend(approved({ budgetStatus }), 1), { result: "BLOCKED", committedAfter: 8_000_000 });
  }
  for (const planStatus of ["DRAFT", "SUBMITTED"] as BudgetStatusValue[]) {
    assert.deepEqual(decideSpend(approved({ planStatus }), 1), { result: "BLOCKED", committedAfter: 8_000_000 });
  }
});

test("AC2: vượt Còn được dùng → Vượt hạn mức; vừa đủ → Được chi và cộng Đã cam kết", () => {
  assert.deepEqual(decideSpend(approved(), 3_000_000), { result: "OVER_LIMIT", committedAfter: 8_000_000 });
  assert.deepEqual(decideSpend(approved(), 2_000_000), { result: "APPROVED", committedAfter: 10_000_000 });
  // Đã dùng cũng trừ vào Còn được dùng.
  assert.equal(decideSpend(approved({ used: 1 }), 2_000_000).result, "OVER_LIMIT");
});

test("AC3 (luật): 2 yêu cầu nối tiếp sau khoá dòng — yêu cầu sau tính lại trên số mới → chỉ 1 Được chi", () => {
  let facts = approved({ committed: 9_000_000 });
  const results: string[] = [];
  for (let i = 0; i < 2; i++) {
    const d = decideSpend(facts, 1_000_000);
    results.push(d.result);
    facts = { ...facts, committed: d.committedAfter };
  }
  assert.deepEqual(results, ["APPROVED", "OVER_LIMIT"]);
  assert.equal(facts.committed, 10_000_000);
});

test("AC4: Manager trong nhóm duyệt Nháp → Đã trình; duyệt lần nữa → 403; CEO duyệt → Đã duyệt", () => {
  assert.deepEqual(approveStep(managerIn, customer, "DRAFT", "APPROVED"), { to: "SUBMITTED" });
  const again = approveStep(managerIn, customer, "SUBMITTED", "APPROVED");
  assert.ok("error" in again && again.error.httpStatus === 403);
  assert.deepEqual(approveStep(ceo, customer, "SUBMITTED", "APPROVED"), { to: "APPROVED" });
  // CEO duyệt thẳng từ Nháp.
  assert.deepEqual(approveStep(ceo, customer, "DRAFT", "APPROVED"), { to: "APPROVED" });
  // Kế hoạch (planStatus = null) cũng theo cùng luật.
  assert.deepEqual(approveStep(managerIn, customer, "DRAFT", null), { to: "SUBMITTED" });
  assert.deepEqual(approveStep(ceo, customer, "DRAFT", null), { to: "APPROVED" });
  // Đã duyệt rồi → 409.
  const done = approveStep(ceo, customer, "APPROVED", null);
  assert.ok("error" in done && done.error.httpStatus === 409);
});

test("AC4: Manager ngoài nhóm, Staff, Finance không duyệt được (403)", () => {
  for (const a of [managerOut, staffIn, finance]) {
    const out = approveStep(a, customer, "DRAFT", "APPROVED");
    assert.ok("error" in out && out.error instanceof BudgetError && out.error.httpStatus === 403);
  }
});

test("AC5: CEO duyệt ngân sách khi kế hoạch chưa duyệt → 422", () => {
  for (const planStatus of ["DRAFT", "SUBMITTED"] as BudgetStatusValue[]) {
    const out = approveStep(ceo, customer, "SUBMITTED", planStatus);
    assert.ok("error" in out && out.error.httpStatus === 422 && out.error.message === BUDGET_MSG.planNotApproved);
  }
  // Manager vẫn trình được ngân sách khi kế hoạch chưa duyệt (chỉ bước CEO cần kế hoạch đã duyệt).
  assert.deepEqual(approveStep(managerIn, customer, "DRAFT", "DRAFT"), { to: "SUBMITTED" });
});

test("AC6 / AC7: bảng quyền theo vai trò và nhóm", () => {
  const can = (a: BudgetActor, action: BudgetAction) => budgetCan(a, customer, action);
  // Báo cáo ngân sách: CEO, Finance.
  assert.deepEqual([ceo, finance, managerIn, staffIn].map((a) => can(a, "view-report")), [true, true, false, false]);
  // Finance không duyệt, không chi, không sửa.
  for (const action of ["edit", "submit", "final-approve", "spend"] as BudgetAction[]) assert.equal(can(finance, action), false);
  // Gửi yêu cầu chi: CEO; Manager / Staff trong nhóm.
  assert.deepEqual([ceo, managerIn, staffIn, managerOut, staffOut].map((a) => can(a, "spend")), [true, true, true, false, false]);
  // Tạo / sửa: CEO, Manager trong nhóm.
  assert.deepEqual([ceo, managerIn, managerOut, staffIn].map((a) => can(a, "edit")), [true, true, false, false]);
  // Duyệt cuối chỉ CEO.
  assert.deepEqual([ceo, managerIn].map((a) => can(a, "final-approve")), [true, false]);
  // Người phụ trách khách luôn trong nhóm.
  assert.equal(budgetCan(actor({ staff: true, userId: "owner" }), customer, "spend"), true);
  // Đủ số: CEO, Finance.
  assert.deepEqual([ceo, finance, managerIn, staffIn].map(seesBudgetNumbers), [true, true, false, false]);
});

test("AC8: sửa Hạn mức → về Nháp; hạ thấp hơn committed + used → không hợp lệ", () => {
  assert.equal(statusAfterLimitEdit("APPROVED", 10, 12), "DRAFT");
  assert.equal(statusAfterLimitEdit("SUBMITTED", 10, 9), "DRAFT");
  assert.equal(statusAfterLimitEdit("APPROVED", 10, 10), "APPROVED");
  assert.equal(limitCoversSpent(8_000_000, { committed: 8_000_000, used: 0 }), true);
  assert.equal(limitCoversSpent(7_999_999, { committed: 7_000_000, used: 1_000_000 }), false);
  // Sau khi về Nháp, yêu cầu chi tiếp theo Bị chặn.
  assert.equal(decideSpend(approved({ budgetStatus: statusAfterLimitEdit("APPROVED", 10_000_000, 20_000_000) }), 1).result, "BLOCKED");
});

test("Số tiền ≤ 0 / số lẻ / chuỗi → lỗi 400", () => {
  for (const amount of [0, -1, 1.5, "1000", null, undefined, Number.NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.deepEqual(parseSpendBody({ item: "In ấn", amount }), { error: BUDGET_MSG.amountInvalid });
  }
  assert.deepEqual(parseSpendBody({ item: "  In ấn ", amount: 2_000_000 }), { value: { item: "In ấn", amount: 2_000_000 } });
  assert.deepEqual(parseSpendBody({ item: " ", amount: 1 }), { error: BUDGET_MSG.itemRequired });
  assert.deepEqual(parseSpendBody({ item: "x".repeat(501), amount: 1 }), { error: BUDGET_MSG.itemTooLong });
  assert.deepEqual(parseLimitBody({ amount_limit: 0 }), { error: BUDGET_MSG.limitInvalid });
  assert.deepEqual(parseLimitBody({ amount_limit: 5 }), { value: { amountLimit: 5 } });
});

test("Kỳ YYYY-MM và thân tạo kế hoạch", () => {
  assert.deepEqual(parsePeriod("2026-12"), { value: "2026-12" });
  for (const p of ["2026-13", "2026-00", "2026-1", "12-2026", 202612, ""]) assert.deepEqual(parsePeriod(p), { error: BUDGET_MSG.periodInvalid });
  assert.deepEqual(parsePlanBody({ period: "2026-12", budgets: [{ project_id: "p1", amount_limit: 10 }] }), {
    value: { period: "2026-12", budgets: [{ projectId: "p1", amountLimit: 10 }] },
  });
  assert.deepEqual(parsePlanBody({ period: "2026-12", budgets: [] }), { error: BUDGET_MSG.budgetsRequired });
  assert.deepEqual(
    parsePlanBody({ period: "2026-12", budgets: [{ project_id: "p1", amount_limit: 1 }, { project_id: "p1", amount_limit: 2 }] }),
    { error: BUDGET_MSG.projectDuplicate },
  );
  assert.deepEqual(parsePlanBody({ period: "2026-12", budgets: [{ amount_limit: 1 }] }), { error: BUDGET_MSG.projectRequired });
  assert.deepEqual(parsePlanBody({ period: "2026-12", budgets: [{ project_id: "p1", amount_limit: -1 }] }), { error: BUDGET_MSG.limitInvalid });
});

test("Dữ liệu trả về: Manager / Staff không thấy Đã cam kết, Đã dùng, Còn được dùng", () => {
  const row: BudgetRow = {
    id: "b1",
    planId: "pl1",
    brandId: "br1",
    projectId: "p1",
    period: "2026-12",
    status: "DRAFT",
    amountLimit: 10,
    committed: 4,
    used: 1,
    submittedById: null,
    submittedAt: null,
    approvedById: null,
    approvedAt: null,
  };
  const partial = budgetDto(row, false) as Record<string, unknown>;
  assert.equal(partial.amount_limit, 10);
  for (const k of ["committed", "used", "remaining"]) assert.equal(k in partial, false);
  assert.equal((budgetDto(row, true) as Record<string, unknown>).remaining, 5);

  const spend = { id: "s1", budgetId: "b1", item: "x", amount: 1, result: "APPROVED" as const, requestedById: "u1", decidedAt: new Date(0) };
  assert.deepEqual(Object.keys(spendDto(spend, row, false)).sort(), ["id", "result", "result_label"]);
  assert.equal((spendDto(spend, row, true) as Record<string, unknown>).remaining, 5);
});

test("Người gọi từ phạm vi xem (OGS-174): CEO / Quản trị = ceo; bot chỉ xem; Manager / Staff mang team khách theo team_id", () => {
  assert.equal(budgetActorOf("u1", { kind: "all" }).ceo, true);
  const bot = budgetActorOf("bot", { kind: "all" }, true);
  assert.equal(bot.ceo, false);
  assert.equal(budgetCan(bot, customer, "final-approve"), false);
  assert.equal(budgetCan(bot, customer, "spend"), false);
  const mgr = budgetActorOf("u2", {
    kind: "limited",
    userId: "u2",
    groups: ["manager"],
    clientTeamIds: ["d1"],
    internalTeamIds: ["d1"],
    ownTeamId: "d1",
  });
  assert.deepEqual([mgr.ceo, mgr.manager, mgr.staff, mgr.finance], [false, true, false, false]);
  assert.equal(budgetCan(mgr, customer, "spend"), true);
  assert.equal(budgetCan(mgr, { ownerId: null, teamId: "d9" }, "spend"), false);
  assert.equal(budgetCan(mgr, { ownerId: "u2", teamId: null }, "spend"), true, "người phụ trách khách luôn tính là trong team");
  assert.equal(budgetCan(mgr, customer, "view-report"), false);
  const fin = budgetActorOf("u3", { kind: "limited", userId: "u3", groups: ["finance"], clientTeamIds: [], internalTeamIds: [], ownTeamId: null });
  assert.equal(budgetCan(fin, customer, "view-report"), true);
  assert.equal(seesBudgetNumbers(fin), true);
  for (const a of ["edit", "submit", "final-approve", "spend"] as BudgetAction[]) assert.equal(budgetCan(fin, customer, a), false, a);
});
