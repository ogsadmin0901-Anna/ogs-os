// node:test — chạy: npx tsx --test src/lib/linkify.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { linkifyHtml, splitLinks } from "@/lib/linkify";

const links = (text: string) => splitLinks(text).filter((p) => p.kind === "link").map((p) => (p.kind === "link" ? [p.text, p.href] : []));

test("splitLinks: http(s) và www., bỏ dấu câu / ngoặc thừa cuối, giữ chữ quanh link", () => {
  assert.deepEqual(splitLinks("xem https://arena.vn/a?b=1&c=2 nhé"), [
    { kind: "text", text: "xem " },
    { kind: "link", text: "https://arena.vn/a?b=1&c=2", href: "https://arena.vn/a?b=1&c=2" },
    { kind: "text", text: " nhé" },
  ]);
  assert.deepEqual(links("Link: www.google.com."), [["www.google.com", "https://www.google.com"]]);
  assert.deepEqual(links("(https://vi.wikipedia.org/wiki/A_(B))"), [["https://vi.wikipedia.org/wiki/A_(B)", "https://vi.wikipedia.org/wiki/A_(B)"]]);
  assert.deepEqual(links("hai link http://a.com, https://b.vn/x!"), [["http://a.com", "http://a.com"], ["https://b.vn/x", "https://b.vn/x"]]);
  assert.deepEqual(links("dòng 1\nhttps://x.io/path\ndòng 3"), [["https://x.io/path", "https://x.io/path"]]);
});

test("splitLinks: không nhận scheme khác hay URL trần", () => {
  assert.deepEqual(links("javascript:alert(1) data:text/html,x ftp://a.com"), []);
  assert.deepEqual(links("chỉ có www. hoặc https:// thôi"), []);
  assert.deepEqual(splitLinks("không có link"), [{ kind: "text", text: "không có link" }]);
  assert.deepEqual(splitLinks(""), []);
});

test("linkifyHtml: bọc URL trong chữ, không đụng thẻ / thuộc tính / link có sẵn, cắt ở thực thể HTML", () => {
  assert.equal(linkifyHtml("<p>Xem https://a.com/x?y=1&amp;z=2 nhé</p>"), '<p>Xem <a href="https://a.com/x?y=1&amp;z=2">https://a.com/x?y=1&amp;z=2</a> nhé</p>');
  assert.equal(linkifyHtml('<p><a href="https://a.com">https://a.com</a></p>'), '<p><a href="https://a.com">https://a.com</a></p>');
  assert.equal(linkifyHtml('<img src="https://cdn.x/a.png"><p>www.b.vn</p>'), '<img src="https://cdn.x/a.png"><p><a href="https://www.b.vn">www.b.vn</a></p>');
  assert.equal(linkifyHtml("<p>&lt;https://a.com&gt;</p>"), '<p>&lt;<a href="https://a.com">https://a.com</a>&gt;</p>');
  assert.equal(linkifyHtml("<p>không link</p>"), "<p>không link</p>");
});
