import { test } from "node:test";
import assert from "node:assert/strict";
import { answersToHtml, parseAnswers, parseQuestionPayload, questionsToMarkdown, readStoredPayload } from "./question-format";

const input = {
  intro: "mình cần chốt vài điểm trước khi viết spec:",
  questions: [
    { title: "Đặt ở đâu?", context: "Đang là các màn hình riêng", options: ["Màn hình mới", "Thêm cột vào màn hình cũ"], recommended: 0 },
    { title: "Ai được xem?", options: ["Kế toán", "Ai xem được Thu chi"], allowOther: false },
  ],
};

test("parseQuestionPayload: đánh mã Q1/A, phương án đề xuất, allowOther mặc định true", () => {
  const p = parseQuestionPayload(input);
  assert.equal(p.items[0].id, "Q1");
  assert.deepEqual(p.items[0].options, [{ key: "A", label: "Màn hình mới" }, { key: "B", label: "Thêm cột vào màn hình cũ" }]);
  assert.equal(p.items[0].recommended, "A");
  assert.equal(p.items[0].allowOther, true);
  assert.equal(p.items[1].allowOther, false);
  assert.equal(p.items[1].recommended, undefined);
});

test("parseQuestionPayload: từ chối dữ liệu sai", () => {
  assert.throws(() => parseQuestionPayload({ questions: [] }), /ít nhất 1 câu/);
  assert.throws(() => parseQuestionPayload({ questions: [{ title: "x", options: ["chỉ 1"] }] }), /ít nhất 2 phương án/);
  assert.throws(() => parseQuestionPayload({ questions: Array.from({ length: 9 }, () => ({ title: "x", options: ["a", "b"] })) }));
  // recommended ngoài phạm vi → bỏ qua, không lỗi
  assert.equal(parseQuestionPayload({ questions: [{ title: "x", options: ["a", "b"], recommended: 7 }] }).items[0].recommended, undefined);
});

test("readStoredPayload: đọc lại được, dữ liệu hỏng → null", () => {
  const p = parseQuestionPayload(input);
  assert.deepEqual(readStoredPayload(JSON.parse(JSON.stringify(p))), p);
  assert.equal(readStoredPayload(null), null);
  assert.equal(readStoredPayload({ items: [{ id: 1 }] }), null);
});

test("questionsToMarkdown: có @nhắc, câu hỏi, phương án và đề xuất", () => {
  const md = questionsToMarkdown(parseQuestionPayload(input), ["Nguyễn Văn Quyên"], "🤖 PM-AI · HỎI NGƯỜI LIÊN QUAN · QMSDEV-44");
  assert.match(md, /^🤖 PM-AI · HỎI NGƯỜI LIÊN QUAN · QMSDEV-44/);
  assert.match(md, /@Nguyễn Văn Quyên mình cần chốt/);
  assert.match(md, /\*\*Q1\. Đặt ở đâu\?\*\*/);
  assert.match(md, /- A\. Màn hình mới \*\(đề xuất\)\*/);
  assert.match(md, /- B\. Ai xem được Thu chi/);
});

test("parseAnswers: phương án có thật hoặc Khác; câu không cho Khác thì bắt chọn", () => {
  const p = parseQuestionPayload(input);
  assert.deepEqual(parseAnswers(p, { Q1: { option: "B" }, Q2: { option: "A" } }), {
    Q1: { option: "B", other: null },
    Q2: { option: "A", other: null },
  });
  assert.deepEqual(parseAnswers(p, { Q1: { option: "A", other: " cả hai " }, Q2: { option: "B" } }).Q1, { option: null, other: "cả hai" });
  assert.throws(() => parseAnswers(p, { Q1: { option: "Z" }, Q2: { option: "A" } }), /Q1: chưa chọn/);
  assert.throws(() => parseAnswers(p, { Q1: { option: "A" }, Q2: { other: "ý khác" } }), /Q2: chưa chọn/);
  assert.throws(() => parseAnswers(p, null));
});

test("answersToHtml: escape HTML, ghi đủ câu + đáp án", () => {
  const p = parseQuestionPayload({ questions: [{ title: "<b>x</b>", options: ["a", "b"] }] });
  const html = answersToHtml(p, { Q1: { option: null, other: "<script>1</script>" } }, "Trả lời câu hỏi của AI");
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("<b>x</b>"));
  assert.match(html, /Q1<\/strong> &lt;b&gt;x&lt;\/b&gt; → <strong>Khác: &lt;script&gt;1&lt;\/script&gt;<\/strong>/);
});
