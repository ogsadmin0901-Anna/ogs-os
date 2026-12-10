// node:test — chạy: node --import tsx --test src/lib/crm/customer-list-filter.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NONE_FILTER,
  listFlagsParam,
  matchesCustomerPreset,
  matchesCustomerSearch,
  matchesDealFilter,
  matchesRefFilter,
  matchesTouchFilter,
  parseCustomerPreset,
  parseListFlags,
  presetSortsByOldestTouch,
} from "@/lib/crm/customer-list-filter";

const c = { name: "Công ty ABC", code: "CUS006", legacyCode: "KH000123", company: "ABC Corp", email: "hi@abc.vn", phone: "090 123 4567" };

test("AC3 tìm kiếm: tên, mã CUS / KH, công ty, email, SĐT — không phân biệt hoa thường", () => {
  for (const q of ["công ty", "cus006", "abc corp", "HI@ABC", "090 123", "0901234567", "  "]) {
    assert.ok(matchesCustomerSearch(c, q), q);
  }
  assert.ok(matchesCustomerSearch({ name: "Khách cũ", code: "KH000777" }, "kh000777"), "mã KH… (Mã KH của khách cũ) vẫn tìm được");
  // OGS-93 AC1: gõ Mã cũ không ra khách (dữ liệu Mã cũ còn trong DB nhưng không tìm theo nữa).
  assert.equal(matchesCustomerSearch(c, "KH000123"), false);
  assert.equal(matchesCustomerSearch(c, "kh000123"), false);
  assert.equal(matchesCustomerSearch({ name: "X", phone: null }, "0901"), false);
});

const statuses = new Map([["s-act", "Active"], ["s-pit", "Pitching"], ["s-deal", "Dealing contract"], ["s-pen", "Pending"]]);
const statusName = (id: string) => statuses.get(id);

test("AC5 view: Thiếu PIC chỉ khách chưa có PIC; Active chỉ Active; follow up chỉ Pitching / Dealing contract", () => {
  const list = [
    { name: "A", owner: null, profileStatusId: "s-act" },
    { name: "B", owner: { id: "u" }, profileStatusId: "s-pit" },
    { name: "C", owner: { id: "u" }, profileStatusId: "s-deal" },
    { name: "D", owner: { id: "u" }, profileStatusId: "s-pen" },
    { name: "E", owner: null, profileStatusId: null },
  ];
  const pick = (p: Parameters<typeof matchesCustomerPreset>[1]) => list.filter((x) => matchesCustomerPreset(x, p, statusName)).map((x) => x.name);
  assert.deepEqual(pick("all"), ["A", "B", "C", "D", "E"]);
  assert.deepEqual(pick("nopic"), ["A", "E"]);
  assert.deepEqual(pick("active"), ["A"]);
  assert.deepEqual(pick("followup"), ["B", "C"]);
  assert.equal(presetSortsByOldestTouch("followup"), true);
  assert.equal(presetSortsByOldestTouch("active"), false);
  assert.equal(parseCustomerPreset("nopic"), "nopic");
  assert.equal(parseCustomerPreset("lạ"), "all");
});

test("lọc Deal mở Có / Không, Tương tác ≤ 7 / ≤ 30 / > 30 ngày hoặc chưa có", () => {
  assert.equal(matchesDealFilter(2, "open"), true);
  assert.equal(matchesDealFilter(0, "open"), false);
  assert.equal(matchesDealFilter(0, "no_open"), true);
  assert.equal(matchesDealFilter(1, ""), true);
  const today = "2026-12-08";
  assert.equal(matchesTouchFilter("2026-12-01", today, "touch_7"), true);
  assert.equal(matchesTouchFilter("2026-11-30", today, "touch_7"), false);
  assert.equal(matchesTouchFilter("2026-11-08", today, "touch_30"), true);
  assert.equal(matchesTouchFilter(null, today, "touch_30"), false);
  assert.equal(matchesTouchFilter(null, today, "stale_touch"), true);
  assert.equal(matchesTouchFilter("2026-11-07", today, "stale_touch"), true);
  assert.equal(matchesTouchFilter("2026-11-08", today, "stale_touch"), false);
});

test("bộ lọc trên URL giữ được link cũ; lọc danh mục: tất cả / chưa có / theo id", () => {
  assert.deepEqual(parseListFlags("open,stale_touch"), { deal: "open", touch: "stale_touch" });
  assert.deepEqual(parseListFlags(undefined), { deal: "", touch: "" });
  assert.equal(listFlagsParam("no_open", "touch_7"), "no_open,touch_7");
  assert.equal(listFlagsParam("", ""), "");
  assert.equal(matchesRefFilter("x", ""), true);
  assert.equal(matchesRefFilter(null, NONE_FILTER), true);
  assert.equal(matchesRefFilter("x", NONE_FILTER), false);
  assert.equal(matchesRefFilter("x", "x"), true);
});
