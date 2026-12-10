import { test } from "node:test";
import assert from "node:assert/strict";
import { toMobileStatus, toMobileStatusDetail } from "./status-model";

test("status cũ giữ 3 giá trị; Hủy → DONE, không còn TODO", () => {
  assert.equal(toMobileStatus("TODO"), "TODO");
  assert.equal(toMobileStatus("IN_PROGRESS"), "IN_PROGRESS");
  assert.equal(toMobileStatus("DONE"), "DONE");
  assert.equal(toMobileStatus("CANCELLED"), "DONE");
  assert.equal(toMobileStatus("IN_REVIEW"), "TODO");
  assert.equal(toMobileStatus("BLOCKED"), "TODO");
  assert.equal(toMobileStatus("LẠ"), "TODO");
});

test("statusDetail đủ 6 trạng thái; giá trị lạ → TODO", () => {
  for (const s of ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED", "CANCELLED"]) assert.equal(toMobileStatusDetail(s), s);
  assert.equal(toMobileStatusDetail("LẠ"), "TODO");
  assert.equal(toMobileStatusDetail(null), "TODO");
});
