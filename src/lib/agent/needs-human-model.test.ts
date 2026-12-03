import { test } from "node:test";
import assert from "node:assert/strict";
import { needsHumanRecipient, type NeedsHumanFacts } from "./needs-human-model";

const human = (id: string) => ({ id, isAgent: false });
const bot = (id: string) => ({ id, isAgent: true });
const base: NeedsHumanFacts = { project: null, reporter: human("u-reporter"), assignee: bot("b-dev"), actorId: "b-po", from: null };

test("việc đã duyệt trong dự án → PIC dự án", () => {
  assert.equal(needsHumanRecipient({ ...base, project: { owner: human("u-pic"), planHeld: false } }), "u-pic");
});

test("việc người tạo trong dự án → PIC dự án", () => {
  assert.equal(needsHumanRecipient({ ...base, project: { owner: human("u-pic"), planHeld: false } }), "u-pic");
});

test("việc bị plan giữ (chờ duyệt / cần sửa / đã bỏ): CHƯA vào làm (PO đánh dấu lúc đề xuất) → không báo; đã vào làm mà kẹt → báo PIC", () => {
  const project = { owner: human("u-pic"), planHeld: true };
  assert.equal(needsHumanRecipient({ ...base, project }), null);
  assert.equal(needsHumanRecipient({ ...base, project, from: "ai:moi" }), null);
  assert.equal(needsHumanRecipient({ ...base, project, from: "ai:dang-code" }), "u-pic");
});

test("việc lẻ → người tạo; người tạo là bot → người được giao (người thật)", () => {
  assert.equal(needsHumanRecipient(base), "u-reporter");
  assert.equal(needsHumanRecipient({ ...base, reporter: bot("b-po"), assignee: human("u-an") }), "u-an");
});

test("dự án không có PIC → người tạo việc", () => {
  assert.equal(needsHumanRecipient({ ...base, project: { owner: null, planHeld: false } }), "u-reporter");
});

test("không báo bot, không báo chính người vừa đổi; không còn ai → null", () => {
  assert.equal(needsHumanRecipient({ ...base, reporter: bot("b-po"), assignee: bot("b-dev") }), null);
  assert.equal(needsHumanRecipient({ ...base, reporter: human("b-po"), assignee: null }), null);
  assert.equal(needsHumanRecipient({ ...base, project: { owner: bot("b-x"), planHeld: false } }), "u-reporter");
});

test("người phụ trách được báo trước PIC dự án / người tạo / người được giao", () => {
  const project = { owner: human("u-pic"), planHeld: false };
  assert.equal(needsHumanRecipient({ ...base, manager: human("u-mgr"), project }), "u-mgr");
  assert.equal(needsHumanRecipient({ ...base, manager: human("u-mgr") }), "u-mgr");
});

test("người phụ trách là chính người đổi / bot / trống → theo thứ tự cũ (PIC dự án → người tạo → người được giao)", () => {
  const project = { owner: human("u-pic"), planHeld: false };
  assert.equal(needsHumanRecipient({ ...base, manager: human("b-po"), project }), "u-pic");
  assert.equal(needsHumanRecipient({ ...base, manager: bot("b-x"), project }), "u-pic");
  assert.equal(needsHumanRecipient({ ...base, manager: null }), "u-reporter");
});

test("việc bị plan giữ, chưa vào làm → vẫn không báo ai, kể cả có người phụ trách", () => {
  const project = { owner: human("u-pic"), planHeld: true };
  assert.equal(needsHumanRecipient({ ...base, manager: human("u-mgr"), project }), null);
  assert.equal(needsHumanRecipient({ ...base, manager: human("u-mgr"), project, from: "ai:dang-code" }), "u-mgr");
});

test("người vừa DUYỆT việc PO đề xuất còn nhãn Cần người (actorId null): không loại ai — PIC tự duyệt vẫn được báo", () => {
  const project = { owner: human("u-pic"), planHeld: false };
  assert.equal(needsHumanRecipient({ ...base, reporter: bot("b-po"), project, actorId: null }), "u-pic");
  assert.equal(needsHumanRecipient({ ...base, manager: human("u-mgr"), reporter: bot("b-po"), project, actorId: null }), "u-mgr");
  assert.equal(needsHumanRecipient({ ...base, reporter: bot("b-po"), assignee: bot("b-dev"), project: { owner: null, planHeld: false }, actorId: null }), null);
});
