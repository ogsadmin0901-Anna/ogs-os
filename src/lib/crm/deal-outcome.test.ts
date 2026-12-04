// node:test — chạy: node --import tsx --test src/lib/crm/deal-outcome.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { dealOutcome } from "@/lib/crm/deal-outcome";

test("phase của stage quyết định trước", () => {
  assert.equal(dealOutcome("TODO", "Bất kỳ", "WON"), "WON");
  assert.equal(dealOutcome("DONE", "Closed Lost", "LOST"), "LOST");
  assert.equal(dealOutcome("DONE", "Deposit", "QUALIFIED"), "OPEN");
});

test("stage không có phase: DONE = Won, tên stage lost / won", () => {
  assert.equal(dealOutcome("DONE", null), "WON");
  assert.equal(dealOutcome("TODO", "Closed Lost"), "LOST");
  assert.equal(dealOutcome("TODO", "Thất bại"), "LOST");
  assert.equal(dealOutcome("TODO", "Won"), "WON");
  assert.equal(dealOutcome("IN_PROGRESS", "Follow up"), "OPEN");
});
