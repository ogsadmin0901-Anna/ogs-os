import { test } from "node:test";
import assert from "node:assert/strict";
import {
  estimateValueEm,
  groupValueEm,
  KPI_HARD_MIN_PX,
  kpiColSteps,
  kpiFallbackFontSize,
  kpiFitFontSize,
  KPI_MIN_PX,
  pickKpiFit,
  pickKpiFontPx,
  splitKeepTogether,
} from "./kpi-fit-model";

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

// ---------- OGS-442: giữ số cột, chỉ co chữ ----------

// "17.000.000.000 ₫" ≈ 8.1px / 1px cỡ chữ (đậm, chữ số đều); "123.456.789.000.000 ₫" (15 chữ số) ≈ 10.9px / 1px.
const TARGET = 8.1;
const LONG15 = 10.9;

test("OGS-442 AC1: laptop 1280–1440px, thẻ Target Revenue ~200px → số 17 tỷ vừa 1 dòng ở cỡ ≥ 14px", () => {
  for (const avail of [190, 205, 225]) {
    const fs = pickKpiFontPx([{ avail, perPx: TARGET }]);
    assert.ok(fs !== null && fs >= KPI_MIN_PX, String(fs));
    assert.ok(fs * TARGET <= avail - 1, `${avail}: ${fs}`);
  }
});

test("OGS-442 AC3: số 15 chữ số trong thẻ 2 cột điện thoại (~143px) → co dưới 14px cho vừa, không dưới 10px", () => {
  const fs = pickKpiFontPx([{ avail: 143, perPx: LONG15 }]);
  assert.ok(fs !== null && fs < KPI_MIN_PX && fs >= KPI_HARD_MIN_PX, String(fs));
  assert.ok(fs * LONG15 <= 143 - 1);
});

test("OGS-442: cả nhóm 1 cỡ chữ theo số dài nhất; ô ẩn (bề rộng 0) / chưa có số bị bỏ qua", () => {
  const boxes = [
    { avail: 200, perPx: 3 },
    { avail: 200, perPx: TARGET },
    { avail: 0, perPx: TARGET },
    { avail: 200, perPx: 0 },
  ];
  assert.equal(pickKpiFontPx(boxes), Math.floor(((200 - 1) / TARGET) * 2) / 2);
  assert.equal(pickKpiFontPx([]), null);
  assert.equal(pickKpiFontPx([{ avail: 0, perPx: 8 }]), null);
});

test("OGS-442: khung hẹp bất thường → giữ sàn 10px (không nhỏ hơn)", () => {
  assert.equal(pickKpiFontPx([{ avail: 60, perPx: LONG15 }]), KPI_HARD_MIN_PX);
});

test("OGS-442: cỡ CSS ô số = min(cỡ đo, cỡ thiết kế) — số ngắn giữ đúng cỡ thiết kế", () => {
  assert.equal(kpiFitFontSize("24px"), "min(var(--kpi-fs, 24px), 24px)");
});

const kept = (text: string) => splitKeepTogether(text).filter((s) => s.keep).map((s) => s.text);

test("OGS-442 AC5: dòng phụ giữ cụm «số + đ/tháng» liền nhau, phần chữ khác vẫn xuống dòng được", () => {
  const text = "Kế hoạch / năm · 1.416.666.667 ₫/tháng";
  const segs = splitKeepTogether(text);
  assert.equal(segs.map((s) => s.text).join(""), text);
  assert.deepEqual(segs, [
    { text: "Kế hoạch / năm · ", keep: false },
    { text: "1.416.666.667 ₫/tháng", keep: true },
  ]);
  assert.deepEqual(kept("Plan / year · VND 1,416,666,667/month"), ["VND 1,416,666,667/month"]);
  assert.deepEqual(kept("Tổng 12.720.000.000 đ · trần 35%"), ["12.720.000.000 đ", "35%"]);
  assert.deepEqual(kept("-1.250.000 ₫ · 71,2% target"), ["-1.250.000 ₫", "71,2%"]);
});

test("OGS-442: «đ» đầu chữ (vd «12 đơn») không bị tính là đơn vị; câu không có số giữ nguyên", () => {
  assert.deepEqual(kept("12 đơn"), ["12"]);
  assert.deepEqual(splitKeepTogether("Chưa có target"), [{ text: "Chưa có target", keep: false }]);
  assert.deepEqual(splitKeepTogether(""), []);
});
