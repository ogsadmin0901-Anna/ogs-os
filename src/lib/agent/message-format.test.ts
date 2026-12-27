import { test } from "node:test";
import assert from "node:assert/strict";
import { AGENT_DIRECT_MESSAGE_MAX_LENGTH, AGENT_MESSAGE_MAX_LENGTH, buildDirectMessage, buildTaskMessage, taskUrl } from "./message-format";

const task = { code: "TASK-0044", title: "Hoạch toán  kế toán\n", url: "https://os.example.com/spaces/s1/work-items/w1" };

test("buildTaskMessage: lời bot + mã task + link", () => {
  assert.equal(
    buildTaskMessage("  Chị xem giúp em 6 câu hỏi trên task nhé ", task),
    "Chị xem giúp em 6 câu hỏi trên task nhé\n\n📌 TASK-0044 · Hoạch toán kế toán\nhttps://os.example.com/spaces/s1/work-items/w1",
  );
});

test("buildTaskMessage OGS-331: việc con → TASK cha › tên; không có mã → chỉ tên", () => {
  const url = "https://os.example.com/spaces/s1/work-items/w1";
  assert.match(buildTaskMessage("Hỏi", { code: "TASK-0044", sub: true, title: "Việc con A", url }), /📌 TASK-0044 › Việc con A\n/);
  assert.match(buildTaskMessage("Hỏi", { code: null, title: "Việc chưa có mã", url }), /📌 Việc chưa có mã\n/);
});

test("buildTaskMessage: từ chối tin trống / quá dài", () => {
  assert.throws(() => buildTaskMessage("   ", task));
  assert.throws(() => buildTaskMessage("a".repeat(AGENT_MESSAGE_MAX_LENGTH + 1), task));
  assert.doesNotThrow(() => buildTaskMessage("a".repeat(AGENT_MESSAGE_MAX_LENGTH), task));
});

test("taskUrl: tuyệt đối khi có gốc URL, tương đối khi không", () => {
  assert.equal(taskUrl("https://os.example.com/", "s1", "w1"), "https://os.example.com/spaces/s1/work-items/w1");
  assert.equal(taskUrl(undefined, "s1", "w1"), "/spaces/s1/work-items/w1");
  assert.equal(taskUrl("  ", "s1", "w1"), "/spaces/s1/work-items/w1");
});

test("buildDirectMessage: bỏ khoảng trắng 2 đầu, từ chối tin trống / quá dài", () => {
  assert.equal(buildDirectMessage("  Bản tin sáng 05/11\n- Sprint kịp  "), "Bản tin sáng 05/11\n- Sprint kịp");
  assert.throws(() => buildDirectMessage(" \n "));
  assert.throws(() => buildDirectMessage("a".repeat(AGENT_DIRECT_MESSAGE_MAX_LENGTH + 1)));
  assert.doesNotThrow(() => buildDirectMessage("a".repeat(AGENT_DIRECT_MESSAGE_MAX_LENGTH)));
});
