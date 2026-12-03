import { test } from "node:test";
import assert from "node:assert/strict";
import { claimBlockReason, takeoverBlockReason, type ClaimFacts, type TakeoverFacts } from "./dev-takeover-model";
import { isDevRole } from "./direct-work-model";

// dev-3 rảnh nhận thay việc chưa bắt đầu đang giao cho dev-2.
const ok: TakeoverFacts = { callerIsDev: true, callerId: "dev3", from: { id: "dev2", isDev: true }, assigneeId: "dev2", aiState: null, status: "TODO", heldByPlan: false };

test("bot Dev nhận thay việc chưa bắt đầu của bot Dev khác → được", () => {
  assert.equal(takeoverBlockReason(ok, "agent-dev-2"), null);
  assert.equal(takeoverBlockReason({ ...ok, status: "IN_PROGRESS" }, "agent-dev-2"), null);
});

test("việc đã có spec chờ Dev nhận (ai:spec-san-sang — vd US trong plan đã duyệt) cũng nhận thay được; các bước sau thì không", () => {
  assert.equal(takeoverBlockReason({ ...ok, aiState: "ai:spec-san-sang" }, "agent-dev-2"), null);
  for (const s of ["ai:moi", "ai:dang-phan-tich", "ai:dang-code", "ai:dev-cho-tra-loi", "ai:cho-review", "ai:cho-duyet-code", "ai:can-nguoi", "ai:xong"]) {
    assert.equal(takeoverBlockReason({ ...ok, aiState: s }, "agent-dev-2")?.status, 409, s);
  }
});

test("việc PO đề xuất đang chờ duyệt / cần sửa / đã bỏ (bị giữ) → 409, không nhận thay", () => {
  const held = takeoverBlockReason({ ...ok, heldByPlan: true }, "agent-dev-2");
  assert.equal(held?.status, 409);
  assert.match(held?.message ?? "", /chờ duyệt/);
});

test("bot gọi / from không phải bot Dev → 403", () => {
  assert.equal(takeoverBlockReason({ ...ok, callerIsDev: false }, "agent-dev-2")?.status, 403);
  assert.equal(takeoverBlockReason({ ...ok, from: { id: "dev2", isDev: false } }, "agent-dev-2")?.status, 403);
  assert.equal(takeoverBlockReason({ ...ok, from: null }, "khong-co")?.status, 403);
});

test("người làm khác from (bot rảnh khác đã nhận trước — 2 bot cùng nhận), đã bắt đầu, đã Xong, nhận của chính mình → 409", () => {
  const raced = takeoverBlockReason({ ...ok, assigneeId: "dev4" }, "agent-dev-2");
  assert.equal(raced?.status, 409);
  assert.match(raced?.message ?? "", /không còn giao cho agent-dev-2/);
  assert.equal(takeoverBlockReason({ ...ok, aiState: "ai:dang-code" }, "agent-dev-2")?.status, 409);
  assert.equal(takeoverBlockReason({ ...ok, status: "DONE" }, "agent-dev-2")?.status, 409);
  assert.equal(takeoverBlockReason({ ...ok, from: { id: "dev3", isDev: true }, assigneeId: "dev3" }, "agent-dev-3")?.status, 409);
});

test("isDevRole: chỉ hồ sơ vai dev (không phân biệt hoa thường / khoảng trắng)", () => {
  assert.equal(isDevRole("dev"), true);
  assert.equal(isDevRole(" DEV "), true);
  for (const r of ["po", "pm", "review", "tester", "", null, undefined]) assert.equal(isDevRole(r), false, String(r));
});

// Nhận việc đã có spec (ai:spec-san-sang → ai:dang-code): bot Dev bận có thể đã bị bot Dev rảnh nhận thay.
const claim: ClaimFacts = { from: "ai:spec-san-sang", to: "ai:dang-code", callerId: "dev2", assigneeId: "dev3", devBotIds: new Set(["dev2", "dev3"]) };

test("claimBlockReason: bot Dev nhận việc đã có spec mà người làm là bot Dev KHÁC → chặn (việc đã được nhận thay)", () => {
  assert.equal(claimBlockReason(claim), "Việc đã được bot Dev khác nhận");
});

test("claimBlockReason: chính bot là người làm, việc giao người / chưa giao ai, hoặc bot gọi không phải Dev → như cũ", () => {
  assert.equal(claimBlockReason({ ...claim, assigneeId: "dev2" }), null);
  assert.equal(claimBlockReason({ ...claim, assigneeId: "nguoi-1" }), null);
  assert.equal(claimBlockReason({ ...claim, assigneeId: null }), null);
  assert.equal(claimBlockReason({ ...claim, devBotIds: new Set(["dev3"]) }), null);
  assert.equal(claimBlockReason({ ...claim, devBotIds: new Set(["dev2"]) }), null);
});

test("claimBlockReason: chỉ xét cạnh ai:spec-san-sang → ai:dang-code", () => {
  assert.equal(claimBlockReason({ ...claim, from: null }), null);
  assert.equal(claimBlockReason({ ...claim, from: "ai:dev-cho-tra-loi" }), null);
  assert.equal(claimBlockReason({ ...claim, to: "ai:can-nguoi" }), null);
});
