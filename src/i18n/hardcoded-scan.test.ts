import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { langOf, looksLikeCode, scanSource } from "./hardcoded-scan";
import { I18N_SCOPE_DIRS, I18N_SCOPE_FILES } from "./i18n-scope";

// OGS-73: các màn đã dịch không còn chữ hiển thị viết cứng (tiếng Việt / tiếng Anh) — mọi chữ đi qua t("…") của next-intl.
// Chữ dữ liệu / mã / thương hiệu được bỏ qua bằng luật trong hardcoded-scan.ts hoặc chú thích `i18n-ignore`.

const ROOT = join(__dirname, "..", "..");

function listSources(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name);
    if (statSync(abs).isDirectory()) out.push(...listSources(abs));
    else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(abs);
  }
  return out;
}

test("phạm vi quét: mọi thư mục / file khai báo đều tồn tại", () => {
  for (const p of [...I18N_SCOPE_DIRS, ...I18N_SCOPE_FILES]) assert.ok(existsSync(join(ROOT, p)), `không thấy ${p}`);
});

test("các màn đã dịch không còn chữ hiển thị viết cứng", () => {
  const files = [...I18N_SCOPE_DIRS.flatMap((d) => listSources(join(ROOT, d))), ...I18N_SCOPE_FILES.map((f) => join(ROOT, f))];
  assert.ok(files.length > 100);
  const findings: string[] = [];
  for (const file of files) {
    for (const f of scanSource(file, readFileSync(file, "utf8"))) {
      findings.push(`${file.slice(ROOT.length + 1)}:${f.line} [${f.kind}] ${f.text.slice(0, 80)}`);
    }
  }
  assert.deepEqual(findings.slice(0, 30), [], `${findings.length} chỗ còn viết cứng — dùng t("…") hoặc ghi chú i18n-ignore nếu là dữ liệu`);
});

test("scanSource bắt chữ JSX / thuộc tính / chuỗi hiển thị, bỏ qua dữ liệu và mã", () => {
  const src = [
    `export function A() {`,
    `  return <div title="Mở menu" className="flex gap-2">Xin chào <b>{x}</b> Save changes</div>;`,
    `}`,
    `const KEY = "status"; // i18n-ignore`,
    `function save() {`,
    `  toast.error("Không lưu được");`,
    `}`,
    `const data = { code: "CUS-1" };`,
  ].join("\n");
  const found = scanSource("a.tsx", src).map((f) => f.text.trim());
  assert.ok(found.includes("Mở menu"));
  assert.ok(found.some((t) => t.startsWith("Xin chào")));
  assert.ok(found.includes("Save changes"));
  assert.ok(found.includes("Không lưu được"));
  assert.ok(!found.some((t) => t.includes("flex gap-2") || t === "status" || t === "CUS-1"));
});

test("bảng nhãn đã dịch một phần: chuỗi còn lại cũng phải dịch, kể cả khoá trùng tên trường dữ liệu", () => {
  const src = [
    `const TAB = (tr) => ({ overview: tr("tongQuan"), learnings: "Learnings", status: "Theo trạng thái" });`,
    `const OPT = (tr) => [{ value: "full", label: tr("day") }];`,
    `const CRUMB = (t) => ({ path: "/spaces", href: "/spaces", text: t("spaces") });`,
  ].join("\n");
  const found = scanSource("a.ts", src).map((f) => f.text);
  assert.deepEqual(found.sort(), ["Learnings", "Theo trạng thái"]);
});

test("mảng chuỗi tiếng Việt trong component (.tsx) là nhãn hiển thị → báo lỗi; trong .ts / có i18n-ignore → bỏ qua", () => {
  const src = [
    `const STEPS = ["Cơ bản", "Công việc"] as const;`,
    `// i18n-ignore — giá trị lưu DB`,
    `const VALUES = ["Nam", "Nữ"];`,
    `const KEYS = ["stepBasic", "stepJob"] as const;`,
  ].join("\n");
  assert.deepEqual(scanSource("wizard.tsx", src).map((f) => f.text), ["Cơ bản", "Công việc"]);
  assert.deepEqual(scanSource("model.ts", src).map((f) => f.text), []);
});

test("prop action của component nhận chữ hiển thị: chuỗi tiếng Việt báo lỗi, URL của form thì không", () => {
  const src = [
    "export function A({ n }) {",
    "  return <>",
    "    <PanelSection title={t(\"x\")} action={n > 0 ? `${n} khối` : undefined} />",
    "    <PanelSection action=\"Xem tất cả\" />",
    "    <form action=\"/api/upload\" />",
    "  </>;",
    "}",
  ].join("\n");
  assert.deepEqual(scanSource("a.tsx", src).map((f) => f.text).sort(), ["Xem tất cả", "{} khối"]);
});

test("langOf / looksLikeCode", () => {
  assert.equal(langOf("Đã lưu"), "vi");
  assert.equal(langOf("Save changes"), "en");
  assert.equal(langOf("CUS"), null);
  assert.ok(looksLikeCode("bg-red-50 text-red-700"));
  assert.ok(looksLikeCode("[&_button]:h-8 [&_button]:px-2"));
  assert.ok(!looksLikeCode("Đã xong"));
});
