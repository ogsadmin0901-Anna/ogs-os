import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// OGS-444 — CEO xoá hẳn khách kèm dữ liệu phụ: nối nút ⋯ Xoá ở tab CEO > Danh mục khách hàng, cổng quyền máy chủ, và 2 file SQL tay xoá khách
// thử "Abc" (bản chạy thử chỉ đếm + bản xoá).

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");
const code = (sql: string) => sql.replace(/--[^\n]*/g, "");
const doBlock = (sql: string) => {
  const start = sql.indexOf("DO $ogs444$");
  const end = sql.indexOf("$ogs444$;", start + 12);
  assert.ok(start >= 0 && end > start, "có khối DO $ogs444$");
  return sql.slice(start, end + "$ogs444$;".length);
};

const PREVIEW = "prisma/sql/manual/2027-01-02-ogs444-0-abc-chay-thu.sql";
const APPLY = "prisma/sql/manual/2027-01-02-ogs444-1-abc-xoa.sql";

test("AC6: bản chạy thử chỉ đếm — transaction READ ONLY, ROLLBACK, khối kiểm chạy với c_apply = false", () => {
  const sql = read(PREVIEW);
  const body = code(sql);
  assert.match(body, /^\s*BEGIN TRANSACTION READ ONLY;/m);
  assert.match(body, /ROLLBACK;\s*$/);
  assert.doesNotMatch(body, /\bCOMMIT\b/);
  assert.match(doBlock(sql), /c_apply constant boolean := false;/);
  // Ngoài khối DO (chỉ ghi khi c_apply): không có lệnh ghi nào.
  const outside = body.replace(doBlock(body), "");
  assert.doesNotMatch(outside, /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/i);
});

test("AC6: bản xoá dùng ĐÚNG khối kiểm của bản chạy thử, chỉ khác c_apply; có BEGIN / COMMIT", () => {
  const preview = doBlock(read(PREVIEW));
  const apply = doBlock(read(APPLY));
  assert.equal(apply.replace("c_apply constant boolean := true;", "c_apply constant boolean := false;"), preview);
  const body = code(read(APPLY));
  assert.match(body, /^\s*BEGIN;/m);
  assert.match(body, /COMMIT;\s*$/);
  // Bị chặn / chạy thử → RETURN trước mọi lệnh xoá.
  const blk = code(apply);
  const firstDelete = blk.indexOf("DELETE FROM");
  assert.ok(blk.lastIndexOf("RETURN;", firstDelete) > blk.indexOf("IF NOT c_apply THEN"), "chạy thử dừng trước lệnh xoá");
  assert.ok(blk.indexOf("BỊ CHẶN") < firstDelete);
  assert.match(blk, /INSERT INTO "audit_log"[\s\S]*'crm\.customer\.delete'/);
  assert.match(blk, /IF v_n <> 1 THEN\s*RAISE EXCEPTION/);
});

test("AC6 / AC2: chỉ nhận đúng id + tên Abc (mã CUS001 hoặc TEST-ABC) — không bao giờ tìm theo mã; nhãn theo khách sở hữu", () => {
  for (const file of [PREVIEW, APPLY]) {
    const body = code(read(file));
    // Mọi chỗ nhắc mã đều đi cùng id + tên trên cùng dòng (trừ dòng liệt kê khách cùng mã để đối chiếu ở bản chạy thử).
    for (const line of body.split("\n").filter((l) => /CUS001|TEST-ABC/.test(l))) {
      // Dòng đối chiếu khách cùng mã, mẫu lọc / tham số của query_to_xml (mẫu có id + tên + mã), câu NOTICE.
      if (/upper\(btrim\(coalesce\(c\."code"/.test(line) || /%L, %L/.test(line) || /RAISE NOTICE/.test(line)) continue;
      if (/'s105k7giumnohmn3c8530wf4', 'Abc', 'CUS001', 'TEST-ABC'/.test(line)) continue;
      assert.match(line, /s105k7giumnohmn3c8530wf4/, `${file}: ${line.trim()}`);
      assert.match(line, /btrim\(c\."name"\) = 'Abc'/, `${file}: ${line.trim()}`);
    }
    assert.doesNotMatch(body, /'asdasa'/, "không tìm nhãn theo tên");
    assert.match(body, /"customer_brand" b\s+WHERE b\."customer_id" = v_id/);
  }
  // Lệnh xoá khách cuối cùng ghi cứng id + tên + 2 mã.
  assert.match(
    code(read(APPLY)),
    /DELETE FROM "crm_customer" c\s+WHERE c\."id" = 's105k7giumnohmn3c8530wf4' AND btrim\(c\."name"\) = 'Abc' AND c\."code" IN \('CUS001', 'TEST-ABC'\);/,
  );
});

test("2 file nằm ở prisma/sql/manual (phát hành không tự chạy — người chạy sau khi Anna duyệt bản chạy thử)", () => {
  for (const file of [PREVIEW, APPLY]) assert.ok(file.startsWith("prisma/sql/manual/"));
  assert.match(read(APPLY), /SAU KHI Anna duyệt kết quả bản chạy thử/);
});

test("AC4: máy chủ kiểm quyền CEO V6.3 TRƯỚC khi đọc khách ở cả xem trước lẫn xoá kèm; action gọi đúng hàm", () => {
  const server = read("src/lib/crm/client-delete-server.ts");
  for (const fn of ["previewCustomerPurgeAsCeo", "purgeCustomerAsCeo"]) {
    const body = server.slice(server.indexOf(`export async function ${fn}`));
    const lines = body.split("\n").slice(1, 3).join("\n");
    assert.match(lines, /await assertClientDelete\(session\);/, fn);
  }
  // Xoá thật: khoá dòng + đếm lại trong transaction, còn mục chặn → không xoá.
  const purge = server.slice(server.indexOf("export async function purgeCustomerAsCeo"));
  assert.ok(purge.indexOf("FOR UPDATE") < purge.indexOf("ceoPurgePlan(await countCustomerPurge(tx"));
  assert.ok(purge.indexOf('if (!plan.canDelete) return { status: "blocked"') < purge.indexOf("tx.crmCustomer.delete"));
  assert.match(purge, /action: "crm\.customer\.delete"[\s\S]*mode: "ceo_purge"/);
  const actions = read("src/actions/crm.ts");
  assert.match(actions, /export async function previewCustomerPurge\(id: string\)[\s\S]*?previewCustomerPurgeAsCeo\(session, id\)/);
  assert.match(actions, /export async function purgeCustomer\(id: string\)[\s\S]*?purgeCustomerAsCeo\(session, id\)/);
});

test("AC1 / AC4: tab CEO > Danh mục khách hàng — nút ⋯ Xoá chỉ khi canDeleteClients, xoá xong làm mới danh sách", () => {
  const tab = read("src/components/ceo/ceo-clients-tab.tsx");
  assert.match(tab, /canDeleteClients\(session\)/);
  assert.match(tab, /<CeoClientsView [^>]*canDelete=\{canDelete\}/);
  assert.match(read("src/components/ceo/ceo-clients-view.tsx"), /canDelete=\{canDelete\}/);
  const table = read("src/components/ceo/ceo-clients-table.tsx");
  assert.match(table, /canDelete = false/);
  assert.match(table, /\{canDelete && \(\s*\/\/[^\n]*\n\s*<td[^>]*onClick=\{\(e\) => e\.stopPropagation\(\)\}/);
  assert.match(table, /<CustomerPurgeFlow[\s\S]*?router\.refresh\(\)/);
  const flow = read("src/components/clients/client-delete-flow.tsx");
  const purgeFlow = flow.slice(flow.indexOf("export function CustomerPurgeFlow"));
  assert.match(purgeFlow, /previewCustomerPurge\(targetId\)/);
  assert.match(purgeFlow, /actionDisabled=\{!preview \|\| blocked\}/, "còn mục chặn / chưa xem trước → khoá nút Xoá hẳn");
  assert.match(purgeFlow, /purgeCustomer\(target\.id\)/);
});
