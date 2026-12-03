// node:test — chạy: npx tsx --test src/lib/submit-enter.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { isSubmitEnter } from "@/lib/submit-enter";

test("Enter thường → gửi", () => {
  assert.equal(isSubmitEnter({ key: "Enter", keyCode: 13, repeat: false, nativeEvent: { isComposing: false } }), true);
});

test("Enter khi đang gõ dấu (IME) / Safari 229 / giữ phím / phím khác → không gửi", () => {
  assert.equal(isSubmitEnter({ key: "Enter", nativeEvent: { isComposing: true } }), false);
  assert.equal(isSubmitEnter({ key: "Enter", keyCode: 229 }), false);
  assert.equal(isSubmitEnter({ key: "Enter", repeat: true }), false);
  assert.equal(isSubmitEnter({ key: "a" }), false);
});
