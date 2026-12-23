import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReferenceFile, type ReferenceContext } from "@/lib/import/customer-import-model";
import { fileIssueOf, FILE_ISSUE_KEYS, firstEntryView, planFirstImport, sourceStatus, templateCsv, FIRST_IMPORT_SOURCES, TEMPLATE_HEADERS } from "@/lib/import/first-import-model";
import { REFERENCE_COLUMNS } from "@/lib/import/sales-reference-model";

// OGS-206 — Nhập dữ liệu lần đầu (Khách hàng): xét từng dòng, dòng lệch không chặn lô, chỉ dòng hợp lệ được nhập.

const ctx: ReferenceContext = {
  customers: [
    { id: "os-1", code: "CUS101", name: "Khách Cũ Một" },
    { id: "os-2", code: "CUS102", name: "Khách Cũ Hai" },
  ],
  users: [
    { id: "u-trang", username: "trang.nguyen", name: "Nguyễn Thu Trang", isMember: true },
    { id: "u-ngoai", username: "ngoai.space", name: "Người Ngoài", isMember: false },
  ],
  industries: [{ id: "ind-1", name: "Fashion", active: true }],
  leadSources: [{ id: "src-1", name: "Giới thiệu", active: true }],
};

const HEADER = "Customer_ID,Tên khách hàng,Ngành / Industry,Phụ trách / Account Owner,Đầu mối KH / Client contact,Nguồn deal / Deal Source";
const csv = (lines: string[]) => new TextEncoder().encode([HEADER, ...lines].join("\n"));
const rowsOf = (lines: string[]) => {
  const r = parseReferenceFile("SALES.csv", csv(lines));
  assert.equal(r.error, null, JSON.stringify(r.error));
  return r.rows!;
};

test("AC5: 10 dòng — 2 trùng khách đã có + 1 thiếu ô bắt buộc → 7 hợp lệ, 3 lệch kèm lý do", () => {
  const rows = rowsOf([
    "CUS001,Khách A,Fashion,Thu Trang,Chị A,Giới thiệu",
    "CUS002,Khách B,,,,",
    "CUS003,Khách C,,,,",
    "CUS101,Khách trùng mã,,,,",
    "CUS004,Khách Cũ Hai,,,,",
    "CUS005,,,,,",
    "CUS006,Khách F,,,,",
    "CUS007,Khách G,,,,",
    "CUS008,Khách H,,,,",
    "CUS009,Khách I,,,,",
  ]);
  const plan = planFirstImport(rows, ctx);
  assert.deepEqual(plan.totals, { rows: 10, valid: 7, invalid: 3 });
  const bad = plan.entries.filter((e) => !e.valid);
  assert.deepEqual(bad.map((e) => [e.code, e.reasons.map((r) => `${r.kind}:${r.key}`)]), [
    ["CUS101", ["duplicate:dupCode"]],
    ["CUS004", ["duplicate:dupName"]],
    ["CUS005", ["missing:missingName"]],
  ]);
  assert.ok(plan.entries.filter((e) => e.valid).every((e) => e.data && e.data.code === e.code));
  const a = plan.entries[0];
  assert.deepEqual(a.data, { code: "CUS001", name: "Khách A", industryId: "ind-1", ownerId: "u-trang", leadSourceId: "src-1", contactName: "Chị A" });
  assert.equal(a.owner, "Nguyễn Thu Trang");
  // Dòng lệch không mang dữ liệu ghi → không bao giờ chạm khách cũ.
  assert.ok(bad.every((e) => e.data === null));
});

test("sai định dạng: mã sai dạng, Phụ trách không ghép được / ngoài space, Nguồn không có trong danh mục", () => {
  const plan = planFirstImport(
    rowsOf(["KH01,Khách X,,,,", "CUS010,Khách Y,,Không Ai,,", "CUS011,Khách Z,,ngoai.space,,", "CUS012,Khách W,,,,Nguồn lạ", ",Thiếu mã,,,,"]),
    ctx,
  );
  assert.deepEqual(plan.entries.map((e) => e.reasons.map((r) => r.key)), [["badCode"], ["ownerNotFound"], ["ownerNotMember"], ["sourceNotFound"], ["missingCode"]]);
  assert.ok(plan.entries.every((e) => !e.valid));
});

test("khách trùng trong cùng file: dòng sau là dòng lệch (trùng mã hoặc trùng tên)", () => {
  const plan = planFirstImport(rowsOf(["CUS020,Khách Một,,,,", "CUS020,Khách Một Khác,,,,", "CUS021,khách một,,,,"]), ctx);
  assert.deepEqual(plan.entries.map((e) => e.valid), [true, false, false]);
  assert.deepEqual(plan.entries[1].reasons, [{ kind: "duplicateFile", key: "dupFile", vars: { row: 2 } }]);
  assert.deepEqual(plan.entries[2].reasons, [{ kind: "duplicateFile", key: "dupFile", vars: { row: 2 } }]);
});

test("firstEntryView bỏ dữ liệu ghi; file mẫu đúng cột OGS-92 và đọc lại được", () => {
  const plan = planFirstImport(rowsOf(["CUS030,Khách,,,,"]), ctx);
  assert.equal("data" in firstEntryView(plan.entries[0]), false);
  const tpl = parseReferenceFile("mau.csv", new TextEncoder().encode(templateCsv()));
  assert.equal(tpl.error, null);
  assert.deepEqual(tpl.rows, []);
  assert.deepEqual(TEMPLATE_HEADERS, REFERENCE_COLUMNS.map((c) => c.header));
});

test("lỗi file → mã câu của tab; file sai mẫu không đọc được", () => {
  assert.deepEqual(fileIssueOf({ key: "file.missingColumns", vars: { tab: "x", columns: "y" } }), { key: "fileMissingColumns", vars: { tab: "x", columns: "y" } });
  for (const k of ["type", "tooBig", "empty", "unreadable", "missingTab", "missingColumns", "tooManyRows"]) {
    assert.ok((FILE_ISSUE_KEYS as readonly string[]).includes(fileIssueOf({ key: `file.${k}` }).key), k);
  }
  const wrong = parseReferenceFile("sai.csv", new TextEncoder().encode("Cột A,Cột B\n1,2"));
  assert.equal(wrong.error?.key, "file.missingColumns");
});

test("bảng nguồn: 5 nguồn; chỉ SALES Master làm được, còn lại Chưa làm", () => {
  assert.equal(FIRST_IMPORT_SOURCES.length, 5);
  assert.equal(sourceStatus("salesMaster", { imported: false, pending: false }), "waiting");
  assert.equal(sourceStatus("salesMaster", { imported: false, pending: true }), "reconciled");
  assert.equal(sourceStatus("salesMaster", { imported: true, pending: false }), "imported");
  for (const s of FIRST_IMPORT_SOURCES.slice(1)) assert.equal(sourceStatus(s, { imported: true, pending: true }), "notStarted");
});
