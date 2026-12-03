import { test } from "node:test";
import assert from "node:assert/strict";
import {
  directSubtaskRole,
  isOwnSubtask,
  isPipelineSubtask,
  isUnstartedSubtaskFor,
  mergeOldestFirst,
  subtaskAiState,
  subtaskCode,
  type SubtaskCandidate,
} from "./subtask-read-model";

const BOT = "bot-dev";
const PERSON = "nguoi-1";

// Subtask giao Agent Dev dưới US của người, chưa vào dây chuyền.
const base: SubtaskCandidate = { assigneeId: BOT, status: "TODO", aiState: null, parentAssigneeId: PERSON };

const human = { bySelf: false, isBot: false, text: "Tìm giúp giá camera AI" };
const selfResult = { bySelf: true, isBot: true, text: "🤖 RESEARCH-AI · TÌM HIỂU · EXC-1392\n\n1. …" };

test("subtaskCode: mã theo space key của cha + số subtask; thiếu → null", () => {
  assert.equal(subtaskCode("EXC", 1392), "EXC-1392");
  assert.equal(subtaskCode(null, 1392), null);
  assert.equal(subtaskCode("EXC", null), null);
});

test("subtaskAiState: giá trị ai:* hợp lệ giữ, lạ / rỗng → null", () => {
  assert.equal(subtaskAiState("ai:dang-code"), "ai:dang-code");
  assert.equal(subtaskAiState("ai:la-lam"), null);
  assert.equal(subtaskAiState(""), null);
  assert.equal(subtaskAiState(null), null);
});

// Review Focus 1: US giao Agent Dev có subtask cũng giao Agent Dev → checklist của US, không thành việc riêng.
test("Luật nhận: việc cha giao chính bot → subtask KHÔNG là việc riêng (unstarted / dây chuyền / giao thẳng)", () => {
  const checklist: SubtaskCandidate = { ...base, parentAssigneeId: BOT };
  assert.equal(isOwnSubtask(checklist), false);
  assert.equal(isUnstartedSubtaskFor(checklist, BOT), false);
  assert.equal(isUnstartedSubtaskFor(checklist, BOT), false);
  assert.equal(isPipelineSubtask({ ...checklist, aiState: "ai:dang-code" }), false);
  assert.equal(directSubtaskRole(checklist, BOT, "research", []), null);
});

test("Luật nhận: subtask giao bot dưới US của người / US chưa giao ai → việc riêng của bot", () => {
  assert.equal(isOwnSubtask(base), true);
  assert.equal(isUnstartedSubtaskFor(base, BOT), true);
  assert.equal(isUnstartedSubtaskFor({ ...base, parentAssigneeId: null }, BOT), true);
});

test("Luật nhận: subtask chưa giao ai / giao người khác → không phải việc của bot", () => {
  assert.equal(isOwnSubtask({ ...base, assigneeId: null }), false);
  assert.equal(isUnstartedSubtaskFor({ ...base, assigneeId: null }, BOT), false);
  assert.equal(isUnstartedSubtaskFor({ ...base, assigneeId: "bot-khac" }, BOT), false);
});

// Review Focus 2: cha đã có nhãn ai:* (vd ai:xong) — trạng thái cha không phải đầu vào của luật → subtask vẫn nhận.
test("Cha đang / đã đi dây chuyền (ai:xong) không ẩn subtask: chỉ xét người làm của cha", () => {
  // SubtaskCandidate không có trạng thái cha: luật chỉ đọc parentAssigneeId. US ai:xong giao người, subtask giao bot → nhận.
  assert.equal(isUnstartedSubtaskFor({ ...base, parentAssigneeId: PERSON }, BOT), true);
  assert.equal(directSubtaskRole(base, BOT, "research", []), "research");
});

// Review Focus 3: subtask DONE không xuất hiện ở việc chưa nhận / giao thẳng.
test("Subtask DONE → không là việc chưa nhận (cả sprint hiện tại) và không là việc giao thẳng", () => {
  const done: SubtaskCandidate = { ...base, status: "DONE" };
  assert.equal(isUnstartedSubtaskFor(done, BOT), false);
  assert.equal(isUnstartedSubtaskFor(done, BOT), false);
  assert.equal(directSubtaskRole(done, BOT, "research", []), null);
});

test("Việc chưa nhận: chưa Xong là nhận (cả subtask đã kéo sang Đang làm rồi mới giao bot — như work item, EXC-1296)", () => {
  const doing: SubtaskCandidate = { ...base, status: "IN_PROGRESS" };
  assert.equal(isUnstartedSubtaskFor(doing, BOT), true);
  assert.equal(isUnstartedSubtaskFor(doing, BOT), true);
});

test("Đã có trạng thái AI → không còn là việc chưa nhận / giao thẳng, mà là việc trong dây chuyền", () => {
  const piped: SubtaskCandidate = { ...base, aiState: "ai:dang-code" };
  assert.equal(isUnstartedSubtaskFor(piped, BOT), false);
  assert.equal(directSubtaskRole(piped, BOT, "research", []), null);
  assert.equal(isPipelineSubtask(piped), true);
  assert.equal(isPipelineSubtask({ ...piped, aiState: "ai:la" }), false);
  assert.equal(isPipelineSubtask(base), false);
});

test("Giao thẳng subtask: chờ bot khi chưa trả lời / người nói sau kết quả; bot Dev (role null) → null", () => {
  assert.equal(directSubtaskRole(base, BOT, "research", [selfResult]), null);
  assert.equal(directSubtaskRole(base, BOT, "research", [human, selfResult]), "research");
  assert.equal(directSubtaskRole(base, BOT, null, []), null);
  assert.equal(directSubtaskRole({ ...base, assigneeId: "bot-khac" }, BOT, "research", []), null);
});

test("mergeOldestFirst: gộp task + subtask cũ nhất trước, cắt theo limit, không đổi danh sách gốc", () => {
  const a = [{ createdAt: "2026-11-01T00:00:00.000Z", k: "a1" }, { createdAt: "2026-11-05T00:00:00.000Z", k: "a2" }];
  const b = [{ createdAt: "2026-11-03T00:00:00.000Z", k: "b1" }];
  assert.deepEqual(mergeOldestFirst(a, b, 10).map((x) => x.k), ["a1", "b1", "a2"]);
  assert.deepEqual(mergeOldestFirst(a, b, 2).map((x) => x.k), ["a1", "b1"]);
  assert.equal(a.length, 2);
});
