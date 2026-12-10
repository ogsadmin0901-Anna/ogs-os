import { test } from "node:test";
import assert from "node:assert/strict";
import { computeDropdownLayout, visibleViewport } from "./dropdown-layout-model";

const phone = { width: 390, height: 800 };
const menu = { width: 300, height: 250 };

test("không có bàn phím: đủ chỗ phía dưới → mở xuống như cũ", () => {
  const layout = computeDropdownLayout({ top: 400, bottom: 440, left: 20, width: 300 }, menu, phone);
  assert.equal(layout.placement, "below");
  assert.equal(layout.top, 444);
  assert.equal(layout.maxHeight, 800 - 440 - 4 - 8);
});

test("bàn phím ảo che nửa dưới: menu lật lên trên ô chọn thay vì nằm dưới bàn phím", () => {
  // Khung trang 800px, vùng nhìn thấy còn 450px (bàn phím cao 350px). Ô chọn ở y = 400–440.
  const viewport = visibleViewport(phone, { offsetTop: 0, height: 450 });
  const layout = computeDropdownLayout({ top: 400, bottom: 440, left: 20, width: 300 }, menu, viewport);
  assert.equal(layout.placement, "above");
  assert.equal(layout.bottom, 800 - 400 + 4);
  assert.equal(layout.maxHeight, 400 - 4 - 8);
});

test("bàn phím mở, ô chọn ở đầu: mở xuống, chiều cao giới hạn trong vùng nhìn thấy", () => {
  const viewport = visibleViewport(phone, { offsetTop: 0, height: 450 });
  const layout = computeDropdownLayout({ top: 100, bottom: 140, left: 20, width: 300 }, { width: 300, height: 400 }, viewport);
  assert.equal(layout.placement, "below");
  assert.equal(layout.maxHeight, 450 - 140 - 4 - 8);
});

test("trình duyệt đẩy trang lên (offsetTop > 0): tính chỗ phía trên từ mép vùng nhìn thấy", () => {
  const viewport = visibleViewport(phone, { offsetTop: 200, height: 450 });
  const layout = computeDropdownLayout({ top: 500, bottom: 540, left: 20, width: 300 }, menu, viewport);
  assert.equal(layout.placement, "above");
  assert.equal(layout.maxHeight, 500 - 200 - 4 - 8);
});

test("vùng nhìn thấy kẹp trong khung trang; không có visualViewport → cả khung trang", () => {
  assert.deepEqual(visibleViewport(phone, null), phone);
  assert.deepEqual(visibleViewport(phone, { offsetTop: -10, height: 900 }), { ...phone, visibleTop: 0, visibleHeight: 800 });
  assert.deepEqual(visibleViewport(phone, { offsetTop: 0, height: 0 }), phone);
});

test("kẹp ngang trong màn hình hẹp", () => {
  const layout = computeDropdownLayout({ top: 100, bottom: 140, left: 200, width: 150 }, menu, phone);
  assert.equal(layout.left, 390 - 300 - 8);
});
