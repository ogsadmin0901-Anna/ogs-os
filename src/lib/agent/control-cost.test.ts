import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  applyControlCommand,
  canEnable,
  checkCostCaps,
  costNearCap,
  OWNER_REQUIRED_MESSAGE,
  ownerRemovalBlocked,
  parseCostCap,
  parseMonth,
  parsePauseReason,
  parseUsdVndRate,
  rateOf,
  shouldAutoResume,
  usdToVnd,
  vnDayRange,
  vnMonthOf,
  vnMonthRange,
  type CapCheckInput,
} from "./control-model";

// OGS-206: Agent owner + trần chi phí ₫ + tỷ giá USD→₫ (luật thuần ở control-model.ts).

test("canEnable: chỉ bật được khi có Agent owner", () => {
  assert.equal(canEnable("u1"), true);
  assert.equal(canEnable(true), true);
  for (const v of [null, undefined, "", "  ", false]) assert.equal(canEnable(v), false, String(v));
});

test("AC3: Chạy lại agent chưa có owner → từ chối kèm câu lỗi; có owner → được; Dừng không cần owner", () => {
  const stopped = { stopped: true, readOnly: false };
  const r = applyControlCommand(stopped, { kind: "RESUME", reason: "bật lại" }, { hasOwner: false });
  assert.deepEqual(r, { ok: false, error: OWNER_REQUIRED_MESSAGE });
  assert.equal(applyControlCommand(stopped, { kind: "RESUME", reason: "bật lại" }, { hasOwner: true }).ok, true);
  assert.equal(applyControlCommand({ stopped: false, readOnly: false }, { kind: "STOP", reason: "x" }, { hasOwner: false }).ok, true);
});

test("bỏ owner khi agent đang chạy → chặn; đang dừng / đổi sang người khác / chưa có owner → được", () => {
  assert.equal(ownerRemovalBlocked({ picUserId: "u1", stopped: false }, null), true);
  assert.equal(ownerRemovalBlocked({ picUserId: "u1", stopped: true }, null), false);
  assert.equal(ownerRemovalBlocked({ picUserId: "u1", stopped: false }, "u2"), false);
  assert.equal(ownerRemovalBlocked({ picUserId: null, stopped: false }, null), false);
  assert.equal(ownerRemovalBlocked(null, null), false);
});

test("parseCostCap: số nguyên ₫ 1–2.000.000.000, rỗng = chưa đặt", () => {
  assert.deepEqual(parseCostCap("2.000.000"), { ok: true, value: 2_000_000 });
  assert.deepEqual(parseCostCap("2,000,000 ₫"), { ok: true, value: 2_000_000 });
  assert.deepEqual(parseCostCap(500000), { ok: true, value: 500_000 });
  assert.deepEqual(parseCostCap(""), { ok: true, value: null });
  assert.deepEqual(parseCostCap(null), { ok: true, value: null });
  assert.deepEqual(parseCostCap(2_000_000_000), { ok: true, value: 2_000_000_000 });
  for (const bad of [0, -5, 2_000_000_001, 1.5, "abc", "12a", {}]) assert.equal(parseCostCap(bad).ok, false, String(bad));
});

test("parseUsdVndRate / rateOf: số dương, có phần thập phân; sai / rỗng → không có tỷ giá", () => {
  assert.deepEqual(parseUsdVndRate("25400"), { ok: true, value: "25400" });
  assert.deepEqual(parseUsdVndRate("25 400,5"), { ok: true, value: "25400.5" });
  assert.deepEqual(parseUsdVndRate(25400.25), { ok: true, value: "25400.25" });
  for (const bad of ["", "0", "-1", "abc", "1e5", null, 99_999_999]) assert.equal(parseUsdVndRate(bad).ok, false, String(bad));
  assert.equal(rateOf("25400"), 25400);
  assert.equal(rateOf(null), null);
  assert.equal(rateOf("hỏng"), null);
});

test("usdToVnd: nhân tỷ giá rồi làm tròn; không có costUsd = 0; chưa có tỷ giá = null", () => {
  assert.equal(usdToVnd(1.2345, 25000), 30863);
  assert.equal(usdToVnd(null, 25000), 0);
  assert.equal(usdToVnd(undefined, 25000), 0);
  assert.equal(usdToVnd(10, null), null);
});

const base: CapCheckInput = {
  rate: 25000,
  taskCostUsd: 0,
  monthCostUsd: 0,
  capPerTaskVnd: null,
  capMonthlyVnd: null,
  taskAlreadyBlocked: false,
  agentStopped: false,
};

test("checkCostCaps: chưa đặt tỷ giá / chưa đặt trần → không kiểm", () => {
  assert.deepEqual(checkCostCaps({ ...base, rate: null, taskCostUsd: 1e6, monthCostUsd: 1e6, capPerTaskVnd: 1, capMonthlyVnd: 1 }), []);
  assert.deepEqual(checkCostCaps({ ...base, taskCostUsd: 1e6, monthCostUsd: 1e6 }), []);
});

test("AC7: Trần mỗi việc 500.000 ₫ — chi phí việc ≥ trần → blockTask; dưới trần / việc đã Cần người / lượt không gắn việc → không", () => {
  const cap = { ...base, capPerTaskVnd: 500_000 };
  assert.deepEqual(checkCostCaps({ ...cap, taskCostUsd: 20 }), ["blockTask"]); // 20 × 25.000 = 500.000
  assert.deepEqual(checkCostCaps({ ...cap, taskCostUsd: 19.99 }), []);
  assert.deepEqual(checkCostCaps({ ...cap, taskCostUsd: 50, taskAlreadyBlocked: true }), []);
  assert.deepEqual(checkCostCaps({ ...cap, taskCostUsd: null }), []);
});

test("AC8: chi phí tháng ≥ Trần tháng → pauseAgent; agent đã dừng → không dừng / báo lại; cả hai trần cùng chạm → cả hai", () => {
  const cap = { ...base, capMonthlyVnd: 2_000_000 };
  assert.deepEqual(checkCostCaps({ ...cap, monthCostUsd: 80 }), ["pauseAgent"]);
  assert.deepEqual(checkCostCaps({ ...cap, monthCostUsd: 79.99 }), []);
  assert.deepEqual(checkCostCaps({ ...cap, monthCostUsd: 100, agentStopped: true }), []);
  assert.deepEqual(checkCostCaps({ ...cap, capPerTaskVnd: 100, taskCostUsd: 1, monthCostUsd: 100 }), ["blockTask", "pauseAgent"]);
});

test("AC8: CEO lưu trần tháng mới > chi phí tháng → agent dừng vì trần tự chạy lại; dừng tay / trần ≤ chi phí / bỏ trần → không", () => {
  const paused = { stopped: true, pauseReason: "MONTHLY_CAP" as const, monthCostVnd: 2_000_000 };
  assert.equal(shouldAutoResume({ ...paused, newCapMonthlyVnd: 3_000_000 }), true);
  assert.equal(shouldAutoResume({ ...paused, newCapMonthlyVnd: 2_000_000 }), false);
  assert.equal(shouldAutoResume({ ...paused, newCapMonthlyVnd: null }), false);
  assert.equal(shouldAutoResume({ ...paused, newCapMonthlyVnd: 3_000_000, monthCostVnd: null }), false);
  assert.equal(shouldAutoResume({ ...paused, pauseReason: "MANUAL", newCapMonthlyVnd: 3_000_000 }), false);
  assert.equal(shouldAutoResume({ ...paused, stopped: false, newCapMonthlyVnd: 3_000_000 }), false);
  assert.equal(parsePauseReason("MONTHLY_CAP"), "MONTHLY_CAP");
  assert.equal(parsePauseReason("x"), null);
});

test("costNearCap: chữ đỏ khi chi phí tháng ≥ 80% trần", () => {
  assert.equal(costNearCap(800_000, 1_000_000), true);
  assert.equal(costNearCap(799_999, 1_000_000), false);
  assert.equal(costNearCap(null, 1_000_000), false);
  assert.equal(costNearCap(900_000, null), false);
});

test("tháng dương lịch theo giờ Asia/Ho_Chi_Minh", () => {
  // 31/12/2026 17:30 UTC = 01/01/2027 00:30 giờ VN → tháng 2027-01.
  assert.equal(vnMonthOf(new Date("2026-12-31T17:30:00Z")), "2027-01");
  assert.equal(vnMonthOf(new Date("2026-12-31T16:59:59Z")), "2026-12");
  const r = vnMonthRange("2026-12");
  assert.equal(r.from.toISOString(), "2026-11-30T17:00:00.000Z");
  assert.equal(r.to.toISOString(), "2026-12-31T17:00:00.000Z");
  assert.equal(vnDayRange(new Date("2026-12-23T18:00:00Z")).from.toISOString(), "2026-12-23T17:00:00.000Z");
  assert.equal(parseMonth("2026-12"), "2026-12");
  for (const bad of ["2026-13", "26-12", "", null, "2026-1"]) assert.equal(parseMonth(bad), null);
});

test("AC2: không có số trần / tỷ giá ghi cứng trong code chi phí agent", () => {
  const root = process.cwd();
  for (const rel of ["src/lib/agent/control-model.ts", "src/lib/agent/cost-cap.ts", "src/actions/data-hub-agents.ts"]) {
    const src = readFileSync(join(root, rel), "utf8").replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "");
    // Tỷ giá USD→₫ thật cỡ 2x.xxx; trần ví dụ của spec 500.000 / 2.000.000.
    assert.doesNotMatch(src, /\b2[0-9][_.,]?[0-9]{3}\b(?![_.,]?\d)/, `${rel}: có số giống tỷ giá`);
    assert.doesNotMatch(src, /\b(500[_.,]?000|2[_.,]?000[_.,]?000)\b(?![_.,]?\d)/, `${rel}: có số giống trần`);
  }
});
