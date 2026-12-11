import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { langOf, looksLikeCode, scanSource } from "./hardcoded-scan";
import { I18N_DEFERRED, I18N_SCAN_ROOTS, I18N_SCOPE_EXTRA_FILES } from "./i18n-scope";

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

const rel = (abs: string) => abs.slice(ROOT.length + 1);
const isDeferred = (file: string) => I18N_DEFERRED.some((p) => file === p || file.startsWith(`${p}/`));
const scanFile = (abs: string) => scanSource(abs, readFileSync(abs, "utf8"));

test("phạm vi quét: mọi gốc / file / mục hoãn khai báo đều tồn tại, không trùng", () => {
  for (const p of [...I18N_SCAN_ROOTS, ...I18N_SCOPE_EXTRA_FILES, ...I18N_DEFERRED]) assert.ok(existsSync(join(ROOT, p)), `không thấy ${p}`);
  assert.equal(new Set(I18N_DEFERRED).size, I18N_DEFERRED.length, "mục hoãn bị trùng");
  for (const p of I18N_DEFERRED) assert.ok(I18N_SCAN_ROOTS.some((root) => p.startsWith(`${root}/`)), `${p} nằm ngoài gốc quét`);
});

test("toàn bộ giao diện (trừ mục hoãn đợt 3) không còn chữ hiển thị viết cứng", () => {
  const files = [
    ...I18N_SCAN_ROOTS.flatMap((d) => listSources(join(ROOT, d))).filter((abs) => !isDeferred(rel(abs))),
    ...I18N_SCOPE_EXTRA_FILES.map((f) => join(ROOT, f)),
  ];
  assert.ok(files.length > 600, `chỉ quét ${files.length} file`);
  const findings: string[] = [];
  for (const file of files) {
    for (const f of scanFile(file)) findings.push(`${rel(file)}:${f.line} [${f.kind}] ${f.text.slice(0, 80)}`);
  }
  assert.deepEqual(findings.slice(0, 30), [], `${findings.length} chỗ còn viết cứng — dùng t("…") hoặc ghi chú i18n-ignore nếu là dữ liệu`);
});

test("mục hoãn đợt 3 còn chữ cần dịch — đã sạch thì xoá khỏi I18N_DEFERRED để được quét", () => {
  const clean = I18N_DEFERRED.filter((p) => {
    const abs = join(ROOT, p);
    const files = statSync(abs).isDirectory() ? listSources(abs) : [abs];
    return files.every((file) => scanFile(file).length === 0);
  });
  assert.deepEqual(clean, []);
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

test("component (.tsx): chữ tiếng Anh ở vế ?? / ||, return, hằng nhãn, mảng nhãn cũng bị bắt (OGS-130)", () => {
  const src = [
    `const UNASSIGNED_LABEL = "Unassigned";`,
    `const MONTHS = ["Jan", "Feb", "Mar"];`,
    `function group(item) {`,
    `  switch (item.kind) {`,
    `    case "epic": return item.parent?.title ?? "No Epic";`,
    `    case "sprint": return item.sprint?.name || "No Sprint";`,
    `  }`,
    `  return "Unknown";`,
    `}`,
    `function check(text) {`,
    "  if (!text) return `Unknown field: \"${text}\"`;",
    `  return null;`,
    `}`,
    `const pick = (x) => x ? "Today" : "Yesterday";`,
    // Mã / khoá / giá trị dữ liệu: không bắt.
    `const sort = params.get("sort") ?? "updatedAt";`,
    `const mode = params.get("mode") || "all";`,
    `const TZ = "Asia/Ho_Chi_Minh";`,
    `const LEVELS = ["HIGH", "MEDIUM", "LOW"];`,
    `function keyOf(x) { return x ? "in_progress" : "todo"; }`,
    `const DEFAULT_KEY = "Story"; // i18n-ignore — tên loại lưu DB`,
  ].join("\n");
  const found = scanSource("a.tsx", src).map((f) => f.text);
  assert.deepEqual(found.sort(), ["Feb", "Jan", "Mar", "No Epic", "No Sprint", "Today", "Unassigned", "Unknown", "Unknown field: \"{}\"", "Yesterday"].sort());
  // File .ts (model, lib): không áp luật này (giá trị dữ liệu / câu cho server).
  assert.deepEqual(scanSource("a.ts", src).map((f) => f.text), []);
});

test("component (.tsx): giá trị mặc định của prop và nhãn trong mảng lựa chọn viết tại chỗ cũng bị bắt (OGS-130 review)", () => {
  const src = [
    `function Picker({ unassignedLabel = "Unassigned", size = "md", mode = "all" }) { return null; }`,
    `function Dialog(confirmLabel = "Confirm") { return null; }`,
    `const items = [{ v: "HIGH", icon: "↑", l: "High" }, { v: "LOW", icon: "↓", l: "Low" }];`,
    // Mã trong object / mặc định dạng mã: không bắt.
    `const cfg = { sort: "updatedAt", tz: "Asia/Ho_Chi_Minh" };`,
    `const rows = [{ key: "todo", color: "text-red-500" }];`,
  ].join("\n");
  assert.deepEqual(scanSource("a.tsx", src).map((f) => f.text).sort(), ["Confirm", "High", "Low", "Unassigned"].sort());
  assert.deepEqual(scanSource("a.ts", src).map((f) => f.text), []);
});
