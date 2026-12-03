import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AgentStartInputError,
  agentReadyWhere,
  agentStartActivityValue,
  isWaitingForStart,
  parseAgentStartAt,
} from "./agent-start-model";

test("parseAgentStartAt: rỗng / null → null (bot làm ngay); ISO hợp lệ → Date; sai → lỗi dễ hiểu", () => {
  assert.equal(parseAgentStartAt(null), null);
  assert.equal(parseAgentStartAt(undefined), null);
  assert.equal(parseAgentStartAt(""), null);
  assert.equal(parseAgentStartAt("  "), null);
  assert.equal(parseAgentStartAt("2026-11-27T05:30:00.000Z")?.toISOString(), "2026-11-27T05:30:00.000Z");
  assert.throws(() => parseAgentStartAt("ngày mai"), AgentStartInputError);
  assert.throws(() => parseAgentStartAt(123), AgentStartInputError);
});

test("isWaitingForStart: chỉ chờ khi giờ hẹn còn ở tương lai", () => {
  const now = new Date("2026-11-27T03:00:00Z");
  assert.equal(isWaitingForStart(null, now), false);
  assert.equal(isWaitingForStart(new Date("2026-11-27T02:59:59Z"), now), false);
  assert.equal(isWaitingForStart(now, now), false);
  assert.equal(isWaitingForStart(new Date("2026-11-27T05:30:00Z"), now), true);
});

test("agentReadyWhere: việc không hẹn giờ hoặc đã tới giờ", () => {
  const now = new Date("2026-11-27T03:00:00Z");
  assert.deepEqual(agentReadyWhere(now), { OR: [{ agentStartAt: null }, { agentStartAt: { lte: now } }] });
});

test("agentStartActivityValue: giờ Việt Nam dd/mm/yyyy HH:mm; null → null", () => {
  assert.equal(agentStartActivityValue(new Date("2026-11-27T05:30:00Z")), "27/11/2026 12:30");
  assert.equal(agentStartActivityValue(null), null);
});
