import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { flattenHubKeys, formatHubDate } from "./hub-i18n";
import { HUB_MESSAGES, hubAppTranslator as hubTranslator } from "./hub-i18n-app";
import { INFO_KINDS, MARKET_CATEGORIES, MARKET_STATUSES, TEMPLATE_KINDS, TEMPLATE_STATUSES, TRAINING_KINDS, HUB_TABS } from "./hub-model";
import { SHARING_LEVELS } from "@/lib/sharing-level";

// Song ngữ Company Hub (OGS-34): khoá vi ↔ en khớp; mọi khoá code dùng đều có; mọi mã danh mục đều có chữ ở cả 2 ngôn ngữ.

const vi = new Set(flattenHubKeys(HUB_MESSAGES.vi));
const en = new Set(flattenHubKeys(HUB_MESSAGES.en));

test("vi.json và en.json cùng bộ khoá", () => {
  assert.deepEqual([...vi].filter((k) => !en.has(k)), []);
  assert.deepEqual([...en].filter((k) => !vi.has(k)), []);
});

test("mọi mã danh mục / tab / mức chia sẻ có chữ", () => {
  const need = [
    ...HUB_TABS.map((k) => `tabs.${k}`),
    ...SHARING_LEVELS.map((k) => `sharing.${k}`),
    ...INFO_KINDS.map((k) => `infoKind.${k}`),
    ...TEMPLATE_KINDS.map((k) => `templateKind.${k}`),
    ...TEMPLATE_STATUSES.map((k) => `templateStatus.${k}`),
    ...TRAINING_KINDS.map((k) => `trainingKind.${k}`),
    ...MARKET_CATEGORIES.map((k) => `marketCategory.${k}`),
    ...MARKET_STATUSES.map((k) => `marketStatus.${k}`),
  ];
  assert.deepEqual(need.filter((k) => !vi.has(k)), []);
});

test("mọi mã lỗi trong hub-model / hub-store có chữ ở companyHub.errors", () => {
  const src = ["hub-model.ts", "hub-store.ts"].map((f) => readFileSync(join(__dirname, f), "utf8")).join("\n");
  const codes = new Set<string>();
  for (const m of src.matchAll(/HubStoreError\("([a-zA-Z]+)"\)/g)) codes.add(m[1]);
  for (const m of src.matchAll(/(?:error|message):\s*"([a-zA-Z]+)"/g)) codes.add(m[1]);
  for (const m of src.matchAll(/\b(?:text|optText|link|ymd|optYmd)\(([^)]*)\)/g)) for (const s of m[1].matchAll(/"([a-zA-Z]+)"/g)) codes.add(s[1]);
  for (const m of src.matchAll(/\.(?:min|max|int|regex)\([^)]*?"([a-zA-Z]+)"\)/g)) codes.add(m[1]);
  codes.add("invalid");
  assert.ok(codes.size > 10);
  assert.deepEqual([...codes].filter((c) => !vi.has(`errors.${c}`)), []);
});

test("mọi khoá t(\"…\") viết thẳng trong giao diện Hub đều có", () => {
  const roots = [join(__dirname, "../../components/company-hub"), join(__dirname, "../../app/(dashboard)/company-hub"), join(__dirname, "../../actions")];
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && (!dir.endsWith("actions") || e.name === "company-hub.ts")) files.push(p);
    }
  };
  roots.forEach(walk);
  const missing: string[] = [];
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/\bt\(\s*"([a-zA-Z.]+)"/g)) if (!vi.has(m[1])) missing.push(`${f}: ${m[1]}`);
    for (const m of src.matchAll(/\bt\([^)]*\?\s*"([a-zA-Z.]+)"\s*:\s*"([a-zA-Z.]+)"/g)) for (const k of [m[1], m[2]]) if (!vi.has(k)) missing.push(`${f}: ${k}`);
  }
  assert.ok(files.length >= 6);
  assert.deepEqual(missing, []);
});

test("bộ dịch: thay {biến}, thiếu khoá trả về khoá, EN khác VI", () => {
  const tVi = hubTranslator("vi");
  const tEn = hubTranslator("en");
  assert.equal(tVi("common.rows", { shown: 2, total: 5 }), "2 / 5 dòng");
  assert.equal(tEn("common.rows", { shown: 2, total: 5 }), "2 / 5 rows");
  assert.equal(tVi("khong.co"), "khong.co");
  assert.equal(tEn("marketCategory.MACRO"), "Macro");
  assert.equal(tVi("marketCategory.MACRO"), "Vĩ mô");
});

test("ngày theo ngôn ngữ, giờ VN", () => {
  assert.equal(formatHubDate("2026-12-09", "vi"), "09/12/2026");
  assert.equal(formatHubDate("2026-12-09", "en"), "12/09/2026");
  assert.equal(formatHubDate(null, "vi"), "—");
});
