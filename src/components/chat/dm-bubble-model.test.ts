import { test } from "node:test";
import assert from "node:assert/strict";
import { bubbleLayout, usesBubbles } from "./dm-bubble-model";

test("tin của người đang đăng nhập: bên phải, không avatar", () => {
  assert.deepEqual(bubbleLayout("a", "a"), { side: "right", showAvatar: false });
});

test("tin của người kia: bên trái, có avatar", () => {
  assert.deepEqual(bubbleLayout("b", "a"), { side: "left", showAvatar: true });
});

test("cùng cuộc trò chuyện, người kia mở → hai bên đảo lại", () => {
  const msgs = [{ authorId: "a" }, { authorId: "b" }];
  assert.deepEqual(msgs.map((m) => bubbleLayout(m.authorId, "a").side), ["right", "left"]);
  assert.deepEqual(msgs.map((m) => bubbleLayout(m.authorId, "b").side), ["left", "right"]);
});

test("tự nhắn cho chính mình: mọi tin bên phải", () => {
  assert.ok(["me", "me", "me"].every((id) => bubbleLayout(id, "me").side === "right"));
});

test("chỉ Tin nhắn riêng hiện bong bóng, kênh giữ dòng tin", () => {
  assert.equal(usesBubbles("DM"), true);
  assert.equal(usesBubbles("PUBLIC"), false);
  assert.equal(usesBubbles("PRIVATE"), false);
});
