import { test } from "node:test";
import assert from "node:assert/strict";
import {
  formatDate,
  formatDateTime,
  formatDayMonth,
  formatMoney,
  formatMoneyCompact,
  formatMonthYear,
  formatNumber,
  formatPercent,
  formatRelative,
  formatTime,
  formatWeekday,
} from "./locale-format";

// 2026-12-09 07:05 UTC = 14:05 GMT+7.
const AT = new Date("2026-12-09T07:05:09Z");
const nbsp = (s: string) => s.replace(/ | /g, " ");

test("ngày: VI dd/MM/yyyy, EN 'Dec 9, 2026'", () => {
  assert.equal(formatDate(AT, "vi"), "09/12/2026");
  assert.equal(formatDate(AT, "en"), "Dec 9, 2026");
  assert.equal(formatDate("2026-12-09", "vi"), "09/12/2026");
  assert.equal(formatDate("2026-12-09", "en"), "Dec 9, 2026");
  assert.equal(formatDate(null, "vi"), "—");
  assert.equal(formatDate("không phải ngày", "en"), "—");
});

test("giờ 24h theo GMT+7 ở cả 2 ngôn ngữ", () => {
  assert.equal(formatTime(AT), "14:05");
  assert.equal(formatTime(AT, true), "14:05:09");
  // 17:30 UTC = 00:30 hôm sau ở GMT+7 → ngày cũng đổi theo GMT+7.
  const late = new Date("2026-12-09T17:30:00Z");
  assert.equal(formatDateTime(late, "vi"), "10/12/2026 00:30");
  assert.equal(formatDateTime(late, "en"), "Dec 10, 2026, 00:30");
  assert.equal(formatDateTime(AT, "vi"), "09/12/2026 14:05");
});

test("ngày-tháng, tháng-năm, thứ", () => {
  assert.equal(formatDayMonth(AT, "vi"), "09/12");
  assert.equal(formatDayMonth(AT, "en"), "Dec 9");
  assert.equal(formatMonthYear(AT, "vi"), "12/2026");
  assert.equal(formatMonthYear(AT, "en", true), "December 2026");
  assert.equal(formatWeekday(AT, "vi"), "T4");
  assert.equal(formatWeekday(AT, "en", true), "Wednesday");
});

test("số: VI 1.234.567 · EN 1,234,567", () => {
  assert.equal(formatNumber(1234567, "vi"), "1.234.567");
  assert.equal(formatNumber(1234567, "en"), "1,234,567");
  assert.equal(formatNumber(4.5, "vi"), "4,5");
  assert.equal(formatNumber(4.5, "en"), "4.5");
  assert.equal(formatNumber(null, "en"), "—");
  assert.equal(formatNumber(Number.NaN, "vi"), "—");
});

test("tiền: VI '1.234.567 ₫' · EN 'VND 1,234,567'", () => {
  assert.equal(formatMoney(1234567, "vi"), "1.234.567 ₫");
  assert.equal(formatMoney(1234567, "en"), "VND 1,234,567");
  assert.equal(formatMoney(1234566.6, "vi"), "1.234.567 ₫");
  assert.equal(formatMoney(-5000, "en"), "-VND 5,000");
  assert.equal(formatMoneyCompact(1_250_000_000, "vi"), "1,3 tỷ");
  assert.equal(formatMoneyCompact(164_000_000, "en"), "164M");
});

test("phần trăm + thời gian tương đối", () => {
  assert.equal(formatPercent(80.4, "vi"), "80%");
  assert.equal(formatPercent(4.25, "en", 1), "4.3%");
  const now = new Date("2026-12-09T07:10:09Z");
  assert.equal(formatRelative(AT, "en", now), "5 minutes ago");
  assert.equal(nbsp(formatRelative(AT, "vi", now)), "5 phút trước");
  assert.equal(formatRelative(now, "vi", now), "vừa xong");
});
