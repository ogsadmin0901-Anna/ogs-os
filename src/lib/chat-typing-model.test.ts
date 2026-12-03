import { test } from "node:test";
import assert from "node:assert/strict";
import { applyTypingEvent, nextTypingExpiry, resolveTypingLabel, TYPING_LABEL_MAX, TYPING_TTL_MS } from "./chat-typing-model";

test("resolveTypingLabel: trạng thái có sẵn → chữ mặc định; off → null", () => {
  assert.equal(resolveTypingLabel({ status: "thinking" }), "đang suy nghĩ");
  assert.equal(resolveTypingLabel({ status: "reading" }), "đang xem số liệu");
  assert.equal(resolveTypingLabel({ status: "composing" }), "đang soạn");
  assert.equal(resolveTypingLabel({ status: "off" }), null);
});

test("resolveTypingLabel: bot tự đặt chữ (gọn 1 dòng, cắt độ dài); sai trạng thái → lỗi", () => {
  assert.equal(resolveTypingLabel({ status: "composing", label: "  đang\nnghĩ cách nói cho dễ thương  " }), "đang nghĩ cách nói cho dễ thương");
  assert.equal(resolveTypingLabel({ label: "đang tra công nợ" }), "đang tra công nợ");
  assert.equal(resolveTypingLabel({ label: "x".repeat(TYPING_LABEL_MAX + 20) })?.length, TYPING_LABEL_MAX);
  assert.throws(() => resolveTypingLabel({ status: "dancing" }));
  assert.throws(() => resolveTypingLabel({}));
});

const ev = (userId: string, label: string | null) => ({ type: "chat_typing" as const, channelId: "c1", userId, name: userId.toUpperCase(), label, ttlMs: TYPING_TTL_MS });

test("applyTypingEvent: bật / cập nhật / tắt theo người, không sửa state cũ", () => {
  const now = 1_000;
  const s1 = applyTypingEvent([], ev("bot", "đang soạn"), now);
  assert.deepEqual(s1, [{ userId: "bot", name: "BOT", label: "đang soạn", expiresAt: now + TYPING_TTL_MS }]);
  const s2 = applyTypingEvent(s1, ev("bot", "đang suy nghĩ"), now + 5);
  assert.equal(s2.length, 1);
  assert.equal(s2[0].label, "đang suy nghĩ");
  assert.equal(s1[0].label, "đang soạn");
  assert.deepEqual(applyTypingEvent(s2, ev("bot", null), now + 6), []);
});

test("nextTypingExpiry: mốc hết hạn sớm nhất, không có ai → null", () => {
  assert.equal(nextTypingExpiry([]), null);
  assert.equal(nextTypingExpiry([{ userId: "a", name: "A", label: "x", expiresAt: 50 }, { userId: "b", name: "B", label: "y", expiresAt: 20 }]), 20);
});
