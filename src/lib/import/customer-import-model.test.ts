import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { CI_MESSAGES, ciText } from "@/lib/import/customer-import-i18n";
import {
  CUSTOMER_IMPORT_MAX_BYTES,
  groupReferenceRows,
  matchOwner,
  parseReferenceFile,
  planReference,
  planSignature,
  type ReferenceContext,
  type ReferenceRow,
} from "@/lib/import/customer-import-model";
import { ERROR_LINES, referenceCsv, referenceXlsx, SAMPLE_LINES, type Line } from "@/lib/import/customer-import-fixtures";
import { escapeFormula, reconcileSheets, type CustomerBatchView, type ReferenceEntry } from "@/lib/import/customer-import-view";

// OGS-92 — phần thuần của màn Nhập khách: đọc tab / gom dòng dự án theo mã khách / xung đột / ghép Phụ trách + Nguồn / trùng OS →
// Bỏ qua / giới hạn file / thoát công thức trong báo cáo / đủ chữ 2 thứ tiếng.

export function fakeContext(): ReferenceContext {
  return {
    customers: [
      { id: "os-1", code: "CUS109", name: "Khách Cũ Mã 109" },
      { id: "os-2", code: "CUS900", name: "Bida Có Sẵn" },
    ],
    users: [
      { id: "u-trang", username: "trang.nguyen", name: "Nguyễn Thu Trang", isMember: true },
      { id: "u-minh", username: "minh.tran", name: "Trần Minh", isMember: true },
      { id: "u-lan1", username: "lan.nguyen", name: "Nguyễn Lan", isMember: true },
      { id: "u-lan2", username: "lan.pham", name: "Phạm Lan", isMember: true },
      { id: "u-ngoai", username: "ngoai.space", name: "Người Ngoài", isMember: false },
    ],
    industries: ["Fashion", "Mom & Baby", "Home & Living", "Electronics", "Food & Beverages", "Health & Wellness", "Toys & Hobbies",
      "Pet Care", "Books & Stationery", "Jewelry & Accessories", "Sports & Outdoor", "Home Appliances", "Home Improvement"]
      .map((name, i) => ({ id: `ind-${i}`, name, active: true })),
    leadSources: ["PMAX", "Giới thiệu", "Chủ động tiếp cận", "Facebook Ads", "Khác"].map((name, i) => ({ id: `src-${i}`, name, active: true })),
  };
}

const rowsOf = (lines: readonly Line[]): ReferenceRow[] => {
  const r = parseReferenceFile("SALES.xlsx", referenceXlsx(lines));
  assert.equal(r.error, null, JSON.stringify(r.error));
  return r.rows!;
};

test("AC2: tab mẫu 21 dòng dự án → 16 khách CUS001–CUS016, gộp đúng số dòng, phụ trách Thu Trang, nguồn đúng mục 6", () => {
  const rows = rowsOf(SAMPLE_LINES);
  assert.equal(rows.length, 21);
  const plan = planReference(rows, { ...fakeContext(), customers: [] });
  assert.deepEqual(plan.entries.map((e) => e.sourceCode), Array.from({ length: 16 }, (_, i) => `CUS${String(i + 1).padStart(3, "0")}`));
  const byCode = new Map(plan.entries.map((e) => [e.sourceCode, e]));
  assert.equal(byCode.get("CUS004")!.rowNumbers.length, 2);
  assert.equal(byCode.get("CUS006")!.rowNumbers.length, 3);
  assert.equal(byCode.get("CUS008")!.rowNumbers.length, 3);
  assert.ok(plan.entries.every((e) => e.action === "CREATE" && e.osCode === e.sourceCode), JSON.stringify(plan.entries.filter((e) => e.action !== "CREATE")));
  assert.ok(plan.entries.every((e) => e.owner.matched === "Nguyễn Thu Trang" && e.data!.ownerId === "u-trang"));
  assert.equal(byCode.get("CUS001")!.leadSource.matched, "Giới thiệu");
  assert.equal(byCode.get("CUS002")!.leadSource.matched, "Chủ động tiếp cận");
  assert.equal(byCode.get("CUS003")!.leadSource.matched, "Chủ động tiếp cận");
  for (let i = 4; i <= 16; i++) assert.equal(byCode.get(`CUS${String(i).padStart(3, "0")}`)!.leadSource.matched, "PMAX");
  assert.equal(byCode.get("CUS005")!.name, "Cafe Gu Ngon");
  assert.equal(byCode.get("CUS005")!.data!.contactName, "PMAX");
  assert.deepEqual(plan.totals, { rows: 21, customers: 16, create: 16, skip: 0, error: 0 });
});

test("File .csv (Google Sheets tải 1 tab) cho cùng kết quả với .xlsx", () => {
  const csv = parseReferenceFile("SALES - Customer & Deal Reference.csv", referenceCsv(SAMPLE_LINES));
  assert.equal(csv.error, null);
  const ctx = { ...fakeContext(), customers: [] };
  const a = planReference(csv.rows!, ctx);
  const b = planReference(rowsOf(SAMPLE_LINES), ctx);
  assert.deepEqual(a.entries.map((e) => [e.sourceCode, e.rowNumbers.length, e.action]), b.entries.map((e) => [e.sourceCode, e.rowNumbers.length, e.action]));
});

test("AC4: xung đột giữa các dòng cùng mã, phụ trách / nguồn không ghép được → Lỗi kèm lý do; trùng OS → Bỏ qua", () => {
  const plan = planReference(rowsOf(ERROR_LINES), fakeContext());
  const by = new Map(plan.entries.map((e) => [e.sourceCode, e]));
  const keys = (code: string) => by.get(code)!.reasons.map((r) => r.key);
  const action = (code: string) => by.get(code)!.action;
  assert.deepEqual(keys("CUS101"), ["conflict.contact"]);
  assert.deepEqual(keys("CUS102"), ["conflict.owner"]);
  assert.deepEqual(keys("CUS103"), ["conflict.source"]);
  assert.deepEqual(keys("CUS104"), ["conflict.name"]);
  assert.deepEqual(keys("CUS105"), ["owner.notFound"]);
  assert.deepEqual(keys("CUS106"), ["owner.ambiguous"]);
  assert.deepEqual(keys("CUS107"), ["owner.notMember"]);
  assert.deepEqual(keys("CUS108"), ["source.notFound"]);
  assert.deepEqual(keys("KH0009"), ["code.invalid"]);
  for (const c of ["CUS101", "CUS102", "CUS103", "CUS104", "CUS105", "CUS106", "CUS107", "CUS108", "KH0009"]) assert.equal(action(c), "ERROR", c);
  // Chỉ rõ cột + dòng khác nhau.
  assert.match(ciText("vi")("conflict.contact", by.get("CUS101")!.reasons[0].vars), /Đầu mối — dòng \d+ “A”, \d+ “B”/);
  // Trùng hồ sơ đã có → Bỏ qua, không phải Lỗi.
  assert.equal(action("CUS109"), "SKIP");
  assert.deepEqual(keys("CUS109"), ["skip.code"]);
  assert.equal(by.get("CUS109")!.duplicate, "CUS109 – Khách Cũ Mã 109");
  assert.equal(action("CUS110"), "SKIP");
  assert.deepEqual(keys("CUS110"), ["skip.name"]);
  assert.equal(action("CUS111"), "CREATE");
  assert.deepEqual(plan.totals, { rows: 16, customers: 12, create: 1, skip: 2, error: 9 });
});

test("Ghép Phụ trách: username, tên đầy đủ, tên gọi cuối họ tên; trùng nhiều người → ambiguous", () => {
  const users = fakeContext().users;
  assert.equal((matchOwner("trang.nguyen", users) as { user: { id: string } }).user.id, "u-trang");
  assert.equal((matchOwner("nguyễn thu  trang", users) as { user: { id: string } }).user.id, "u-trang");
  assert.equal((matchOwner("Thu Trang", users) as { user: { id: string } }).user.id, "u-trang");
  assert.equal(matchOwner("Lan", users).kind, "ambiguous");
  assert.equal(matchOwner("Trang Thu", users).kind, "notFound");
  assert.equal(matchOwner("Người Ngoài", users).kind, "notMember");
});

test("Gom dòng theo mã: giữ thứ tự xuất hiện, dòng trống mã thành nhóm riêng", () => {
  const r = (rowNumber: number, code: string): ReferenceRow => ({ rowNumber, code, name: "x", industry: "", owner: "", contact: "", source: "" });
  const g = groupReferenceRows([r(2, "CUS002"), r(3, "CUS001"), r(4, "CUS002"), r(5, ""), r(6, "")]);
  assert.deepEqual(g.map((x) => [x.code, x.rows.map((y) => y.rowNumber)]), [["CUS002", [2, 4]], ["CUS001", [3]], ["", [5]], ["", [6]]]);
});

test("AC4: file > 2 MB, > 500 dòng, sai đuôi, thiếu tab, thiếu cột → từ chối kèm lý do", () => {
  const big = new Uint8Array(CUSTOMER_IMPORT_MAX_BYTES + 1);
  assert.deepEqual(parseReferenceFile("a.xlsx", big).error, { key: "file.tooBig", vars: { max: 2 } });
  assert.equal(ciText("vi")("file.tooBig", { max: 2 }), "File quá 2 MB");
  const many: Line[] = Array.from({ length: 501 }, (_, i) => [`CUS${String(i + 1).padStart(3, "0")}`, "", `Khách ${i}`, "", "", "", "", "", ""]);
  const tooMany = parseReferenceFile("a.xlsx", referenceXlsx(many));
  assert.equal(tooMany.error?.key, "file.tooManyRows");
  assert.equal(ciText("vi")("file.tooManyRows", tooMany.error!.vars), "File quá 500 dòng (đang có 501 dòng)");
  assert.equal(parseReferenceFile("a.xlsx", referenceXlsx(many.slice(0, 500))).error, null);
  assert.equal(parseReferenceFile("a.pdf", new Uint8Array([1])).error?.key, "file.type");
  const noTab = parseReferenceFile("a.xlsx", referenceXlsx(SAMPLE_LINES, { sheetName: "Khác" }));
  assert.equal(noTab.error?.key, "file.missingTab");
  assert.match(ciText("vi")("file.missingTab", noTab.error!.vars), /Customer & Deal Reference/);
  const noCol = parseReferenceFile("a.xlsx", referenceXlsx(SAMPLE_LINES, { header: ["Mã", "Project_ID", "Tên khách hàng"] }));
  assert.equal(noCol.error?.key, "file.missingColumns");
  assert.match(String(noCol.error!.vars!.columns), /Customer_ID/);
  assert.equal(parseReferenceFile("a.xlsx", new Uint8Array([1, 2, 3])).error?.key, "file.unreadable");
});

test("Cùng file + cùng dữ liệu OS → cùng chuỗi kết quả; OS đổi (thêm khách trùng) → chuỗi khác", () => {
  const rows = rowsOf(SAMPLE_LINES);
  const ctx = { ...fakeContext(), customers: [] };
  assert.equal(planSignature(planReference(rows, ctx)), planSignature(planReference(rowsOf(SAMPLE_LINES), structuredClone(ctx))));
  const changed = { ...ctx, customers: [{ id: "x", code: "CUS003", name: "Khách tạo tay" }] };
  assert.notEqual(planSignature(planReference(rows, ctx)), planSignature(planReference(rows, changed)));
});

test("AC7: thoát công thức — ô chữ bắt đầu bằng = + - @ được thêm ' ở đầu (cả trong báo cáo đối soát)", () => {
  assert.equal(escapeFormula("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(escapeFormula("+84 90"), "'+84 90");
  assert.equal(escapeFormula("-1"), "'-1");
  assert.equal(escapeFormula("@cmd"), "'@cmd");
  assert.equal(escapeFormula("Cafe = ngon"), "Cafe = ngon");
  assert.equal(escapeFormula(5), 5);
  const entry: ReferenceEntry = {
    sourceCode: "CUS001", osCode: "CUS001", name: "=HYPERLINK(\"http://x\")", rowNumbers: [3], action: "CREATE", reasons: [], warnings: [],
    duplicate: null, owner: { raw: "@trang", matched: null }, leadSource: { raw: "+PMAX", matched: null }, contact: null,
  };
  const view: CustomerBatchView = {
    code: "IMP-20261210-001", fileName: "-SALES.xlsx", status: "DONE", confirmedBy: "Admin", confirmedAt: "2026-12-10T03:00:00Z",
    rolledBackBy: null, rolledBackAt: null, totals: { rows: 1, customers: 1, create: 1, skip: 0, error: 0 },
  };
  const [detail, info] = reconcileSheets(view, [entry], "vi");
  assert.deepEqual(detail.rows[0], ["Mã trong file", "Mã trên OS", "Tên", "Phụ trách", "Nguồn khách", "Kết quả", "Lý do"]);
  assert.equal(detail.rows.length, 2);
  assert.equal(detail.rows[1][2], "'=HYPERLINK(\"http://x\")");
  assert.equal(detail.rows[1][5], "Đã tạo");
  assert.ok(info.rows.some((r) => r[1] === "'-SALES.xlsx"));
  for (const sheet of [detail, info]) for (const r of sheet.rows) for (const c of r) assert.ok(typeof c !== "string" || !/^[=+\-@]/.test(c), String(c));
});

test("Chữ 2 thứ tiếng: vi / en đủ khoá; mọi mã lý do của bộ nhập + action có câu", () => {
  assert.deepEqual(Object.keys(CI_MESSAGES.en).sort(), Object.keys(CI_MESSAGES.vi).sort());
  for (const [k, v] of Object.entries(CI_MESSAGES.en)) assert.ok(v.trim(), k);
  const src = ["customer-import-model.ts", "customer-import.ts", "customer-import-view.ts"].map((f) => readFileSync(path.join(__dirname, f), "utf8")).join("\n")
    + readFileSync(path.join(__dirname, "../../actions/crm-customer-import.ts"), "utf8");
  const used = new Set([...src.matchAll(/key: "([\w.]+)"/g)].map((m) => m[1]));
  for (const [, k] of [...src.matchAll(/\["\w+", "(conflict\.\w+)"\]/g)]) used.add(k);
  assert.ok(used.size > 15);
  for (const k of used) assert.ok(k in CI_MESSAGES.vi, `thiếu câu cho ${k}`);
});
