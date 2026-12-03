import test from "node:test";
import assert from "node:assert/strict";
import { canReviewProjectPlan } from "./plan-review-rule";

const base = { userId: "u1", isSystemAdmin: false, isBot: false, ownerId: "u1" as string | null };

test("canReviewProjectPlan: PIC thường duyệt được", () => {
  assert.equal(canReviewProjectPlan(base), true);
});
test("canReviewProjectPlan: admin không phải PIC duyệt được", () => {
  assert.equal(canReviewProjectPlan({ ...base, isSystemAdmin: true, ownerId: "u2" }), true);
});
test("canReviewProjectPlan: bot ADMIN là PIC không bao giờ duyệt", () => {
  assert.equal(canReviewProjectPlan({ ...base, isSystemAdmin: true, isBot: true }), false);
});
test("canReviewProjectPlan: người khác không duyệt", () => {
  assert.equal(canReviewProjectPlan({ ...base, ownerId: "u2" }), false);
});
test("canReviewProjectPlan: dự án chưa có PIC + admin duyệt được; không admin thì không", () => {
  assert.equal(canReviewProjectPlan({ ...base, ownerId: null, isSystemAdmin: true }), true);
  assert.equal(canReviewProjectPlan({ ...base, ownerId: null }), false);
});

import { canChangeProjectOwner, canChangeProjectPlanner } from "./plan-review-rule";

const own = { userId: "u1", isSystemAdmin: false, isBot: false, ownerId: "u2" as string | null, planStatus: null as string | null, plannerId: null as string | null };

test("canChangeProjectOwner: chưa plan, chưa planner → editor nào cũng đổi được", () => {
  assert.equal(canChangeProjectOwner(own), true);
});
test("canChangeProjectOwner: đã có plan hoặc planner + editor thường → không", () => {
  assert.equal(canChangeProjectOwner({ ...own, planStatus: "cho-duyet" }), false);
  assert.equal(canChangeProjectOwner({ ...own, plannerId: "bot1" }), false);
});
test("canChangeProjectOwner: đã có plan + PIC hiện tại hoặc admin → được", () => {
  assert.equal(canChangeProjectOwner({ ...own, planStatus: "da-duyet", ownerId: "u1" }), true);
  assert.equal(canChangeProjectOwner({ ...own, planStatus: "da-duyet", isSystemAdmin: true }), true);
});
test("canChangeProjectOwner: đã có plan + bot (kể cả ADMIN / PIC) → không", () => {
  assert.equal(canChangeProjectOwner({ ...own, planStatus: "da-duyet", isSystemAdmin: true, isBot: true }), false);
  assert.equal(canChangeProjectOwner({ ...own, planStatus: "da-duyet", ownerId: "u1", isBot: true }), false);
});

const pl = { userId: "u1", isSystemAdmin: false, isBot: false, ownerId: "u2" as string | null, plannerId: "bot1" as string | null, nextPlannerId: null as string | null | undefined };

test("canChangeProjectPlanner: gỡ / đổi planner đã có + editor thường → không; PIC / admin → được; bot → không", () => {
  assert.equal(canChangeProjectPlanner(pl), false);
  assert.equal(canChangeProjectPlanner({ ...pl, nextPlannerId: "bot2" }), false);
  assert.equal(canChangeProjectPlanner({ ...pl, ownerId: "u1" }), true);
  assert.equal(canChangeProjectPlanner({ ...pl, isSystemAdmin: true }), true);
  assert.equal(canChangeProjectPlanner({ ...pl, isSystemAdmin: true, isBot: true }), false);
});
test("canChangeProjectPlanner: không đổi, không gửi, hoặc chưa có planner → luật cũ (được)", () => {
  assert.equal(canChangeProjectPlanner({ ...pl, nextPlannerId: "bot1" }), true);
  assert.equal(canChangeProjectPlanner({ ...pl, nextPlannerId: undefined }), true);
  assert.equal(canChangeProjectPlanner({ ...pl, plannerId: null, nextPlannerId: "bot2" }), true);
});
test("canChangeProjectOwner: request vừa giao planner + đổi PIC → tính là đã có planner", () => {
  assert.equal(canChangeProjectOwner({ ...own, plannerId: "bot1" }), false);
});
