import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DATA_FIX_CONVERSIONS, fieldOf, previewOnlyConversionOf } from "./data-fix-conversions";
import { OGS180_CATEGORY_TYPES, OGS180_CONVERSIONS, OGS180_SQL_FILE } from "./data-fix-ogs180";

const sql = readFileSync(path.join(process.cwd(), OGS180_SQL_FILE), "utf8");

test("OGS-180: nhóm → loại của mục xem trước khớp đúng các câu UPDATE \"category\" của file SQL", () => {
  const re = /UPDATE "notification" SET "category" = '(\w+)'\s+WHERE "category" = 'system'\s+AND "type" IN \(([^)]*)\)/g;
  const fromSql: Record<string, string[]> = {};
  for (const m of sql.matchAll(re)) fromSql[m[1]] = [...m[2].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  assert.deepEqual(fromSql, OGS180_CATEGORY_TYPES);
});

test("OGS-180: mẫu link việc và câu ngữ cảnh của mục xem trước giống hệt file SQL", () => {
  const link = "'^/spaces/[^/?#]+/work-items/[A-Za-z0-9]{1,30}([/?#]|$)'";
  const id = `substring(n."link" from '^/spaces/[^/?#]+/work-items/([A-Za-z0-9]{1,30})')`;
  assert.ok(sql.includes(link) && sql.includes(id));
  const conv = OGS180_CONVERSIONS.find((c) => c.field.column === "work_item_id")!;
  assert.ok(conv.proposalSql.includes(link) && conv.proposalSql.includes(id));
  const ctx = (s: string) => s.replace(/\s+/g, " ");
  const sqlCtx = ctx(/SET "context" = (left\([\s\S]*?\), 255\))/.exec(sql)![1]);
  for (const c of OGS180_CONVERSIONS.filter((x) => x.field.column === "context")) {
    assert.ok(ctx(c.proposalSql).includes(sqlCtx));
    assert.ok(ctx(c.proposalSqlBeforePush!).includes(sqlCtx));
  }
  // File còn đúng các câu UPDATE mà mục xem trước mô phỏng (đổi file → phải đổi mục).
  assert.equal([...sql.matchAll(/^UPDATE "notification"/gm)].length, 7);
});

test("mục chỉ xem trước: không bao giờ được ghi bằng lệnh, có câu cho DB chưa db push", () => {
  assert.equal(OGS180_CONVERSIONS.length, 4);
  for (const c of OGS180_CONVERSIONS) {
    assert.ok(c.previewOnly && c.sqlFile === OGS180_SQL_FILE && c.proposalSqlBeforePush);
    assert.ok(DATA_FIX_CONVERSIONS.includes(c));
    assert.equal(fieldOf(c.field.table, c.field.column), undefined);
    assert.equal(previewOnlyConversionOf(c.field.table, c.field.column), c);
    // Chỉ đọc: không có lệnh ghi trong câu đề xuất.
    for (const q of [c.proposalSql, c.proposalSqlBeforePush!]) assert.doesNotMatch(q, /\b(UPDATE|INSERT|DELETE|ALTER|DROP)\b/i);
    // Khi cột đã có: chỉ dòng câu UPDATE sẽ đổi → file SQL chạy rồi thì 0 dòng.
    assert.match(c.proposalSql, /WHERE /);
  }
  assert.equal(new Set(DATA_FIX_CONVERSIONS.map((c) => c.key)).size, DATA_FIX_CONVERSIONS.length);
});

test("OGS-201: mục xem trước thu quyền Finance của HR cũ dùng ĐÚNG điều kiện câu DELETE của file SQL, chỉ đọc, không áp bằng lệnh", async () => {
  const { OGS201_CONVERSIONS, OGS201_SQL_FILE, OGS201_WHERE } = await import("./data-fix-ogs201");
  const file = readFileSync(path.join(process.cwd(), OGS201_SQL_FILE), "utf8");
  const code = file.replace(/--[^\n]*/g, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  // File chỉ có đúng 1 câu ghi: DELETE role_permission với WHERE giống hệt mục xem trước.
  assert.equal([...code.matchAll(/\b(DELETE|UPDATE|INSERT|ALTER|DROP|TRUNCATE)\b/gi)].length, 1);
  const where = /DELETE FROM "role_permission" rp\s+USING "role" r, "permission" p\s+WHERE ([\s\S]*?);/.exec(code);
  assert.ok(where, "không thấy câu DELETE");
  assert.equal(norm(where[1]), norm(OGS201_WHERE));
  assert.doesNotMatch(code, /\b(BEGIN|COMMIT)\b/);
  assert.equal(OGS201_CONVERSIONS.length, 1);
  for (const c of OGS201_CONVERSIONS) {
    assert.ok(c.previewOnly && c.sqlFile === OGS201_SQL_FILE);
    assert.ok(DATA_FIX_CONVERSIONS.includes(c));
    assert.equal(fieldOf(c.field.table, c.field.column), undefined);
    assert.equal(previewOnlyConversionOf(c.field.table, c.field.column), c);
    assert.ok(norm(c.proposalSql).includes(norm(OGS201_WHERE)));
    assert.doesNotMatch(c.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP)\b/i);
  }
});
