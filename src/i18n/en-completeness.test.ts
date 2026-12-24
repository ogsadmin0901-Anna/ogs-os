import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { VI_CHARS } from "./hardcoded-scan";
import { isViMenuKey, type MessageTree } from "./vi-purity";

// OGS-226 (Anna 23/12 — một ngôn ngữ cho toàn app): bản EN phải đủ mọi khoá của bản VI. Thiếu khoá thì src/i18n/request.ts lấy chữ
// tiếng Việt thay → màn EN lẫn chữ Việt. Test báo ngay khoá còn thiếu / khoá EN còn chữ tiếng Việt.

const root = join(__dirname, "..", "..");
const load = (lang: string) => JSON.parse(readFileSync(join(root, "messages", `${lang}.json`), "utf8")) as MessageTree;

/** Khoá lá (chuỗi) → giá trị. */
function leaves(tree: MessageTree, prefix = "", out = new Map<string, string>()): Map<string, string> {
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.set(key, v);
    else leaves(v, key, out);
  }
  return out;
}

const vi = leaves(load("vi"));
const en = leaves(load("en"));

test("AC3: en.json có đủ mọi khoá của vi.json (thiếu → màn EN hiện chữ tiếng Việt)", () => {
  const missing = [...vi.keys()].filter((k) => !en.has(k));
  assert.deepEqual(missing.slice(0, 30), [], `${missing.length} khoá có ở vi.json mà thiếu ở en.json — thêm bản tiếng Anh`);
});

test("vi.json có đủ mọi khoá của en.json (2 bản cùng cấu trúc)", () => {
  const extra = [...en.keys()].filter((k) => !vi.has(k));
  assert.deepEqual(extra.slice(0, 30), [], `${extra.length} khoá chỉ có ở en.json`);
});

test("AC2: bản EN không còn chữ tiếng Việt (có dấu) — khung app (menu, thanh dưới, menu Tài khoản) và mọi màn", () => {
  const found = [...en].filter(([, v]) => VI_CHARS.test(v)).map(([k, v]) => `${k}: "${v.slice(0, 60)}"`);
  assert.deepEqual(found.slice(0, 30), [], `${found.length} câu EN còn chữ tiếng Việt`);
});

test("test tự kiểm: bắt được khoá thiếu và khoá khung app", () => {
  const a = leaves({ common: { nav: { x: "Một", y: "Hai" } } });
  const b = leaves({ common: { nav: { x: "One" } } });
  assert.deepEqual([...a.keys()].filter((k) => !b.has(k)), ["common.nav.y"]);
  assert.ok(isViMenuKey("common.v63Nav.label.tasks"));
  assert.ok(isViMenuKey("components.os.mobileTabBar.tabs.people"));
  assert.ok(!isViMenuKey("components.finance.frame.title"));
});
