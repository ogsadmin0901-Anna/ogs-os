import { test } from "node:test";
import assert from "node:assert/strict";
import type { ClientStatusValue } from "./client-status-model";
import { clientFinance } from "./clients-overview-model";
import {
  CLIENT_STAT_CARDS,
  EMPTY_CLIENT_LIST_FILTER,
  activeStatCard,
  canSeePortfolioMoney,
  clientInitial,
  clientStatCounts,
  filterListRows,
  isListV3Filtered,
  listPicOptions,
  parseListStatus,
  uniqueProjectOwners,
} from "./clients-list-model";

// OGS-357 — tab Danh sách V3: thẻ số, tìm không dấu (tên / CUS / Nhãn / PIC), lọc Trạng thái + PIC, quyền khối tiền, PRJ không cộng 2 lần.

const pic = (id: string, name: string) => ({ id, name });
const row = (n: number, name: string, status: ClientStatusValue, p: { id: string; name: string } | null, brandNames: string[] = []) => ({
  id: `c${n}`,
  name,
  code: `CUS${String(n).padStart(3, "0")}`,
  status,
  pic: p,
  brandNames,
});

const rows = [
  row(1, "Hòa Bình", "ACTIVE", pic("u1", "Thu Trang"), ["Collagen"]),
  row(2, "Adiva", "PITCHING", pic("u2", "Đức Anh")),
  row(3, "Minh Long", "PITCHING", null, ["Gốm Sứ"]),
  row(4, "Sao Mai", "NEGOTIATING", pic("u1", "Thu Trang")),
  row(5, "Bến Thành", "PAUSED", pic("u2", "Đức Anh")),
  row(6, "Cửu Long", "INACTIVE", null),
  row(7, "Phú Quý", "CANCELLED", null),
];

test("AC1: thẻ Tổng = mọi khách trong phạm vi (gồm Ngưng hoạt động, Đã hủy); thẻ trạng thái = số khách đúng trạng thái", () => {
  assert.deepEqual(
    CLIENT_STAT_CARDS.map((c) => c.key),
    ["all", "active", "pitching", "negotiating"],
  );
  assert.deepEqual(clientStatCounts(rows), { all: 7, active: 1, pitching: 2, negotiating: 1 });
  assert.deepEqual(clientStatCounts([]), { all: 0, active: 0, pitching: 0, negotiating: 0 });
});

test("AC2: bấm thẻ Đang chào dịch vụ → chỉ khách Đang chào dịch vụ; thẻ sáng theo ô Trạng thái", () => {
  const shown = filterListRows(rows, { ...EMPTY_CLIENT_LIST_FILTER, status: "PITCHING" });
  assert.deepEqual(shown.map((r) => r.code), ["CUS002", "CUS003"]);
  assert.equal(activeStatCard(""), "all");
  assert.equal(activeStatCard("PITCHING"), "pitching");
  assert.equal(activeStatCard("NEGOTIATING"), "negotiating");
  assert.equal(activeStatCard("ACTIVE"), "active");
  assert.equal(activeStatCard("PAUSED"), null);
});

test("AC3: tìm không dấu theo tên, mã CUS, tên Nhãn, tên PIC", () => {
  const find = (query: string) => filterListRows(rows, { ...EMPTY_CLIENT_LIST_FILTER, query }).map((r) => r.code);
  assert.deepEqual(find("hoa binh"), ["CUS001"]);
  assert.deepEqual(find("HÒA"), ["CUS001"]);
  assert.deepEqual(find("cus003"), ["CUS003"]);
  assert.deepEqual(find("collagen"), ["CUS001"]);
  assert.deepEqual(find("gom su"), ["CUS003"]);
  assert.deepEqual(find("duc anh"), ["CUS002", "CUS005"]);
  assert.deepEqual(find("khong co"), []);
});

test("lọc PIC + Trạng thái + Tìm cùng lúc; ô lọc không làm đổi số thẻ; thứ tự: còn theo dõi trước, rồi mã CUS", () => {
  assert.deepEqual(filterListRows(rows, { ...EMPTY_CLIENT_LIST_FILTER, picId: "u1" }).map((r) => r.code), ["CUS001", "CUS004"]);
  assert.deepEqual(filterListRows(rows, { query: "thu", status: "NEGOTIATING", picId: "u1" }).map((r) => r.code), ["CUS004"]);
  assert.deepEqual(filterListRows(rows, EMPTY_CLIENT_LIST_FILTER).map((r) => r.code), ["CUS001", "CUS002", "CUS003", "CUS004", "CUS005", "CUS006", "CUS007"]);
  assert.deepEqual(clientStatCounts(rows), clientStatCounts(rows.slice()));
  assert.equal(isListV3Filtered(EMPTY_CLIENT_LIST_FILTER), false);
  assert.equal(isListV3Filtered({ ...EMPTY_CLIENT_LIST_FILTER, query: "  " }), false);
  assert.equal(isListV3Filtered({ ...EMPTY_CLIENT_LIST_FILTER, picId: "u2" }), true);
  assert.equal(parseListStatus("NEGOTIATING"), "NEGOTIATING");
  assert.equal(parseListStatus("tracking"), "");
});

test("ô Mọi PIC: PIC không trùng, theo tên; khách chưa có PIC không thêm dòng", () => {
  assert.deepEqual(listPicOptions(rows), [pic("u2", "Đức Anh"), pic("u1", "Thu Trang")]);
});

test("chữ cái đầu của tên khách", () => {
  assert.equal(clientInitial("adiva"), "A");
  assert.equal(clientInitial("  đông á"), "Đ");
  assert.equal(clientInitial(""), "?");
});

test("AC8: khối Tổng quan danh mục chỉ CEO / Tài chính có quyền xem tiền — Quản lý kinh doanh, Staff không (kể cả có quyền tiền)", () => {
  assert.equal(canSeePortfolioMoney({ kind: "ceo", canSeeMoney: true }), true);
  assert.equal(canSeePortfolioMoney({ kind: "finance", canSeeMoney: true }), true);
  assert.equal(canSeePortfolioMoney({ kind: "ceo", canSeeMoney: false }), false);
  assert.equal(canSeePortfolioMoney({ kind: "manager", canSeeMoney: true }), false);
  assert.equal(canSeePortfolioMoney({ kind: "staff", canSeeMoney: true }), false);
  assert.equal(canSeePortfolioMoney({ kind: "none", canSeeMoney: true }), false);
});

test("AC8: 1 PRJ gắn nhiều khách chỉ tính 1 lần (theo khách gắn đầu tiên)", () => {
  const owners = uniqueProjectOwners([
    { customerId: "c1", projectId: "p1" },
    { customerId: "c2", projectId: "p1" },
    { customerId: "c2", projectId: "p2" },
    { customerId: "c1", projectId: "p2" },
  ]);
  assert.deepEqual([...owners], [
    ["p1", "c1"],
    ["p2", "c2"],
  ]);
});

test("Tổng quan danh mục dùng hàm tài chính của Client 360: Còn phải thu = Giá trị HĐ − Đã thu; % làm tròn; Giá trị HĐ = 0 → 0%", () => {
  assert.deepEqual(clientFinance({ contractValue: 630_000_000, received: 294_000_000 }), {
    contractValue: 630_000_000,
    received: 294_000_000,
    outstanding: 336_000_000,
    percent: 47,
    depositReceived: 0,
    collectionReceived: 0,
  });
  assert.deepEqual(clientFinance({ contractValue: 0, received: 0 }), {
    contractValue: 0,
    received: 0,
    outstanding: 0,
    percent: 0,
    depositReceived: 0,
    collectionReceived: 0,
  });
});

test("OGS-378 AC5 (Tổng quan danh mục, cách A): Đặt cọc / Thu hộ không vào Đã thu, Còn phải thu, %; hiện riêng 2 dòng — cùng số Client 360", () => {
  // Đã thu tổng (mọi hóa đơn) 17tr = dịch vụ 10tr + Đặt cọc 5tr + Thu hộ 2tr; Giá trị HĐ 50tr giữ nguyên.
  assert.deepEqual(clientFinance({ contractValue: 50_000_000, received: 17_000_000, depositReceived: 5_000_000, collectionReceived: 2_000_000 }), {
    contractValue: 50_000_000,
    received: 10_000_000,
    outstanding: 40_000_000,
    percent: 20,
    depositReceived: 5_000_000,
    collectionReceived: 2_000_000,
  });
  // AC6: hóa đơn dịch vụ trả bằng cọc cấn trừ (5tr) nằm trong Đã thu dịch vụ, Tiền cọc không trừ phần đã cấn (G5).
  const f = clientFinance({ contractValue: 20_000_000, received: 10_000_000, depositReceived: 5_000_000 });
  assert.equal(f.received, 5_000_000);
  assert.equal(f.depositReceived, 5_000_000);
  assert.equal(f.outstanding, 15_000_000);
});
