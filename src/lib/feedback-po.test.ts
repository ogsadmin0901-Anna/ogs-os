import { test } from "node:test";
import assert from "node:assert/strict";
import {
  feedbackOwnerBot,
  feedbackScoreBlocker,
  feedbackWorkItemHtml,
  isFeedbackOwnerBot,
  needsFeedbackScore,
  parseFeedbackLimit,
  parseFeedbackScore,
  readScoreReasons,
} from "./feedback-po";

const reasons = { reach: "Club Arena đang dùng", impact: "Gỡ việc nhập tay", effort: "Sửa 1 màn hình" };
const spec = "## Bối cảnh & vấn đề\n\nNgười dùng phải nhập tay điểm mỗi ván — mất thời gian và hay sai.";
const valid = { reach: 3, impact: 4, effort: 2, reasons, spec };

test("parseFeedbackScore: body hợp lệ → điểm + lý do + spec đã cắt khoảng trắng", () => {
  const out = parseFeedbackScore({ ...valid, reasons: { ...reasons, reach: "  Club Arena đang dùng  " }, spec: `  ${spec}\n` });
  assert.deepEqual(out, valid);
});

test("parseFeedbackScore: Reach 0–5 (0 = chưa release), Impact / Effort 1–5, số nguyên", () => {
  assert.equal(parseFeedbackScore({ ...valid, reach: 0 }).reach, 0);
  assert.equal(parseFeedbackScore({ ...valid, reach: 5, impact: 5, effort: 5 }).effort, 5);
  assert.throws(() => parseFeedbackScore({ ...valid, reach: 6 }), /Reach phải là số nguyên từ 0 đến 5/);
  assert.throws(() => parseFeedbackScore({ ...valid, reach: -1 }), /Reach/);
  assert.throws(() => parseFeedbackScore({ ...valid, impact: 0 }), /Impact phải là số nguyên từ 1 đến 5/);
  assert.throws(() => parseFeedbackScore({ ...valid, effort: 0 }), /Effort phải là số nguyên từ 1 đến 5/);
  assert.throws(() => parseFeedbackScore({ ...valid, effort: 2.5 }), /Effort/);
  assert.throws(() => parseFeedbackScore({ ...valid, impact: "4" }), /Impact/);
  assert.throws(() => parseFeedbackScore({ ...valid, reach: undefined }), /Reach/);
});

test("parseFeedbackScore: lý do 1–500 ký tự mỗi trục", () => {
  assert.throws(() => parseFeedbackScore({ ...valid, reasons: undefined }), /reasons/);
  assert.throws(() => parseFeedbackScore({ ...valid, reasons: { ...reasons, impact: "   " } }), /lý do cho Impact/);
  assert.throws(() => parseFeedbackScore({ ...valid, reasons: { reach: "a", impact: "b" } }), /lý do cho Effort/);
  assert.equal(parseFeedbackScore({ ...valid, reasons: { ...reasons, effort: "x".repeat(500) } }).reasons.effort.length, 500);
  assert.throws(() => parseFeedbackScore({ ...valid, reasons: { ...reasons, effort: "x".repeat(501) } }), /tối đa 500/);
});

test("parseFeedbackScore: spec Markdown 50–20000 ký tự; body không phải object → lỗi", () => {
  assert.equal(parseFeedbackScore({ ...valid, spec: "x".repeat(50) }).spec.length, 50);
  assert.throws(() => parseFeedbackScore({ ...valid, spec: "x".repeat(49) }), /50–20000/);
  assert.equal(parseFeedbackScore({ ...valid, spec: "x".repeat(20000) }).spec.length, 20000);
  assert.throws(() => parseFeedbackScore({ ...valid, spec: "x".repeat(20001) }), /50–20000/);
  assert.throws(() => parseFeedbackScore({ ...valid, spec: 123 }), /spec/);
  assert.throws(() => parseFeedbackScore(null), /JSON object/);
  assert.throws(() => parseFeedbackScore([valid]), /JSON object/);
});

const t0 = new Date("2026-11-11T08:00:00Z");
const later = new Date("2026-11-11T09:00:00Z");
const earlier = new Date("2026-11-11T07:00:00Z");

test("needsFeedbackScore: chưa ai chấm → cần", () => {
  assert.equal(needsFeedbackScore({ scoredAt: null, scoredByBot: false, lastHumanActivityAt: null }), true);
  assert.equal(needsFeedbackScore({ scoredAt: null, scoredByBot: false, lastHumanActivityAt: later }), true);
});

test("needsFeedbackScore: bot chấm rồi — chỉ chấm lại khi NGƯỜI bình luận / thêm insight sau lần chấm", () => {
  assert.equal(needsFeedbackScore({ scoredAt: t0, scoredByBot: true, lastHumanActivityAt: null }), false);
  assert.equal(needsFeedbackScore({ scoredAt: t0, scoredByBot: true, lastHumanActivityAt: earlier }), false);
  assert.equal(needsFeedbackScore({ scoredAt: t0, scoredByBot: true, lastHumanActivityAt: t0 }), false);
  assert.equal(needsFeedbackScore({ scoredAt: t0, scoredByBot: true, lastHumanActivityAt: later }), true);
});

test("needsFeedbackScore: người chấm tay → không bao giờ chấm lại, kể cả khi có bình luận mới", () => {
  assert.equal(needsFeedbackScore({ scoredAt: t0, scoredByBot: false, lastHumanActivityAt: later }), false);
  assert.equal(needsFeedbackScore({ scoredAt: t0, scoredByBot: false, lastHumanActivityAt: null }), false);
});

test("feedbackScoreBlocker: đã quyết → chặn; người chấm tay → chặn; còn lại được ghi", () => {
  for (const status of ["APPROVED", "REJECTED", "CONVERTED"]) {
    assert.match(feedbackScoreBlocker({ status, scoredAt: null, scoredByBot: false }) ?? "", /đã được quyết/);
  }
  assert.equal(feedbackScoreBlocker({ status: "REVIEWING", scoredAt: t0, scoredByBot: false }), "Người đã chấm tay — PO không ghi đè");
  assert.equal(feedbackScoreBlocker({ status: "NEW", scoredAt: null, scoredByBot: false }), null);
  assert.equal(feedbackScoreBlocker({ status: "DISCOVERY", scoredAt: t0, scoredByBot: true }), null);
});

test("feedbackOwnerBot: bot canPlan có username nhỏ nhất; không có bot → null", () => {
  const bots = [
    { id: "b2", username: "agent-po-2" },
    { id: "b1", username: "agent-po" },
    { id: "b3", username: "tro-ly-binh" },
  ];
  assert.equal(feedbackOwnerBot(bots), "b1");
  assert.equal(isFeedbackOwnerBot("b1", bots), true);
  assert.equal(isFeedbackOwnerBot("b2", bots), false);
  assert.equal(feedbackOwnerBot([]), null);
  assert.equal(isFeedbackOwnerBot("b1", []), false);
  // Không đổi thứ tự mảng của người gọi.
  assert.equal(bots[0].id, "b2");
});

test("parseFeedbackLimit: mặc định 10, trần 50, sai → lỗi", () => {
  assert.equal(parseFeedbackLimit(null), 10);
  assert.equal(parseFeedbackLimit(""), 10);
  assert.equal(parseFeedbackLimit("5"), 5);
  assert.equal(parseFeedbackLimit("500"), 50);
  assert.throws(() => parseFeedbackLimit("0"), /limit/);
  assert.throws(() => parseFeedbackLimit("abc"), /limit/);
  assert.throws(() => parseFeedbackLimit("2.5"), /limit/);
});

test("readScoreReasons: đủ 3 chuỗi mới nhận", () => {
  assert.deepEqual(readScoreReasons(reasons), reasons);
  assert.equal(readScoreReasons(null), null);
  assert.equal(readScoreReasons({ reach: "a", impact: "b" }), null);
  assert.equal(readScoreReasons([1, 2, 3]), null);
});

test("feedbackWorkItemHtml: spec → HTML + 'Feedback gốc' (đã escape); không có spec → null", () => {
  assert.equal(feedbackWorkItemHtml(null, "mô tả"), null);
  assert.equal(feedbackWorkItemHtml("   ", "mô tả"), null);
  const html = feedbackWorkItemHtml("## Mục tiêu\n\n- [ ] Lưu điểm", "Dòng 1\nDòng <2>\n\nĐoạn 2") ?? "";
  assert.ok(html.startsWith("<h2>Mục tiêu</h2><ul>"));
  assert.ok(html.endsWith("<h2>Feedback gốc</h2><p>Dòng 1<br>Dòng &lt;2&gt;</p><p>Đoạn 2</p>"));
  assert.equal(feedbackWorkItemHtml("**Spec**", null), "<p><strong>Spec</strong></p>");
});
