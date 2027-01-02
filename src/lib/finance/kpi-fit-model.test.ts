import { test } from "node:test";
import assert from "node:assert/strict";
import { estimateValueEm, groupValueEm, kpiColSteps, kpiFallbackFontSize, KPI_MIN_PX, pickKpiFit } from "./kpi-fit-model";

// Số dài nhất PO yêu cầu chịu được: hàng chục tỷ, có dấu âm. ~9.3px bề rộng / 1px cỡ chữ (đậm, chữ số đều).
const WORST = 9.3;
const CARD = { gap: 8, chrome: 26 };

test("kpiColSteps: chia hàng theo bậc đều 7 → 4 → 2 → 1", () => {
  assert.deepEqual(kpiColSteps(7), [7, 4, 2, 1]);
  assert.deepEqual(kpiColSteps(4), [4, 2, 1]);
  assert.deepEqual(kpiColSteps(3), [3, 2, 1]);
  assert.deepEqual(kpiColSteps(2), [2, 1]);
  assert.deepEqual(kpiColSteps(1), [1]);
});

test("màn rất rộng (1920px): 7 thẻ 1 hàng, số hàng chục tỷ âm vẫn cỡ tối đa 20px", () => {
  assert.deepEqual(pickKpiFit({ width: 1600, ...CARD, perPx: WORST, design: 7, maxPx: 20 }), { cols: 7, fontPx: 20 });
});

test("laptop (1280–1440px): giữ 4 + 3, co chữ nhưng không dưới 14px", () => {
  const fit = pickKpiFit({ width: 976, ...CARD, perPx: WORST, design: 4, maxPx: 20 });
  assert.equal(fit.cols, 4);
  assert.ok(fit.fontPx >= KPI_MIN_PX && fit.fontPx <= 20);
});

test("7 cột mà phải nhỏ hơn 14px mới vừa → chuyển 4 cột (không co thêm)", () => {
  // (1100 − 6×8) / 7 − 26 − 1 ≈ 123px → 123 / 9.3 ≈ 13.2px < 14px.
  const fit = pickKpiFit({ width: 1100, ...CARD, perPx: WORST, design: 7, maxPx: 20 });
  assert.deepEqual(fit, { cols: 4, fontPx: 20 });
});

test("cỡ chữ = lớn nhất vừa thẻ, làm tròn xuống 0,5px, số vừa khít bề rộng", () => {
  const input = { width: 700, ...CARD, perPx: WORST, design: 4, maxPx: 20 };
  const fit = pickKpiFit(input);
  const content = (input.width - input.gap * (fit.cols - 1)) / fit.cols - input.chrome;
  assert.equal(fit.fontPx * 2, Math.round(fit.fontPx * 2));
  assert.ok(fit.fontPx * WORST <= content, "số không tràn thẻ");
  assert.ok(fit.fontPx >= KPI_MIN_PX);
});

test("điện thoại 390px: 2 cột, số hàng chục tỷ âm vẫn ≥ 14px; điện thoại rất hẹp → 1 cột", () => {
  const phone = pickKpiFit({ width: 358, ...CARD, perPx: WORST, design: 2, maxPx: 17 });
  assert.equal(phone.cols, 2);
  assert.ok(phone.fontPx >= KPI_MIN_PX && phone.fontPx <= 17);
  assert.deepEqual(pickKpiFit({ width: 280, ...CARD, perPx: WORST, design: 2, maxPx: 17 }), { cols: 1, fontPx: 17 });
});

test("số ngắn không bị chia hàng thừa", () => {
  // "157.848.886" ≈ 6.9px / 1px.
  assert.equal(pickKpiFit({ width: 1100, ...CARD, perPx: 6.9, design: 7, maxPx: 20 }).cols, 7);
});

test("khung hẹp bất thường: 1 cột vẫn không vừa 14px → co dưới 14px cho khỏi tràn", () => {
  const fit = pickKpiFit({ width: 140, ...CARD, perPx: WORST, design: 2, maxPx: 17 });
  assert.equal(fit.cols, 1);
  assert.ok(fit.fontPx < KPI_MIN_PX && fit.fontPx * WORST <= 140 - CARD.chrome);
});

test("chưa đo được (khung ẩn / không có số) → giữ bố cục thiết kế, cỡ tối đa", () => {
  assert.deepEqual(pickKpiFit({ width: 0, ...CARD, perPx: WORST, design: 7, maxPx: 20 }), { cols: 7, fontPx: 20 });
  assert.deepEqual(pickKpiFit({ width: 900, ...CARD, perPx: 0, design: 4, maxPx: 20 }), { cols: 4, fontPx: 20 });
});

test("ước tính bề rộng: số dài / số âm rộng hơn, dấu chấm hẹp hơn chữ số", () => {
  assert.ok(estimateValueEm("-12.345.678.901") > estimateValueEm("12.345.678.901"));
  assert.ok(estimateValueEm("12.345.678.901") > estimateValueEm("157.848.886"));
  assert.ok(estimateValueEm("1.000") < estimateValueEm("10000"));
  // Ước rộng hơn thật (chữ số đậm thật ≈ 0,6em) để lần vẽ đầu không tràn.
  assert.ok(estimateValueEm("12.345.678.901") >= 11 * 0.6 + 3 * 0.3);
  assert.equal(groupValueEm([]), 4);
  assert.equal(groupValueEm(["0", "157.848.886"]), estimateValueEm("157.848.886"));
});

test("cỡ chữ lần vẽ đầu: kẹp trong [14px, tối đa]", () => {
  assert.equal(kpiFallbackFontSize(9.5, "var(--kpi-max)"), "clamp(14px, calc(100cqi / 9.5), var(--kpi-max))");
});
