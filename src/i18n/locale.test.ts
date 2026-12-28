import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { flattenKeys, localeCookieToSync, normalizeLocale, pickLocale, withFallback, type MessageTree } from "./locale";

// Test so khoá vi.json ↔ en.json (OGS-73 AC4): lệch khoá là CI đỏ. Khi chạy thật thiếu khoá EN thì hiện bản VI (withFallback).

const root = join(__dirname, "..", "..");
const load = (name: string) => JSON.parse(readFileSync(join(root, "messages", name), "utf8")) as MessageTree;

test("vi.json và en.json có cùng bộ khoá", () => {
  const vi = new Set(flattenKeys(load("vi.json")));
  const en = new Set(flattenKeys(load("en.json")));
  const missingInEn = [...vi].filter((k) => !en.has(k));
  const missingInVi = [...en].filter((k) => !vi.has(k));
  assert.deepEqual(missingInEn, [], `Thiếu trong en.json: ${missingInEn.slice(0, 20).join(", ")}`);
  assert.deepEqual(missingInVi, [], `Thiếu trong vi.json: ${missingInVi.slice(0, 20).join(", ")}`);
});

test("không có bản dịch trống", () => {
  for (const name of ["vi.json", "en.json"]) {
    const tree = load(name);
    const empty: string[] = [];
    const walk = (node: MessageTree, prefix: string) => {
      for (const [k, v] of Object.entries(node)) {
        const path = prefix ? `${prefix}.${k}` : k;
        if (typeof v === "string") {
          if (!v.trim()) empty.push(path);
        } else walk(v, path);
      }
    };
    walk(tree, "");
    assert.deepEqual(empty, [], `${name} có khoá trống: ${empty.slice(0, 20).join(", ")}`);
  }
});

test("en.json không còn chữ tiếng Việt", () => {
  const vi = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
  const bad: string[] = [];
  const walk = (node: MessageTree, prefix: string) => {
    for (const [k, v] of Object.entries(node)) {
      const path = prefix ? `${prefix}.${k}` : k;
      if (typeof v === "string") {
        if (vi.test(v)) bad.push(path);
      } else walk(v, path);
    }
  };
  walk(load("en.json"), "");
  assert.deepEqual(bad, [], `en.json còn tiếng Việt: ${bad.slice(0, 20).join(", ")}`);
});

test("flattenKeys bắt được khoá lệch", () => {
  const a = flattenKeys({ x: { y: "1", z: "2" } });
  const b = flattenKeys({ x: { y: "1" } });
  assert.deepEqual(a, ["x.y", "x.z"]);
  assert.deepEqual(b, ["x.y"]);
});

test("OGS-373 AC4: cookie khác hồ sơ → ghi lại cookie theo hồ sơ; chưa đăng nhập / đã khớp → không ghi", () => {
  assert.equal(localeCookieToSync("en", "vi"), "en");
  assert.equal(localeCookieToSync("vi", "en"), "vi");
  assert.equal(localeCookieToSync("en", undefined), "en");
  assert.equal(localeCookieToSync("vi", "xx"), "vi");
  assert.equal(localeCookieToSync("en", "en"), null);
  assert.equal(localeCookieToSync("vi", "vi"), null);
  // Chưa đăng nhập (không có hồ sơ) / hồ sơ lạ → không đụng cookie (trang đăng nhập theo cookie).
  assert.equal(localeCookieToSync(null, "en"), null);
  assert.equal(localeCookieToSync("fr", "en"), null);
});

test("OGS-373: ngôn ngữ (web + API app): hồ sơ thắng cookie, không có thì VI", () => {
  assert.equal(pickLocale("en", "vi"), "en");
  assert.equal(pickLocale("vi", "en"), "vi");
  assert.equal(pickLocale(null, "en"), "en");
  assert.equal(pickLocale(undefined, undefined), "vi");
  assert.equal(pickLocale("fr", "xx"), "vi");
  assert.equal(normalizeLocale("EN"), "vi");
});

test("thiếu khoá ở EN → dùng bản VI", () => {
  const merged = withFallback({ a: { b: "B-en" } }, { a: { b: "B-vi", c: "C-vi" }, d: "D-vi" });
  assert.deepEqual(merged, { a: { b: "B-en", c: "C-vi" }, d: "D-vi" });
});
