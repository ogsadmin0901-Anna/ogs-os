import { test } from "node:test";
import assert from "node:assert/strict";
import { parseStatusReport, StatusInputError, STATUS_LIMITS } from "./status-model";

const NOW = new Date("2026-11-17T05:00:00.000Z");
const ok = {
  agentName: "dev-2",
  state: "working",
  taskCode: "app-12",
  step: "code-new",
  label: "Đang code",
  since: "2026-11-17T04:48:00.000Z",
  until: null,
  detail: null,
};

test("parseStatusReport: body đúng → chuẩn hoá (mã in hoa, ngày Date)", () => {
  const r = parseStatusReport(ok, NOW);
  assert.equal(r.agentName, "dev-2");
  assert.equal(r.state, "working");
  assert.equal(r.taskCode, "APP-12");
  assert.equal(r.step, "code-new");
  assert.equal(r.label, "Đang code");
  assert.equal(r.since.toISOString(), "2026-11-17T04:48:00.000Z");
  assert.equal(r.until, null);
  assert.equal(r.detail, null);
});

test("parseStatusReport: trường tuỳ chọn thiếu / rỗng → null", () => {
  const r = parseStatusReport({ agentName: "tester", state: "idle", since: ok.since, taskCode: "", step: "  " }, NOW);
  assert.equal(r.taskCode, null);
  assert.equal(r.step, null);
  assert.equal(r.label, null);
  assert.equal(r.detail, null);
});

test("parseStatusReport: chữ dài bị cắt theo cột", () => {
  const r = parseStatusReport({ ...ok, step: "s".repeat(80), label: "l".repeat(250), detail: "d".repeat(400) }, NOW);
  assert.equal(r.step?.length, STATUS_LIMITS.step);
  assert.equal(r.label?.length, STATUS_LIMITS.label);
  assert.equal(r.detail?.length, STATUS_LIMITS.detail);
});

test("parseStatusReport: until chỉ giữ khi paused / waiting", () => {
  const until = "2026-11-17T05:51:00.000Z";
  assert.equal(parseStatusReport({ ...ok, state: "paused", until }, NOW).until?.toISOString(), until);
  assert.equal(parseStatusReport({ ...ok, state: "waiting", until }, NOW).until?.toISOString(), until);
  assert.equal(parseStatusReport({ ...ok, state: "working", until }, NOW).until, null);
});

test("parseStatusReport: since ở tương lai xa (đồng hồ lệch) → giờ server", () => {
  const r = parseStatusReport({ ...ok, since: "2026-11-17T06:00:00.000Z" }, NOW);
  assert.equal(r.since.getTime(), NOW.getTime());
  // Lệch ít (≤ 2 phút) giữ nguyên.
  assert.equal(parseStatusReport({ ...ok, since: "2026-11-17T05:01:00.000Z" }, NOW).since.toISOString(), "2026-11-17T05:01:00.000Z");
});

test("parseStatusReport: sai → StatusInputError nêu đúng trường", () => {
  const bad: [unknown, RegExp][] = [
    [null, /object/],
    [[], /object/],
    ["x", /object/],
    [{ ...ok, extra: 1 }, /không nhận: extra/],
    [{ ...ok, agentName: "" }, /"agentName"/],
    [{ ...ok, agentName: 5 }, /"agentName"/],
    [{ ...ok, agentName: "x".repeat(61) }, /"agentName" dài quá 60/],
    [{ ...ok, state: "busy" }, /"state"/],
    [{ ...ok, state: undefined }, /"state"/],
    [{ ...ok, taskCode: "APP12" }, /"taskCode"/],
    [{ ...ok, taskCode: 12 }, /"taskCode"/],
    [{ ...ok, step: 1 }, /"step"/],
    [{ ...ok, label: {} }, /"label"/],
    [{ ...ok, detail: [] }, /"detail"/],
    [{ ...ok, since: undefined }, /"since"/],
    [{ ...ok, since: "hôm qua" }, /"since"/],
    [{ ...ok, since: "2026-09-01T00:00:00.000Z" }, /"since" cũ/],
    [{ ...ok, state: "paused", until: "không rõ" }, /"until"/],
    [{ ...ok, state: "paused", until: "2027-02-01T00:00:00.000Z" }, /"until" xa/],
  ];
  for (const [body, re] of bad) {
    assert.throws(() => parseStatusReport(body, NOW), (err: unknown) => err instanceof StatusInputError && re.test(err.message), JSON.stringify(body));
  }
});
