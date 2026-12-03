import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlToText, markdownToHtml } from "./markdown";

test("tiêu đề, đoạn, đậm, code dòng", () => {
  assert.equal(markdownToHtml("# Tiêu đề\n\nMột **đậm** và `code`."), "<h1>Tiêu đề</h1><p>Một <strong>đậm</strong> và <code>code</code>.</p>");
});

test("danh sách có / không thứ tự", () => {
  assert.equal(markdownToHtml("- a\n- b"), "<ul><li><p>a</p></li><li><p>b</p></li></ul>");
  assert.equal(markdownToHtml("1. x\n2. y"), "<ol><li><p>x</p></li><li><p>y</p></li></ol>");
});

test("bảng", () => {
  const html = markdownToHtml("| Ai | Quyền |\n|---|---|\n| PM | Duyệt |");
  assert.equal(html, "<table><thead><tr><th>Ai</th><th>Quyền</th></tr></thead><tbody><tr><td>PM</td><td>Duyệt</td></tr></tbody></table>");
});

test("khối code giữ nguyên và escape", () => {
  assert.equal(markdownToHtml("```mermaid\nA --> B\n```"), "<pre><code>A --&gt; B</code></pre>");
});

test("HTML trong nguồn bị escape — không chèn được thẻ", () => {
  const html = markdownToHtml('<script>alert(1)</script> và **<img src=x onerror=1>**');
  assert.ok(!html.includes("<script>") && !html.includes("<img"));
  assert.ok(html.includes("&lt;script&gt;"));
});

test("dòng lạ không làm lặp vô hạn", () => {
  assert.equal(markdownToHtml("> trích\n\ndòng"), "<blockquote><p>trích</p></blockquote><p>dòng</p>");
});

test("htmlToText", () => {
  assert.equal(htmlToText("<h1>A</h1><p>b &amp; c</p><ul><li><p>x</p></li></ul>"), "A\nb & c\nx");
});

test("link http(s) → thẻ a; ảnh / link tên ảnh trên kho media → img; ngoài kho → link; javascript: không thành link", () => {
  const base = "https://media.example.com";
  const shot = "https://media.example.com/tasks/abc-1-trang-chu.png";
  assert.equal(
    markdownToHtml(`Xem [PR #60](https://github.com/a/b/pull/60?x=1&y=2).`, { mediaBase: base }),
    '<p>Xem <a href="https://github.com/a/b/pull/60?x=1&amp;y=2" target="_blank" rel="noopener noreferrer">PR #60</a>.</p>',
  );
  assert.equal(markdownToHtml(`- Trang chủ 375px: [trang-chu.png](${shot})`, { mediaBase: base }), `<ul><li><p>Trang chủ 375px: <img src="${shot}" alt="trang-chu.png"></p></li></ul>`);
  assert.equal(markdownToHtml(`![Màn lỗi](${shot})`, { mediaBase: base }), `<p><img src="${shot}" alt="Màn lỗi"></p>`);
  assert.equal(
    markdownToHtml("![x](https://evil.example/a.png)", { mediaBase: base }),
    '<p><a href="https://evil.example/a.png" target="_blank" rel="noopener noreferrer">x</a></p>',
  );
  assert.equal(markdownToHtml("[bấm](javascript:alert(1))", { mediaBase: base }), "<p>[bấm](javascript:alert(1))</p>");
  assert.equal(markdownToHtml(`[a"><script>](https://x.example/"onmouseover=1)`, { mediaBase: base }).includes("<script>"), false);
});

test("link tên video .webm / .mp4 trên kho media → trình phát <video>; video ngoài kho / đuôi khác → link", () => {
  const base = "https://media.example.com";
  const webm = "https://media.example.com/tasks/abc-1763700000000-0123456789abcdef0123456789abcdef-video-1.webm";
  const mp4 = "https://media.example.com/tasks/abc-1763700000000-0123456789abcdef0123456789abcdef-android-1.mp4";
  assert.equal(
    markdownToHtml(`- [video-1.webm](${webm}) (31,2 MB)`, { mediaBase: base }),
    `<ul><li><p><video src="${webm}" controls preload="metadata"></video> (31,2 MB)</p></li></ul>`,
  );
  assert.equal(markdownToHtml(`[phần 1](${mp4})`, { mediaBase: base }), `<p><video src="${mp4}" controls preload="metadata"></video></p>`);
  assert.equal(
    markdownToHtml("[v.webm](https://evil.example/v.webm)", { mediaBase: base }),
    '<p><a href="https://evil.example/v.webm" target="_blank" rel="noopener noreferrer">v.webm</a></p>',
  );
  assert.equal(
    markdownToHtml("[v.mov](https://media.example.com/tasks/a-1-v.mov)", { mediaBase: base }),
    '<p><a href="https://media.example.com/tasks/a-1-v.mov" target="_blank" rel="noopener noreferrer">v.mov</a></p>',
  );
  // Không có mediaBase → video cũng chỉ là link.
  assert.equal(markdownToHtml(`[v](${webm})`, { mediaBase: "" }), `<p><a href="${webm}" target="_blank" rel="noopener noreferrer">v</a></p>`);
});
