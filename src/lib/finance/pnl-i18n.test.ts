import { test } from "node:test";
import assert from "node:assert/strict";
import { FIN_LOCALES, finMessages, fmt, toFinLocale } from "./pnl-i18n";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

function leaves(obj: unknown, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out.set(key, v);
    else for (const [kk, vv] of leaves(v, key)) out.set(kk, vv);
  }
  return out;
}

test("song ngữ VI / EN: đủ khoá như nhau, không rỗng, cùng chỗ thay {…}", () => {
  const vi = leaves(finMessages("vi"));
  const en = leaves(finMessages("en"));
  assert.deepEqual([...en.keys()].sort(), [...vi.keys()].sort());
  for (const [k, v] of vi) {
    const e = en.get(k)!;
    assert.ok(v.trim() && e.trim(), k);
    assert.deepEqual(placeholders(e), placeholders(v), k);
  }
  assert.deepEqual([...FIN_LOCALES], ["vi", "en"]);
});

test("toFinLocale: cookie lạ → tiếng Việt; fmt thay biến", () => {
  assert.equal(toFinLocale("en"), "en");
  assert.equal(toFinLocale("fr"), "vi");
  assert.equal(toFinLocale(undefined), "vi");
  assert.equal(fmt(finMessages("vi").check.mismatch, { amount: "1.000" }), "Lệch 1.000");
  assert.equal(fmt("{a} {b}", { a: 1 }), "1 {b}");
});
