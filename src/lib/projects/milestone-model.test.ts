import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FINANCE_SPACE_MISSING,
  MILESTONE_NOT_IN_PROJECT,
  URL_INVALID,
  financeTaskBlocker,
  financeTaskDescription,
  financeTaskTitle,
  missingAcceptanceFields,
  normalizeMilestoneText,
  normalizeMilestoneUrl,
} from "./milestone-model";

const full = { acceptanceDate: "2026-12-09", customerAcceptor: "Chị Lan – GĐ", acceptanceDocUrl: "https://drive.google.com/x" };
const ctx = { inProject: true, financeSpaceId: "fin", hasFinanceTask: false };

test("financeTaskBlocker: đủ 3 trường + có space Finance → bấm được", () => {
  assert.equal(financeTaskBlocker({ ...full, ...ctx }), null);
});

test("financeTaskBlocker: AC6 — thiếu link BBNT → nút mờ, chú thích thiếu gì", () => {
  assert.equal(financeTaskBlocker({ ...full, acceptanceDocUrl: null, ...ctx }), "Còn thiếu: Link BBNT");
  assert.equal(financeTaskBlocker({ ...full, acceptanceDocUrl: "  ", ...ctx }), "Còn thiếu: Link BBNT");
  assert.equal(
    financeTaskBlocker({ acceptanceDate: null, customerAcceptor: "", acceptanceDocUrl: null, ...ctx }),
    "Còn thiếu: Ngày khách nghiệm thu, Người xác nhận phía khách, Link BBNT",
  );
  assert.deepEqual(missingAcceptanceFields({ ...full, customerAcceptor: null }), ["customerAcceptor"]);
});

test("financeTaskBlocker: chưa chọn space Finance / chưa thuộc dự án", () => {
  assert.equal(financeTaskBlocker({ ...full, ...ctx, financeSpaceId: null }), FINANCE_SPACE_MISSING);
  assert.equal(FINANCE_SPACE_MISSING, "Admin chưa chọn space Finance");
  assert.equal(financeTaskBlocker({ ...full, ...ctx, inProject: false }), MILESTONE_NOT_IN_PROJECT);
});

test("financeTaskBlocker: đã có việc Finance → luôn bấm được (mở việc cũ), kể cả thiếu trường / bỏ space", () => {
  assert.equal(financeTaskBlocker({ acceptanceDate: null, customerAcceptor: null, acceptanceDocUrl: null, inProject: true, financeSpaceId: null, hasFinanceTask: true }), null);
});

test("financeTaskTitle + mô tả", () => {
  assert.equal(financeTaskTitle(" Go-live ", "Dự án A"), "Nghiệm thu Go-live – Dự án A");
  assert.ok(financeTaskTitle("x".repeat(300), "P").length <= 200);
  const html = financeTaskDescription({
    milestoneTitle: "Go <live>",
    milestoneHref: "/spaces/s/work-items/e",
    projectName: "A&B",
    acceptanceDate: "2026-12-09",
    customerAcceptor: "Lan",
    acceptanceDocUrl: "https://x.y/z?a=1&b=2",
  });
  assert.match(html, /Go &lt;live&gt;/);
  assert.match(html, /A&amp;B/);
  assert.match(html, /09\/12\/2026/);
  assert.match(html, /href="https:\/\/x\.y\/z\?a=1&amp;b=2"/);
  assert.match(html, /href="\/spaces\/s\/work-items\/e"/);
});

test("normalizeMilestoneUrl / Text", () => {
  assert.deepEqual(normalizeMilestoneUrl(" https://a.b/c "), { ok: true, value: "https://a.b/c" });
  assert.deepEqual(normalizeMilestoneUrl(""), { ok: true, value: null });
  assert.deepEqual(normalizeMilestoneUrl(null), { ok: true, value: null });
  assert.deepEqual(normalizeMilestoneUrl("javascript:alert(1)"), { ok: false, error: URL_INVALID });
  assert.deepEqual(normalizeMilestoneUrl("abc"), { ok: false, error: URL_INVALID });
  assert.equal(normalizeMilestoneUrl(`https://a.b/${"x".repeat(2001)}`).ok, false);
  assert.deepEqual(normalizeMilestoneText("  v1.2 ", 100, "Phiên bản"), { ok: true, value: "v1.2" });
  assert.deepEqual(normalizeMilestoneText("   ", 100, "Phiên bản"), { ok: true, value: null });
  assert.deepEqual(normalizeMilestoneText("x".repeat(101), 100, "Phiên bản"), { ok: false, error: "Phiên bản tối đa 100 ký tự" });
});
