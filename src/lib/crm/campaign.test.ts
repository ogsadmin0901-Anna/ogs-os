// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/crm/campaign.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_PICKER_FILTERS,
  NONE,
  activityForResult,
  activityTypeForResult,
  campaignStats,
  contactResultError,
  filterPickable,
  formatPercent,
  type PickableCustomer,
} from "@/lib/crm/campaign";

test("thống kê: đã thực hiện, chuyển deal, tỉ lệ thành công, lý do thất bại", () => {
  const s = campaignStats([
    { status: "PENDING", dealId: null },
    { status: "PENDING", dealId: null },
    { status: "CONTACTED", dealId: null },
    { status: "UNREACHABLE", dealId: null },
    { status: "INTERESTED", dealId: "d1" },
    { status: "INTERESTED", dealId: null },
    { status: "NOT_INTERESTED", dealId: null, reason: { id: "r1", name: "Giá cao" } },
    { status: "NOT_INTERESTED", dealId: null, reason: { id: "r1", name: "Giá cao" } },
    { status: "NOT_INTERESTED", dealId: null, reason: { id: "r2", name: "Đã dùng bên khác" } },
    { status: "LẠ", dealId: null },
  ]);
  assert.equal(s.total, 10);
  assert.equal(s.pending, 3, "trạng thái lạ tính là chưa liên hệ");
  assert.equal(s.done, 7);
  assert.equal(s.converted, 1);
  assert.equal(s.byStatus.UNREACHABLE, 1);
  assert.equal(s.successRate, 1 / 7);
  assert.equal(s.progress, 0.7);
  assert.deepEqual(s.reasons, [
    { name: "Giá cao", count: 2 },
    { name: "Đã dùng bên khác", count: 1 },
  ]);
});

test("thống kê chiến dịch trống → tỉ lệ null", () => {
  const s = campaignStats([]);
  assert.equal(s.successRate, null);
  assert.equal(s.progress, null);
  assert.equal(formatPercent(null), "—");
  assert.equal(formatPercent(1 / 7), "14,3%");
  assert.equal(formatPercent(1), "100%");
});

test("không có nhu cầu bắt buộc lý do", () => {
  assert.match(contactResultError("NOT_INTERESTED", null) ?? "", /lý do/);
  assert.equal(contactResultError("NOT_INTERESTED", "r1"), null);
  assert.equal(contactResultError("UNREACHABLE", null), null);
});

test("nội dung ghi timeline của khách", () => {
  const a = activityForResult({ campaignCode: "CD0001", campaignName: "Khuyến mãi Q4", status: "NOT_INTERESTED", reasonName: "Giá cao", note: " gọi lại sau tết " });
  assert.equal(a.title, "Chiến dịch CD0001: Không có nhu cầu");
  assert.equal(a.note, "Chiến dịch: Khuyến mãi Q4\nLý do: Giá cao\ngọi lại sau tết");
  assert.equal(activityTypeForResult("UNREACHABLE"), "CALL");
  assert.equal(activityTypeForResult("PENDING"), "NOTE");
});

const base: PickableCustomer = { id: "a", code: "KH000001", name: "Cửa hàng Hoàng Gia", phone: "0901 234 567", province: "Hà Nội", contactType: "CUSTOMER", productLineIds: ["p1"], ownerId: "u1", leadSourceId: "s1" };
const rows: PickableCustomer[] = [
  base,
  { ...base, id: "b", name: "CTV Nam", phone: null, province: "Cần Thơ", contactType: "B2B", productLineIds: [], ownerId: null, leadSourceId: null },
  { ...base, id: "c", name: "Công ty Sài Gòn", phone: "0283 111 222", province: null, productLineIds: ["p2"], ownerId: "u2" },
];
const ids = (r: PickableCustomer[]) => r.map((x) => x.id);
const F = (p: Partial<typeof EMPTY_PICKER_FILTERS>) => ({ ...EMPTY_PICKER_FILTERS, ...p });

test("lọc khách để thêm vào chiến dịch", () => {
  assert.deepEqual(ids(filterPickable(rows, EMPTY_PICKER_FILTERS)), ["a", "b", "c"]);
  assert.deepEqual(ids(filterPickable(rows, F({ q: "hoang gia" }))), ["a"]);
  assert.deepEqual(ids(filterPickable(rows, F({ q: "283111" }))), ["c"]);
  assert.deepEqual(ids(filterPickable(rows, F({ provinces: ["ha noi", NONE] }))), ["a", "c"]);
  assert.deepEqual(ids(filterPickable(rows, F({ owners: [NONE] }))), ["b"]);
  assert.deepEqual(ids(filterPickable(rows, F({ contactTypes: ["B2B"] }))), ["b"]);
  assert.deepEqual(ids(filterPickable(rows, F({ products: ["p2", NONE] }))), ["b", "c"]);
  assert.deepEqual(ids(filterPickable(rows, F({ sources: ["s1"] }))), ["a", "c"]);
});
