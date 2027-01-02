import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { headerKey } from "@/lib/finance/invoice-sheet03-model";
import {
  OGS449_CLOSE_MATCH,
  OGS449_CLOSE_WHERE,
  OGS449_CONVERSIONS,
  OGS449_FOLD_FROM,
  OGS449_FOLD_TO,
  OGS449_INTEREST,
  OGS449_KIND,
  OGS449_NUMBER_FALLBACK,
  OGS449_NUMBER_OF,
  OGS449_OPEN_WHERE,
  OGS449_SQL_FILE,
  OGS449_UNLINKED,
} from "./data-fix-ogs449";

const norm = (s: string) => s.replace(/\s+/g, " ").trim();
const sqlFile = () => readFileSync(path.join(process.cwd(), OGS449_SQL_FILE), "utf8");

test("OGS-449: bảng bỏ dấu của SQL khớp headerKey (cùng cách so Phân loại dòng tiền với bộ nhập)", () => {
  const from = [...OGS449_FOLD_FROM];
  const to = [...OGS449_FOLD_TO];
  assert.equal(from.length, to.length);
  assert.equal(from.length, 134);
  from.forEach((c, i) => assert.equal(headerKey(c), to[i], c));
});

test("OGS-449: file SQL dùng ĐÚNG các điều kiện của mục xem trước; chỉ thêm dòng, không BEGIN / COMMIT, không lệnh psql", () => {
  const raw = sqlFile();
  const flat = norm(raw);
  for (const frag of [OGS449_OPEN_WHERE, OGS449_CLOSE_WHERE, OGS449_UNLINKED, OGS449_KIND, OGS449_NUMBER_OF, OGS449_NUMBER_FALLBACK, OGS449_INTEREST, OGS449_CLOSE_MATCH]) {
    assert.ok(flat.includes(norm(frag)), frag.slice(0, 80));
  }
  const code = raw.replace(/--.*$/gm, "");
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT)\s*;/im);
  assert.doesNotMatch(code, /^\s*\\/m);
  assert.doesNotMatch(code, /\bDELETE\s+FROM\b|\bDROP\s+TABLE\b|\bTRUNCATE\b/i);
  // Chỉ UPDATE bảng mới fin_deposit (gắn giao dịch tất toán cho khoản vừa tạo) — không sửa bảng nào khác.
  for (const m of code.matchAll(/\bUPDATE\s+"([a-z_]+)"/gi)) assert.equal(m[1], "fin_deposit");
  // Chạy lại an toàn: bảng / index IF NOT EXISTS, id cố định + ON CONFLICT DO NOTHING, bỏ qua giao dịch đã gắn khoản.
  assert.match(code, /CREATE TABLE IF NOT EXISTS "fin_deposit"/);
  assert.equal((code.match(/ON CONFLICT DO NOTHING/g) ?? []).length, 2);
  assert.equal((code.match(/'ogs449[oc]' \|\| substr\(md5\(/g) ?? []).length, 2);
  assert.match(code, /d\."close_txn_id" IS NULL\s*\n\s*RETURNING/);
});

test("OGS-449: 3 CCTG Bảo Lộc theo mã BNK + 2 sổ tiết kiệm theo số tiền khi nội dung không có số sổ", () => {
  for (const c of ["BNK-2026-0164", "BNK-2026-0185", "BNK-2026-0195"]) assert.ok(OGS449_KIND.includes(`'${c}'`));
  assert.ok(OGS449_NUMBER_FALLBACK.includes(`t."amount" = 30000000 THEN '14901134446005'`));
  assert.ok(OGS449_NUMBER_FALLBACK.includes(`t."amount" = 10000000 THEN '14901134447001'`));
});

test("OGS-449: mục chỉ xem trước — 1 mục, có câu trước db push (chưa có bảng fin_deposit), câu bắt đầu bằng SELECT", () => {
  assert.equal(OGS449_CONVERSIONS.length, 1);
  const [c] = OGS449_CONVERSIONS;
  assert.ok(c.previewOnly && c.sqlFile === OGS449_SQL_FILE && c.ticket === "OGS-449");
  assert.equal(c.field.table, "fin_deposit");
  assert.ok(c.proposalSqlBeforePush);
  for (const q of [c.proposalSql, c.proposalSqlBeforePush!]) {
    assert.match(q.trim(), /^SELECT\b/);
    assert.ok(norm(q).includes(norm(OGS449_OPEN_WHERE)) && norm(q).includes(norm(OGS449_CLOSE_WHERE)));
  }
  // Trước db push: không được đọc bảng fin_deposit.
  assert.doesNotMatch(c.proposalSqlBeforePush!, /fin_deposit/);
  assert.ok(c.proposalSql.includes(OGS449_UNLINKED));
});
