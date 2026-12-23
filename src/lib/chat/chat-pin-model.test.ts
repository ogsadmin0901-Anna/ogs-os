// node:test — chạy: npx tsx --test src/lib/chat/chat-pin-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PIN_LIMIT,
  chatMessageHref,
  jumpTargetOf,
  messageTaskDraft,
  pinDecision,
  pinSnippet,
  sortPins,
} from "@/lib/chat/chat-pin-model";

test("ghim: tối đa 10 tin mỗi kênh", () => {
  assert.equal(PIN_LIMIT, 10);
  assert.equal(pinDecision({ isReply: false, alreadyPinned: false, pinnedCount: 0 }), null);
  assert.equal(pinDecision({ isReply: false, alreadyPinned: false, pinnedCount: 9 }), null);
  assert.equal(pinDecision({ isReply: false, alreadyPinned: false, pinnedCount: 10 }), "limit");
});

test("ghim: tin đã ghim → giữ nguyên, không tính vượt giới hạn", () => {
  assert.equal(pinDecision({ isReply: false, alreadyPinned: true, pinnedCount: 10 }), "already");
});

test("ghim: trả lời trong luồng không ghim được", () => {
  assert.equal(pinDecision({ isReply: true, alreadyPinned: false, pinnedCount: 0 }), "reply");
});

test("thanh ghim: mới ghim đứng đầu", () => {
  const pins = [
    { id: "a", pinnedAt: "2026-12-23T01:00:00.000Z", createdAt: "2026-12-20T00:00:00.000Z" },
    { id: "b", pinnedAt: "2026-12-23T03:00:00.000Z", createdAt: "2026-12-19T00:00:00.000Z" },
    { id: "c", pinnedAt: "2026-12-23T01:00:00.000Z", createdAt: "2026-12-21T00:00:00.000Z" },
  ];
  assert.deepEqual(sortPins(pins).map((p) => p.id), ["b", "c", "a"]);
});

test("đoạn trích: 1 dòng, cắt có dấu …", () => {
  assert.equal(pinSnippet("  dòng 1\n\ndòng   2 "), "dòng 1 dòng 2");
  assert.equal(pinSnippet("a".repeat(20), 10), `${"a".repeat(9)}…`);
  assert.equal(pinSnippet(""), "");
});

test("link về tin + đọc ?m=", () => {
  assert.equal(chatMessageHref("ch1", "m1"), "/chat/ch1?m=m1");
  assert.equal(jumpTargetOf("m1"), "m1");
  assert.equal(jumpTargetOf(null), null);
  assert.equal(jumpTargetOf("x y"), null);
  assert.equal(jumpTargetOf("a".repeat(41)), null);
});

test("giao việc: tên = dòng đầu có chữ, mô tả giữ xuống dòng + link về tin, chữ được escape", () => {
  const draft = messageTaskDraft({
    content: "\n  Sửa <b>báo cáo</b> OGS-12 \ncho @An\n\nĐoạn 2",
    href: "/chat/ch1?m=m1",
    source: "Từ tin nhắn của An:",
    openLabel: "Mở tin nhắn gốc",
  });
  assert.equal(draft.title, "Sửa <b>báo cáo</b> OGS-12");
  assert.equal(
    draft.description,
    "<p>Sửa &lt;b&gt;báo cáo&lt;/b&gt; OGS-12 <br>cho @An</p><p>Đoạn 2</p>" +
      '<p><em>Từ tin nhắn của An:</em> <a href="/chat/ch1?m=m1">Mở tin nhắn gốc</a></p>',
  );
});

test("giao việc: tin chỉ có tệp → tên rỗng, mô tả chỉ có link", () => {
  const draft = messageTaskDraft({ content: "", href: "/chat/c?m=m", source: "Nguồn:", openLabel: "Mở" });
  assert.equal(draft.title, "");
  assert.equal(draft.description, '<p><em>Nguồn:</em> <a href="/chat/c?m=m">Mở</a></p>');
});

test("giao việc: tên dài cắt ở 200 ký tự", () => {
  const draft = messageTaskDraft({ content: "x".repeat(500), href: "/c", source: "s", openLabel: "o" });
  assert.equal(draft.title.length, 200);
  assert.ok(draft.title.endsWith("…"));
});
