import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compactNumber,
  dayKeyToDate,
  formatUsd,
  parseUsageRange,
  parseUsageReport,
  PROMPT_SECTIONS,
  readStoredPromptParts,
  usageWindow,
  USAGE_LIMITS,
  UsageInputError,
  vnDayKey,
  vnDayStart,
} from "./usage-model";

const ok = {
  agentName: "dev-1",
  role: "dev",
  taskCode: "exc-12",
  step: "code",
  model: "claude-opus-5-5",
  inputTokens: 1200,
  outputTokens: 300,
  cacheReadTokens: 50_000,
  cacheWriteTokens: 0,
  costUsd: 0.123456,
  durationMs: 65_000,
  turns: 12,
  ok: true,
};

test("parseUsageReport: body đúng → chuẩn hoá (mã task in hoa, tiền 4 chữ số lẻ)", () => {
  const r = parseUsageReport(ok);
  assert.equal(r.taskCode, "EXC-12");
  assert.equal(r.costUsd, 0.1235);
  assert.equal(r.role, "dev");
  assert.equal(r.inputTokens, 1200);
  assert.equal(r.ok, true);
});

test("parseUsageReport: pm = po; taskCode / costUsd thiếu hoặc null → null; số 0 được", () => {
  const rest: Record<string, unknown> = { ...ok };
  delete rest.taskCode;
  delete rest.costUsd;
  const r = parseUsageReport({ ...rest, role: "pm", inputTokens: 0, ok: false });
  assert.equal(r.role, "po");
  assert.equal(r.taskCode, null);
  assert.equal(r.costUsd, null);
  assert.equal(r.inputTokens, 0);
  assert.equal(parseUsageReport({ ...ok, taskCode: null, costUsd: null }).taskCode, null);
});

test("parseUsageReport: sai → UsageInputError nêu đúng trường", () => {
  const bad: [Record<string, unknown> | unknown, RegExp][] = [
    [null, /object/],
    [[], /object/],
    [{ ...ok, extra: 1 }, /không nhận: extra/],
    [{ ...ok, role: "boss" }, /"role"/],
    [{ ...ok, agentName: "" }, /"agentName"/],
    [{ ...ok, agentName: "x".repeat(61) }, /"agentName" dài quá 60/],
    [{ ...ok, step: undefined }, /"step"/],
    [{ ...ok, model: "m".repeat(81) }, /"model"/],
    [{ ...ok, inputTokens: -1 }, /"inputTokens"/],
    [{ ...ok, outputTokens: 1.5 }, /"outputTokens"/],
    [{ ...ok, cacheReadTokens: "10" }, /"cacheReadTokens"/],
    [{ ...ok, cacheWriteTokens: USAGE_LIMITS.tokens + 1 }, /"cacheWriteTokens" vượt trần/],
    [{ ...ok, durationMs: USAGE_LIMITS.durationMs + 1 }, /"durationMs" vượt trần/],
    [{ ...ok, turns: 10_001 }, /"turns" vượt trần/],
    [{ ...ok, costUsd: -0.1 }, /"costUsd"/],
    [{ ...ok, costUsd: 10_001 }, /"costUsd" vượt trần/],
    [{ ...ok, costUsd: Number.NaN }, /"costUsd"/],
    [{ ...ok, taskCode: "không phải mã" }, /"taskCode"/],
    [{ ...ok, ok: "true" }, /"ok"/],
    [{ ...ok, ok: false, error: 42 }, /"error"/],
    [{ ...ok, ok: false, error: { message: "x" } }, /"error"/],
    [{ ...ok, ok: false, error: "x", reason: "y" }, /không nhận: reason/],
  ];
  for (const [body, re] of bad) {
    assert.throws(() => parseUsageReport(body), (err: unknown) => err instanceof UsageInputError && re.test(err.message), JSON.stringify(body));
  }
});

test("parseUsageReport: error — giữ khi ok = false (cắt khoảng trắng, trần 300), bỏ khi ok = true", () => {
  assert.equal(parseUsageReport(ok).error, null);
  assert.equal(parseUsageReport({ ...ok, ok: false }).error, null);
  assert.equal(parseUsageReport({ ...ok, ok: false, error: null }).error, null);
  assert.equal(parseUsageReport({ ...ok, ok: false, error: "  hết hạn mức 5 giờ  " }).error, "hết hạn mức 5 giờ");
  assert.equal(parseUsageReport({ ...ok, ok: false, error: "   " }).error, null);
  assert.equal(parseUsageReport({ ...ok, ok: false, error: "x".repeat(400) }).error, "x".repeat(USAGE_LIMITS.error));
  assert.equal(parseUsageReport({ ...ok, ok: true, error: "lỗi cũ" }).error, null);
});

const PARTS = { role: 12_000, step: 900, task: 3_000, comments: 1_500, knowledge: 4_000, memory: 20_000, diff: 0, other: 250 };

test("parseUsageReport: promptParts tuỳ chọn — thiếu / null → null; đủ 8 phần → giữ nguyên", () => {
  assert.equal(parseUsageReport(ok).promptParts, null);
  assert.equal(parseUsageReport({ ...ok, promptParts: null }).promptParts, null);
  assert.deepEqual(parseUsageReport({ ...ok, promptParts: PARTS }).promptParts, PARTS);
});

test("parseUsageReport: promptParts — phần thiếu = 0, phần lạ bỏ qua (bộ chạy bản sau thêm phần không làm hỏng báo cáo)", () => {
  const r = parseUsageReport({ ...ok, promptParts: { memory: 10, futurePart: 99 } });
  assert.deepEqual(r.promptParts, { role: 0, step: 0, task: 0, comments: 0, knowledge: 0, memory: 10, diff: 0, other: 0 });
  assert.equal(parseUsageReport({ ...ok, promptParts: { futurePart: 99 } }).promptParts, null, "không có phần nào biết → null");
  assert.deepEqual(Object.keys(PARTS), [...PROMPT_SECTIONS]);
});

test("parseUsageReport: promptParts sai → UsageInputError", () => {
  for (const bad of [[1], "x", 5, { memory: -1 }, { memory: 1.5 }, { memory: "10" }, { memory: USAGE_LIMITS.tokens + 1 }]) {
    assert.throws(() => parseUsageReport({ ...ok, promptParts: bad }), (err: unknown) => err instanceof UsageInputError && /promptParts/.test(err.message), JSON.stringify(bad));
  }
});

test("readStoredPromptParts: JSON trong DB → phần đã biết (không ném); hỏng / null → null", () => {
  assert.deepEqual(readStoredPromptParts(PARTS), PARTS);
  assert.deepEqual(readStoredPromptParts({ memory: 5, x: 1, task: -3, diff: "7" }), { role: 0, step: 0, task: 0, comments: 0, knowledge: 0, memory: 5, diff: 0, other: 0 });
  assert.equal(readStoredPromptParts(null), null);
  assert.equal(readStoredPromptParts([1, 2]), null);
  assert.equal(readStoredPromptParts({ x: 1 }), null);
});

test("vnDayKey: đổi ngày lúc 00:00 giờ VN (17:00 UTC)", () => {
  assert.equal(vnDayKey(new Date("2026-11-12T16:59:59.999Z")), "2026-11-12");
  assert.equal(vnDayKey(new Date("2026-11-12T17:00:00.000Z")), "2026-11-13");
  assert.equal(vnDayKey(new Date("2026-12-31T17:30:00.000Z")), "2027-01-01");
  assert.equal(dayKeyToDate("2026-11-12").toISOString(), "2026-11-12T00:00:00.000Z");
  assert.equal(vnDayStart("2026-11-13").toISOString(), "2026-11-12T17:00:00.000Z");
});

test("usageWindow: hôm nay / 7 / 30 ngày giờ VN, ngày cuối = hôm nay", () => {
  const now = new Date("2026-11-12T18:00:00.000Z"); // 01:00 ngày 13/11 giờ VN
  const today = usageWindow("today", now);
  assert.deepEqual(today.days, ["2026-11-13"]);
  assert.equal(today.since.toISOString(), "2026-11-12T17:00:00.000Z");
  const week = usageWindow("7d", now);
  assert.equal(week.days.length, 7);
  assert.equal(week.days[0], "2026-11-07");
  assert.equal(week.days[6], "2026-11-13");
  assert.equal(week.since.toISOString(), "2026-11-06T17:00:00.000Z");
  const month = usageWindow("30d", now);
  assert.equal(month.days.length, 30);
  assert.equal(month.days[0], "2026-10-15");
});

test("parseUsageRange: sai / trống → 7 ngày", () => {
  assert.equal(parseUsageRange("today"), "today");
  assert.equal(parseUsageRange(["30d"]), "30d");
  assert.equal(parseUsageRange("1y"), "7d");
  assert.equal(parseUsageRange(undefined), "7d");
});

test("compactNumber / formatUsd: số gọn kiểu Việt", () => {
  assert.equal(compactNumber(0), "0");
  assert.equal(compactNumber(950), "950");
  assert.equal(compactNumber(1000), "1 N");
  assert.equal(compactNumber(35_000), "35 N");
  assert.equal(compactNumber(1_234_567), "1,2 tr");
  assert.equal(compactNumber(12_600_000), "13 tr");
  assert.equal(compactNumber(3_400_000_000), "3,4 tỷ");
  assert.equal(formatUsd(0), "$0");
  assert.equal(formatUsd(0.4249), "$0,42");
  assert.equal(formatUsd(12.3), "$12,30");
});
