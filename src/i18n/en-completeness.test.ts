import { test } from "node:test";
import assert from "node:assert/strict";
import { VI_CHARS } from "./hardcoded-scan";
import { DICTIONARIES, dictKey, leaves, type Dictionary } from "./dictionaries";

// OGS-226 + OGS-234: bản EN phải đủ mọi khoá của bản VI và không còn chữ tiếng Việt — quét MỌI bộ chữ (dictionaries.ts: messages/*.json
// + các bộ từ điển riêng). Thiếu khoá thì bộ dịch lấy chữ tiếng Việt thay → màn EN lẫn chữ Việt.

function missingInEn(dicts: readonly Dictionary[]): string[] {
  return dicts.flatMap((d) => {
    const en = leaves(d.en);
    return [...leaves(d.vi).keys()].filter((k) => !en.has(k)).map((k) => dictKey(d, k));
  });
}

function vietnameseInEn(dicts: readonly Dictionary[]): string[] {
  return dicts.flatMap((d) => [...leaves(d.en)].filter(([, v]) => VI_CHARS.test(v)).map(([k, v]) => `${dictKey(d, k)}: "${v.slice(0, 60)}"`));
}

test("AC3 (OGS-226): mọi bộ chữ EN có đủ khoá của bản VI (thiếu → màn EN hiện chữ tiếng Việt)", () => {
  const missing = missingInEn(DICTIONARIES);
  assert.deepEqual(missing.slice(0, 30), [], `${missing.length} khoá có ở bản VI mà thiếu ở bản EN — thêm bản tiếng Anh`);
});

test("bản VI có đủ mọi khoá của bản EN (2 bản cùng cấu trúc)", () => {
  const extra = DICTIONARIES.flatMap((d) => {
    const vi = leaves(d.vi);
    return [...leaves(d.en).keys()].filter((k) => !vi.has(k)).map((k) => dictKey(d, k));
  });
  assert.deepEqual(extra.slice(0, 30), [], `${extra.length} khoá chỉ có ở bản EN`);
});

test("OGS-234 AC2: bản EN không còn chữ tiếng Việt (có dấu) ở mọi bộ chữ — từ điển chính và từ điển riêng", () => {
  const found = vietnameseInEn(DICTIONARIES);
  assert.deepEqual(found.slice(0, 30), [], `${found.length} câu EN còn chữ tiếng Việt`);
});

test("test tự kiểm: bắt được khoá thiếu / chữ Việt ở bộ từ điển riêng", () => {
  const d: Dictionary = { name: "thu", file: "-", vi: { a: { x: "Một", y: "Hai" } }, en: { a: { x: "Mục tiêu" } } };
  assert.deepEqual(missingInEn([d]), ["thu:a.y"]);
  assert.deepEqual(vietnameseInEn([d]), ['thu:a.x: "Mục tiêu"']);
  assert.ok(DICTIONARIES.some((x) => x.name === "ceoGoals"));
});
