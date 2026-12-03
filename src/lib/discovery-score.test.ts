import { test } from "node:test";
import assert from "node:assert/strict";
import { discoveryPriority, parseDiscoveryScore } from "./discovery-score";

const reasons = { impact: "a", reach: "b", effort: "c" };

test("discoveryPriority: Impact × Reach ÷ Effort, làm tròn 1 chữ số", () => {
  assert.equal(discoveryPriority({ impact: 4, reach: 5, effort: 2 }), 10);
  assert.equal(discoveryPriority({ impact: 3, reach: 2, effort: 4 }), 1.5);
  assert.equal(discoveryPriority({ impact: 1, reach: 1, effort: 3 }), 0.3);
  assert.equal(discoveryPriority(null), null);
});

test("parseDiscoveryScore: nhận điểm hợp lệ", () => {
  const s = parseDiscoveryScore({ impact: 4, reach: 5, effort: 2, reasons });
  assert.deepEqual(s, { impact: 4, reach: 5, effort: 2, reasons });
});

test("parseDiscoveryScore: từ chối điểm ngoài 1–5 hoặc không nguyên", () => {
  assert.throws(() => parseDiscoveryScore({ impact: 6, reach: 3, effort: 3, reasons }), /Impact/);
  assert.throws(() => parseDiscoveryScore({ impact: 3, reach: 3, effort: 0, reasons }), /Effort/);
  assert.throws(() => parseDiscoveryScore({ impact: 3, reach: 2.5, effort: 3, reasons }), /Reach/);
});

test("parseDiscoveryScore: thiếu hoặc quá dài lý do", () => {
  assert.throws(() => parseDiscoveryScore({ impact: 3, reach: 3, effort: 3, reasons: { impact: "a", reach: "b" } }), /lý do/);
  assert.throws(() => parseDiscoveryScore({ impact: 3, reach: 3, effort: 3, reasons: { ...reasons, impact: "x".repeat(501) } }), /500/);
  assert.throws(() => parseDiscoveryScore(null), Error);
});
