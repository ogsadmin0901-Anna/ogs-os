import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LOCATION_TEXT_MAX,
  buildCustomerMap,
  customerPoint,
  locationCellText,
  mapCountLabel,
  shortAddress,
  type CustomerMapInput,
} from "./customer-map-model";
import { FILTER_NONE } from "./customer-stage-model";

const row = (id: string, patch: Partial<CustomerMapInput> = {}): CustomerMapInput & { id: string } => ({
  id,
  name: `Khách ${id}`,
  code: null,
  ownerId: "u1",
  leadSourceId: null,
  province: null,
  customerGroupId: null,
  latitude: null,
  longitude: null,
  ...patch,
});

test("customerPoint: đủ 2 số mới là có vị trí", () => {
  assert.deepEqual(customerPoint({ latitude: 10.5, longitude: 106.7 }), { lat: 10.5, lng: 106.7 });
  assert.equal(customerPoint({ latitude: 10.5, longitude: null }), null);
  assert.equal(customerPoint({}), null);
  assert.equal(customerPoint({ latitude: Number.NaN, longitude: 106 }), null);
});

test("ô Vị trí: địa chỉ rút gọn, không có địa chỉ thì toạ độ, chưa có ghim thì trống", () => {
  assert.equal(locationCellText({ address: " 26  Đại lộ\nBình Dương ", latitude: 10.9, longitude: 106.6 }), "26 Đại lộ Bình Dương");
  assert.equal(locationCellText({ address: "", latitude: 10.9, longitude: 106.6 }), "10.900000, 106.600000");
  assert.equal(locationCellText({ address: null, latitude: 10.9, longitude: 106.6 }), "10.900000, 106.600000");
  // Có địa chỉ nhưng chưa đặt ghim → vẫn là chưa có vị trí (ô hiện "Chưa có").
  assert.equal(locationCellText({ address: "Hà Nội", latitude: null, longitude: null }), "");
});

test("shortAddress: cắt địa chỉ dài, thêm dấu …", () => {
  const long = "Số 1 đường rất dài ".repeat(10);
  const out = shortAddress(long);
  assert.equal(out.length <= LOCATION_TEXT_MAX, true);
  assert.ok(out.endsWith("…"));
  assert.equal(shortAddress("Ngắn"), "Ngắn");
  assert.equal(shortAddress(null), "");
});

test("dòng đầu bản đồ: x / y khách có vị trí, chấm nghìn", () => {
  assert.equal(mapCountLabel(3, 10), "3 / 10 khách có vị trí");
  assert.equal(mapCountLabel(0, 0), "0 / 0 khách có vị trí");
  assert.equal(mapCountLabel(1200, 15000), "1.200 / 15.000 khách có vị trí");
});

test("bản đồ lọc theo 1 sale: chỉ ghim khách của sale đó; khách chưa có toạ độ vẫn đếm vào y (AC4, mục 9)", () => {
  const rows = [
    row("a", { ownerId: "u1", latitude: 10, longitude: 106 }),
    row("b", { ownerId: "u1" }),
    row("c", { ownerId: "u2", latitude: 21, longitude: 105 }),
    row("d", { ownerId: null, latitude: 16, longitude: 108 }),
  ];
  const mine = buildCustomerMap(rows, { ownerId: "u1" });
  assert.equal(mine.total, 2);
  assert.deepEqual(mine.located.map((r) => r.id), ["a"]);

  const all = buildCustomerMap(rows, {});
  assert.equal(all.total, 4);
  assert.deepEqual(all.located.map((r) => r.id), ["a", "c", "d"]);

  const noOwner = buildCustomerMap(rows, { ownerId: FILTER_NONE });
  assert.deepEqual(noOwner.located.map((r) => r.id), ["d"]);
});

test("bản đồ dùng chung luật lọc Kanban: tỉnh không dấu, ô tìm, nhóm, nguồn", () => {
  const rows = [
    row("a", { name: "Bida Nguyễn Huệ", province: "Hà Nội", customerGroupId: "g1", leadSourceId: "s1", latitude: 21, longitude: 105 }),
    row("b", { name: "Cửa hàng Sao Mai", province: "TP. Hồ Chí Minh", latitude: 10, longitude: 106 }),
  ];
  assert.deepEqual(buildCustomerMap(rows, { province: "ha noi" }).located.map((r) => r.id), ["a"]);
  assert.deepEqual(buildCustomerMap(rows, { q: "nguyen" }).located.map((r) => r.id), ["a"]);
  assert.deepEqual(buildCustomerMap(rows, { customerGroupId: FILTER_NONE }).located.map((r) => r.id), ["b"]);
  assert.deepEqual(buildCustomerMap(rows, { leadSourceId: "s1" }).located.map((r) => r.id), ["a"]);
  // Không khách nào có vị trí → 0 ghim (màn hiện câu trống), y vẫn đếm đủ.
  const none = buildCustomerMap([row("x"), row("y")], {});
  assert.equal(none.total, 2);
  assert.equal(none.located.length, 0);
});
