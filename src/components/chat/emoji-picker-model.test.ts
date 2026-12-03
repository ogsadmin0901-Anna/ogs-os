import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_EMOJIS, EMOJI_CATEGORIES, emojiName } from "./emoji-data";
import { adjacentIndex, normalizeSearch, parseRecent, pushRecent, RECENT_MAX, searchEmojis } from "./emoji-picker-model";

const found = (query: string) => searchEmojis(ALL_EMOJIS, query).map((item) => item.emoji);

test("normalizeSearch: bỏ dấu, đ → d, chữ thường, gộp khoảng trắng", () => {
  assert.equal(normalizeSearch("  Cười  ĐẸP quá "), "cuoi dep qua");
  assert.equal(normalizeSearch("đỏ"), "do");
  assert.equal(normalizeSearch("Ếch"), "ech");
});

test("tìm không dấu / có dấu / tiếng Anh đều ra", () => {
  assert.ok(found("cuoi").includes("😀"));
  assert.ok(found("cười").includes("😀"));
  assert.ok(found("heart").includes("❤️"));
  assert.ok(found("tim do").includes("❤️"));
  assert.ok(found("bida").includes("🎱"));
  assert.ok(found("cuoi nuoc mat").includes("😂"));
});

test("khớp theo đầu từ (không khớp giữa từ) + tên khớp đứng trước", () => {
  assert.ok(!found("art").includes("❤️")); // "heart" không chứa từ bắt đầu bằng "art"
  assert.ok(found("art").includes("🎨"));
  assert.equal(normalizeSearch(searchEmojis(ALL_EMOJIS, "meo")[0].name).startsWith("meo"), true);
});

test("query rỗng / chỉ khoảng trắng → không có kết quả", () => {
  assert.deepEqual(searchEmojis(ALL_EMOJIS, ""), []);
  assert.deepEqual(searchEmojis(ALL_EMOJIS, "   "), []);
  assert.deepEqual(found("khongcoemojinaonhuthe"), []);
});

test("parseRecent: JSON hỏng / sai kiểu → []; lọc phần tử lạ, bỏ trùng, cắt RECENT_MAX", () => {
  assert.deepEqual(parseRecent(null), []);
  assert.deepEqual(parseRecent("{oops"), []);
  assert.deepEqual(parseRecent('{"a":1}'), []);
  assert.deepEqual(parseRecent(JSON.stringify(["👍", 3, "", "x".repeat(17), "👍", "🎉"])), ["👍", "🎉"]);
  const many = ALL_EMOJIS.slice(0, RECENT_MAX + 5).map((item) => item.emoji);
  assert.equal(parseRecent(JSON.stringify(many)).length, RECENT_MAX);
});

test("pushRecent: đưa lên đầu, bỏ trùng, giới hạn, không sửa mảng gốc", () => {
  const before = ["😀", "👍", "🎉"];
  assert.deepEqual(pushRecent(before, "🎉"), ["🎉", "😀", "👍"]);
  assert.deepEqual(pushRecent(before, "🔥", 3), ["🔥", "😀", "👍"]);
  assert.deepEqual(before, ["😀", "👍", "🎉"]);
});

test("adjacentIndex: trái/phải theo thứ tự; lên/xuống sang hàng kề, cột gần nhất", () => {
  // 2 nhóm: nhóm 1 có 3 ô (1 hàng), nhóm 2 có 10 ô (hàng 8 + hàng 2)
  const cells = [
    ...[0, 1, 2].map((c) => ({ top: 0, left: c * 32 })),
    ...Array.from({ length: 8 }, (_, c) => ({ top: 60, left: c * 32 })),
    ...[0, 1].map((c) => ({ top: 92, left: c * 32 })),
  ];
  assert.equal(adjacentIndex(cells, 0, "ArrowLeft"), -1);
  assert.equal(adjacentIndex(cells, 2, "ArrowRight"), 3);
  assert.equal(adjacentIndex(cells, 12, "ArrowRight"), -1);
  assert.equal(adjacentIndex(cells, 1, "ArrowDown"), 4); // cột 1 hàng dưới
  assert.equal(adjacentIndex(cells, 10, "ArrowUp"), 2); // cột 7 → hàng trên chỉ có 3 ô → ô gần nhất (cột 2)
  assert.equal(adjacentIndex(cells, 10, "ArrowDown"), 12); // cột 7 → hàng cuối 2 ô → cột 1
  assert.equal(adjacentIndex(cells, 0, "ArrowUp"), -1);
  assert.equal(adjacentIndex(cells, 11, "ArrowDown"), -1);
});

test("bộ dữ liệu: 250–400 emoji, không trùng, ≤ 16 ký tự (VarChar(16)), là emoji RGI, có tên + từ khoá", () => {
  assert.equal(EMOJI_CATEGORIES.length, 8);
  assert.ok(ALL_EMOJIS.length >= 250 && ALL_EMOJIS.length <= 400, `có ${ALL_EMOJIS.length}`);
  const emojis = ALL_EMOJIS.map((item) => item.emoji);
  assert.equal(new Set(emojis).size, emojis.length, "trùng emoji");
  const rgi = new RegExp("^\\p{RGI_Emoji}$", "v");
  for (const item of ALL_EMOJIS) {
    assert.ok(item.emoji.length <= 16, item.emoji);
    assert.ok(rgi.test(item.emoji), `không phải emoji RGI đầy đủ: ${item.emoji} (${item.name})`);
    assert.ok(item.name.trim() && item.keywords.trim(), item.emoji);
  }
  assert.equal(emojiName("👍"), "Thích");
  assert.equal(emojiName("🫠"), "🫠");
});
