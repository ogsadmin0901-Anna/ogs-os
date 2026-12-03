import { test } from "node:test";
import assert from "node:assert/strict";
import { approverIdsOf, parseSendBackBody, sendBackBlock, sendBackCallerBlock } from "./send-back-model";
import { AI_STATES } from "./pipeline";

const at = (min: number) => new Date(Date.UTC(2026, 10, 20, 4, min));
const human = { authorIsBot: false, authorLocked: false, text: "làm cho tất cả chế độ đi", createdAt: at(13) };

test("parseSendBackBody: bắt buộc commentId chuỗi ≤ 40 ký tự", () => {
  assert.deepEqual(parseSendBackBody({ commentId: " c1 " }), { commentId: "c1" });
  assert.ok("error" in parseSendBackBody({}));
  assert.ok("error" in parseSendBackBody({ commentId: 12 }));
  assert.ok("error" in parseSendBackBody({ commentId: "x".repeat(41) }));
});

test("sendBackBlock: chờ duyệt code / xong + bình luận người mới → được", () => {
  assert.equal(sendBackBlock({ state: AI_STATES.CODE_REVIEW, comment: human, enteredAt: at(5) }), null);
  assert.equal(sendBackBlock({ state: AI_STATES.DONE, comment: human, enteredAt: at(5) }), null);
});

test("sendBackBlock: trạng thái khác → 409 (người vừa bấm nút / bot đã chuyển)", () => {
  assert.equal(sendBackBlock({ state: AI_STATES.CODING, comment: human, enteredAt: at(5) })?.status, 409);
  assert.equal(sendBackBlock({ state: null, comment: human, enteredAt: null })?.status, 409);
  assert.equal(sendBackBlock({ state: AI_STATES.NEEDS_HUMAN, comment: human, enteredAt: null })?.status, 409);
  assert.equal(sendBackBlock({ state: AI_STATES.HUMAN_STEP, comment: human, enteredAt: null })?.status, 409);
  assert.equal(sendBackBlock({ state: AI_STATES.MERGING, comment: human, enteredAt: null })?.status, 409);
});

test("sendBackBlock: bước agent kiểm (agent kiểm thấy người yêu cầu sửa) — cùng luật bình luận mới hơn lúc vào bước", () => {
  for (const state of [AI_STATES.REVIEW, AI_STATES.UIUX, AI_STATES.QA, AI_STATES.AGENT_STEP]) {
    assert.equal(sendBackBlock({ state, comment: human, enteredAt: at(5) }), null);
    assert.equal(sendBackBlock({ state, comment: human, enteredAt: at(20) })?.status, 409);
    assert.equal(sendBackBlock({ state, comment: { ...human, authorIsBot: true }, enteredAt: at(5) })?.status, 400);
  }
});

test("sendBackBlock: người viết đã bị khoá → không được", () => {
  assert.equal(sendBackBlock({ state: AI_STATES.CODE_REVIEW, comment: { ...human, authorLocked: true }, enteredAt: at(5) })?.status, 400);
});

test("sendBackBlock: không dùng lại 1 bình luận — sau lần trả Dev, việc có dòng lịch sử mới (mới hơn bình luận) → 409", () => {
  // Lần 1: chờ duyệt code từ 04:05, bình luận 04:13 → được; OS ghi aiState → ai:dang-code lúc 04:14.
  assert.equal(sendBackBlock({ state: AI_STATES.CODE_REVIEW, comment: human, enteredAt: at(5) }), null);
  // Dev sửa, việc quay lại chờ duyệt code lúc 04:40 → cùng bình luận 04:13 không mở lại / trả Dev lần nữa.
  assert.equal(sendBackBlock({ state: AI_STATES.CODE_REVIEW, comment: human, enteredAt: at(40) })?.status, 409);
  assert.equal(sendBackBlock({ state: AI_STATES.DONE, comment: human, enteredAt: at(40) })?.status, 409);
  // Việc chưa có lịch sử bước → không cho bot (người bấm nút).
  assert.equal(sendBackBlock({ state: AI_STATES.DONE, comment: human, enteredAt: null })?.status, 409);
});

test("sendBackCallerBlock: Chờ duyệt code / Xong — chỉ Agent PO (hồ sơ po hoặc token canPlan)", () => {
  const step = { stepRole: null, stepBotId: null };
  assert.equal(sendBackCallerBlock(AI_STATES.CODE_REVIEW, { callerId: "po", roles: ["pm"], canPlan: false }, step), null);
  assert.equal(sendBackCallerBlock(AI_STATES.DONE, { callerId: "po", roles: [], canPlan: true }, step), null);
  assert.ok(sendBackCallerBlock(AI_STATES.DONE, { callerId: "dev", roles: ["dev"], canPlan: false }, step));
  assert.ok(sendBackCallerBlock(AI_STATES.CODE_REVIEW, { callerId: "rv", roles: ["review"], canPlan: false }, step));
  assert.ok(sendBackCallerBlock(AI_STATES.CODE_REVIEW, { callerId: "x", roles: [], canPlan: false }, step));
});

test("sendBackCallerBlock: bước kiểm — chỉ bot đúng vai của bước, đúng bot được giao (nếu giao riêng)", () => {
  const review = { stepRole: "review" as const, stepBotId: null };
  assert.equal(sendBackCallerBlock(AI_STATES.REVIEW, { callerId: "rv", roles: ["review"], canPlan: false }, review), null);
  assert.ok(sendBackCallerBlock(AI_STATES.REVIEW, { callerId: "po", roles: ["pm"], canPlan: true }, review));
  assert.ok(sendBackCallerBlock(AI_STATES.REVIEW, { callerId: "t", roles: ["tester"], canPlan: false }, review));
  assert.ok(sendBackCallerBlock(AI_STATES.REVIEW, { callerId: "x", roles: [], canPlan: false }, review));
  const assigned = { stepRole: "uiux" as const, stepBotId: "ux-2" };
  assert.equal(sendBackCallerBlock(AI_STATES.AGENT_STEP, { callerId: "ux-2", roles: ["uiux"], canPlan: false }, assigned), null);
  assert.ok(sendBackCallerBlock(AI_STATES.AGENT_STEP, { callerId: "ux-1", roles: ["uiux"], canPlan: false }, assigned));
  assert.ok(sendBackCallerBlock(AI_STATES.AGENT_STEP, { callerId: "ux-1", roles: ["uiux"], canPlan: false }, { stepRole: null, stepBotId: null }));
});

test("sendBackBlock: bình luận bot / câu nút bấm / bình luận cũ → không được", () => {
  assert.equal(sendBackBlock({ state: AI_STATES.CODE_REVIEW, comment: null, enteredAt: null })?.status, 400);
  assert.equal(sendBackBlock({ state: AI_STATES.CODE_REVIEW, comment: { ...human, authorIsBot: true }, enteredAt: null })?.status, 400);
  assert.equal(sendBackBlock({ state: AI_STATES.DONE, comment: { ...human, text: "✅ Duyệt code — gộp vào nhánh dev" }, enteredAt: null })?.status, 400);
  assert.equal(sendBackBlock({ state: AI_STATES.CODE_REVIEW, comment: human, enteredAt: at(13) })?.status, 409);
  assert.equal(sendBackBlock({ state: AI_STATES.CODE_REVIEW, comment: human, enteredAt: at(20) })?.status, 409);
});

test("approverIdsOf: cùng luật canApproveCode — chỉ định thay tất cả; không thì người phụ trách + PIC (không PIC → người tạo)", () => {
  assert.deepEqual(approverIdsOf({ assignedApproverId: "u9", managerIds: ["m1"], projectOwnerId: "p1", reporterId: "r1" }), ["u9"]);
  assert.deepEqual(approverIdsOf({ assignedApproverId: null, managerIds: ["m1", null], projectOwnerId: "p1", reporterId: "r1" }), ["m1", "p1"]);
  assert.deepEqual(approverIdsOf({ assignedApproverId: null, managerIds: [null], projectOwnerId: null, reporterId: "r1" }), ["r1"]);
  assert.deepEqual(approverIdsOf({ assignedApproverId: null, managerIds: ["r1"], projectOwnerId: null, reporterId: "r1" }), ["r1"]);
  assert.deepEqual(approverIdsOf({ assignedApproverId: null, managerIds: [], projectOwnerId: null, reporterId: null }), []);
});
