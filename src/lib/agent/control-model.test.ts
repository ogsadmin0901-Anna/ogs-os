import { test } from "node:test";
import assert from "node:assert/strict";
import {
  acceptsNewWork,
  agentWriteGate,
  AGENT_READ_ONLY_MESSAGE,
  applyControlCommand,
  blockedDetail,
  changedProfileFields,
  controlFlagsOf,
  DEFAULT_CONTROL,
  isWriteMethod,
  stoppedPendingWork,
  type AgentControlFlags,
} from "./control-model";
import { hasPendingWork, PENDING_KINDS } from "./pending";

const METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];
const OFF: AgentControlFlags = { stopped: false, readOnly: false };

test("bot chưa có hồ sơ = Đang chạy, Chỉ đọc tắt", () => {
  assert.deepEqual(controlFlagsOf(null), OFF);
  assert.deepEqual(controlFlagsOf(undefined), OFF);
  assert.deepEqual(DEFAULT_CONTROL, OFF);
});

test("cờ TẮT (hoặc chưa có hồ sơ): mọi method đều qua, vẫn nhận việc — hành vi y như trước OGS-83", () => {
  for (const flags of [controlFlagsOf(null), controlFlagsOf({ stopped: false, readOnly: false })]) {
    for (const m of METHODS) {
      assert.deepEqual(agentWriteGate(flags, m), { ok: true }, m);
      assert.deepEqual(agentWriteGate(flags, m, { exempt: true }), { ok: true }, m);
    }
    assert.equal(acceptsNewWork(flags), true);
  }
});

test("Chỉ đọc: chặn POST / PUT / PATCH / DELETE (403 + câu rõ), đọc vẫn chạy", () => {
  const ro = controlFlagsOf({ stopped: false, readOnly: true });
  for (const m of ["POST", "PUT", "PATCH", "DELETE", "post"]) {
    assert.deepEqual(agentWriteGate(ro, m), { ok: false, status: 403, message: AGENT_READ_ONLY_MESSAGE }, m);
  }
  for (const m of ["GET", "HEAD", "OPTIONS"]) assert.deepEqual(agentWriteGate(ro, m), { ok: true }, m);
  // Báo trạng thái / mức dùng / đang gõ (route khai controlExempt) vẫn chạy.
  assert.deepEqual(agentWriteGate(ro, "POST", { exempt: true }), { ok: true });
  // Chỉ đọc không đồng nghĩa Dừng: vẫn nhận việc để đọc.
  assert.equal(acceptsNewWork(ro), true);
  assert.match(AGENT_READ_ONLY_MESSAGE, /đã chặn/);
});

test("cờ chỉ chặn đúng bot bật cờ — bot khác (cờ tắt / chưa có hồ sơ) không bị ảnh hưởng", () => {
  const profiles = new Map<string, { stopped: boolean; readOnly: boolean }>([
    ["bot-a", { stopped: true, readOnly: true }],
    ["bot-b", { stopped: false, readOnly: false }],
  ]);
  const flagsOf = (botId: string) => controlFlagsOf(profiles.get(botId));
  assert.equal(agentWriteGate(flagsOf("bot-a"), "POST").ok, false);
  assert.equal(acceptsNewWork(flagsOf("bot-a")), false);
  for (const other of ["bot-b", "bot-c"]) {
    assert.equal(agentWriteGate(flagsOf(other), "POST").ok, true, other);
    assert.equal(acceptsNewWork(flagsOf(other)), true, other);
  }
});

test("Dừng: không nhận việc mới; Chỉ đọc độc lập với Dừng", () => {
  const stopped = controlFlagsOf({ stopped: true, readOnly: false });
  assert.equal(acceptsNewWork(stopped), false);
  // Đã dừng nhưng không Chỉ đọc → việc dở vẫn ghi được (bình luận, chuyển trạng thái).
  for (const m of METHODS) assert.equal(agentWriteGate(stopped, m).ok, true, m);
});

test("/pending khi bot đã dừng: cùng dạng, mọi số 0, không việc — long-poll không đánh thức", () => {
  const w = stoppedPendingWork();
  for (const k of PENDING_KINDS) assert.equal(w[k], 0, k);
  assert.equal(w.unstarted, 0);
  assert.equal(w.summaryBackfill, 0);
  assert.deepEqual(w.tasks, []);
  assert.equal(w.agentStopped, true);
  assert.equal(hasPendingWork(w, null), false);
  assert.equal(hasPendingWork(w, ["dev", "pm"]), false);
});

test("isWriteMethod / blockedDetail", () => {
  assert.equal(isWriteMethod("GET"), false);
  assert.equal(isWriteMethod("post"), true);
  assert.equal(blockedDetail("post", "/api/agent/v1/tasks/OGS-1/comments"), "POST /api/agent/v1/tasks/OGS-1/comments");
  assert.equal(blockedDetail("POST", "/x".repeat(400)).length, 300);
});

test("Dừng / Chạy lại: bắt buộc lý do, không bấm trùng, ghi đúng hành động", () => {
  assert.deepEqual(applyControlCommand(OFF, { kind: "STOP", reason: "  " }), { ok: false, error: "Nhập lý do dừng agent" });
  const stop = applyControlCommand(OFF, { kind: "STOP", reason: " Kiểm tra lại quy trình " });
  assert.deepEqual(stop, { ok: true, action: "STOP", next: { stopped: true, readOnly: false }, reason: "Kiểm tra lại quy trình" });
  assert.equal(applyControlCommand({ stopped: true, readOnly: false }, { kind: "STOP", reason: "x" }).ok, false);
  assert.equal(applyControlCommand(OFF, { kind: "RESUME", reason: "x" }).ok, false);
  assert.deepEqual(applyControlCommand({ stopped: true, readOnly: true }, { kind: "RESUME", reason: "Xong kiểm tra" }), {
    ok: true,
    action: "RESUME",
    next: { stopped: false, readOnly: true },
    reason: "Xong kiểm tra",
  });
});

test("Chỉ đọc: bật / tắt, lý do không bắt buộc, không đụng cờ Dừng", () => {
  assert.deepEqual(applyControlCommand({ stopped: true, readOnly: false }, { kind: "READONLY", on: true, reason: "" }), {
    ok: true,
    action: "READONLY_ON",
    next: { stopped: true, readOnly: true },
    reason: null,
  });
  assert.equal(applyControlCommand(OFF, { kind: "READONLY", on: false, reason: "" }).ok, false);
  const off = applyControlCommand({ stopped: false, readOnly: true }, { kind: "READONLY", on: false, reason: "thử xong" });
  assert.equal(off.ok && off.action, "READONLY_OFF");
});

test("changedProfileFields: chưa có hồ sơ → ô có chữ; có hồ sơ → chỉ ô đổi", () => {
  const after = { goal: "A", scope: null, dataAllowed: null, approvalNeeded: null, picUserId: "u1", schedule: null, stopCondition: null };
  assert.deepEqual(changedProfileFields(null, after), ["goal", "picUserId"]);
  assert.deepEqual(changedProfileFields(after, after), []);
  assert.deepEqual(changedProfileFields(after, { ...after, schedule: "08:00–22:00" }), ["schedule"]);
});
