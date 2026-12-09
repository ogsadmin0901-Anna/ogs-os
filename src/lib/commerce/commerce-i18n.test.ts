import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { COMMERCE_MESSAGES, ct } from "./commerce-i18n";

// Quét khoá song ngữ Commerce (OGS-81): vi / en đủ khoá như nhau, không chữ rỗng, biến {x} khớp nhau; mọi ct("…") trong code có khoá.

const ROOT = join(__dirname, "..", "..");
const vi = COMMERCE_MESSAGES.vi as Record<string, string>;
const en = COMMERCE_MESSAGES.en as Record<string, string>;
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test("vi và en có cùng bộ khoá, không chữ rỗng, cùng biến", () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(vi).sort());
  for (const [k, v] of Object.entries(vi)) {
    assert.ok(v.trim(), `vi.${k} rỗng`);
    assert.ok(en[k].trim(), `en.${k} rỗng`);
    assert.deepEqual(vars(en[k]), vars(v), `biến của ${k} lệch`);
  }
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "node_modules" ? [] : files(p);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

test("mọi ct(\"khoá\") trong src có trong messages", () => {
  const missing: string[] = [];
  let used = 0;
  for (const f of files(ROOT)) {
    const src = readFileSync(f, "utf8");
    if (!src.includes("commerce-i18n")) continue;
    for (const m of src.matchAll(/\bct\("([^"]+)"/g)) {
      used++;
      if (!(m[1] in vi)) missing.push(`${f}: ${m[1]}`);
    }
  }
  assert.ok(used > 20, "không quét được lời gọi ct()");
  assert.deepEqual(missing, []);
});

test("thay biến, giữ nguyên biến thiếu, chọn ngôn ngữ", () => {
  assert.equal(ct("msg.required", { label: "Tên" }), "Tên bắt buộc");
  assert.equal(ct("msg.required"), "{label} bắt buộc");
  assert.equal(ct("tab.ads", undefined, "en"), "Media Ads");
  assert.equal(ct("ads.flag.overBudget", undefined, "en"), "Over budget");
});
