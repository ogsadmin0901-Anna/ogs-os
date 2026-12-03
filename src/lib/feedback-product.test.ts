import { test } from "node:test";
import assert from "node:assert/strict";
import { feedbackAsksProduct, feedbackProductInput } from "./feedback-product";

test("space phát triển không hỏi Product, space khác thì hỏi", () => {
  assert.equal(feedbackAsksProduct("QMSDEV", "QMSDEV"), false);
  assert.equal(feedbackAsksProduct("qmsdev", "QMSDEV"), false);
  assert.equal(feedbackAsksProduct("EXECUTION", "QMSDEV"), true);
});

test("Product chỉ giữ cho User Story ở space có hỏi Product", () => {
  assert.equal(feedbackProductInput(true, "US", "p1"), "p1");
  assert.equal(feedbackProductInput(true, "US", ""), null);
  assert.equal(feedbackProductInput(true, "US", undefined), null);
  assert.equal(feedbackProductInput(true, "BUG", "p1"), null);
  assert.equal(feedbackProductInput(true, "IDEA", "p1"), null);
  assert.equal(feedbackProductInput(false, "US", "p1"), null);
});
