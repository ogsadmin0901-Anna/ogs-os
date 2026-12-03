import { test } from "node:test";
import assert from "node:assert/strict";
import { extractMedia, htmlToTextWithMedia, isHostedMedia, mediaKindFromMime } from "./media";

const R2 = "https://cdn.example.com";

test("lấy ảnh, video, chip tệp theo thứ tự; bỏ link thường, url trùng", () => {
  const html =
    `<p>Xem màn hình:</p><img src="${R2}/tasks/a.png" alt="x"><p>và <a href="https://google.com">link</a></p>` +
    `<video controls src="${R2}/tasks/b.mp4"></video>` +
    `<a class="rte-file" href="${R2}/tasks/c.pdf?x=1&amp;y=2">📎 bao-cao.pdf · 1,2 MB</a><img src='${R2}/tasks/a.png'>`;
  assert.deepEqual(extractMedia(html), [
    { kind: "image", url: `${R2}/tasks/a.png`, name: null },
    { kind: "video", url: `${R2}/tasks/b.mp4`, name: null },
    { kind: "file", url: `${R2}/tasks/c.pdf?x=1&y=2`, name: "bao-cao.pdf" },
  ]);
});

test("chữ giữ chỗ ảnh, số thứ tự dùng chung giữa các đoạn", () => {
  const counter = { n: 0 };
  const urls = new Map<string, number>();
  const a = htmlToTextWithMedia(`<p>Lỗi ở đây</p><img src="${R2}/1.png"><p>hết</p>`, counter, urls);
  assert.equal(a, `Lỗi ở đây\n[Ảnh 1: ${R2}/1.png]\nhết`);
  const b = htmlToTextWithMedia(`<p>Thêm <img src="${R2}/2.png"> và lại <img src="${R2}/1.png"></p>`, counter, urls);
  assert.match(b, /\[Ảnh 2: .*\/2\.png\]/);
  assert.match(b, /\[Ảnh 1: .*\/1\.png\]/);
  const c = htmlToTextWithMedia(`<a class="rte-file" href="${R2}/f.xlsx">📎 so-lieu.xlsx · 20 KB</a>`, counter, urls);
  assert.equal(c, `[Tệp 3 "so-lieu.xlsx": ${R2}/f.xlsx]`);
});

test("không có media → như htmlToText", () => {
  assert.equal(htmlToTextWithMedia("<p>a &amp; b</p><p><a href='https://x.y'>link</a></p>"), "a & b\nlink");
  assert.deepEqual(extractMedia(""), []);
});

test("chỉ media trên R2 của app mới được tải", () => {
  assert.equal(isHostedMedia(`${R2}/tasks/a.png`, R2), true);
  assert.equal(isHostedMedia(`${R2}/tasks/a.png`, `${R2}/`), true);
  assert.equal(isHostedMedia("https://cdn.example.com.evil.io/a.png", R2), false);
  assert.equal(isHostedMedia(`${R2}/a.png`, undefined), false);
});

test("loại theo mime", () => {
  assert.equal(mediaKindFromMime("image/png"), "image");
  assert.equal(mediaKindFromMime("video/mp4"), "video");
  assert.equal(mediaKindFromMime("application/pdf"), "file");
  assert.equal(mediaKindFromMime(null), "file");
});
