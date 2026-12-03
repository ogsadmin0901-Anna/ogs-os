import { test } from "node:test";
import assert from "node:assert/strict";
import { stripPastedColors } from "./paste-clean";

test("bỏ màu chữ / màu nền khi dán, giữ định dạng khác", () => {
  assert.equal(stripPastedColors('<p><span style="color: rgb(204, 204, 204);">làm tiếp</span></p>'), "<p><span>làm tiếp</span></p>");
  assert.equal(stripPastedColors('<span style="font-weight: 700; color:#ccc; background-color: #000">x</span>'), '<span style="font-weight: 700;">x</span>');
  assert.equal(stripPastedColors('<span style="background: white">x</span>'), "<span>x</span>");
  assert.equal(stripPastedColors('<font color="#999">x</font>'), "<font>x</font>");
  assert.equal(stripPastedColors("<p><strong>Đậm</strong> <a href=\"https://x\">link</a></p>"), "<p><strong>Đậm</strong> <a href=\"https://x\">link</a></p>");
});
