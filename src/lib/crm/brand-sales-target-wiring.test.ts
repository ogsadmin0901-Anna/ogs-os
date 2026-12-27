import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-213 — nối dây: file SQL chỉ thêm 3 bảng, chạy lại an toàn, có file quay lui; API kiểm quyền ở máy chủ (AC6: ghi → "write" trước khi
// đọc Nhãn); thẻ Trang chủ trả qua homeApiDto; NMV không lọt vào doanh thu / KPI OGS hay ô "NMV target" cũ (AC8).

const root = join(__dirname, "..", "..", "..");
const read = (file: string) => readFileSync(join(root, file), "utf8");
const code = (sql: string) => sql.replace(/--[^\n]*/g, "");
const TABLES = ["brand_sales_target", "brand_sales_target_upload", "brand_sales_actual"];

test("file SQL: chỉ tạo 3 bảng mới (không xoá / sửa bảng cũ), chạy lại an toàn, không BEGIN / COMMIT, khớp schema.prisma", () => {
  const sql = read("prisma/sql/2026-12-23-ogs213-brand-nmv.sql");
  const schema = read("prisma/schema.prisma");
  const c = code(sql);
  assert.doesNotMatch(c.replace(/ON (DELETE|UPDATE) (SET NULL|CASCADE|RESTRICT|NO ACTION)/g, ""), /\b(DELETE|UPDATE|DROP|TRUNCATE|INSERT)\b/i);
  assert.doesNotMatch(c, /^\s*(BEGIN|COMMIT)\s*;/im);
  assert.doesNotMatch(sql, /^\s*\\/m);
  for (const m of c.matchAll(/CREATE (UNIQUE )?(TABLE|INDEX) (?!IF NOT EXISTS)/g)) assert.fail(`thiếu IF NOT EXISTS: ${m[0]}`);
  for (const m of c.matchAll(/ADD CONSTRAINT "(\w+)"/g)) assert.match(c, new RegExp(`conname = '${m[1]}'`), m[1]);
  // ALTER chỉ trên 3 bảng mới.
  for (const m of c.matchAll(/ALTER TABLE "(\w+)"/g)) assert.ok(TABLES.includes(m[1]), `ALTER bảng cũ: ${m[1]}`);
  for (const table of TABLES) {
    assert.match(c, new RegExp(`CREATE TABLE IF NOT EXISTS "${table}"`), table);
    assert.match(schema, new RegExp(`@@map\\("${table}"\\)`), table);
  }
  assert.match(c, /"brand_sales_target_brand_id_year_metric_month_key" ON "brand_sales_target"\("brand_id", "year", "metric", "month"\)/);
  assert.match(c, /"brand_sales_actual_brand_id_year_month_key" ON "brand_sales_actual"\("brand_id", "year", "month"\)/);
  assert.match(c, /CHECK \("metric" IN \('GMV', 'NMV'\)\)/);
  assert.match(c, /CHECK \("amount" >= 0\)/);
  assert.match(c, /REFERENCES "customer_brand"\("id"\)/);
  assert.match(c, /REFERENCES "user"\("id"\)/);
});

test("file quay lui ở prisma/sql/manual: DROP đúng 3 bảng mới", () => {
  const c = code(read("prisma/sql/manual/2026-12-23-ogs213-brand-nmv-rollback.sql"));
  const drops = [...c.matchAll(/DROP TABLE IF EXISTS "(\w+)"/g)].map((m) => m[1]).sort();
  assert.deepEqual(drops, [...TABLES].sort());
  assert.doesNotMatch(c, /\b(DELETE|UPDATE|ALTER|TRUNCATE)\b/i);
});

test("AC6: API ghi kiểm quyền ghi TRƯỚC khi đọc Nhãn; API xem / file mẫu kiểm quyền xem", () => {
  const server = read("src/lib/crm/brand-sales-target-server.ts");
  const load = server.slice(server.indexOf("async function loadSalesBrand"), server.indexOf("const currentYearOf"));
  const viewGuard = load.indexOf("if (!can.view || !scope) throw forbidden();");
  const writeGuard = load.indexOf('if (need === "write" && !can.write) throw forbidden(SALES_MSG.writeForbidden);');
  const query = load.indexOf("db.customerBrand.findUnique");
  assert.ok(viewGuard > 0 && writeGuard > viewGuard && query > writeGuard, "chặn vai trước khi đọc DB");
  assert.match(load, /canOpenCustomer\(scope, row\.customer\)/, "luật xem khách OGS-174");
  assert.match(server, /uploadBrandSalesTargetFor[\s\S]*?loadSalesBrand\(session, brandId, "write"\)/);
  assert.match(server, /saveBrandSalesActualsFor[\s\S]*?loadSalesBrand\(session, brandId, "write"\)/);
  assert.match(server, /brandSalesViewFor[\s\S]*?loadSalesBrand\(session, brandId, "view"\)/);
  assert.match(server, /brandSalesTemplateFor[\s\S]*?loadSalesBrand\(session, brandId, "view"\)/);
  assert.match(server, /new SalesTargetError\(msg, 403\)/);
  // Ghi upload trong 1 transaction: lịch sử + thay mục tiêu.
  assert.match(server, /db\.\$transaction\(async \(tx\) => \{\s*const upload = await tx\.brandSalesTargetUpload\.create/);
  // Route chỉ gọi lớp máy chủ (không tự đọc DB).
  for (const f of [
    "src/app/api/v1/brands/[id]/sales-targets/route.ts",
    "src/app/api/v1/brands/[id]/sales-targets/template/route.ts",
    "src/app/api/v1/brands/[id]/sales-actuals/route.ts",
  ]) {
    assert.doesNotMatch(read(f), /from "@\/lib\/db"/, f);
  }
});

test("AC7: GET /api/v1/home có thẻ brand_nmv qua homeApiDto; trang chủ dựng thẻ sau chặn vai", () => {
  const page = read("src/app/(dashboard)/overview/home/page.tsx");
  assert.ok(page.indexOf("<BrandNmvCard") > page.indexOf("if (!(await canOpenHome(session))) forbidden();"));
  const home = read("src/lib/home/manager-staff-home.ts");
  assert.match(home, /withSection\("brandNmv", \(\) => loadHomeBrandNmv\(session, now\)\)/);
  assert.match(home, /if \(!salesTargetCan\(session\.user\.workScope\)\.view\) return \[\];/);
  assert.match(home, /customer: myCustomersWhere\(session\)/, "chỉ Nhãn của khách người xem mở được");
});

test("AC8: bảng NMV của Nhãn chỉ dùng ở module của việc này — không vào doanh thu / KPI OGS, không đụng ô NMV target cũ", () => {
  const files = execFileSync("git", ["ls-files", "src"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f));
  const allowed = new Set([
    "src/lib/crm/brand-sales-target-server.ts",
    "src/lib/home/manager-staff-home.ts",
  ]);
  // OGS-322 — xoá Khách / Nhãn (chỉ CEO) chỉ ĐẾM dòng NMV để chặn xoá khi còn dữ liệu; không đọc số tiền, không ghi.
  const countOnly = new Set(["src/lib/crm/client-delete-server.ts"]);
  const users = files.filter((f) => /\bdb\.brandSales(Target|TargetUpload|Actual)\b|\btx\.brandSales/.test(read(f)));
  for (const f of users) {
    if (countOnly.has(f)) {
      const calls = [...read(f).matchAll(/\b(?:db|tx)\.brandSales(?:Target|TargetUpload|Actual)\.(\w+)/g)].map((m) => m[1]);
      assert.ok(calls.length > 0 && calls.every((c) => c === "count"), `${f} chỉ được đếm bảng NMV của Nhãn`);
      continue;
    }
    assert.ok(allowed.has(f), `bảng NMV của Nhãn bị đọc ở ${f}`);
  }
  // Module mới không đọc / ghi bảng doanh thu, KPI, Deal / dự án (ô NMV target cũ).
  const server = read("src/lib/crm/brand-sales-target-server.ts");
  assert.doesNotMatch(server, /db\.(finContract|finInvoice|finPnl\w*|kpi\w*|crmDeal|spaceProject|goal\w*)\b/);
  assert.doesNotMatch(server, /nmvTarget/);
});
