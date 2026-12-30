import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-402 — nối dây tab Doanh thu & Hóa đơn V4: bảng / KPI / file xuất dùng CÙNG loader + bộ lọc; Xuất CSV đi qua cùng route + kiểm quyền
// với Xuất Excel; sub-tab Hợp đồng chỉ hợp đồng chính, Phụ lục có phụ lục cũ; drawer chỉ đọc, có kiểm quyền; trang chi tiết cũ vẫn còn.

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("AC1 / AC5: trang dùng loadRevenueInvoiceRows (kỳ theo ngày ghi nhận + Khớp NH) và bảng 12 cột V4", () => {
  const page = read("src/app/(dashboard)/finance/page.tsx");
  assert.match(page, /loadRevenueInvoiceRows\(filters, parseBankMatch\(params\.match\)\)/);
  assert.match(page, /<RevenueInvoicesTab/);
  const tabs = read("src/components/finance/revenue-v4-tabs.tsx");
  assert.match(tabs, /REVENUE_TABLE_COLUMNS\.map/);
  assert.match(tabs, /<InvoiceDrawer/);
  const q = read("src/lib/finance/finance-v63-queries.ts");
  assert.match(q, /export async function loadRevenueInvoiceRows[\s\S]*?recognitionDateWhere\(f\.from, f\.to\)[\s\S]*?bankMatchMatches\(match/);
});

test("AC5: Xuất Excel / CSV 'Bảng đang xem' của Hóa đơn = cùng loader + bộ lọc, vẫn đủ 27 cột FO", () => {
  const exp = read("src/lib/finance/finance-export.ts");
  assert.match(exp, /invoiceSheet\(ctx, SHEET03_NAME, await loadRevenueInvoiceRows\(f, parseBankMatch\(ctx\.params\.match\)\), false\)/);
  const route = read("src/app/api/finance/export/route.ts");
  const forbidden = route.indexOf("if (!viewer.canView)");
  const csv = route.indexOf('params.format === "csv"');
  assert.ok(forbidden > 0 && csv > forbidden, "CSV phải sau bước kiểm quyền finance.view");
  assert.match(route, /sheetToCsv\(sheets\[0\]\)/);
  const frame = read("src/components/finance/finance-frame.tsx");
  assert.match(frame, /purpose=view&format=csv&\$\{exportQuery\}/);
  assert.match(frame, /go\(\{ match: v \|\| null \}\)/);
});

test("AC4: Hợp đồng chỉ hợp đồng chính; Phụ lục gồm phụ lục cũ (cùng id fin_contract) — không ghi DB", () => {
  const q = read("src/lib/finance/finance-v63-queries.ts");
  const contracts = q.slice(q.indexOf("export async function loadContractListFor"), q.indexOf("export async function loadLegacyAnnexRowsFor"));
  assert.match(contracts, /\{ kind: "CONTRACT" \}/);
  assert.doesNotMatch(contracts, /\.(create|update|upsert|delete)\w*\(/);
  const legacy = q.slice(q.indexOf("export async function loadLegacyAnnexRowsFor"));
  assert.match(legacy.slice(0, 1200), /\{ kind: "ANNEX" \}/);
  assert.doesNotMatch(legacy.slice(0, 1200), /\.(create|update|upsert|delete)\w*\(/);
  const exp = read("src/lib/finance/finance-export.ts");
  assert.match(exp, /\.filter\(\(r\) => r\.kind !== "ANNEX"\)/);
});

test("AC6: drawer chỉ đọc + kiểm finance.view; trang /finance/invoices/[id] vẫn còn cho link cũ", () => {
  const action = read("src/actions/finance-invoice-drawer.ts");
  assert.match(action, /^"use server";/);
  assert.match(action, /loadInvoiceDrawer\(invoiceId\)/);
  const q = read("src/lib/finance/finance-queries.ts");
  const drawer = q.slice(q.indexOf("export async function loadInvoiceDrawer"), q.indexOf("// ---------- Dùng chung cho tab khách"));
  assert.match(drawer, /^export async function loadInvoiceDrawer[^\n]*\n {2}await requireFinanceView\(\);/);
  assert.doesNotMatch(drawer, /\.(create|update|upsert|delete)\w*\(/);
  assert.ok(existsSync(join(root, "src/app/(dashboard)/finance/invoices/[id]/page.tsx")));
  assert.match(read("src/components/finance/invoice-drawer.tsx"), /href=\{`\/finance\/invoices\/\$\{invoiceId\}`\}/);
});
