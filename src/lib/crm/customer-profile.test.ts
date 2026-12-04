// node:test — chạy: node --import tsx --test src/lib/crm/customer-profile.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isShortMapsLink,
  parseLocation,
  parsePlusCode,
  addressQueries,
  customerListTabOf,
  filterByCustomerListTab,
  parseContactTypeCell,
  parseCustomerListTab,
  contactTypeWhereOfTab,
  customerPageSearch,
  customerPageViews,
  parseCustomerPageView,
  contactTypeLabel,
  canonicalProvince,
} from "@/lib/crm/customer-profile";

test("parseLocation: toạ độ thuần", () => {
  assert.deepEqual(parseLocation("10.776889, 106.700806"), { lat: 10.776889, lng: 106.700806 });
  assert.deepEqual(parseLocation("21.0285 105.8542"), { lat: 21.0285, lng: 105.8542 });
  assert.deepEqual(parseLocation("-33.8688;151.2093"), { lat: -33.8688, lng: 151.2093 });
});
test("parseLocation: link Google Maps các dạng", () => {
  assert.deepEqual(parseLocation("https://www.google.com/maps/@10.7769,106.7009,17z"), { lat: 10.7769, lng: 106.7009 });
  assert.deepEqual(parseLocation("https://maps.google.com/?q=10.7769,106.7009"), { lat: 10.7769, lng: 106.7009 });
  assert.deepEqual(
    parseLocation("https://www.google.com/maps/place/Cua+hang+X/@10.70,106.60,15z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d10.7769!4d106.7009"),
    { lat: 10.7769, lng: 106.7009 },
    "ghim !3d!4d ưu tiên hơn tâm khung nhìn @",
  );
  assert.deepEqual(parseLocation("https://www.google.com/maps/search/?api=1&query=10.5%2C106.5"), { lat: 10.5, lng: 106.5 });
});
test("parseLocation: link OpenStreetMap", () => {
  assert.deepEqual(parseLocation("https://www.openstreetmap.org/#map=17/10.77690/106.70090"), { lat: 10.7769, lng: 106.7009 });
  assert.deepEqual(parseLocation("https://www.openstreetmap.org/?mlat=10.1&mlon=106.2#map=17/10/106"), { lat: 10.1, lng: 106.2 });
});
test("parseLocation: không hợp lệ → null", () => {
  assert.equal(parseLocation(""), null);
  assert.equal(parseLocation("123 Lê Lợi, Q1"), null);
  assert.equal(parseLocation("95, 106"), null, "vĩ độ > 90");
  assert.equal(parseLocation("0,0"), null);
  assert.equal(parseLocation("https://maps.app.goo.gl/abc123"), null);
});
test("isShortMapsLink", () => {
  assert.equal(isShortMapsLink("https://maps.app.goo.gl/AbC"), true);
  assert.equal(isShortMapsLink("https://goo.gl/maps/AbC"), true);
  assert.equal(isShortMapsLink("https://goo.gl/other"), false);
  assert.equal(isShortMapsLink("http://maps.app.goo.gl/AbC"), false);
  assert.equal(isShortMapsLink("10,106"), false);
});
test("Plus Code: mã đầy đủ (ví dụ chuẩn của Google)", () => {
  const p = parsePlusCode("849VCWC8+R9")!;
  assert.ok(Math.abs(p.lat - 37.4223) < 0.001 && Math.abs(p.lng - -122.0848) < 0.001, JSON.stringify(p));
});
test("Plus Code rút gọn: lấy điểm gần tham chiếu, đọc được từ dòng địa chỉ Google Maps", () => {
  // "CWC8+R9, Mountain View" quanh Googleplex
  const p = parsePlusCode("CWC8+R9, Mountain View, CA", { lat: 37.39, lng: -122.08 })!;
  assert.ok(Math.abs(p.lat - 37.4223) < 0.001 && Math.abs(p.lng - -122.0848) < 0.001, JSON.stringify(p));
  const vn = parsePlusCode("XM8P+9HP, 26 Đại lộ Bình Dương, P, Phú Lợi, Hồ Chí Minh, Việt Nam")!;
  assert.ok(vn.lat > 10.9 && vn.lat < 11.1 && vn.lng > 106.6 && vn.lng < 106.8, JSON.stringify(vn));
  assert.deepEqual(parseLocation("XM8P+9HP, 26 Đại lộ Bình Dương, Hồ Chí Minh"), vn);
});
test("Plus Code: không nhầm với chuỗi thường", () => {
  assert.equal(parsePlusCode("123 Lê Lợi, Q1"), null);
  assert.equal(parsePlusCode("A+B"), null);
});
test("addressQueries: thử nguyên văn → bỏ số nhà → bớt cấp", () => {
  const q = addressQueries("26 Đại lộ Bình Dương, P, Phú Lợi, Hồ Chí Minh, Việt Nam");
  assert.equal(q[0], "26 Đại lộ Bình Dương, P, Phú Lợi, Hồ Chí Minh, Việt Nam");
  assert.equal(q[1], "Đại lộ Bình Dương, P, Phú Lợi, Hồ Chí Minh, Việt Nam");
  assert.ok(q.includes("Phú Lợi, Hồ Chí Minh, Việt Nam"));
  assert.deepEqual(addressQueries("ab"), []);
});
test("kiểu xem Bản đồ (EXC-2219): ?view=map, cùng quyền với Kanban", () => {
  assert.equal(parseCustomerPageView("map", true), "map");
  // Không dùng được Kanban → không có Bản đồ, về danh sách đã nhớ (không hiện mờ nút).
  assert.equal(parseCustomerPageView("map", false), null);
  assert.equal(parseCustomerPageView("MAP", true), "kanban");
  assert.ok(!customerPageViews({ canKanban: false, hasSheet: true }).some((v) => v.value === "map"));
  // Ghi ?view=map giữ tab + bộ lọc Kanban; đổi tab khi đang ở Bản đồ vẫn ở Bản đồ.
  assert.equal(customerPageSearch("?owner=u1&src=s1&tab=b2b", { view: "map" }), "?owner=u1&src=s1&tab=b2b&view=map");
  assert.equal(customerPageSearch("?owner=u1&view=map&tab=b2b", { tab: "customer" }), "?owner=u1&view=map");
  assert.equal(customerPageSearch("?view=map&prov=H%C3%A0+N%E1%BB%99i", { view: "kanban" }), "?prov=H%C3%A0+N%E1%BB%99i");
});
test("đổi kiểu xem / tab giữ nguyên bộ lọc trên đường dẫn", () => {
  assert.equal(customerPageSearch("?owner=all&grp=g1&q=an", { view: "list" }), "?owner=all&grp=g1&q=an&view=list");
  assert.equal(customerPageSearch("?owner=all&view=sheet&tab=b2b&f=debt", { view: "kanban" }), "?owner=all&tab=b2b&f=debt");
  assert.equal(customerPageSearch("?view=list", { view: "kanban" }), "");
  assert.equal(customerPageSearch("?owner=all&tab=b2b", { tab: "customer" }), "?owner=all");
  assert.equal(customerPageSearch("", { tab: "b2b" }), "?tab=b2b");
});
test("Kanban lọc theo tab: B2B chỉ contact B2B, Khách hàng là mọi loại khác", () => {
  assert.deepEqual(contactTypeWhereOfTab("b2b"), { contactType: "B2B" });
  assert.deepEqual(contactTypeWhereOfTab("customer"), { contactType: { not: "B2B" } });
});
test("parseContactTypeCell: nhận nhãn / mã B2B, Khách hàng; ô trống null; chữ lạ undefined", () => {
  assert.equal(parseContactTypeCell("B2B"), "B2B");
  assert.equal(parseContactTypeCell(" b2b "), "B2B");
  assert.equal(parseContactTypeCell("Khách hàng"), "CUSTOMER");
  assert.equal(parseContactTypeCell("khach hang"), "CUSTOMER");
  assert.equal(parseContactTypeCell("CUSTOMER"), "CUSTOMER");
  assert.equal(parseContactTypeCell(""), null);
  assert.equal(parseContactTypeCell(undefined), null);
  assert.equal(parseContactTypeCell("Đại lý"), undefined);
  assert.equal(contactTypeLabel("B2B"), "B2B");
  assert.equal(contactTypeLabel("CUSTOMER"), "Khách hàng");
  assert.equal(contactTypeLabel(null), "");
});

test("tab danh sách khách: mặc định Khách hàng gồm khách chưa có loại, tab B2B chỉ contact B2B", () => {
  const rows = [
    { id: "a", contactType: "CUSTOMER" },
    { id: "c", contactType: "B2B" },
    { id: "d", contactType: null },
    { id: "e" },
  ];
  assert.deepEqual(filterByCustomerListTab(rows, "customer").map((r) => r.id), ["a", "d", "e"]);
  assert.deepEqual(filterByCustomerListTab(rows, "b2b").map((r) => r.id), ["c"]);
  assert.equal(parseCustomerListTab(undefined), "customer");
  assert.equal(parseCustomerListTab("xyz"), "customer");
  assert.equal(parseCustomerListTab("b2b"), "b2b");
  assert.equal(customerListTabOf("B2B"), "b2b");
});

test("kiểu xem trang Khách hàng (EXC-2191): Danh sách | Sheet | Kanban | Bản đồ, Kanban mở sẵn khi có quyền", () => {
  assert.deepEqual(customerPageViews({ canKanban: true, hasSheet: true }).map((v) => v.label), ["Danh sách", "Sheet", "Kanban", "Bản đồ"]);
  assert.deepEqual(customerPageViews({ canKanban: false, hasSheet: true }).map((v) => v.value), ["list", "sheet"]);
  assert.deepEqual(customerPageViews({ canKanban: true, hasSheet: false }).map((v) => v.value), ["list", "kanban", "map"]);
  assert.equal(parseCustomerPageView(undefined, true), "kanban");
  assert.equal(parseCustomerPageView("", true), "kanban");
  assert.equal(parseCustomerPageView("dashboard", true), "kanban");
  assert.equal(parseCustomerPageView("list", true), "list");
  assert.equal(parseCustomerPageView("sheet", true), "sheet");
  // Không có quyền Kanban: không có ?view hoặc ?view=kanban → danh sách theo kiểu đã nhớ (spec mục 9).
  assert.equal(parseCustomerPageView(undefined, false), null);
  assert.equal(parseCustomerPageView("kanban", false), null);
  assert.equal(parseCustomerPageView("sheet", false), "sheet");
});

test("canonicalProvince: không dấu / tiền tố tỉnh → tên chuẩn, không khớp giữ nguyên", () => {
  assert.equal(canonicalProvince("khanh hoa"), "Khánh Hòa");
  assert.equal(canonicalProvince("Thành phố Hà Nội"), "Hà Nội");
  assert.equal(canonicalProvince(" Nơi khác "), "Nơi khác");
});
