import { test } from "node:test";
import assert from "node:assert/strict";
import { DEMO_VIDEO_OPTIONS, demoVideoActivityValue, parseDemoVideoChoice } from "./demo-video-model";

test("parseDemoVideoChoice: chỉ nhận 'on' / 'off', còn lại null", () => {
  assert.equal(parseDemoVideoChoice("on"), true);
  assert.equal(parseDemoVideoChoice("off"), false);
  assert.equal(parseDemoVideoChoice(true), null);
  assert.equal(parseDemoVideoChoice("yes"), null);
  assert.equal(parseDemoVideoChoice(undefined), null);
});

test("DEMO_VIDEO_OPTIONS: mặc định Không quay đứng đầu", () => {
  assert.deepEqual(
    DEMO_VIDEO_OPTIONS.map((o) => o.value),
    ["off", "on"],
  );
  assert.equal(DEMO_VIDEO_OPTIONS[0].label, "Không quay");
});

test("demoVideoActivityValue: chữ ghi lịch sử việc", () => {
  assert.equal(demoVideoActivityValue(true), "Quay");
  assert.equal(demoVideoActivityValue(false), "Không quay");
});
