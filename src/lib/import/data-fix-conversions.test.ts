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

test("OGS-250: mục xem trước dòng khớp OS (cũ) dùng ĐÚNG nguồn + thứ tự + mã MAT của câu INSERT trong file SQL, chỉ đọc, không áp bằng lệnh", async () => {
  const { OGS250_CONVERSIONS, OGS250_SQL_FILE, OGS250_LEGACY_SOURCE, OGS250_LEGACY_ORDER, OGS250_MAT_CODE } = await import("./data-fix-ogs250");
  const file = readFileSync(path.join(process.cwd(), OGS250_SQL_FILE), "utf8");
  const code = file.replace(/--[^\n]*/g, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  assert.ok(norm(code).includes(norm(OGS250_LEGACY_SOURCE)), "nguồn của câu INSERT khác mục xem trước");
  assert.ok(norm(code).includes(norm(OGS250_LEGACY_ORDER)), "thứ tự đánh số MAT khác mục xem trước");
  assert.ok(norm(code).includes(norm(OGS250_MAT_CODE)), "mã MAT khác mục xem trước");
  // Chỉ THÊM dòng: không UPDATE dòng cũ (ngoài ON CONFLICT của bộ đếm), không DELETE / DROP, không BEGIN / COMMIT.
  assert.doesNotMatch(code, /^\s*(UPDATE|DELETE)\b/im);
  assert.doesNotMatch(code, /\b(DROP|TRUNCATE|BEGIN;|COMMIT)\b/i);
  assert.equal([...code.matchAll(/^INSERT INTO "fin_bank_match"/gm)].length, 1);
  assert.match(code, /'OS \(cũ\)'/);
  assert.match(code, /WHERE NOT EXISTS \(SELECT 1 FROM "fin_bank_match" m WHERE m\."legacy_ref" = s\."legacy_ref"\)/);
  assert.equal(OGS250_CONVERSIONS.length, 1);
  for (const c of OGS250_CONVERSIONS) {
    assert.ok(c.previewOnly && c.sqlFile === OGS250_SQL_FILE && c.proposalSqlBeforePush);
    assert.ok(DATA_FIX_CONVERSIONS.includes(c));
    assert.equal(fieldOf(c.field.table, c.field.column), undefined);
    assert.equal(previewOnlyConversionOf(c.field.table, c.field.column), c);
    for (const q of [c.proposalSql, c.proposalSqlBeforePush!]) {
      assert.doesNotMatch(q, /\b(UPDATE|INSERT|DELETE|ALTER|DROP)\b/i);
      assert.ok(norm(q).includes(norm(OGS250_LEGACY_SOURCE)) && norm(q).includes(norm(OGS250_LEGACY_ORDER)));
    }
    // Sau db push: bỏ dòng đã chuyển → file đã chạy thì 0 dòng. Trước db push: chưa có bảng fin_bank_match → không đọc bảng đó.
    assert.match(c.proposalSql, /NOT EXISTS \(SELECT 1 FROM "fin_bank_match"/);
    assert.doesNotMatch(c.proposalSqlBeforePush!, /fin_bank_match/);
  }
  const rollback = readFileSync(path.join(process.cwd(), "prisma/sql/manual/2026-12-24-ogs250-bank-match-rollback.sql"), "utf8");
  assert.match(rollback, /DELETE FROM "fin_bank_match" WHERE "source" = 'OS \(cũ\)' AND "legacy_ref" IS NOT NULL;/);
});

test("OGS-316: mục xem trước Deadline gốc dùng ĐÚNG nguồn lịch sử + câu dự phòng của 2 câu UPDATE trong file SQL, chỉ đọc, không áp bằng lệnh", async () => {
  const { OGS316_CONVERSIONS, OGS316_SQL_FILE, OGS316_HISTORY_SQL, OGS316_FALLBACK_UPDATE } = await import("./data-fix-ogs316");
  const file = readFileSync(path.join(process.cwd(), OGS316_SQL_FILE), "utf8");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  const code = file.replace(/^--.*$/gm, "");
  assert.ok(norm(code).includes(norm(OGS316_HISTORY_SQL)), "nguồn lịch sử sửa Hạn của câu UPDATE khác mục xem trước");
  assert.ok(norm(code).includes(norm(OGS316_FALLBACK_UPDATE)), "câu dự phòng (Hạn hiện tại) khác mục xem trước");
  assert.ok(norm(code).includes(norm(`WHERE w."id" = h."work_item_id" AND w."original_due_date" IS NULL;`)), "câu UPDATE lịch sử chỉ đụng việc còn trống");
  // File còn đúng 2 câu UPDATE mà mục xem trước mô phỏng (đổi file → phải đổi mục).
  assert.equal([...code.matchAll(/^UPDATE "work_item"/gm)].length, 2);
  // Chạy lại an toàn, không tự mở / đóng transaction (bước phát hành chạy trong 1 transaction).
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
  assert.doesNotMatch(code, /^\s*\\/m);
  assert.match(code, /ADD COLUMN IF NOT EXISTS "original_due_date" DATE/);
  assert.match(code, /DROP TRIGGER IF EXISTS work_item_original_due_date/);
  assert.match(code, /BEFORE INSERT OR UPDATE OF "deadline" ON "work_item"/);
  assert.equal(OGS316_CONVERSIONS.length, 1);
  for (const c of OGS316_CONVERSIONS) {
    assert.ok(c.previewOnly && c.sqlFile === OGS316_SQL_FILE && c.proposalSqlBeforePush);
    assert.ok(DATA_FIX_CONVERSIONS.includes(c));
    assert.equal(fieldOf(c.field.table, c.field.column), undefined);
    for (const q of [c.proposalSql, c.proposalSqlBeforePush!]) {
      assert.doesNotMatch(q, /\b(UPDATE|INSERT|DELETE|ALTER|DROP)\b/i);
      assert.ok(norm(q).includes(norm(OGS316_HISTORY_SQL)));
    }
    // Khi cột đã có: chỉ dòng còn trống (file đã chạy → 0 dòng). Trước db push: cột chưa có nên không lọc theo cột.
    assert.match(c.proposalSql, /w\."original_due_date" IS NULL/);
    assert.doesNotMatch(c.proposalSqlBeforePush!, /original_due_date/);
  }
});

test("OGS-373: mục xem trước ngôn ngữ chỉ liệt kê đúng dòng câu UPDATE \"en\" → \"vi\" của file SQL, chỉ đọc, không áp bằng lệnh", async () => {
  const { OGS373_CONVERSIONS, OGS373_SQL_FILE, OGS373_UPDATE } = await import("./data-fix-ogs373");
  const code = readFileSync(path.join(process.cwd(), OGS373_SQL_FILE), "utf8").replace(/^--.*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  // File chỉ có đúng 1 câu UPDATE dữ liệu, không đổi cấu trúc bảng, không tự mở / đóng transaction.
  assert.equal(norm(code), norm(OGS373_UPDATE));
  assert.doesNotMatch(code, /\b(ALTER|DROP|CREATE|DELETE|BEGIN|COMMIT)\b/i);
  assert.equal(OGS373_CONVERSIONS.length, 1);
  for (const c of OGS373_CONVERSIONS) {
    assert.ok(c.previewOnly && c.sqlFile === OGS373_SQL_FILE);
    assert.ok(DATA_FIX_CONVERSIONS.includes(c));
    assert.equal(fieldOf(c.field.table, c.field.column), undefined);
    assert.equal(previewOnlyConversionOf("user", "locale"), c);
    assert.doesNotMatch(c.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP)\b/i);
    assert.match(c.proposalSql, /WHERE u\."locale" = 'en'/);
    assert.match(c.proposalSql, /'vi'::text AS "new"/);
  }
});

test("OGS-368: mục xem trước phụ lục liệt kê đúng dòng các câu UPDATE của file SQL (trạng thái cũ → mới, Ngày ký), chỉ đọc, không áp bằng lệnh", async () => {
  const { OGS368_CONVERSIONS, OGS368_SQL_FILE, OGS368_STATUS_UPDATES, OGS368_SIGNED_DATE_UPDATE } = await import("./data-fix-ogs368");
  const code = readFileSync(path.join(process.cwd(), OGS368_SQL_FILE), "utf8").replace(/^--.*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  // Các câu UPDATE dữ liệu của file = đúng các câu mục xem trước mô phỏng; không tự mở / đóng transaction, không xoá dòng.
  for (const update of [...OGS368_STATUS_UPDATES, OGS368_SIGNED_DATE_UPDATE]) assert.ok(norm(code).includes(norm(update)), update);
  const updates = norm(code).match(/UPDATE "annexes"[^;]*;/g) ?? [];
  assert.equal(updates.length, 3);
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT)\b/im);
  assert.doesNotMatch(code, /\bDELETE\b/i);
  assert.equal(OGS368_CONVERSIONS.length, 2);
  const [status, signed] = OGS368_CONVERSIONS;
  for (const c of OGS368_CONVERSIONS) {
    assert.ok(c.previewOnly && c.sqlFile === OGS368_SQL_FILE);
    assert.ok(DATA_FIX_CONVERSIONS.includes(c));
    assert.equal(fieldOf(c.field.table, c.field.column), undefined);
    assert.equal(previewOnlyConversionOf(c.field.table, c.field.column), c);
    for (const sql of [c.proposalSql, c.proposalSqlBeforePush ?? ""]) assert.doesNotMatch(sql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP)\b/i);
  }
  // Trạng thái: cùng tập giá trị cũ với 2 câu UPDATE; Đã cấp PRJ → Đã ký, còn lại → Đang soạn.
  assert.match(status.proposalSql, /WHERE a\."status"::text IN \('DRAFT', 'SUBMITTED', 'CEO_APPROVED', 'PROJECT_ISSUED'\)/);
  assert.match(status.proposalSql, /WHEN a\."status"::text = 'PROJECT_ISSUED' THEN 'Đã ký' ELSE 'Đang soạn'/);
  // Ngày ký: cùng điều kiện câu UPDATE; trước db push (chưa có cột) giá trị cũ = trống.
  assert.match(signed.proposalSql, /WHERE a\."signed_date" IS NULL AND a\."signed_at" IS NOT NULL/);
  assert.match(signed.proposalSqlBeforePush ?? "", /NULL::text AS "old"/);
  assert.doesNotMatch(signed.proposalSqlBeforePush ?? "", /"signed_date"/);
});

test("OGS-394: mục xem trước khách «Dealing contract» liệt kê đúng dòng câu UPDATE của file SQL, chỉ đọc, không áp bằng lệnh", async () => {
  const { OGS394_CONVERSIONS, OGS394_SQL_FILE, OGS394_UPDATE, OGS394_WHERE } = await import("./data-fix-ogs394");
  const code = readFileSync(path.join(process.cwd(), OGS394_SQL_FILE), "utf8").replace(/^--.*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  // File chỉ có đúng 1 câu UPDATE = câu mục xem trước mô phỏng; không tự mở / đóng transaction, không xoá / thêm dòng.
  assert.equal(norm(code), norm(OGS394_UPDATE));
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT)\b/im);
  assert.doesNotMatch(code, /\b(DELETE|INSERT)\b/i);
  // Chỉ khách PITCHING + «Dealing contract» → NEGOTIATING.
  assert.match(OGS394_WHERE, /c\."status" = 'PITCHING'/);
  assert.match(OGS394_WHERE, /= 'dealing contract'$/);
  assert.match(OGS394_UPDATE, /SET "status" = 'NEGOTIATING'/);
  assert.equal(OGS394_CONVERSIONS.length, 1);
  const [c] = OGS394_CONVERSIONS;
  assert.ok(c.previewOnly && c.sqlFile === OGS394_SQL_FILE);
  assert.ok(DATA_FIX_CONVERSIONS.includes(c));
  assert.equal(fieldOf(c.field.table, c.field.column), undefined);
  assert.equal(previewOnlyConversionOf(c.field.table, c.field.column), c);
  assert.ok(norm(c.proposalSql).includes(norm(OGS394_WHERE)));
  assert.doesNotMatch(c.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP)\b/i);
});

test("OGS-359: mục xem trước chỉ liệt kê đúng cột URL / Created time câu UPDATE sẽ ẩn, chỉ đọc, không áp bằng lệnh", async () => {
  const { OGS359_CONVERSIONS, OGS359_SQL_FILE, OGS359_UPDATE } = await import("./data-fix-ogs359");
  const code = readFileSync(path.join(process.cwd(), OGS359_SQL_FILE), "utf8").replace(/^--.*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  // File chỉ có đúng 1 câu UPDATE cấu hình cột, không đổi cấu trúc bảng, không tự mở / đóng transaction, không đụng Working File.
  assert.equal(norm(code), norm(OGS359_UPDATE));
  assert.doesNotMatch(code, /\b(ALTER|DROP|CREATE|DELETE|BEGIN|COMMIT)\b/i);
  assert.doesNotMatch(code, /office_working_file/);
  assert.equal(OGS359_CONVERSIONS.length, 1);
  for (const c of OGS359_CONVERSIONS) {
    assert.ok(c.previewOnly && c.sqlFile === OGS359_SQL_FILE);
    assert.ok(DATA_FIX_CONVERSIONS.includes(c));
    assert.equal(fieldOf(c.field.table, c.field.column), undefined);
    assert.equal(previewOnlyConversionOf("customer_working_link_column", "hidden"), c);
    assert.doesNotMatch(c.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP)\b/i);
    // Cùng điều kiện với câu UPDATE.
    assert.match(c.proposalSql, /WHERE c\."key" IN \('url', 'created_time'\) AND c\."hidden" = false/);
    assert.match(OGS359_UPDATE, /WHERE "key" IN \('url', 'created_time'\) AND "hidden" = false;$/);
    assert.match(c.proposalSql, /'true'::text AS "new"/);
  }
});

test("OGS-355: mục xem trước space General khớp điều kiện của file SQL (mã GEN, bảng dữ liệu CRM, việc → GENERAL, thành viên V6.3), chỉ đọc", async () => {
  const { OGS355_CONVERSIONS, OGS355_SQL_FILE, OGS355_GEN_WHERE, OGS355_CRM_TABLES } = await import("./data-fix-ogs355");
  const code = readFileSync(path.join(process.cwd(), OGS355_SQL_FILE), "utf8").replace(/^--.*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  // File tự chạy: không tự mở / đóng transaction (dòng riêng), không xoá dòng.
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
  assert.doesNotMatch(code, /\bDELETE\b/i);
  // Cùng điều kiện tìm space GEN và cùng các bảng dữ liệu CRM.
  assert.ok(norm(code).includes(norm(OGS355_GEN_WHERE)));
  for (const t of OGS355_CRM_TABLES) assert.match(code, new RegExp(`FROM "${t}"`));
  assert.match(code, /t\."name" = 'Deal'/);
  // Đúng các câu đổi mà mục xem trước mô phỏng.
  assert.match(code, /UPDATE "space" SET "type" = 'SIMPLE'/);
  assert.match(code, /SET "area" = 'GENERAL', "workspace" = 'general'/);
  assert.match(code, /u\."v63_role" IS NOT NULL AND u\."role"::text <> 'SYSTEM'/);
  assert.equal(OGS355_CONVERSIONS.length, 3);
  const cols = OGS355_CONVERSIONS.map((c) => `${c.field.table}.${c.field.column}`);
  assert.deepEqual(cols, ["space.type", "work_item.area", "space_member.userId"]);
  for (const c of OGS355_CONVERSIONS) {
    assert.ok(c.previewOnly && c.sqlFile === OGS355_SQL_FILE);
    assert.ok(DATA_FIX_CONVERSIONS.includes(c));
    assert.equal(fieldOf(c.field.table, c.field.column), undefined);
    assert.doesNotMatch(c.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP)\b/i);
    assert.ok(norm(c.proposalSql).includes(norm(OGS355_GEN_WHERE)));
  }
  assert.match(OGS355_CONVERSIONS[2].proposalSql, /u\."v63_role" IS NOT NULL AND u\."role"::text <> 'SYSTEM'/);
});

test("OGS-396: mục xem trước Type của Working File Tài chính khớp câu UPDATE của file SQL (cùng điều kiện, cùng bảng gán Nhóm → Type), chỉ đọc", async () => {
  const { OGS396_CONVERSIONS, OGS396_SQL_FILE, OGS396_UPDATE, OGS396_WHERE } = await import("./data-fix-ogs396");
  const { FIN_TYPE_BY_GROUP, FIN_TYPE_OTHER_ID, finTypeColumn } = await import("../working-files/fin-working-file-model");
  const code = readFileSync(path.join(process.cwd(), OGS396_SQL_FILE), "utf8").replace(/^--.*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  // File tự chạy: không tự mở / đóng transaction, không xoá / đổi cấu trúc; chỉ 1 câu UPDATE (giống hệt) và chỉ đụng khu FINANCE.
  assert.doesNotMatch(code, /\b(ALTER|DROP|DELETE|BEGIN|COMMIT|ROLLBACK)\b/i);
  assert.ok(norm(code).includes(norm(OGS396_UPDATE)));
  assert.equal(code.match(/\bUPDATE\b/g)?.length, 1);
  assert.match(OGS396_UPDATE, /WHERE "area" = 'FINANCE' AND jsonb_typeof\("values"\) = 'object' AND NOT \("values" \? 'wfc_fin_type'\);$/);
  // Cột Type tạo ra trùng id / lựa chọn với code (finTypeColumn).
  const col = finTypeColumn();
  assert.match(code, new RegExp(`\\('${col.id}', 'FINANCE', 'type', 'Type', 'SELECT', 2, false,`));
  for (const o of col.options) assert.ok(code.includes(`{"id": "${o.id}", "name": "${o.name}", "color": "${o.color}"}`), o.id);
  assert.match(code, /ON CONFLICT DO NOTHING;/);
  // Bảng gán Nhóm → Type giống luật trong code; còn lại → Other.
  for (const [group, type] of Object.entries(FIN_TYPE_BY_GROUP)) assert.ok(OGS396_UPDATE.includes(`WHEN '${group}' THEN '${type}'`), group);
  assert.ok(OGS396_UPDATE.includes(`ELSE '${FIN_TYPE_OTHER_ID}' END`));
  assert.equal(OGS396_CONVERSIONS.length, 1);
  for (const c of OGS396_CONVERSIONS) {
    assert.ok(c.previewOnly && c.sqlFile === OGS396_SQL_FILE);
    assert.ok(DATA_FIX_CONVERSIONS.includes(c));
    assert.equal(fieldOf(c.field.table, c.field.column), undefined);
    assert.equal(previewOnlyConversionOf("office_working_file", "values"), c);
    assert.doesNotMatch(c.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP)\b/i);
    assert.ok(norm(c.proposalSql).includes(norm(`WHERE ${OGS396_WHERE}`)));
    assert.ok(norm(OGS396_UPDATE).includes(norm(OGS396_WHERE.replace(/f\./g, ""))));
    for (const group of Object.keys(FIN_TYPE_BY_GROUP)) assert.ok(c.proposalSql.includes(`WHEN '${group}' THEN`), group);
  }
});

test("OGS-409: file SQL xoá khách thử «Abc» chỉ theo id + tên + mã, dò mọi khoá ngoại; mục xem trước dùng ĐÚNG chốt chặn đó, chỉ đọc", async () => {
  const m = await import("./data-fix-ogs409");
  const raw = readFileSync(path.join(process.cwd(), m.OGS409_SQL_FILE), "utf8");
  const code = raw.replace(/^\s*--.*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  // Phát hành chạy trong transaction của script: không tự BEGIN; / COMMIT;, không lệnh psql, không đổi cấu trúc bảng.
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
  assert.doesNotMatch(code, /^\s*\\/m);
  assert.doesNotMatch(code, /\b(ALTER|DROP|TRUNCATE)\b/i);
  assert.doesNotMatch(code.replace(/\bFOR UPDATE\b/g, ""), /\bUPDATE\b/i);
  // Chốt chặn khách: đúng id + tên "Abc" + mã CUS001 — ở câu chọn và câu xoá; không bao giờ chọn / xoá theo mã một mình, không nhắc Couple TX.
  assert.equal(code.split(m.OGS409_TARGET_WHERE).length - 1, 2);
  assert.ok(m.OGS409_TARGET_WHERE.includes(`'${m.OGS409_CUSTOMER_ID}'`));
  assert.match(code, /v_id\s+constant text := 's105k7giumnohmn3c8530wf4';/);
  assert.doesNotMatch(code, /Couple/i);
  // Chỉ 3 câu xoá: dữ liệu tự sinh (lịch sử, brief) của đúng khách + chính khách (có chốt chặn).
  const deletes = [...code.matchAll(/DELETE FROM ("[a-z_]+")[^;]*;/g)].map((x) => norm(x[0]));
  assert.deepEqual(deletes, [
    `DELETE FROM "crm_customer_change_log" WHERE "customerId" = v_id;`,
    `DELETE FROM "crm_customer_brief" WHERE "customerId" = v_id;`,
    norm(`DELETE FROM "crm_customer" c WHERE ${m.OGS409_TARGET_WHERE};`),
  ]);
  // Xoá chỉ sau khi không còn bảng nào chặn (RETURN trước câu xoá); không thấy khách → RETURN (chạy lại an toàn).
  const blockAt = code.indexOf("IF array_length(v_block, 1) > 0 THEN");
  assert.ok(blockAt > 0 && blockAt < code.indexOf("DELETE FROM"));
  assert.ok(/IF NOT FOUND THEN[\s\S]*?RETURN;/.test(code));
  // Dò khoá ngoại + bảng con + luật brief trống + bảng tự sinh: file và mục xem trước dùng chung đúng một chuỗi.
  for (const part of [m.OGS409_FK_WHERE, m.OGS409_CHILD_FK_WHERE, m.ogs409HasText(`b."content"`), m.ogs409HasText(`bv."content"`)]) {
    assert.ok(norm(code).includes(norm(part)), part);
  }
  assert.deepEqual([...m.OGS409_AUTO_TABLES], ["crm_customer_change_log", "crm_customer_brief"]);
  assert.match(code, /v_fk\.ncols = 1 AND v_fk\.relname = 'crm_customer_change_log' THEN/);
  assert.match(code, /v_fk\.ncols = 1 AND v_fk\.relname = 'crm_customer_brief' AND v_brief_empty THEN/);
  // Mục xem trước.
  assert.equal(m.OGS409_CONVERSIONS.length, 1);
  const [c] = m.OGS409_CONVERSIONS;
  assert.ok(c.previewOnly && c.sqlFile === m.OGS409_SQL_FILE && c.proposalSqlBeforePush === c.proposalSql);
  assert.ok(DATA_FIX_CONVERSIONS.includes(c));
  assert.equal(fieldOf(c.field.table, c.field.column), undefined);
  assert.equal(previewOnlyConversionOf("crm_customer", "id"), c);
  for (const part of [`WHERE ${m.OGS409_TARGET_WHERE}`, m.OGS409_FK_WHERE, m.OGS409_CHILD_FK_WHERE, m.ogs409HasText(`b."content"`), m.ogs409HasText(`bv."content"`)]) {
    assert.ok(norm(c.proposalSql).includes(norm(part)), part);
  }
  for (const t of m.OGS409_AUTO_TABLES) assert.ok(c.proposalSql.includes(`fk.relname = '${t}'`), t);
  assert.doesNotMatch(c.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP|TRUNCATE)\b/i);
  assert.match(c.proposalSql, /^\s*SELECT "id", "code", "old", "new", "note" FROM \(/);
});

test("OGS-410: file SQL xoá nhãn rồi xoá khách thử «Abc» chỉ theo id + tên + mã, dò mọi khoá ngoại tới khách và nhãn; mục xem trước dùng ĐÚNG chốt chặn đó, chỉ đọc", async () => {
  const m = await import("./data-fix-ogs410");
  const raw = readFileSync(path.join(process.cwd(), m.OGS410_SQL_FILE), "utf8");
  const code = raw.replace(/^\s*--.*$/gm, "").replace(/--[^\n']*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  // Phát hành chạy trong transaction của script: không tự BEGIN; / COMMIT;, không lệnh psql, không đổi cấu trúc bảng, không UPDATE.
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
  assert.doesNotMatch(code, /^\s*\\/m);
  assert.doesNotMatch(code, /\b(ALTER|DROP|TRUNCATE)\b/i);
  assert.doesNotMatch(code.replace(/\bFOR UPDATE\b/g, ""), /\bUPDATE\b/i);
  // Chốt chặn khách: đúng id + tên "Abc" + mã CUS001 (giống OGS-409) — ở câu chọn và câu xoá; không bao giờ theo mã một mình, không nhắc Couple TX.
  assert.equal(code.split(m.OGS410_TARGET_WHERE).length - 1, 2);
  assert.ok(m.OGS410_TARGET_WHERE.includes(`'${m.OGS410_CUSTOMER_ID}'`));
  assert.match(code, /v_id\s+constant text := 's105k7giumnohmn3c8530wf4';/);
  assert.doesNotMatch(code, /Couple/i);
  // Nhãn lấy theo khách (kể cả đã ẩn: không lọc archived_at).
  assert.doesNotMatch(code, /"archived_at"\s+IS\s+NULL/i);
  // Chỉ 4 câu xoá: nhãn của đúng khách (đã kiểm), lịch sử, brief, chính khách (có chốt chặn).
  const deletes = [...code.matchAll(/DELETE FROM ("[a-z_]+")[^;]*;/g)].map((x) => norm(x[0]));
  assert.deepEqual(deletes, [
    `DELETE FROM "customer_brand" WHERE "customer_id" = v_id AND "id" = ANY (v_brand_ids);`,
    `DELETE FROM "crm_customer_change_log" WHERE "customerId" = v_id;`,
    `DELETE FROM "crm_customer_brief" WHERE "customerId" = v_id;`,
    norm(`DELETE FROM "crm_customer" c WHERE ${m.OGS410_TARGET_WHERE};`),
  ]);
  // Xoá chỉ sau khi kiểm xong khách + mọi nhãn và không còn gì chặn (RETURN trước câu xoá); không thấy khách → RETURN (chạy lại an toàn).
  const blockAt = code.indexOf("IF array_length(v_block, 1) > 0 THEN");
  assert.ok(code.indexOf(m.OGS410_BRAND_FK_WHERE) > 0 && code.indexOf(m.OGS410_BRAND_FK_WHERE) < blockAt);
  assert.ok(blockAt > 0 && blockAt < code.indexOf("DELETE FROM"));
  assert.ok(/IF NOT FOUND THEN[\s\S]*?RETURN;/.test(code));
  // Bị chặn: audit "skipped" không ghi trùng; xoá được: audit xoá khách + xoá nhãn.
  assert.match(code, /'ogs410\.customer\.delete\.skipped'[\s\S]*WHERE NOT EXISTS \(SELECT 1 FROM "audit_log" a WHERE a\."action" = 'ogs410\.customer\.delete\.skipped' AND a\."entity_id" = v_id\)/);
  assert.match(code, /'crm\.customer\.delete'[\s\S]*'brandNames'/);
  assert.match(code, /'crm\.brand\.delete', 'customer_brand'/);
  // Dò khoá ngoại khách + bảng con + nhãn + luật brief trống: file và mục xem trước dùng chung đúng một chuỗi.
  const shared = [m.OGS410_FK_WHERE, m.OGS410_CHILD_FK_WHERE, m.OGS410_BRAND_FK_WHERE, m.ogs410HasText(`b."content"`), m.ogs410HasText(`bv."content"`)];
  for (const part of shared) assert.ok(norm(code).includes(norm(part)), part);
  assert.deepEqual([...m.OGS410_AUTO_TABLES], ["crm_customer_change_log", "crm_customer_brief"]);
  assert.match(code, /v_fk\.ncols = 1 AND v_fk\.relname = 'crm_customer_change_log' THEN/);
  assert.match(code, /v_fk\.ncols = 1 AND v_fk\.relname = 'crm_customer_brief' AND v_brief_empty THEN/);
  assert.match(code, new RegExp(`v_fk\\.ncols = 1 AND v_fk\\.relname = '${m.OGS410_BRAND_TABLE.table}' AND v_fk\\.col = '${m.OGS410_BRAND_TABLE.column}' THEN\\s+CONTINUE;`));
  // Mục xem trước: riêng khoá customer_brand.id (không lẫn mục OGS-409 của crm_customer.id).
  assert.equal(m.OGS410_CONVERSIONS.length, 1);
  const [c] = m.OGS410_CONVERSIONS;
  assert.ok(c.previewOnly && c.sqlFile === m.OGS410_SQL_FILE && c.proposalSqlBeforePush === c.proposalSql);
  assert.ok(DATA_FIX_CONVERSIONS.includes(c));
  assert.equal(fieldOf(c.field.table, c.field.column), undefined);
  assert.equal(previewOnlyConversionOf("customer_brand", "id"), c);
  for (const part of [`WHERE ${m.OGS410_TARGET_WHERE}`, ...shared]) assert.ok(norm(c.proposalSql).includes(norm(part)), part);
  for (const t of m.OGS410_AUTO_TABLES) assert.ok(c.proposalSql.includes(`fk.relname = '${t}'`), t);
  assert.ok(c.proposalSql.includes(`fk.relname = '${m.OGS410_BRAND_TABLE.table}' AND fk.col = '${m.OGS410_BRAND_TABLE.column}' THEN 'brand'`));
  assert.ok(c.proposalSql.includes(`JOIN "customer_brand" b ON b."customer_id" = t."id"`));
  assert.doesNotMatch(c.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP|TRUNCATE)\b/i);
  assert.match(c.proposalSql, /^\s*SELECT "id", "code", "old", "new", "note" FROM \(/);
});

test("OGS-411: file SQL xoá việc thử gắn nhãn «asdasa» rồi xoá nhãn + khách «Abc» chỉ theo id, dò mọi khoá ngoại tới việc / khách / nhãn, kiểm hết rồi mới xoá; mục xem trước dùng ĐÚNG chốt chặn đó, chỉ đọc", async () => {
  const m = await import("./data-fix-ogs411");
  const raw = readFileSync(path.join(process.cwd(), m.OGS411_SQL_FILE), "utf8");
  const code = raw.replace(/^\s*--.*$/gm, "").replace(/--[^\n']*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  // Phát hành chạy trong transaction của script: không tự BEGIN; / COMMIT;, không lệnh psql, không đổi cấu trúc bảng, không UPDATE.
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
  assert.doesNotMatch(code, /^\s*\\/m);
  assert.doesNotMatch(code, /\b(ALTER|DROP|TRUNCATE)\b/i);
  assert.doesNotMatch(code.replace(/\bFOR UPDATE\b/g, ""), /\bUPDATE\b/i);
  // Chốt chặn: khách đúng id + tên + mã (câu chọn + câu xoá), nhãn đúng id + tên + thuộc khách; không nhắc Couple TX.
  assert.equal(code.split(m.OGS411_TARGET_WHERE).length - 1, 2);
  assert.equal(code.split(m.OGS411_BRAND_WHERE).length - 1, 1);
  assert.match(code, new RegExp(`v_cid\\s+constant text := '${m.OGS411_CUSTOMER_ID}';`));
  assert.match(code, new RegExp(`v_bid\\s+constant text := '${m.OGS411_BRAND_ID}';`));
  assert.ok(m.OGS411_BRAND_WHERE.includes(`'${m.OGS411_BRAND_ID}'`) && m.OGS411_BRAND_WHERE.includes(`'${m.OGS411_CUSTOMER_ID}'`));
  assert.doesNotMatch(code, /Couple/i);
  // Việc gắn nhãn lấy cả việc đã xoá mềm (không lọc deleted_at); chặn khi > 1 việc / không gắn khách Abc / gắn khách khác.
  assert.doesNotMatch(code, /"deleted_at"\s+IS\s+NULL/i);
  assert.match(code, /IF v_item_count > 1 THEN/);
  assert.match(code, /IF NOT v_item\."linked" THEN/);
  assert.match(code, /IF v_item\."others" IS NOT NULL THEN/);
  // Chỉ các câu xoá này, theo đúng thứ tự: dòng tự sinh của việc, việc, nhãn, lịch sử + brief khách, khách.
  const deletes = [...code.matchAll(/DELETE FROM ("[a-z_]+")[^;]*;/g)].map((x) => norm(x[0]));
  assert.deepEqual(deletes, [
    ...m.OGS411_AUTO_FKS.map(([t, c]) => `DELETE FROM "${t}" WHERE "${c}" = v_wid;`),
    `DELETE FROM "work_item" w WHERE w."id" = v_wid AND w."brand_id" = v_bid;`,
    `DELETE FROM "customer_brand" WHERE "id" = v_bid AND "customer_id" = v_cid;`,
    `DELETE FROM "crm_customer_change_log" WHERE "customerId" = v_cid;`,
    `DELETE FROM "crm_customer_brief" WHERE "customerId" = v_cid;`,
    norm(`DELETE FROM "crm_customer" c WHERE ${m.OGS411_TARGET_WHERE};`),
  ]);
  // Mọi chốt (việc, bảng con, khách, nhãn) kiểm xong trước câu RETURN của nhánh chặn, và trước câu xoá đầu tiên.
  const blockAt = code.indexOf("IF array_length(v_block, 1) > 0 THEN");
  assert.ok(blockAt > 0 && blockAt < code.indexOf("DELETE FROM"));
  const brandFk = `con.contype = 'f' AND con.confrelid = '"customer_brand"'::regclass`;
  for (const part of [m.OGS411_WORK_ITEM_FK_WHERE, m.OGS411_AUTO_CHILD_JOIN, m.OGS411_GONE_COL, brandFk]) {
    const at = norm(code).indexOf(norm(part));
    assert.ok(at > 0 && at < norm(code).indexOf("IF array_length(v_block, 1) > 0 THEN"), part);
  }
  assert.ok(/IF NOT FOUND THEN[\s\S]*?RETURN;[\s\S]*IF NOT FOUND THEN[\s\S]*?RETURN;/.test(code));
  // Dòng tự sinh: đúng danh sách PO chốt; khách / nhãn: bỏ dòng của chính việc khi đếm.
  assert.deepEqual(m.OGS411_AUTO_FKS.map(([t]) => t), ["task_activity", "work_item_sprint", "user_work_item_order", "notification", "crm_customer_work_item"]);
  assert.equal(norm(code).split(`(v_fk.relname, v_fk.col) ${m.OGS411_AUTO_IN} THEN`).length - 1, 1);
  assert.equal(norm(code).split(`(prel.relname::text, pw.attname::text) ${m.OGS411_AUTO_IN}`).length - 1, 1);
  assert.equal(norm(code).split(norm(`${m.OGS411_GONE_COL} AS gone_col`)).length - 1, 2);
  // Bị chặn: NOTICE + audit "skipped" (không ghi trùng) kèm mã + tiêu đề việc; qua chốt: audit việc, nhãn, khách.
  assert.match(code, /RAISE NOTICE 'OGS-411: KHÔNG xoá việc \[%\][^;]*v_item_text/);
  assert.match(code, /'ogs411\.work_item\.delete\.skipped'[\s\S]*'workItems', v_items[\s\S]*WHERE NOT EXISTS \(SELECT 1 FROM "audit_log" a WHERE a\."action" = 'ogs411\.work_item\.delete\.skipped' AND a\."entity_id" = v_bid\)/);
  assert.match(code, /'code', x\."code", 'title', x\."title"/);
  assert.match(code, /'work_item\.purge', 'work_item'/);
  assert.match(code, /'crm\.brand\.delete', 'customer_brand'/);
  assert.match(code, /'crm\.customer\.delete', 'crm_customer'/);
  // Dùng chung đúng một chuỗi giữa file và mục xem trước.
  const shared = [
    m.OGS411_BRAND_WHERE, m.OGS411_ITEM_CODE, m.OGS411_WORK_ITEM_FK_WHERE, m.OGS411_AUTO_IN, m.OGS411_AUTO_CHILD_JOIN, m.OGS411_GONE_COL,
    m.ogs411HasText(`b."content"`), m.ogs411HasText(`bv."content"`),
    `con.contype = 'f' AND con.confrelid = '"crm_customer"'::regclass`, `con.contype = 'f' AND con.confrelid = '"customer_brand"'::regclass`,
  ];
  for (const part of shared) assert.ok(norm(code).includes(norm(part)), part);
  // Mục xem trước: riêng khoá work_item.id (không lẫn mục OGS-409 / OGS-410).
  assert.equal(m.OGS411_CONVERSIONS.length, 1);
  const [c] = m.OGS411_CONVERSIONS;
  assert.ok(c.previewOnly && c.sqlFile === m.OGS411_SQL_FILE && c.proposalSqlBeforePush === c.proposalSql);
  assert.ok(DATA_FIX_CONVERSIONS.includes(c));
  assert.equal(fieldOf(c.field.table, c.field.column), undefined);
  assert.equal(previewOnlyConversionOf("work_item", "id"), c);
  assert.notEqual(previewOnlyConversionOf("crm_customer", "id"), c);
  assert.notEqual(previewOnlyConversionOf("customer_brand", "id"), c);
  for (const part of [`WHERE ${m.OGS411_TARGET_WHERE}`, `WHERE ${m.OGS411_BRAND_WHERE}`, ...shared]) assert.ok(norm(c.proposalSql).includes(norm(part)), part);
  for (const t of m.OGS411_CUSTOMER_AUTO_TABLES) assert.ok(c.proposalSql.includes(`fk.relname = '${t}'`), t);
  assert.ok(c.proposalSql.includes(`JOIN "work_item" w ON w."brand_id" = b."id"`));
  assert.doesNotMatch(c.proposalSql, /"deleted_at"\s+IS\s+NULL/i);
  assert.doesNotMatch(c.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP|TRUNCATE)\b/i);
  assert.match(c.proposalSql, /^\s*SELECT "id", "code", "old", "new", "note" FROM \(/);
});

test("OGS-429: mục xem trước mã bản code dùng ĐÚNG bảng mã + điều kiện câu UPDATE của file SQL, chỉ đọc, không áp bằng lệnh", async () => {
  const { OGS429_CONVERSIONS, OGS429_SQL_FILE, OGS429_VALUES, OGS429_WHERE } = await import("./data-fix-ogs429");
  const code = readFileSync(path.join(process.cwd(), OGS429_SQL_FILE), "utf8").replace(/^--.*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  // File tự chạy: không tự mở / đóng transaction, không xoá / đổi cấu trúc bảng; đúng 1 câu UPDATE với bảng mã + điều kiện giống hệt.
  // (BEGIN trong thân hàm plpgsql của trigger không phải mở transaction — chỉ cấm câu BEGIN; / COMMIT; / ROLLBACK; đứng riêng.)
  assert.doesNotMatch(code, /\b(ALTER|DROP|DELETE|INSERT)\b/i);
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
  assert.equal(code.match(/\bUPDATE\b/g)?.length, 1);
  assert.ok(norm(code).includes(norm(OGS429_VALUES)), "bảng mã khác file SQL");
  assert.ok(norm(code).includes(norm(`WHERE ${OGS429_WHERE};`)), "điều kiện khác file SQL");
  assert.match(code, /SET "code_key" = m\.code_key, "source" = 'code'/);
  assert.equal(OGS429_CONVERSIONS.length, 1);
  for (const c of OGS429_CONVERSIONS) {
    assert.ok(c.previewOnly && c.sqlFile === OGS429_SQL_FILE && c.proposalSqlBeforePush);
    assert.ok(DATA_FIX_CONVERSIONS.includes(c));
    assert.equal(fieldOf(c.field.table, c.field.column), undefined);
    assert.equal(previewOnlyConversionOf("process_template_version", "code_key"), c);
    for (const q of [c.proposalSql, c.proposalSqlBeforePush!]) {
      assert.doesNotMatch(q, /\b(UPDATE|INSERT|DELETE|ALTER|DROP)\b/i);
      assert.ok(norm(q).includes(norm(OGS429_VALUES)));
    }
    assert.ok(norm(c.proposalSql).includes(norm(`WHERE ${OGS429_WHERE}`)));
    assert.doesNotMatch(c.proposalSqlBeforePush!, /code_key"|"source"/);
  }
});

test("OGS-431: file SQL chỉ có đúng 4 câu ghi (2 cấu hình cột Client, thêm cột Brand FIN, thêm Brand vào lựa chọn cột) — mục xem trước khớp, chỉ đọc", async () => {
  const m = await import("./data-fix-ogs431");
  const { finBrandColumn, FIN_DEFAULT_COLUMN_IDS } = await import("../working-files/fin-working-file-model");
  const code = readFileSync(path.join(process.cwd(), m.OGS431_SQL_FILE), "utf8").replace(/^--.*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  // Không tự mở / đóng transaction, không xoá / đổi cấu trúc, không đụng link (office_working_file / customer_working_link) hay khu HR.
  assert.doesNotMatch(code, /\b(ALTER|DROP|DELETE|TRUNCATE|BEGIN|COMMIT|ROLLBACK)\b/i);
  assert.doesNotMatch(code, /"office_working_file"|"customer_working_link"\s/);
  assert.doesNotMatch(code, /'HR'/);
  assert.doesNotMatch(code, /^\s*\\/m);
  assert.equal(norm(code), norm([m.OGS431_URL_UPDATE, m.OGS431_CREATED_UPDATE, m.OGS431_BRAND_INSERT, m.OGS431_PREF_UPDATE].join("\n")));
  // Cột Brand tạo ra trùng code (finBrandColumn) và đứng thứ 2 trong 7 cột mặc định.
  const col = finBrandColumn();
  assert.ok(m.OGS431_BRAND_INSERT.includes(`('${col.id}', 'FINANCE', '${col.key}', '${col.name}', '${col.type}', ${col.position}, false, '[]'::jsonb,`));
  assert.equal(FIN_DEFAULT_COLUMN_IDS[1], col.id);
  // File 1 thêm giá trị enum (transaction riêng, chạy trước theo tên file).
  const enumFile = "prisma/sql/2026-12-31-ogs431-1-enum-brand.sql";
  assert.ok(enumFile < m.OGS431_SQL_FILE);
  const enumCode = readFileSync(path.join(process.cwd(), enumFile), "utf8").replace(/^--.*$/gm, "");
  assert.equal(norm(enumCode), `ALTER TYPE "CustomerWorkingLinkColumnType" ADD VALUE IF NOT EXISTS 'BRAND';`);

  assert.deepEqual(
    m.OGS431_CONVERSIONS.map((c) => `${c.field.table}.${c.field.column}`),
    ["customer_working_link_column.hidden", "customer_working_link_column.name", "office_working_file_column.name", "office_working_file_column_pref.visible"],
  );
  for (const c of m.OGS431_CONVERSIONS) {
    assert.ok(c.previewOnly && c.sqlFile === m.OGS431_SQL_FILE && c.ticket === "OGS-431");
    assert.ok(DATA_FIX_CONVERSIONS.includes(c));
    assert.equal(fieldOf(c.field.table, c.field.column), undefined);
    assert.doesNotMatch(c.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP)\b/i);
    assert.match(c.proposalSql, /WHERE /);
  }
  const [show, rename, brandCol, pref] = m.OGS431_CONVERSIONS;
  // Cùng điều kiện với từng câu UPDATE (file đã chạy → 0 dòng).
  assert.match(m.OGS431_URL_UPDATE, /WHERE "key" = 'url' AND "hidden" = true;$/);
  assert.match(m.OGS431_CREATED_UPDATE, /WHERE "key" = 'created_time' AND \("hidden" = true OR "name" = 'Created time'\);$/);
  assert.match(show.proposalSql, /WHERE c\."key" IN \('url', 'created_time'\) AND c\."hidden" = true/);
  assert.match(rename.proposalSql, /WHERE c\."key" = 'created_time' AND c\."name" = 'Created time'/);
  assert.match(m.OGS431_CREATED_UPDATE, /CASE WHEN "name" = 'Created time' THEN 'Created date' ELSE "name" END/);
  assert.match(brandCol.proposalSql, /NOT EXISTS/);
  assert.ok(norm(pref.proposalSql).includes(norm(`WHERE ${m.OGS431_PREF_WHERE}`)));
  assert.ok(norm(m.OGS431_PREF_UPDATE).includes(norm(m.OGS431_PREF_WHERE.replace(/p\./g, ""))));
  assert.ok(pref.proposalSql.includes(`(p."visible" || '["wfc_fin_brand"]'::jsonb)::text AS "new"`));
  assert.ok(m.OGS431_PREF_UPDATE.includes(`SET "visible" = "visible" || '["wfc_fin_brand"]'::jsonb`));
});

test("OGS-439: file SQL chỉ đổi mã khách thử «Abc» CUS001 → TEST-ABC theo id + tên + mã, không xoá gì, chặn khi mã mới đã có, ghi audit; mục xem trước cùng chốt, chỉ đọc", async () => {
  const m = await import("./data-fix-ogs439");
  const raw = readFileSync(path.join(process.cwd(), m.OGS439_SQL_FILE), "utf8");
  const code = raw.replace(/^\s*--.*$/gm, "").replace(/--[^\n']*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
  assert.doesNotMatch(code, /^\s*\\/m);
  assert.doesNotMatch(code, /\b(ALTER|DROP|TRUNCATE|DELETE)\b/i);
  assert.doesNotMatch(code, /Couple/i);
  // Chốt khách: câu chọn (FOR UPDATE) + câu đổi mã đều theo id + tên + mã cũ; đúng 1 câu UPDATE, chỉ cột mã (+ updatedAt).
  assert.equal(code.split(m.OGS439_TARGET_WHERE).length - 1, 2);
  assert.match(code, new RegExp(`v_cid\\s+constant text := '${m.OGS439_CUSTOMER_ID}';`));
  const updates = [...code.replace(/\bFOR UPDATE\b/g, "").matchAll(/\bUPDATE\b[^;]*;/g)].map((x) => norm(x[0]));
  assert.deepEqual(updates, [norm(`UPDATE "crm_customer" c SET "code" = '${m.OGS439_NEW_CODE}', "updatedAt" = CURRENT_TIMESTAMP WHERE ${m.OGS439_TARGET_WHERE};`)]);
  // Mã mới đã có ở khách khác → chặn trước câu đổi, audit "skipped" không ghi trùng; đổi xong → audit trước / sau.
  const takenAt = code.indexOf(`upper(btrim(o."code")) = 'TEST-ABC'`);
  assert.ok(takenAt > 0 && takenAt < code.indexOf(`UPDATE "crm_customer"`));
  assert.ok(m.OGS439_CODE_TAKEN.includes(`upper(btrim(o."code")) = 'TEST-ABC'`));
  assert.match(code, /'ogs439\.customer\.code\.skipped'[\s\S]*WHERE NOT EXISTS \(SELECT 1 FROM "audit_log" a WHERE a\."action" = 'ogs439\.customer\.code\.skipped' AND a\."entity_id" = v_cid\)/);
  assert.match(code, /'crm\.customer\.code\.change', 'crm_customer', v_cid,[\s\S]*'code', v_cust\."code"[\s\S]*'code', 'TEST-ABC'/);
  // Mục xem trước.
  assert.equal(m.OGS439_CONVERSIONS.length, 1);
  const [c] = m.OGS439_CONVERSIONS;
  assert.ok(c.previewOnly && c.sqlFile === m.OGS439_SQL_FILE);
  assert.ok(DATA_FIX_CONVERSIONS.includes(c));
  assert.equal(fieldOf("crm_customer", "code"), undefined);
  assert.equal(previewOnlyConversionOf("crm_customer", "code"), c);
  assert.ok(norm(c.proposalSql).includes(norm(`WHERE ${m.OGS439_TARGET_WHERE}`)));
  assert.ok(c.proposalSql.includes(m.OGS439_CODE_TAKEN));
  assert.ok(c.proposalSql.includes(`'${m.OGS439_NEW_CODE}'::text AS "new"`));
  assert.doesNotMatch(c.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP|TRUNCATE)\b/i);
});

test("OGS-446: file SQL chỉ thêm Sub-category tiền gửi + 4 câu UPDATE có điều kiện chặn làm lại, không xoá gì, mọi bước ghi audit; 4 mục xem trước cùng điều kiện, chỉ đọc", async () => {
  const m = await import("./data-fix-ogs446");
  const raw = readFileSync(path.join(process.cwd(), m.OGS446_SQL_FILE), "utf8");
  const code = raw.replace(/^\s*--.*$/gm, "").replace(/--[^\n']*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim();
  const flat = norm(code);
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
  assert.doesNotMatch(code, /^\s*\\/m);
  assert.doesNotMatch(code, /\b(ALTER|DROP|TRUNCATE|DELETE)\b/i);
  // Đúng 5 câu UPDATE: Payroll, khoản chi tiền gửi, hóa đơn 041, dự án, bộ đếm (ON CONFLICT DO UPDATE) — không bảng nào khác.
  const updates = [...code.replace(/\bFOR UPDATE\b/g, "").matchAll(/\bUPDATE\s+("?\w+"?)/g)].map((x) => x[1]);
  assert.deepEqual(updates, ['"fin_expense_sub_category"', '"fin_expense"', '"fin_invoice"', '"space_project"', "SET"]);
  // Chuỗi điều kiện của từng câu = đúng chuỗi của mục xem trước.
  for (const where of [m.OGS446_PAYROLL_WHERE, m.OGS446_DEPOSIT_TARGET, m.OGS446_DEPOSIT_WHERE, m.OGS446_INVOICE_WHERE, m.OGS446_PROJECT_WHERE]) {
    assert.ok(flat.includes(norm(where)), where);
  }
  // Payroll: thuế nộp thay không bao giờ được bật Ghi P&L.
  assert.ok(m.OGS446_PAYROLL_WHERE.includes(`NOT IN ('3335', '3331', '242', '1281')`));
  assert.match(flat, /SET "in_pnl" = true/);
  // Tiền gửi: thêm Sub-category G&A TK 1281 Ghi P&L = Không, chạy lại không trùng.
  assert.match(flat, /SELECT 'finsub_ga_10', 'fincat_ga', 'Tiền gửi \/ Đầu tư', '1281', false, true, 10/);
  assert.match(flat, /ON CONFLICT DO NOTHING/);
  assert.match(flat, /"sub_category_id" IS DISTINCT FROM target\."id"/);
  // 041: chỉ đổi loại, không đụng lần thu.
  assert.match(flat, /SET "revenue_type" = 'REVENUE'/);
  assert.doesNotMatch(code, /fin_invoice_leg|fin_bank_match|fin_bank_transaction/);
  // Dự án: chọn theo id + mã cũ (câu chọn FOR UPDATE + câu đổi), chặn khi PRJ016 đã có dự án khác, bộ đếm chỉ tăng.
  assert.equal(flat.split(norm(m.OGS446_PROJECT_WHERE)).length - 1, 2);
  assert.match(code, new RegExp(`v_pid\\s+constant text := '${m.OGS446_PROJECT_ID}';`));
  const takenAt = code.indexOf(`upper(btrim(o."projectCode")) = 'PRJ016'`);
  assert.ok(takenAt > 0 && takenAt < code.indexOf(`UPDATE "space_project"`));
  assert.ok(m.OGS446_PROJECT_CODE_TAKEN.includes(`upper(btrim(o."projectCode")) = 'PRJ016'`));
  assert.match(flat, /"value" = GREATEST\("crm_code_counter"\."value", EXCLUDED\."value"\)/);
  assert.match(code, /'ogs446\.project\.code\.skipped'[\s\S]*WHERE NOT EXISTS \(SELECT 1 FROM "audit_log" a WHERE a\."action" = 'ogs446\.project\.code\.skipped' AND a\."entity_id" = v_pid\)/);
  // Audit: mỗi bước có 1 câu ghi audit_log.
  for (const action of ["fin.expense_sub_category.in_pnl", "fin.expense.sub_category.change", "fin.invoice.revenue_type.change", "space_project.code.change"]) {
    assert.ok(code.includes(`'${action}'`), action);
  }
  // Mục xem trước.
  assert.equal(m.OGS446_CONVERSIONS.length, 4);
  const [payroll, deposit, invoice, project] = m.OGS446_CONVERSIONS;
  for (const c of m.OGS446_CONVERSIONS) {
    assert.ok(c.previewOnly && c.sqlFile === m.OGS446_SQL_FILE && c.ticket === "OGS-446");
    assert.ok(DATA_FIX_CONVERSIONS.includes(c));
    assert.doesNotMatch(c.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP|TRUNCATE)\b/i);
    for (const col of ["id", "code", "old", "new", "note"]) assert.ok(c.proposalSql.includes(`AS "${col}"`), `${c.key} thiếu cột ${col}`);
  }
  assert.ok(norm(payroll.proposalSql).includes(norm(`WHERE ${m.OGS446_PAYROLL_WHERE}`)));
  assert.ok(norm(deposit.proposalSql).includes(norm(`WHERE ${m.OGS446_DEPOSIT_WHERE}`)));
  assert.ok(deposit.proposalSql.includes(m.OGS446_DEPOSIT_TARGET));
  assert.ok(norm(invoice.proposalSql).includes(norm(`WHERE ${m.OGS446_INVOICE_WHERE}`)));
  assert.ok(norm(project.proposalSql).includes(norm(`WHERE ${m.OGS446_PROJECT_WHERE}`)));
  assert.ok(project.proposalSql.includes(m.OGS446_PROJECT_CODE_TAKEN));
  for (const [t, c] of [["fin_expense_sub_category", "in_pnl"], ["fin_expense", "sub_category_id"], ["space_project", "projectCode"]] as const) {
    assert.equal(fieldOf(t, c), undefined);
    assert.ok(previewOnlyConversionOf(t, c)?.ticket === "OGS-446");
  }
});

test("OGS-448: file SQL chỉ bỏ cờ «không lên P&L» của khoản chi Payroll (1 câu UPDATE, có chặn làm lại, ghi audit trước / sau, không xoá); mục xem trước cùng điều kiện, chỉ đọc", async () => {
  const m = await import("./data-fix-ogs448");
  const sheet04 = await import("@/lib/finance/expense-sheet04-model");
  const raw = readFileSync(path.join(process.cwd(), m.OGS448_SQL_FILE), "utf8");
  const code = raw.replace(/^\s*--.*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim();
  const flat = norm(code);
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
  assert.doesNotMatch(code, /^\s*\\/m);
  assert.doesNotMatch(code, /\b(ALTER|DROP|TRUNCATE|DELETE)\b/i);
  // Đúng 1 câu UPDATE, chỉ bảng fin_expense, chỉ cột exclude_from_pnl (+ updatedAt).
  assert.deepEqual([...code.matchAll(/\bUPDATE\s+("?\w+"?)/g)].map((x) => x[1]), ['"fin_expense"']);
  assert.match(flat, /SET "exclude_from_pnl" = false, "updatedAt" = CURRENT_TIMESTAMP FROM old WHERE e\."id" = old\."id" AND e\."exclude_from_pnl" = true/);
  // Điều kiện chọn dòng = đúng chuỗi của mục xem trước; chỉ Category Payroll, có chặn làm lại.
  assert.ok(flat.includes(norm(`WHERE ${m.OGS448_WHERE}`)));
  assert.ok(m.OGS448_WHERE.startsWith(`e."category_id" = 'fincat_payroll' AND e."exclude_from_pnl" = true`));
  // Cùng luật bộ nhập: override được bỏ cờ = 334 / 3383; thuế nộp thay + tiền gửi giữ cờ.
  assert.ok(m.OGS448_WHERE.includes(`IN ('', ${sheet04.PAYROLL_PNL_OVERRIDE_ACCOUNTS.map((a) => `'${a}'`).join(", ")})`));
  assert.ok(m.OGS448_WHERE.includes(`IN (${[...sheet04.WITHHOLDING_TAX_ACCOUNTS, "1281"].map((a) => `'${a}'`).join(", ")})`));
  // Audit: trước (cờ = true, mã, ngày, số tiền, CC, duyệt) / sau (cờ = false).
  assert.ok(code.includes(`'fin.expense.exclude_from_pnl'`));
  assert.match(flat, /'exclude_from_pnl', true\)/);
  assert.match(flat, /'ticket', 'OGS-448', 'exclude_from_pnl', false/);
  // Mục xem trước.
  assert.deepEqual(m.OGS448_CONVERSIONS.map((c) => c.key), [
    "ogs448-payroll-bo-co",
    "ogs448-payroll-thang-cc",
    "ogs448-con-ngoai-pnl",
    "ogs448-tien-gui-thang11",
    "ogs448-tra-truoc-replus",
    "ogs448-tra-truoc-phan-mem",
    "ogs448-ga-2026-thang",
  ]);
  for (const c of m.OGS448_CONVERSIONS.slice(0, 3)) {
    assert.ok(c.previewOnly && c.sqlFile === m.OGS448_SQL_FILE && c.ticket === "OGS-448");
    assert.ok(DATA_FIX_CONVERSIONS.includes(c));
    assert.doesNotMatch(c.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP|TRUNCATE)\b/i);
    for (const col of ["id", "code", "old", "new", "note"]) assert.ok(c.proposalSql.includes(`AS "${col}"`), `${c.key} thiếu cột ${col}`);
    assert.ok(c.proposalSql.includes(m.OGS448_WHERE), c.key);
  }
  const [rows, grid] = m.OGS448_CONVERSIONS;
  assert.ok(norm(rows.proposalSql).includes(norm(`WHERE ${m.OGS448_WHERE}`)));
  // Bảng tháng × CC: đủ CC01–CC04, thiếu CC, chưa duyệt, ô FO sheet 08 / Chênh lệch để trống.
  for (const s of ["('CC01'), ('CC02'), ('CC03'), ('CC04')", "Thiếu CC", "Chưa duyệt", "'FO sheet 08: ____'", "'Chênh lệch: ____'", "Cả năm 2026"]) assert.ok(grid.proposalSql.includes(s), s);
  // Thiên An 18:29: sheet 04 chỉ có Payroll CC03 — ghi rõ trên dòng CC01 / CC04 và tiêu đề bảng.
  assert.ok(grid.proposalSql.includes(`WHEN g."cc" IN ('CC01', 'CC04') THEN 'Nguồn khác: ${m.OGS448_SOURCE_NOTE}'`));
  assert.doesNotMatch(m.OGS448_SOURCE_NOTE, /'/);
  assert.match(grid.title, /chỉ có Payroll CC03/);
  assert.equal(fieldOf("fin_expense", "exclude_from_pnl"), undefined);
  assert.equal(previewOnlyConversionOf("fin_expense", "exclude_from_pnl"), rows);
});

test("OGS-448: file SQL thứ 2 chuyển đúng EXP-2026-0125 (chứng chỉ tiền gửi tháng 11) sang «Tiền gửi / Đầu tư» 1281, có chặn làm lại, ghi audit, không xoá; mục xem trước cùng điều kiện", async () => {
  const m = await import("./data-fix-ogs448");
  const raw = readFileSync(path.join(process.cwd(), m.OGS448_DEPOSIT_SQL_FILE), "utf8");
  const code = raw.replace(/^\s*--.*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim();
  const flat = norm(code);
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
  assert.doesNotMatch(code, /^\s*\\/m);
  assert.doesNotMatch(code, /\b(ALTER|DROP|TRUNCATE|DELETE)\b/i);
  assert.deepEqual([...code.matchAll(/\bUPDATE\s+("?\w+"?)/g)].map((x) => x[1]), ['"fin_expense"']);
  assert.match(flat, /SET "category_id" = target\."category_id", "sub_category_id" = target\."id", "updatedAt" = CURRENT_TIMESTAMP/);
  assert.ok(flat.includes(norm(m.OGS448_DEPOSIT_TARGET)));
  assert.ok(flat.includes(norm(`WHERE ${m.OGS448_DEPOSIT_WHERE}`)));
  assert.match(flat, /"sub_category_id" IS DISTINCT FROM target\."id"/);
  assert.ok(m.OGS448_DEPOSIT_WHERE.startsWith(`e."code" = 'EXP-2026-0125'`));
  assert.ok(m.OGS448_DEPOSIT_TARGET.includes(`btrim(t."account_code") = '1281'`));
  assert.ok(code.includes(`'fin.expense.sub_category.change'`));
  assert.match(flat, /'ticket', 'OGS-448', 'code', c\."code"/);
  const dep = m.OGS448_CONVERSIONS[3];
  assert.ok(dep.previewOnly && dep.sqlFile === m.OGS448_DEPOSIT_SQL_FILE && dep.ticket === "OGS-448");
  assert.ok(DATA_FIX_CONVERSIONS.includes(dep));
  assert.doesNotMatch(dep.proposalSql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP|TRUNCATE)\b/i);
  for (const col of ["id", "code", "old", "new", "note"]) assert.ok(dep.proposalSql.includes(`AS "${col}"`), `thiếu cột ${col}`);
  assert.ok(norm(dep.proposalSql).includes(norm(`WHERE ${m.OGS448_DEPOSIT_WHERE}`)));
  assert.ok(dep.proposalSql.includes(m.OGS448_DEPOSIT_TARGET));
});

test("OGS-448 (phân bổ chi phí trả trước): file SQL thứ 3 chỉ gắn lịch 36 tháng từ 10/2026 cho EXP-2026-0103 Replus, có chặn làm lại, ghi audit, không xoá; mục xem trước cùng điều kiện, có câu trước db push", async () => {
  const m = await import("./data-fix-ogs448");
  const raw = readFileSync(path.join(process.cwd(), m.OGS448_PREPAID_SQL_FILE), "utf8");
  const code = raw.replace(/^\s*--.*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim();
  const flat = norm(code);
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
  assert.doesNotMatch(code, /^\s*\\/m);
  assert.doesNotMatch(code, /\b(ALTER|DROP|TRUNCATE|DELETE)\b/i);
  assert.deepEqual([...code.matchAll(/\bUPDATE\s+("?\w+"?)/g)].map((x) => x[1]), ['"fin_expense"']);
  assert.match(flat, /SET "prepaid_months" = 36, "prepaid_start_month" = '2026-10', "updatedAt" = CURRENT_TIMESTAMP FROM old WHERE e\."id" = old\."id"/);
  assert.ok(flat.includes(norm(`WHERE ${m.OGS448_PREPAID_WHERE} AND e."prepaid_months" IS NULL`)));
  assert.equal(m.OGS448_PREPAID_MONTHS, 36);
  assert.equal(m.OGS448_PREPAID_START, "2026-10");
  assert.ok(code.includes(`'fin.expense.prepaid.set'`));
  assert.match(flat, /'ticket', 'OGS-448', 'prepaid_months', 36, 'prepaid_start_month', '2026-10'/);
  const replus = m.OGS448_CONVERSIONS[4];
  assert.ok(replus.previewOnly && replus.sqlFile === m.OGS448_PREPAID_SQL_FILE && replus.ticket === "OGS-448");
  assert.ok(DATA_FIX_CONVERSIONS.includes(replus));
  for (const sql of [replus.proposalSql, replus.proposalSqlBeforePush!]) {
    assert.doesNotMatch(sql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP|TRUNCATE)\b/i);
    for (const col of ["id", "code", "old", "new", "note"]) assert.ok(sql.includes(`AS "${col}"`), `thiếu cột ${col}`);
  }
  assert.ok(norm(replus.proposalSql).includes(norm(`WHERE ${m.OGS448_PREPAID_WHERE} AND e."prepaid_months" IS NULL`)));
  // Trước db push: không đọc cột mới.
  assert.doesNotMatch(replus.proposalSqlBeforePush!, /prepaid_/);
  assert.equal(previewOnlyConversionOf("fin_expense", "prepaid_months"), replus);
});

test("OGS-448 (spec v3): file SQL thứ 4 gắn lịch phân bổ cho đúng 3 khoản phần mềm (0003 Esign 36 tháng, 0004 Misa 24, 0007 AMIS 24, từ 01/2026), chặn làm lại + số tiền lệch, ghi audit, không xoá; mục xem trước cùng bảng, có CHẶN, bảng G&A 2026", async () => {
  const m = await import("./data-fix-ogs448");
  const raw = readFileSync(path.join(process.cwd(), m.OGS448_SOFTWARE_SQL_FILE), "utf8");
  const code = raw.replace(/^\s*--.*$/gm, "");
  const norm = (s: string) => s.replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")").trim();
  const flat = norm(code);
  // Tên file xếp sau các file OGS-448 đã có (file đã chạy không sửa).
  for (const f of [m.OGS448_SQL_FILE, m.OGS448_DEPOSIT_SQL_FILE, m.OGS448_PREPAID_SQL_FILE]) assert.ok(m.OGS448_SOFTWARE_SQL_FILE > f, f);
  assert.doesNotMatch(code, /^\s*(BEGIN|COMMIT|ROLLBACK)\s*;/im);
  assert.doesNotMatch(code, /^\s*\\/m);
  assert.doesNotMatch(code, /\b(ALTER|DROP|TRUNCATE|DELETE)\b/i);
  assert.deepEqual([...code.matchAll(/\bUPDATE\s+("?\w+"?)/g)].map((x) => x[1]), ['"fin_expense"']);
  // Đúng 3 khoản, đúng số tiền chưa VAT / số tháng / tháng đầu của bảng FO.
  assert.deepEqual(
    m.OGS448_SOFTWARE_PLANS.map((p) => [p.code, p.amount, p.months, p.startMonth]),
    [
      ["EXP-2026-0003", 2_485_000, 36, "2026-01"],
      ["EXP-2026-0004", 1_450_000, 24, "2026-01"],
      ["EXP-2026-0007", 240_000, 24, "2026-01"],
    ],
  );
  const values = [...code.matchAll(/\('(EXP-[\d-]+)', (\d+), (\d+), '(\d{4}-\d{2})'\)/g)].map((x) => [x[1], Number(x[2]), Number(x[3]), x[4]]);
  assert.deepEqual(values, m.OGS448_SOFTWARE_PLANS.map((p) => [p.code, p.amount, p.months, p.startMonth]));
  // Số tiền lệch → bỏ qua; chặn làm lại (chỉ khoản chưa có lịch).
  assert.match(flat, /WHERE e\."amountExVat" = p\."amount" AND e\."prepaid_months" IS NULL AND e\."prepaid_start_month" IS NULL/);
  assert.match(flat, /SET "prepaid_months" = old\."new_months", "prepaid_start_month" = old\."new_start_month", "updatedAt" = CURRENT_TIMESTAMP FROM old WHERE e\."id" = old\."id" AND e\."prepaid_months" IS NULL/);
  assert.ok(code.includes(`'fin.expense.prepaid.set'`));
  assert.match(flat, /'prepaid_months', c\."prepaid_months", 'prepaid_start_month', c\."prepaid_start_month"\)/);
  assert.match(flat, /'ticket', 'OGS-448', 'prepaid_months', c\."new_months", 'prepaid_start_month', c\."new_start_month"/);
  // Mục xem trước.
  const [sw, ga] = m.OGS448_CONVERSIONS.slice(5);
  for (const c of [sw, ga]) {
    assert.ok(c.previewOnly && c.sqlFile === m.OGS448_SOFTWARE_SQL_FILE && c.ticket === "OGS-448");
    assert.ok(DATA_FIX_CONVERSIONS.includes(c));
    for (const sql of [c.proposalSql, c.proposalSqlBeforePush!]) {
      assert.doesNotMatch(sql, /\b(UPDATE|INSERT|DELETE|ALTER|DROP|TRUNCATE)\b/i);
      for (const col of ["id", "code", "old", "new", "note"]) assert.ok(sql.includes(`AS "${col}"`), `${c.key} thiếu cột ${col}`);
      assert.ok(sql.includes("fin_period_lock"), `${c.key} phải báo kỳ đã khoá`);
    }
    assert.doesNotMatch(c.proposalSqlBeforePush!, /prepaid_/);
  }
  assert.ok(sw.proposalSql.includes(m.ogs448PlanValues(m.OGS448_SOFTWARE_PLANS)));
  for (const s of ["CHẶN: không tìm thấy khoản chi", "CHẶN: số tiền chưa VAT"]) assert.ok(sw.proposalSql.includes(s), s);
  // Bảng G&A: đủ 4 khoản, so FO từng tháng và cả năm ±12.
  assert.deepEqual(m.OGS448_ALL_PREPAID_PLANS.map((p) => p.code), ["EXP-2026-0103", "EXP-2026-0003", "EXP-2026-0004", "EXP-2026-0007"]);
  assert.ok(ga.proposalSql.includes(m.ogs448PlanValues(m.OGS448_ALL_PREPAID_PLANS)));
  for (const s of ["139444", "702778", "66095364", "<= 12", "G&A cả năm 2026"]) assert.ok(ga.proposalSql.includes(s), s);
  assert.equal(previewOnlyConversionOf("fin_expense", "prepaid_start_month"), sw);
});
