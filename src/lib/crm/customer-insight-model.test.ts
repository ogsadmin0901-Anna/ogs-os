import { test } from "node:test";
import assert from "node:assert/strict";
import {
  INSIGHT_NEED_CUSTOMER,
  INSIGHT_NEED_TITLE,
  INSIGHT_TITLE_TOO_LONG,
  formatInsightDate,
  insightSavedMessage,
  normalizeInsightDraft,
  showInsightSpaceName,
} from "./customer-insight-model";

test("normalizeInsightDraft: thiếu khách báo 'Chọn khách hàng' (kể cả khi thiếu luôn tên)", () => {
  assert.deepEqual(normalizeInsightDraft({ customerId: "", title: "" }), { ok: false, error: INSIGHT_NEED_CUSTOMER });
  assert.deepEqual(normalizeInsightDraft({ title: "A" }), { ok: false, error: INSIGHT_NEED_CUSTOMER });
  assert.deepEqual(normalizeInsightDraft(null), { ok: false, error: INSIGHT_NEED_CUSTOMER });
});

test("normalizeInsightDraft: id khách là object / quá dài thì coi như chưa chọn", () => {
  assert.deepEqual(normalizeInsightDraft({ customerId: { not: "" }, title: "A" }), { ok: false, error: INSIGHT_NEED_CUSTOMER });
  assert.deepEqual(normalizeInsightDraft({ customerId: "x".repeat(41), title: "A" }), { ok: false, error: INSIGHT_NEED_CUSTOMER });
});

test("normalizeInsightDraft: tên chỉ có khoảng trắng báo 'Nhập tên insight'", () => {
  assert.deepEqual(normalizeInsightDraft({ customerId: "c1", title: "   " }), { ok: false, error: INSIGHT_NEED_TITLE });
});

test("normalizeInsightDraft: tên 200 ký tự được, 201 ký tự bị chặn", () => {
  assert.equal(normalizeInsightDraft({ customerId: "c1", title: "a".repeat(200) }).ok, true);
  assert.deepEqual(normalizeInsightDraft({ customerId: "c1", title: "a".repeat(201) }), { ok: false, error: INSIGHT_TITLE_TOO_LONG });
});

test("normalizeInsightDraft: bỏ khoảng trắng hai đầu, mô tả trống thành null", () => {
  assert.deepEqual(normalizeInsightDraft({ customerId: " c1 ", title: "  Thích bàn 9 lỗ ", description: "   " }), {
    ok: true,
    value: { customerId: "c1", title: "Thích bàn 9 lỗ", description: null },
  });
  assert.deepEqual(normalizeInsightDraft({ customerId: "c1", title: "A", description: " Ghi chú\nhai dòng " }), {
    ok: true,
    value: { customerId: "c1", title: "A", description: "Ghi chú\nhai dòng" },
  });
});

test("insightSavedMessage: ghi tên khách", () => {
  assert.equal(insightSavedMessage("Club Ánh Dương"), "Đã lưu insight cho khách Club Ánh Dương");
});

test("showInsightSpaceName: chỉ ghi tên space khi có từ 2 space CRM", () => {
  assert.equal(showInsightSpaceName(0), false);
  assert.equal(showInsightSpaceName(1), false);
  assert.equal(showInsightSpaceName(2), true);
});

test("formatInsightDate: dd/mm/yyyy theo giờ VN, qua nửa đêm VN thì sang ngày mới", () => {
  assert.equal(formatInsightDate(new Date("2026-12-04T03:00:00Z")), "04/12/2026");
  // 17:30 UTC = 00:30 ngày hôm sau ở VN.
  assert.equal(formatInsightDate("2026-12-31T17:30:00Z"), "01/01/2027");
  assert.equal(formatInsightDate("không phải ngày"), "");
});
