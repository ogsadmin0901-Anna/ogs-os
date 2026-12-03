import test from "node:test";
import assert from "node:assert/strict";
import { canAssignPlanner, replanChoiceCopy, replanOnNewFile } from "./plan-file-rules";
import { PLAN_STATUSES } from "./plan";

test("canAssignPlanner: cần file hoặc ít nhất 1 chỉ tiêu", () => {
  assert.equal(canAssignPlanner({ hasPlanFile: false, targetCount: 0 }), false);
  assert.equal(canAssignPlanner({ hasPlanFile: true, targetCount: 0 }), true);
  assert.equal(canAssignPlanner({ hasPlanFile: false, targetCount: 1 }), true);
  assert.equal(canAssignPlanner({ hasPlanFile: true, targetCount: 3 }), true);
});

test("replanOnNewFile: chưa nhận / cần sửa đọc lại; đang lên plan, đã nộp, đã duyệt thì hỏi", () => {
  assert.equal(replanOnNewFile(null), "reread");
  // Agent PO đã đọc file lúc nhận việc — bản mới chỉ có tác dụng khi người cho lên plan lại.
  assert.equal(replanOnNewFile("dang-len-plan"), "ask");
  assert.equal(replanOnNewFile("can-sua"), "reread");
  assert.equal(replanOnNewFile("cho-duyet"), "ask");
  assert.equal(replanOnNewFile("da-duyet"), "ask");
  for (const status of [null, ...PLAN_STATUSES]) {
    assert.ok(["reread", "ask"].includes(replanOnNewFile(status)), `trạng thái ${status}`);
  }
});

test("replanChoiceCopy: mỗi trạng thái hỏi có câu riêng, đang lên plan nói rõ bản cũ / bỏ bản dở", () => {
  const running = replanChoiceCopy("dang-len-plan");
  assert.match(running.context, /bản cũ/);
  assert.match(running.replan, /bỏ bản đang làm dở/);
  assert.match(running.keep, /làm tiếp bằng bản cũ/);
  // Duyệt từng việc: không còn chữ "Plan đang chờ duyệt / Plan đã duyệt / duyệt lại cả plan".
  for (const status of ["cho-duyet", "da-duyet"] as const) {
    const copy = replanChoiceCopy(status);
    assert.doesNotMatch(`${copy.context} ${copy.replan} ${copy.keep}`, /Plan (đang chờ duyệt|đã duyệt|chuyển|quay về|giữ nguyên)/);
    assert.match(copy.replan, /việc đã duyệt giữ nguyên/i);
    assert.match(copy.replan, /chờ duyệt/);
  }
  const statuses = ["dang-len-plan", "cho-duyet", "da-duyet"] as const;
  for (const status of statuses) assert.equal(replanOnNewFile(status), "ask", status);
  assert.equal(new Set(statuses.map((s) => replanChoiceCopy(s).context)).size, statuses.length);
});
