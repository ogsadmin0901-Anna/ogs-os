import { test } from "node:test";
import assert from "node:assert/strict";
import {
  adoptBlockReason,
  acceptProjectBlocker,
  adoptEpicDecision,
  adoptTransitionAllowed,
  discoveryCreateBlocker,
  projectChangeBlocker,
  compareDiscoveryRows,
  discoveryOwnerBot,
  discoveryWaitReason,
  isAdoptCandidate,
  needsDiscoveryScore,
  type AdoptFacts,
} from "./discovery-queue";
import { canChangeApprovalOwnership } from "@/lib/agent/code-review-rule";

const BOTS = [
  { id: "b-zeta", username: "zeta-po" },
  { id: "b-alpha", username: "alpha-po" },
];

test("discoveryOwnerBot: có dự án (có Agent lên plan) → planner", () => {
  assert.equal(discoveryOwnerBot({ projectPlannerId: "b-planner" }, BOTS), "b-planner");
});

test("discoveryOwnerBot: chưa có dự án → bot canPlan có username nhỏ nhất", () => {
  assert.equal(discoveryOwnerBot({ projectPlannerId: null }, BOTS), "b-alpha");
});

test("discoveryOwnerBot: không có bot canPlan nào → null (mục chờ người)", () => {
  assert.equal(discoveryOwnerBot({ projectPlannerId: null }, []), null);
});

const accepted = (discoveryProjectId: string | null = "p1") => ({ intake: "ACCEPTED" as const, discoveryProjectId });

test("discoveryWaitReason: có Agent lên plan → null (PO nhận được — trạng thái plan cả dự án không còn giữ)", () => {
  assert.equal(discoveryWaitReason(accepted(), { plannerId: "b-po" }), null);
});

test("discoveryWaitReason: dự án chưa có Agent lên plan → need-planner", () => {
  assert.equal(discoveryWaitReason(accepted(), { plannerId: null }), "need-planner");
});

test("discoveryWaitReason: Làm ngay mà chưa gắn dự án → need-project", () => {
  assert.equal(discoveryWaitReason(accepted(null), null), "need-project");
});

test("discoveryWaitReason: mục chưa Làm ngay → null (không chờ gì)", () => {
  assert.equal(discoveryWaitReason({ intake: "PROPOSED", discoveryProjectId: null }, null), null);
  assert.equal(discoveryWaitReason({ intake: "NEXT", discoveryProjectId: "p1" }, { plannerId: "b" }), null);
});

const facts = (over: Partial<AdoptFacts> = {}): AdoptFacts => ({
  intake: "ACCEPTED",
  discoveryProjectId: "p1",
  parentProjectId: null,
  decidedByHuman: true,
  hasAiLabel: false,
  started: false,
  ...over,
});

test("isAdoptCandidate: người quyết Làm ngay qua Discovery + có dự án + chưa vào dây chuyền + chưa bắt đầu", () => {
  assert.equal(isAdoptCandidate(facts()), true);
  assert.equal(isAdoptCandidate(facts({ parentProjectId: "p2" })), true, "Epic cha thuộc dự án khác vẫn chờ nhận");
  assert.equal(isAdoptCandidate(facts({ hasAiLabel: true })), false);
  assert.equal(isAdoptCandidate(facts({ started: true })), false);
  assert.equal(isAdoptCandidate(facts({ intake: "PROPOSED" })), false);
  assert.equal(isAdoptCandidate(facts({ discoveryProjectId: null })), false);
});

test("isAdoptCandidate: việc Backlog thường (không qua Discovery) gắn dự án KHÔNG vào hàng nhận", () => {
  assert.equal(isAdoptCandidate(facts({ decidedByHuman: false })), false);
  assert.equal(adoptBlockReason(facts({ decidedByHuman: false }))?.status, 409);
});

test("thử lại sau khi PATCH xong mà /state hỏng: mục đã nằm trong Epic dự án, chưa có nhãn → vẫn ở hàng nhận + adoptFor chạy lại được", () => {
  const stranded = facts({ parentProjectId: "p1" });
  assert.equal(isAdoptCandidate(stranded), true);
  assert.equal(adoptBlockReason(stranded), null);
  // Đã gắn ai:spec-san-sang (lượt trước xong hẳn) → ra khỏi hàng, adoptFor 409.
  assert.equal(isAdoptCandidate({ ...stranded, hasAiLabel: true }), false);
  assert.equal(adoptBlockReason({ ...stranded, hasAiLabel: true })?.status, 409);
});

test("adoptBlockReason: đã vào dây chuyền AI / đã bắt đầu → 409", () => {
  assert.equal(adoptBlockReason(facts()), null);
  assert.equal(adoptBlockReason(facts({ hasAiLabel: true }))?.status, 409);
  assert.equal(adoptBlockReason(facts({ started: true }))?.status, 409);
});

test("đưa vào dự án đặt Epic cha TRƯỚC khi gắn ai:spec-san-sang → luật khoá cha của Task 5 không chặn bot", () => {
  // adoptBlockReason chỉ cho đi khi mục chưa có nhãn ai:* → lúc PATCH parent, inPipeline = false.
  assert.equal(adoptBlockReason(facts({ hasAiLabel: false })), null);
  const bot = { userId: "b-po", isSystemAdmin: false, isBot: true, projectOwnerId: "u-pic", reporterId: "u-1" };
  assert.equal(canChangeApprovalOwnership({ ...bot, inPipeline: false, changesOwnership: true }), true);
  // Đối chứng: nếu đã có nhãn ai:* thì bot bị chặn — vì vậy đường nhận từ chối từ trước (409) thay vì để updateWorkItem ném lỗi.
  assert.equal(canChangeApprovalOwnership({ ...bot, inPipeline: true, changesOwnership: true }), false);
});

test("needsDiscoveryScore: chưa chấm, hoặc người bình luận sau lần chấm", () => {
  const at = new Date("2026-11-10T08:00:00Z");
  assert.equal(needsDiscoveryScore({ scoredAt: null, lastHumanCommentAt: null }), true);
  assert.equal(needsDiscoveryScore({ scoredAt: at, lastHumanCommentAt: null }), false);
  assert.equal(needsDiscoveryScore({ scoredAt: at, lastHumanCommentAt: new Date("2026-11-10T07:00:00Z") }), false);
  assert.equal(needsDiscoveryScore({ scoredAt: at, lastHumanCommentAt: new Date("2026-11-10T09:00:00Z") }), true);
});

test("compareDiscoveryRows: Ưu tiên giảm dần, chưa chấm cuối, hoà thì giữ thứ tự cũ", () => {
  const rows = [
    { id: "a", priority: null, order: 0 },
    { id: "b", priority: 2, order: 1 },
    { id: "c", priority: 12.5, order: 2 },
    { id: "d", priority: 2, order: 3 },
    { id: "e", priority: null, order: 4 },
  ];
  const sorted = [...rows].sort(compareDiscoveryRows);
  assert.deepEqual(sorted.map((r) => r.id), ["c", "b", "d", "a", "e"]);
});

test("adoptTransitionAllowed: chỉ Agent lên plan, mục Làm ngay đã nằm trong Epic đúng dự án", () => {
  const ok = {
    canPlan: true, botId: "b-po", intake: "ACCEPTED" as const, discoveryProjectId: "p1", parentProjectId: "p1", decidedByHuman: true,
    plannerId: "b-po",
  };
  assert.equal(adoptTransitionAllowed(ok), true);
  assert.equal(adoptTransitionAllowed({ ...ok, canPlan: false }), false);
  assert.equal(adoptTransitionAllowed({ ...ok, botId: "b-khac" }), false);
  assert.equal(adoptTransitionAllowed({ ...ok, intake: "PROPOSED" }), false);
  assert.equal(adoptTransitionAllowed({ ...ok, parentProjectId: null }), false, "chưa gắn Epic của dự án");
  assert.equal(adoptTransitionAllowed({ ...ok, parentProjectId: "p2" }), false, "Epic của dự án khác");
  assert.equal(adoptTransitionAllowed({ ...ok, discoveryProjectId: null, parentProjectId: null }), false, "mục không phải Discovery");
  assert.equal(adoptTransitionAllowed({ ...ok, decidedByHuman: false }), false, "việc không do người quyết qua Discovery");
});

test("acceptProjectBlocker: Làm ngay bắt buộc có dự án khi space có dự án (chọn trong hộp quyết nếu mục chưa có)", () => {
  assert.equal(acceptProjectBlocker({ missingProject: 0, chosenProject: false, spaceHasProjects: true }), null);
  assert.equal(acceptProjectBlocker({ missingProject: 2, chosenProject: true, spaceHasProjects: true }), null);
  assert.match(acceptProjectBlocker({ missingProject: 1, chosenProject: false, spaceHasProjects: true }) ?? "", /Chọn dự án/);
  // Space chưa có dự án nào: không có gì để chọn → Làm ngay như cũ.
  assert.equal(acceptProjectBlocker({ missingProject: 3, chosenProject: false, spaceHasProjects: false }), null);
});

test("projectChangeBlocker: mục còn ở Discovery → ai sửa được mục đổi được; việc Backlog thường → không gắn được dự án", () => {
  const base = { proposable: true, intake: "PROPOSED" as const, decidedByHuman: false, adopted: false, isBot: false, canDecide: false, projectId: "p1" };
  assert.equal(projectChangeBlocker(base), null);
  assert.equal(projectChangeBlocker({ ...base, projectId: null }), null, "mục Discovery bỏ trống được");
  assert.match(projectChangeBlocker({ ...base, proposable: false }) ?? "", /Story/);
  assert.match(projectChangeBlocker({ ...base, isBot: true }) ?? "", /Bot/);
  // Việc ACCEPTED tạo thẳng vào Backlog (không qua Discovery): kể cả người có quyền quyết cũng không gắn dự án (chặn lối tắt vào hàng PO).
  assert.ok(projectChangeBlocker({ ...base, intake: "ACCEPTED", canDecide: true }));
});

test("projectChangeBlocker: mục đã Làm ngay qua Discovery → chỉ người có quyền quyết, không bỏ trống, chưa vào Epic dự án", () => {
  const acc = { proposable: true, intake: "ACCEPTED" as const, decidedByHuman: true, adopted: false, isBot: false, canDecide: true, projectId: "p2" };
  assert.equal(projectChangeBlocker(acc), null);
  assert.match(projectChangeBlocker({ ...acc, canDecide: false }) ?? "", /quyền quyết/);
  assert.match(projectChangeBlocker({ ...acc, projectId: null }) ?? "", /cần có dự án/);
  assert.match(projectChangeBlocker({ ...acc, adopted: true }) ?? "", /Epic/);
});

test("adoptEpicDecision: mỗi mục tối đa 1 Epic nhận — POST lặp dùng lại, Epic đã rời dự án → 409, đã xoá → tạo mới", () => {
  assert.equal(adoptEpicDecision(null), "create");
  assert.equal(adoptEpicDecision({ exists: false, inProject: false }), "create");
  assert.equal(adoptEpicDecision({ exists: true, inProject: true }), "reuse");
  assert.equal(adoptEpicDecision({ exists: true, inProject: false }), "conflict");
});

test("discoveryCreateBlocker: space có bảng Feedback (QMSDEV, EXC…) → 409; không Scrum / loại không đề xuất được → 400", () => {
  const ok = { scrum: true, feedbackBoard: false, proposable: true };
  assert.equal(discoveryCreateBlocker(ok), null);
  assert.equal(discoveryCreateBlocker({ ...ok, feedbackBoard: true })?.status, 409);
  assert.equal(discoveryCreateBlocker({ ...ok, scrum: false })?.status, 400);
  assert.equal(discoveryCreateBlocker({ ...ok, proposable: false })?.status, 400);
});
