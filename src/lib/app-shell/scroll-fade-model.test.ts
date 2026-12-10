import { test } from "node:test";
import assert from "node:assert/strict";
import { scrollFadeClass } from "./scroll-fade-model";

test("không tràn (ít tab) → không có dấu cuộn", () => {
  assert.equal(scrollFadeClass(0, 300, 300), "none");
  assert.equal(scrollFadeClass(0, 301, 300), "none");
});

test("tràn: ở đầu mờ mép phải, ở cuối mờ mép trái, giữa mờ cả hai", () => {
  assert.equal(scrollFadeClass(0, 600, 300), "end");
  assert.equal(scrollFadeClass(300, 600, 300), "start");
  assert.equal(scrollFadeClass(299, 600, 300), "start");
  assert.equal(scrollFadeClass(120, 600, 300), "both");
});
