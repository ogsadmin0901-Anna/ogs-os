// node:test — chạy: npx tsx --test src/lib/crm/lead-sources.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_LEAD_SOURCES, LEGACY_PMAX_SOURCE_NAME, defaultLeadSources } from "@/lib/crm/lead-sources";

const SQL_FILE = join(__dirname, "../../../prisma/sql/2026-12-10-ogs90-lead-source-pmax.sql");
const ORDER = [
  "PMAX",
  "B2B / Cộng tác viên",
  "Facebook Ads",
  "Website",
  "Fanpage",
  "Giới thiệu",
  "Chủ động tiếp cận",
  "Inbound",
  "Khách cũ tái ký",
  "Khác",
];

test("OGS-90: space mới — PMAX đầu tiên, Khác cuối, không còn \"Đối tác PMAX\", không trùng tên", () => {
  const names = DEFAULT_LEAD_SOURCES.map((s) => s.name as string);
  assert.deepEqual(names, ORDER);
  assert.ok(!names.includes(LEGACY_PMAX_SOURCE_NAME));
  assert.equal(new Set(names.map((n) => n.toLowerCase())).size, names.length);
  const rows = defaultLeadSources("sp1");
  assert.deepEqual(rows.map((r) => r.order), ORDER.map((_, i) => i));
  assert.ok(rows.every((r) => r.spaceId === "sp1"));
});

test("OGS-90: file SQL — đổi tên Đối tác PMAX, xếp đúng thứ tự như code, không xoá / ẩn nguồn, không đổi nguồn của khách / deal", () => {
  const code = readFileSync(SQL_FILE, "utf8").replace(/--[^\n]*/g, "");
  assert.doesNotMatch(code, /\b(DELETE|DROP|TRUNCATE|ALTER)\b/i);
  assert.doesNotMatch(code, /"active"\s*=/);
  assert.doesNotMatch(code, /"crm_customer"|"work_item"|"leadSourceId"|"sourceId"/);
  assert.match(code, /SET "name" = 'PMAX'/);
  assert.ok(code.includes(`normalize('${LEGACY_PMAX_SOURCE_NAME}', NFC)`));
  // Thứ tự trong SQL (bước 3) = thứ tự code, trừ "Khác" (bước 4: luôn cuối).
  const pairs = [...code.matchAll(/\('([^']+)', (\d+)\)/g)].map((m) => [m[1], Number(m[2])] as const);
  assert.deepEqual(pairs, ORDER.slice(0, -1).map((n, i) => [n, i] as const));
  assert.ok(code.includes("normalize('Khác', NFC)"));
});
