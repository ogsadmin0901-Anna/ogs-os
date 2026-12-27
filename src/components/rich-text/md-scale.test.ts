import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MD_SCALE, mdHeadingClass } from "./md-scale";

const px = (cls: string) => Number(/text-\[(\d+)px\]/.exec(cls)?.[1]);
const TITLE_PX = 20; // tiêu đề việc (InlineTitle / chi tiết việc trên điện thoại)

test("OGS-279: thang chữ Markdown — tiêu đề việc > H1 18 > H2 16 > H3 15 = thân 15 > phụ 13", () => {
  assert.equal(px(MD_SCALE.h1), 18);
  assert.equal(px(MD_SCALE.h2), 16);
  assert.equal(px(MD_SCALE.h3), 15);
  assert.equal(px(MD_SCALE.body), 15);
  assert.equal(px(MD_SCALE.small), 13);
  assert.ok(TITLE_PX > px(MD_SCALE.h1));
  assert.match(MD_SCALE.h2, /font-bold/);
  assert.match(MD_SCALE.h3, /font-bold/);
  assert.equal(mdHeadingClass(1), MD_SCALE.h1);
  assert.equal(mdHeadingClass(2), MD_SCALE.h2);
  assert.equal(mdHeadingClass(5), MD_SCALE.h3);
});

test("lớp .os-md của trình soạn thảo (globals.css) dùng đúng số của thang; đang soạn trên điện thoại 16px", () => {
  const css = readFileSync(join(__dirname, "..", "..", "app", "globals.css"), "utf8");
  const rule = (selector: string) => {
    const i = css.indexOf(`${selector} {`);
    assert.ok(i >= 0, `thiếu ${selector}`);
    return css.slice(i, css.indexOf("}", i));
  };
  assert.match(rule(".os-md"), /font-size: 15px/);
  assert.match(rule(".os-md h1"), /font-size: 18px/);
  assert.match(rule(".os-md h2"), /font-size: 16px/);
  assert.match(rule(".os-md :is(h3, h4, h5, h6)"), /font-size: 15px/);
  assert.match(rule(".os-md-edit"), /font-size: 16px/);
});
