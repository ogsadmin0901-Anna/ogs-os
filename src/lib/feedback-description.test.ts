import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cleanFeedbackDescription,
  FEEDBACK_DESCRIPTION_MAX,
  FEEDBACK_DESCRIPTION_TOO_LONG,
  feedbackDescriptionHtml,
  isRichHtml,
  plainToHtml,
} from "./feedback-description";
import { feedbackWorkItemHtml } from "./feedback-po";

const IMG = '<p>Lỗi ở đây</p><img src="https://files.example.com/feedback/u1/1-a.png" alt="a.png">';

test("isRichHtml: HTML của trình soạn thảo (mở bằng thẻ khối) → true; chữ thuần, kể cả có dấu < giữa câu → false", () => {
  assert.equal(isRichHtml("<p>Xin chào</p>"), true);
  assert.equal(isRichHtml('  <h2 style="x">Tiêu đề</h2>'), true);
  assert.equal(isRichHtml('<img src="x">'), true);
  assert.equal(isRichHtml("<ul><li>a</li></ul>"), true);
  assert.equal(isRichHtml("Dòng 1\nDòng <2>"), false);
  assert.equal(isRichHtml("a < b và <b>đậm</b>"), false);
  assert.equal(isRichHtml("<pa>không phải thẻ khối"), false);
});

test("feedbackDescriptionHtml: chữ thuần cũ → đoạn <p> giữ xuống dòng, escape; HTML giữ nguyên; trống → ''", () => {
  assert.equal(feedbackDescriptionHtml(null), "");
  assert.equal(feedbackDescriptionHtml("   "), "");
  assert.equal(feedbackDescriptionHtml("Dòng 1\nDòng <2>\n\nĐoạn 2"), "<p>Dòng 1<br>Dòng &lt;2&gt;</p><p>Đoạn 2</p>");
  assert.equal(feedbackDescriptionHtml("a\r\nb"), "<p>a<br>b</p>");
  assert.equal(feedbackDescriptionHtml(`  ${IMG}\n`), IMG);
});

test("plainToHtml: escape & và dấu nháy", () => {
  assert.equal(plainToHtml('A & "B"'), "<p>A &amp; &quot;B&quot;</p>");
});

test("cleanFeedbackDescription: trống / HTML rỗng → null; chỉ có ảnh vẫn lưu; chữ thuần cắt khoảng trắng; quá dài → lỗi", () => {
  assert.equal(cleanFeedbackDescription(undefined), null);
  assert.equal(cleanFeedbackDescription("  "), null);
  assert.equal(cleanFeedbackDescription("<p></p>"), null);
  assert.equal(cleanFeedbackDescription("<p>&nbsp; </p><p><br></p>"), null);
  assert.equal(cleanFeedbackDescription('<p><img src="https://x/feedback/a.png"></p>'), '<p><img src="https://x/feedback/a.png"></p>');
  assert.equal(cleanFeedbackDescription("  chữ thuần \n"), "chữ thuần");
  assert.equal(cleanFeedbackDescription(IMG), IMG);
  assert.throws(() => cleanFeedbackDescription(`<p>${"a".repeat(FEEDBACK_DESCRIPTION_MAX)}</p>`), new RegExp(FEEDBACK_DESCRIPTION_TOO_LONG));
});

test("feedbackWorkItemHtml: mô tả có ảnh → 'Feedback gốc' giữ nguyên HTML (ảnh đi theo sang việc)", () => {
  assert.equal(feedbackWorkItemHtml("**Spec**", IMG), `<p><strong>Spec</strong></p><h2>Feedback gốc</h2>${IMG}`);
});
