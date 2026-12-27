import { test } from "node:test";
import assert from "node:assert/strict";
import { dragOffset, settlesOpen, startsAtEdge, swipeIntent } from "./my-task-swipe-model";

test("OGS-270: chỉ bắt khi kéo ngang rõ rệt — kéo dọc / chéo để trang cuộn", () => {
  assert.equal(swipeIntent(4, 3), null, "chưa đủ quãng");
  assert.equal(swipeIntent(-30, 5), "horizontal");
  assert.equal(swipeIntent(-12, 10), "vertical", "chéo → nhường cuộn dọc");
  assert.equal(swipeIntent(2, 40), "vertical");
});

test("OGS-270: chạm sát mép màn (vuốt lùi / tới trang của Safari) không bắt", () => {
  assert.equal(startsAtEdge(10, 390), true);
  assert.equal(startsAtEdge(380, 390), true);
  assert.equal(startsAtEdge(200, 390), false);
});

test("OGS-270: độ lệch thẻ — không qua phải, qua bề rộng nút thì co giãn", () => {
  assert.equal(dragOffset(0, 40, 168), 0, "kéo phải khi đang đóng: đứng yên");
  assert.equal(dragOffset(0, -100, 168), -100);
  assert.equal(dragOffset(0, -198, 168), -178, "quá 30px → chỉ thêm 10px");
  assert.equal(dragOffset(-168, 60, 168), -108, "đang mở, kéo phải để đóng");
});

test("OGS-270: thả tay — quá 40% bề rộng nút thì mở", () => {
  assert.equal(settlesOpen(-80, 168), true);
  assert.equal(settlesOpen(-50, 168), false);
  assert.equal(settlesOpen(0, 0), false);
});
