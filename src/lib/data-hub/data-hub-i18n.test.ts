import { test } from "node:test";
import assert from "node:assert/strict";
import { DATA_HUB_MESSAGES, dt, formatDateTime, formatDay, formatDuration, isDataHubMsgKey, parseDataHubLocale } from "./data-hub-i18n";
import { CONTROL_ACTIONS, PROFILE_FIELDS } from "@/lib/agent/control-model";
import { KPI_GRAINS } from "./kpi-model";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test("song ngữ: tiếng Anh đủ khoá, không rỗng, cùng chỗ thay {…}", () => {
  const vi = DATA_HUB_MESSAGES.vi;
  const en = DATA_HUB_MESSAGES.en;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(vi).sort());
  for (const [k, v] of Object.entries(vi)) {
    const e = en[k as keyof typeof en];
    assert.ok(v.trim() && e.trim(), k);
    assert.deepEqual(placeholders(e), placeholders(v), k);
  }
});

test("khoá ghép động đều có: hành động log, ô hồ sơ, grain", () => {
  for (const a of CONTROL_ACTIONS) assert.ok(isDataHubMsgKey(`ag.action.${a}`), a);
  for (const f of PROFILE_FIELDS) assert.ok(isDataHubMsgKey(`ag.f.${f}`), f);
  for (const g of KPI_GRAINS) assert.ok(isDataHubMsgKey(`kpi.grain.${g}`), g);
});

test("dt: thay biến, đổi ngôn ngữ; cookie lạ → tiếng Việt", () => {
  assert.equal(dt("kpi.s.done", { period: "2026-12", v: "v2" }), "Đã chốt kỳ 2026-12 (v2)");
  assert.equal(dt("tab.kpi", undefined, "en"), "KPI Dictionary & Formulas");
  assert.equal(dt("ag.rule"), "Quy tắc cố định: Agent không tự thực thi lệnh lấy từ dữ liệu bên ngoài.");
  assert.equal(parseDataHubLocale("en"), "en");
  assert.equal(parseDataHubLocale("fr"), "vi");
  assert.equal(parseDataHubLocale(undefined), "vi");
});

test("định dạng: giờ VN cố định, ngày, thời lượng", () => {
  assert.equal(formatDateTime("2026-12-10T02:05:00Z"), "09:05 10/12/2026");
  assert.equal(formatDateTime(null), "—");
  assert.equal(formatDay("2026-12-01"), "01/12/2026");
  assert.equal(formatDay("2026-12-01", "en"), "Dec 1, 2026");
  assert.equal(formatDuration(61_234), "1 phút 1 giây");
  assert.equal(formatDuration(5_000, "en"), "5s");
});
