import { test } from "node:test";
import assert from "node:assert/strict";
import {
  briefTemplateHtml,
  htmlToMarkdown,
  htmlToParagraphs,
  isBriefEmpty,
  normalizeBriefHtml,
  notesToHtml,
  parseHtml,
  sameBriefContent,
  stripBriefMedia,
} from "./customer-brief-html";

test("htmlToMarkdown: tiêu đề, đoạn, đậm / nghiêng, link, gạch đầu dòng lồng nhau", () => {
  const html =
    '<h2>Bối cảnh</h2><p>Khách <strong>Conron</strong> &amp; <em>Elmich</em> — xem <a href="https://x.vn/a" target="_blank">trang</a> hoặc <a href="https://y.vn">https://y.vn</a></p>' +
    "<ul><li><p>Kênh 1</p><ul><li><p>TikTok</p></li></ul></li><li><p>Kênh 2</p></li></ul><ol><li><p>Một</p></li><li><p>Hai</p></li></ol>";
  assert.equal(
    htmlToMarkdown(html),
    [
      "## Bối cảnh",
      "Khách **Conron** & *Elmich* — xem [trang](https://x.vn/a) hoặc https://y.vn",
      "- Kênh 1\n  - TikTok\n- Kênh 2",
      "1. Một\n2. Hai",
    ].join("\n\n"),
  );
});

test("htmlToMarkdown: bảng thường → bảng markdown; bảng gộp ô → mỗi hàng 1 dòng", () => {
  const table =
    "<table><tbody><tr><th><p>Kênh</p></th><th><p>Ngân sách</p></th></tr><tr><td><p>Meta</p></td><td><p>50tr | tháng</p></td></tr></tbody></table>";
  assert.equal(htmlToMarkdown(table), "| Kênh | Ngân sách |\n| --- | --- |\n| Meta | 50tr \\| tháng |");
  const merged = '<table><tr><td colspan="2"><p>Tổng</p></td></tr><tr><td>A</td><td>B</td></tr></table>';
  assert.equal(htmlToMarkdown(merged), "Tổng\nA | B");
});

test("htmlToMarkdown: <br>, việc cần làm, trích dẫn, ảnh bị bỏ", () => {
  assert.equal(htmlToMarkdown("<p>Dòng 1<br>Dòng 2</p>"), "Dòng 1\nDòng 2");
  assert.equal(
    htmlToMarkdown('<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked="checked"><span></span></label><div><p>Xong</p></div></li></ul>'),
    "- [x] Xong",
  );
  assert.equal(htmlToMarkdown("<blockquote><p>Lời khách</p></blockquote>"), "> Lời khách");
  assert.equal(htmlToMarkdown('<p>A<img src="https://x/y.png">B</p>'), "AB");
});

test("parseHtml không ném lỗi với HTML hỏng", () => {
  assert.doesNotThrow(() => parseHtml("<p>chưa đóng <b>đậm</p></i><"));
  assert.equal(htmlToMarkdown("<p>chưa đóng <b>đậm"), "chưa đóng **đậm**");
  assert.equal(htmlToMarkdown("<script>alert(1)</script><p>ok</p>"), "ok");
});

test("htmlToParagraphs: mỗi tiêu đề / đoạn / mục / hàng bảng là 1 đoạn chữ thuần", () => {
  const html = "<h2>Mục tiêu</h2><p>Tăng <b>doanh số</b><br>Q1</p><ul><li><p>A</p></li><li><p>B</p></li></ul><table><tr><td>x</td><td>y</td></tr></table><p></p>";
  assert.deepEqual(htmlToParagraphs(html), ["Mục tiêu", "Tăng doanh số", "Q1", "A", "B", "x | y"]);
});

test("isBriefEmpty / normalizeBriefHtml / sameBriefContent", () => {
  assert.equal(isBriefEmpty(""), true);
  assert.equal(isBriefEmpty("<p></p>"), true);
  assert.equal(isBriefEmpty("<h2></h2><p> </p>"), true);
  assert.equal(isBriefEmpty("<p>x</p>"), false);
  assert.equal(isBriefEmpty("<table><tr><td></td></tr></table>"), false);
  assert.equal(normalizeBriefHtml("<p>x</p><p></p><p><br></p>"), "<p>x</p>");
  assert.equal(normalizeBriefHtml("<p></p>"), "");
  assert.equal(sameBriefContent("<p>x</p>", "<p>x</p><p></p>"), true);
  assert.equal(sameBriefContent("<p>x</p>", "<p>y</p>"), false);
});

test("stripBriefMedia bỏ ảnh / video, giữ chữ", () => {
  assert.equal(stripBriefMedia('<p>a<img src="x" alt=">">b</p><video controls><source src="v.mp4"></video>'), "<p>ab</p>");
});

test("notesToHtml: dòng trống tách đoạn, xuống dòng đơn → <br>, có escape", () => {
  assert.equal(notesToHtml(""), "");
  assert.equal(notesToHtml(null), "");
  assert.equal(notesToHtml("Dòng 1\nDòng <2>\n\nĐoạn 2"), "<p>Dòng 1<br>Dòng &lt;2&gt;</p><p>Đoạn 2</p>");
});

test("briefTemplateHtml: 6 tiêu đề, mỗi tiêu đề 1 đoạn trống", () => {
  const html = briefTemplateHtml(["Bối cảnh", "Mục tiêu", "Phạm vi", "Kênh", "Ngân sách", "Đầu mối"]);
  assert.equal((html.match(/<h2>/g) ?? []).length, 6);
  assert.deepEqual(htmlToParagraphs(html), ["Bối cảnh", "Mục tiêu", "Phạm vi", "Kênh", "Ngân sách", "Đầu mối"]);
});
