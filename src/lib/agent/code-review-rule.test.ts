import { test } from "node:test";
import assert from "node:assert/strict";
import { canApproveCode, canChangeApprovalOwnership, changesApprovalOwnership } from "./code-review-rule";

const base = { userId: "u1", isSystemAdmin: false, isBot: false, projectOwnerId: null, reporterId: null };

test("bot không bao giờ duyệt code — kể cả bot ADMIN là PIC dự án", () => {
  assert.equal(canApproveCode({ ...base, isBot: true, isSystemAdmin: true, projectOwnerId: "u1" }), false);
});

test("bot là người tạo US ngoài dự án → không duyệt được", () => {
  assert.equal(canApproveCode({ ...base, isBot: true, reporterId: "u1" }), false);
});

test("admin hệ thống (người thật) luôn duyệt được, kể cả không phải PIC / người tạo", () => {
  assert.equal(canApproveCode({ ...base, isSystemAdmin: true, projectOwnerId: "pic" }), true);
  assert.equal(canApproveCode({ ...base, isSystemAdmin: true, reporterId: "u2" }), true);
  assert.equal(canApproveCode({ ...base, isSystemAdmin: true }), true);
});

test("US trong dự án có PIC: chỉ PIC duyệt được", () => {
  assert.equal(canApproveCode({ ...base, projectOwnerId: "u1" }), true);
});

test("US trong dự án có PIC: người tạo US không phải PIC → không duyệt được", () => {
  assert.equal(canApproveCode({ ...base, projectOwnerId: "pic", reporterId: "u1" }), false);
});

test("US ngoài dự án / dự án chưa có PIC: người tạo US duyệt được", () => {
  assert.equal(canApproveCode({ ...base, reporterId: "u1" }), true);
});

test("thành viên chỉ giao lại việc (không phải người tạo) → không duyệt được; không có người tạo → chỉ admin", () => {
  assert.equal(canApproveCode({ ...base, userId: "member", reporterId: "u1" }), false);
  assert.equal(canApproveCode({ ...base, reporterId: "bot-reporter" }), false);
  assert.equal(canApproveCode(base), false);
});

test("changesApprovalOwnership: chỉ khi gửi reporterId / parentId KHÁC hiện tại", () => {
  const cur = { reporterId: "r1", parentId: "e1" };
  assert.equal(changesApprovalOwnership(cur, {}), false);
  assert.equal(changesApprovalOwnership(cur, { reporterId: "r1", parentId: "e1" }), false);
  assert.equal(changesApprovalOwnership(cur, { reporterId: "me" }), true);
  assert.equal(changesApprovalOwnership(cur, { parentId: "e2" }), true);
  assert.equal(changesApprovalOwnership(cur, { parentId: null }), true);
  assert.equal(changesApprovalOwnership({ reporterId: null, parentId: null }, { reporterId: null }), false);
});

test("đổi người báo cáo / item cha khi việc đang trong dây chuyền AI: chỉ người duyệt code hiện tại", () => {
  const facts = { ...base, inPipeline: true, changesOwnership: true };
  // thành viên tự đặt mình làm người báo cáo / chuyển Epic → chặn
  assert.equal(canChangeApprovalOwnership({ ...facts, userId: "member", reporterId: "r1" }), false);
  assert.equal(canChangeApprovalOwnership({ ...facts, userId: "member", projectOwnerId: "pic" }), false);
  // người tạo hiện tại (ngoài dự án) / PIC hiện tại / admin → được
  assert.equal(canChangeApprovalOwnership({ ...facts, userId: "r1", reporterId: "r1" }), true);
  assert.equal(canChangeApprovalOwnership({ ...facts, userId: "pic", projectOwnerId: "pic", reporterId: "r1" }), true);
  assert.equal(canChangeApprovalOwnership({ ...facts, isSystemAdmin: true }), true);
  // người tạo nhưng US thuộc dự án có PIC → không
  assert.equal(canChangeApprovalOwnership({ ...facts, userId: "r1", reporterId: "r1", projectOwnerId: "pic" }), false);
  // bot không bao giờ, kể cả bot ADMIN là người tạo
  assert.equal(canChangeApprovalOwnership({ ...facts, isBot: true, isSystemAdmin: true, reporterId: "u1" }), false);
});

test("việc ngoài dây chuyền / không đổi 2 trường → như cũ (ai sửa được việc cũng đổi được)", () => {
  assert.equal(canChangeApprovalOwnership({ ...base, userId: "member", inPipeline: false, changesOwnership: true }), true);
  assert.equal(canChangeApprovalOwnership({ ...base, userId: "member", isBot: true, inPipeline: true, changesOwnership: false }), true);
});

test("người phụ trách (của việc / subtask / việc cha) duyệt code được — kể cả US trong dự án có PIC khác; bot thì không", () => {
  assert.equal(canApproveCode({ ...base, userId: "mgr", projectOwnerId: "pic", reporterId: "r1", managerIds: ["mgr"] }), true);
  assert.equal(canApproveCode({ ...base, userId: "mgr", managerIds: [null, "mgr"] }), true);
  assert.equal(canApproveCode({ ...base, userId: "member", projectOwnerId: "pic", managerIds: ["mgr", null] }), false);
  assert.equal(canApproveCode({ ...base, userId: "mgr", isBot: true, managerIds: ["mgr"] }), false);
  // PIC dự án vẫn duyệt được khi việc có người phụ trách khác.
  assert.equal(canApproveCode({ ...base, userId: "pic", projectOwnerId: "pic", managerIds: ["mgr"] }), true);
});

test("changesApprovalOwnership: đổi người phụ trách cũng là đổi người duyệt (current không có managerId = trống)", () => {
  const cur = { reporterId: "r1", parentId: "e1", managerId: "m1" };
  assert.equal(changesApprovalOwnership(cur, { managerId: "m1" }), false);
  assert.equal(changesApprovalOwnership(cur, { managerId: "me" }), true);
  assert.equal(changesApprovalOwnership(cur, { managerId: null }), true);
  assert.equal(changesApprovalOwnership({ reporterId: "r1", parentId: "e1" }, { managerId: null }), false);
  assert.equal(changesApprovalOwnership({ reporterId: "r1", parentId: "e1" }, { managerId: "me" }), true);
});

test("đổi người phụ trách khi việc trong dây chuyền AI: chỉ người duyệt hiện tại (admin / PIC / người phụ trách hiện tại / người tạo khi không có PIC)", () => {
  const facts = { ...base, inPipeline: true, changesOwnership: true };
  // thành viên tự đặt mình làm người phụ trách → chặn
  assert.equal(canChangeApprovalOwnership({ ...facts, userId: "member", projectOwnerId: "pic", managerIds: ["m1"] }), false);
  assert.equal(canChangeApprovalOwnership({ ...facts, userId: "member", reporterId: "r1", managerIds: [null] }), false);
  // người phụ trách hiện tại / PIC / admin / người tạo (ngoài dự án) → được
  assert.equal(canChangeApprovalOwnership({ ...facts, userId: "m1", projectOwnerId: "pic", managerIds: ["m1"] }), true);
  assert.equal(canChangeApprovalOwnership({ ...facts, userId: "pic", projectOwnerId: "pic", managerIds: ["m1"] }), true);
  assert.equal(canChangeApprovalOwnership({ ...facts, isSystemAdmin: true, managerIds: ["m1"] }), true);
  assert.equal(canChangeApprovalOwnership({ ...facts, userId: "r1", reporterId: "r1", managerIds: [null] }), true);
  // subtask: người phụ trách việc cha cũng đổi được người phụ trách subtask
  assert.equal(canChangeApprovalOwnership({ ...facts, userId: "parent-mgr", managerIds: ["parent-mgr", "sub-mgr"] }), true);
  // bot không bao giờ
  assert.equal(canChangeApprovalOwnership({ ...facts, isBot: true, userId: "m1", managerIds: ["m1"] }), false);
  // ngoài dây chuyền → ai sửa được việc cũng đổi được
  assert.equal(canChangeApprovalOwnership({ ...base, userId: "member", inPipeline: false, changesOwnership: true }), true);
});
