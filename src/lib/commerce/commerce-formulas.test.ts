import { test } from "node:test";
import assert from "node:assert/strict";
import { attributionWindowText, crossBorderMargin, ecommerceFlags, formatMarginPct, formatNumber, round1 } from "./commerce-formulas";

// Ô tự tính Commerce (OGS-80 mục 6.2).

test("AC4: 10 USD × 25.000, landed 150.000, phí 10% → biên 30,0%", () => {
  const m = crossBorderMargin({ sellPrice: 10, fxRateToVnd: 25_000, landedCostVnd: 150_000, platformFeePct: 10 });
  assert.ok(m);
  assert.equal(m.priceVnd, 250_000);
  assert.equal(m.feeVnd, 25_000);
  assert.equal(m.marginPct, 30);
  assert.equal(formatMarginPct(m.marginPct), "30,0%");
  assert.equal(formatMarginPct(m.marginPct, "en"), "30.0%");
});

test("thiếu số / tỷ giá ≤ 0 / giáVND = 0 → Chưa có (null)", () => {
  const base = { sellPrice: 10, fxRateToVnd: 25_000, landedCostVnd: 150_000, platformFeePct: 10 };
  assert.equal(crossBorderMargin({ ...base, fxRateToVnd: null }), null);
  assert.equal(crossBorderMargin({ ...base, sellPrice: null }), null);
  assert.equal(crossBorderMargin({ ...base, landedCostVnd: null }), null);
  assert.equal(crossBorderMargin({ ...base, platformFeePct: null }), null);
  assert.equal(crossBorderMargin({ ...base, fxRateToVnd: 0 }), null);
  assert.equal(crossBorderMargin({ ...base, fxRateToVnd: -1 }), null);
  assert.equal(crossBorderMargin({ ...base, sellPrice: 0 }), null);
  assert.equal(crossBorderMargin({ ...base, sellPrice: Number.NaN }), null);
});

test("biên âm vẫn tính; làm tròn 1 chữ số", () => {
  const m = crossBorderMargin({ sellPrice: 5, fxRateToVnd: 25_000, landedCostVnd: 150_000, platformFeePct: 10 });
  assert.ok(m);
  assert.equal(m.marginPct, -30);
  assert.equal(formatMarginPct(m.marginPct), "-30,0%");
  // 1/3 → 33,3%
  const third = crossBorderMargin({ sellPrice: 3, fxRateToVnd: 1, landedCostVnd: 2, platformFeePct: 0 });
  assert.equal(third?.marginPct, 33.3);
  assert.equal(round1(-2.25), -2.3);
  assert.equal(round1(2.25), 2.3);
  assert.ok(Object.is(round1(-0.01), 0));
});

test("cờ đỏ E-commerce: khác YES là cờ", () => {
  assert.deepEqual(ecommerceFlags({ stockOk: "UNCHECKED", voucherApproved: "UNCHECKED" }), { stockMissing: true, voucherNotApproved: true });
  assert.deepEqual(ecommerceFlags({ stockOk: "NO", voucherApproved: "YES" }), { stockMissing: true, voucherNotApproved: false });
  assert.deepEqual(ecommerceFlags({ stockOk: "YES", voucherApproved: "NO" }), { stockMissing: false, voucherNotApproved: true });
  assert.deepEqual(ecommerceFlags({ stockOk: "YES", voucherApproved: "YES" }), { stockMissing: false, voucherNotApproved: false });
});

test("cửa sổ ghi nhận / định dạng số", () => {
  assert.equal(attributionWindowText("  7 ngày click / 1 ngày xem "), "7 ngày click / 1 ngày xem");
  assert.equal(attributionWindowText("   "), null);
  assert.equal(attributionWindowText(null), null);
  assert.equal(formatNumber(1_250_000), "1.250.000");
  assert.equal(formatNumber(1_250_000, "en"), "1,250,000");
});
