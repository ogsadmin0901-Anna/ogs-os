import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { COMMERCE_MESSAGES, ct } from "./commerce-i18n";

// Song ngữ trang 04 Commerce (OGS-80): vi / en đủ khoá như nhau, không chữ rỗng, biến {x} khớp; mọi khoá dùng trong code Commerce có
// trong messages (ct("…") / t("…") và khoá viết sẵn dạng "field.x", "err.x"… trong cấu hình).

const SRC = join(__dirname, "..", "..");
const vi = COMMERCE_MESSAGES.vi as Record<string, string>;
const en = COMMERCE_MESSAGES.en as Record<string, string>;
const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test("vi và en cùng bộ khoá, không rỗng, cùng biến", () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(vi).sort());
  for (const [k, v] of Object.entries(vi)) {
    assert.ok(v.trim(), `vi.${k} rỗng`);
    assert.ok(en[k]?.trim(), `en.${k} rỗng`);
    assert.deepEqual(vars(en[k]), vars(v), `biến của ${k} lệch`);
  }
});

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [p] : [];
  });
}

const PREFIXES = ["page", "tab", "lang", "filter", "list", "col", "flag", "calc", "detail", "form", "field", "tri", "ph", "err", "msg"];
const KEY_RE = new RegExp(`["'\`]((?:${PREFIXES.join("|")})\\.[A-Za-z]+)["'\`]`, "g");

test("mọi khoá chữ trong code Commerce có trong messages", () => {
  const roots = [join(SRC, "components", "commerce"), join(SRC, "lib", "commerce"), join(SRC, "app", "(dashboard)", "commerce")];
  const list = [...roots.flatMap(files), join(SRC, "actions", "commerce-ops.ts")];
  const missing: string[] = [];
  let used = 0;
  for (const f of list) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(KEY_RE)) {
      used++;
      if (!(m[1] in vi)) missing.push(`${f}: ${m[1]}`);
    }
  }
  assert.ok(used > 50, "không quét được khoá nào");
  assert.deepEqual(missing, []);
});

test("khoá ghép động (tab.<tab>, tri.<state>) đủ", () => {
  for (const k of ["tab.ecommerce", "tab.social", "tab.crossborder", "tri.YES", "tri.NO", "tri.UNCHECKED"]) assert.ok(k in vi, k);
  assert.equal(ct("calc.attribution", { window: "7 ngày" }), "Cửa sổ ghi nhận: 7 ngày");
  assert.equal(ct("calc.none", undefined, "en"), "Not available");
  assert.equal(ct("calc.estimate"), "Ước tính");
});
