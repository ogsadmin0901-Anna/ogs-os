import { test } from "node:test";
import assert from "node:assert/strict";
import {
  preferredSpaceId,
  quickCreateContextFromPath,
  quickCreateContextKey,
  quickCreateKinds,
  quickCreateMenuMode,
} from "./quick-create-menu-model";

test("quickCreateContextFromPath: hồ sơ khách, dự án, space, ngoài space", () => {
  assert.deepEqual(quickCreateContextFromPath("/spaces/s1/customers/c1"), { spaceId: "s1", customerId: "c1", projectId: null });
  assert.deepEqual(quickCreateContextFromPath("/spaces/s1/customers/c1?tab=deals"), { spaceId: "s1", customerId: "c1", projectId: null });
  assert.deepEqual(quickCreateContextFromPath("/spaces/s2/projects/p9/"), { spaceId: "s2", customerId: null, projectId: "p9" });
  assert.deepEqual(quickCreateContextFromPath("/spaces/s3/customers"), { spaceId: "s3", customerId: null, projectId: null });
  assert.deepEqual(quickCreateContextFromPath("/spaces/s3/backlog"), { spaceId: "s3", customerId: null, projectId: null });
  assert.deepEqual(quickCreateContextFromPath("/calendar"), { spaceId: null, customerId: null, projectId: null });
  assert.deepEqual(quickCreateContextFromPath(null), { spaceId: null, customerId: null, projectId: null });
});

test("quickCreateContextKey: chỉ hồ sơ khách / dự án có khoá", () => {
  assert.equal(quickCreateContextKey({ spaceId: "s", customerId: "c", projectId: null }), "customer:s:c");
  assert.equal(quickCreateContextKey({ spaceId: "s", customerId: null, projectId: "p" }), "project:s:p");
  assert.equal(quickCreateContextKey({ spaceId: "s", customerId: null, projectId: null }), "");
});

test("quickCreateKinds: theo quyền, thứ tự Khách · Deal · Task", () => {
  assert.deepEqual(quickCreateKinds({ customerSpaces: 1, dealSpaces: 1, canTask: true, customer: null }), ["customer", "deal", "task"]);
  assert.deepEqual(quickCreateKinds({ customerSpaces: 0, dealSpaces: 0, canTask: true, customer: null }), ["task"]);
  assert.deepEqual(quickCreateKinds({ customerSpaces: 0, dealSpaces: 0, canTask: false, customer: null }), []);
});

test("quickCreateKinds: ở hồ sơ khách mà không có quyền tạo deal ở space đó → không có Deal", () => {
  assert.deepEqual(quickCreateKinds({ customerSpaces: 1, dealSpaces: 2, canTask: true, customer: { canDeal: false } }), ["customer", "task"]);
  assert.deepEqual(quickCreateKinds({ customerSpaces: 0, dealSpaces: 1, canTask: false, customer: { canDeal: true } }), ["deal"]);
});

test("quickCreateMenuMode: ẩn / mở thẳng / menu", () => {
  assert.equal(quickCreateMenuMode([]), "hidden");
  assert.equal(quickCreateMenuMode(["task"]), "direct");
  assert.equal(quickCreateMenuMode(["customer", "task"]), "menu");
});

test("preferredSpaceId: space đang mở, chỉ 1 space, còn lại null", () => {
  const spaces = [{ id: "a" }, { id: "b" }];
  assert.equal(preferredSpaceId(spaces, "b"), "b");
  assert.equal(preferredSpaceId(spaces, "x"), null);
  assert.equal(preferredSpaceId([{ id: "a" }], null), "a");
  assert.equal(preferredSpaceId([], "a"), null);
});

test("quickCreateKinds: OGS-413 — Cuộc họp đứng sau Việc, chỉ khi tạo được cuộc họp", () => {
  assert.deepEqual(quickCreateKinds({ customerSpaces: 1, dealSpaces: 1, canTask: true, customer: null, canMeeting: true }), ["customer", "deal", "task", "meeting"]);
  assert.deepEqual(quickCreateKinds({ customerSpaces: 0, dealSpaces: 0, canTask: false, customer: null, canMeeting: true }), ["meeting"]);
  assert.deepEqual(quickCreateKinds({ customerSpaces: 0, dealSpaces: 0, canTask: true, customer: null, canMeeting: false }), ["task"]);
  assert.equal(quickCreateMenuMode(["task", "meeting"]), "menu");
});
