import { test } from "node:test";
import assert from "node:assert/strict";
import {
  groupReferenceRows,
  matchReferenceColumns,
  maxCustomerNumber,
  planReference,
  readReferenceSheet,
  type ReferenceContext,
  type ReferenceRow,
} from "@/lib/import/sales-reference-model";
import { referenceTable, REFERENCE_HEADER, SAMPLE_LINES } from "@/lib/import/sales-reference-fixtures";

const EMPTY_CTX: ReferenceContext = { customers: [], users: [], industries: [], leadSources: [] };
const row = (n: number, code: string, name: string, extra: Partial<ReferenceRow> = {}): ReferenceRow =>
  ({ rowNumber: n, code, name, industry: "", owner: "", contact: "", source: "", ...extra });

test("Ghép cột: không phân biệt hoa thường / khoảng trắng / dấu, cột hai thứ tiếng khớp cả nửa Việt lẫn nửa Anh", () => {
  const full = matchReferenceColumns(REFERENCE_HEADER);
  assert.deepEqual([...full.colOf.entries()], [["code", 0], ["name", 2], ["industry", 3], ["owner", 5], ["contact", 6], ["source", 7]]);
  const halves = matchReferenceColumns(["customer id", "  TÊN KHÁCH HÀNG ", "Industry", "Phụ trách", "Client Contact", "Nguồn deal/Deal Source"]);
  assert.deepEqual(halves.missing, []);
  assert.deepEqual([...halves.colOf.values()], [0, 1, 2, 3, 4, 5]);
  // Cột Sheet ghi 2 thứ tiếng, spec chỉ 1 nửa vẫn khớp; Project_ID không bị nhận nhầm là Customer_ID.
  const two = matchReferenceColumns(["Project_ID", "Tên khách hàng / Customer name", "Customer_ID"]);
  assert.equal(two.colOf.get("code"), 2);
  assert.equal(two.colOf.get("name"), 1);
  assert.deepEqual(matchReferenceColumns(["Project_ID", "Ngành"]).missing, ["Customer_ID", "Tên khách hàng"]);
});

test("Đọc tab: tìm dòng tiêu đề trong 10 dòng đầu, bỏ dòng trống hẳn, giữ số dòng trên Sheet", () => {
  const table = [["SALES Sheet — bảng tham chiếu"], [], ...referenceTable(SAMPLE_LINES.slice(0, 2)), ["", "", "", ""]];
  const r = readReferenceSheet(new Map([["customer & deal reference", table]]));
  assert.equal(r.error, null);
  assert.deepEqual(r.rows!.map((x) => [x.rowNumber, x.code, x.name, x.contact]), [[4, "CUS001", "Couple TX", "Chị Hoa"], [5, "CUS001", "Couple TX", "Chị Hoa"]]);
});

test("Gom theo Customer_ID: 21 dòng mẫu → 16 khách; dòng trống mã đứng riêng", () => {
  const rows = SAMPLE_LINES.map((l, i) => row(i + 2, l[0], l[2]));
  assert.equal(groupReferenceRows(rows).length, 16);
  const g = groupReferenceRows([row(2, "", "A"), row(3, "", "B"), row(4, "CUS001", "C"), row(5, "CUS001", "C")]);
  assert.deepEqual(g.map((x) => [x.code, x.rows.length]), [["", 1], ["", 1], ["CUS001", 2]]);
});

test("Tên so sau khi bỏ khoảng trắng thừa, không phân biệt hoa thường: cùng mã + cùng tên (OS) → Đã có, bỏ qua", () => {
  const ctx: ReferenceContext = { ...EMPTY_CTX, customers: [{ id: "c1", code: "CUS001", name: "couple  tx" }] };
  const p = planReference([row(2, "CUS001", "Couple TX"), row(3, "CUS001", " COUPLE TX ")], ctx);
  assert.equal(p.entries[0].status, "ALREADY");
  assert.equal(p.entries[0].osCode, "CUS001");
});

test("Ô trống ở dòng dự án sau không tính là lệch; Nguồn khác nhau giữa các dòng → lấy dòng đầu + cảnh báo", () => {
  const ctx: ReferenceContext = { ...EMPTY_CTX, leadSources: [{ id: "s1", name: "PMAX", active: true }, { id: "s2", name: "Website", active: true }] };
  const p = planReference([
    row(2, "CUS001", "A", { industry: "", owner: "", contact: "Chị Hoa", source: "Đối tác PMAX" }),
    row(3, "CUS001", "A", { contact: "", source: "Website" }),
  ], ctx);
  assert.equal(p.entries[0].status, "NEW");
  assert.equal(p.entries[0].data!.leadSourceId, "s1");
  assert.equal(p.entries[0].data!.contactName, "Chị Hoa");
  assert.match(p.entries[0].warnings.join(), /Nguồn khác nhau/);
});

test("Nguồn: space còn tên cũ “Đối tác PMAX” → vẫn ghép; nguồn lạ → trống + cảnh báo; nguồn mặc định thiếu → thêm lúc xác nhận", () => {
  const ctx: ReferenceContext = { ...EMPTY_CTX, leadSources: [{ id: "old", name: "Đối tác PMAX", active: true }] };
  const p = planReference([
    row(2, "CUS001", "A", { source: "Đối tác PMAX" }),
    row(3, "CUS002", "B", { source: "TikTok" }),
    row(4, "CUS003", "C", { source: "giới thiệu" }),
  ], ctx);
  assert.equal(p.entries[0].data!.leadSourceId, "old");
  assert.equal(p.entries[1].data!.leadSourceId, null);
  assert.match(p.entries[1].warnings.join(), /Nguồn “TikTok” không có trong danh mục/);
  assert.equal(p.entries[2].data!.leadSourceToAdd, "Giới thiệu");
  assert.deepEqual(p.sourcesToAdd, ["Giới thiệu"]);
});

test("Mã: CUS + số hợp lệ; sai dạng / chữ thường / trống → Xung đột “Mã không hợp lệ”", () => {
  const p = planReference([row(2, "CUS1", "A"), row(3, "cus002", "B"), row(4, "CUS 003", "C"), row(5, "", "D")], EMPTY_CTX);
  assert.deepEqual(p.entries.map((e) => e.status), ["NEW", "CONFLICT", "CONFLICT", "CONFLICT"]);
  assert.ok(p.entries.slice(1).every((e) => e.reasons[0].startsWith("Mã không hợp lệ")));
});

test("Thiếu tên / tên quá dài → Xung đột", () => {
  const p = planReference([row(2, "CUS001", ""), row(3, "CUS002", "x".repeat(201))], EMPTY_CTX);
  assert.deepEqual(p.entries.map((e) => e.reasons[0]), ["Thiếu tên khách", "Tên khách dài quá 200 ký tự"]);
});

test("Số lớn nhất của mã đã nhập", () => {
  assert.equal(maxCustomerNumber(["CUS001", "CUS016", "CUS009"]), 16);
  assert.equal(maxCustomerNumber([]), 0);
});
