import { test } from "node:test";
import assert from "node:assert/strict";
import { DONE_REOPEN_MESSAGE, doneReopenBlock, isDoneReopen, isOpenWorkStatus } from "./done-guard-model";

// OGS-314 — máy (agent / API / MCP / automation) không mở lại việc đã Xong.

test("isOpenWorkStatus: Xong / Hủy / rỗng không phải trạng thái mở", () => {
  for (const s of ["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED"]) assert.equal(isOpenWorkStatus(s), true, s);
  for (const s of ["DONE", "CANCELLED", "", null, undefined]) assert.equal(isOpenWorkStatus(s), false, String(s));
});

test("isDoneReopen: chỉ Xong → trạng thái mở", () => {
  assert.equal(isDoneReopen("DONE", "IN_PROGRESS"), true);
  assert.equal(isDoneReopen("DONE", "TODO"), true);
  assert.equal(isDoneReopen("DONE", "IN_REVIEW"), true);
  assert.equal(isDoneReopen("DONE", "BLOCKED"), true);
  // Không phải mở lại.
  assert.equal(isDoneReopen("DONE", "DONE"), false);
  assert.equal(isDoneReopen("DONE", "CANCELLED"), false);
  assert.equal(isDoneReopen("DONE", undefined), false);
  // Chờ duyệt code / đang làm → agent vẫn đổi được như cũ.
  assert.equal(isDoneReopen("IN_REVIEW", "IN_PROGRESS"), false);
  assert.equal(isDoneReopen("TODO", "IN_PROGRESS"), false);
  assert.equal(isDoneReopen(null, "IN_PROGRESS"), false);
  // Việc Hủy không thuộc luật này.
  assert.equal(isDoneReopen("CANCELLED", "TODO"), false);
});

test("doneReopenBlock: câu báo rõ ràng, nói người phải làm gì", () => {
  assert.equal(doneReopenBlock("DONE", "IN_PROGRESS"), DONE_REOPEN_MESSAGE);
  assert.match(DONE_REOPEN_MESSAGE, /Yêu cầu sửa tiếp/);
  assert.match(DONE_REOPEN_MESSAGE, /bỏ tick/);
  assert.equal(doneReopenBlock("IN_REVIEW", "IN_PROGRESS"), null);
});
