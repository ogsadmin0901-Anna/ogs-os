import { test } from "node:test";
import assert from "node:assert/strict";
import { COMMERCE_PAGE_TAB_KEYS, COMMERCE_PAGE_TABS, COMMERCE_TAB_KEYS, COMMERCE_TEMPLATE_NAME, TAB_TYPE, TYPE_TAB, KOL_TEMPLATE_NAME, isBookingTab, isOpsTab, parseCommercePageTab, parseCommerceTab } from "./commerce-catalog";
import { CROSS_BORDER_OPS_V1, ECOMMERCE_OPS_V1, PROCESS_TEMPLATE_SEEDS, SOCIAL_DTC_OPS_V1 } from "../process-templates/seed-data";
import { PIC_ROLE_PROJECT_LEAD } from "../process-templates/apply-model";

// Tab + 3 mẫu checklist của Commerce (OGS-80 mục 6.3, 7).

test("?tab= hợp lệ giữ nguyên, lạ → E-commerce; tab ↔ loại 2 chiều", () => {
  assert.equal(parseCommerceTab("social"), "social");
  assert.equal(parseCommerceTab(["crossborder", "x"]), "crossborder");
  assert.equal(parseCommerceTab("ads"), "ecommerce");
  assert.equal(parseCommerceTab(undefined), "ecommerce");
  for (const k of COMMERCE_TAB_KEYS) assert.equal(TYPE_TAB[TAB_TYPE[k]], k);
});

test("mỗi loại có 1 mẫu trong thư viện, tên không trùng, phiên bản 1", () => {
  const names = PROCESS_TEMPLATE_SEEDS.map((t) => t.name);
  // Cùng tên = các phiên bản của 1 mẫu (OGS-427: "E-commerce · Vận hành" v1 + v2) — (tên, phiên bản) không trùng.
  const keys = PROCESS_TEMPLATE_SEEDS.map((t) => `${t.name}#${t.version}`);
  assert.equal(new Set(keys).size, keys.length);
  for (const name of Object.values(COMMERCE_TEMPLATE_NAME)) assert.ok(names.includes(name), name);
  for (const t of [ECOMMERCE_OPS_V1, SOCIAL_DTC_OPS_V1, CROSS_BORDER_OPS_V1]) {
    assert.equal(t.version, 1);
    assert.ok(t.name.length <= 160);
    assert.ok(t.steps.every((s) => s.picRole === PIC_ROLE_PROJECT_LEAD && s.title.length <= 200 && s.stepKey.length <= 60));
  }
});

const shape = (t: typeof ECOMMERCE_OPS_V1) => t.steps.map((s) => [s.groupName, s.title, s.offsetDays]);

test("E-commerce · Vận hành tuần & sale v1: đúng 10 bước spec", () => {
  assert.equal(ECOMMERCE_OPS_V1.name, "E-commerce · Vận hành tuần & sale");
  assert.deepEqual(shape(ECOMMERCE_OPS_V1), [
    ["Vận hành tuần", "Kiểm tồn kho và giá SKU chính", 0],
    ["Vận hành tuần", "Kiểm voucher / khuyến mãi đang chạy", 0],
    ["Vận hành tuần", "Cập nhật listing theo kế hoạch tuần", 2],
    ["Vận hành tuần", "Báo cáo tuần NMV / đơn theo shop", 6],
    ["Trước sale", "Chốt SKU tham gia sale và giá sale", 7],
    ["Trước sale", "Duyệt voucher / ưu đãi với khách", 8],
    ["Trước sale", "Kiểm tồn kho đủ cho sale", 9],
    ["Trước sale", "Đăng ký / cài chương trình trên sàn", 10],
    ["Sau sale", "Đối soát đơn, hoàn, huỷ sau sale", 14],
    ["Sau sale", "Báo cáo kết quả sale cho khách", 16],
  ]);
});

test("Social Commerce / DTC · Tracking & đối soát v1: đúng 9 bước spec", () => {
  assert.deepEqual(shape(SOCIAL_DTC_OPS_V1), [
    ["Tracking trước khi chạy", "Kiểm pixel trên website / landing", 0],
    ["Tracking trước khi chạy", "Kiểm sự kiện xem trang / thêm giỏ / thanh toán / mua", 1],
    ["Tracking trước khi chạy", "Kiểm UTM cho từng kênh", 1],
    ["Tracking trước khi chạy", "Chốt cửa sổ ghi nhận và ghi vào hồ sơ", 1],
    ["Tracking trước khi chạy", "Đặt 1 đơn thử, xác nhận được ghi nhận", 2],
    ["Chạy & đối soát", "Duyệt kế hoạch content và ngân sách với khách", 2],
    ["Chạy & đối soát", "Bật chiến dịch", 3],
    ["Chạy & đối soát", "Đối soát đơn: số đơn quảng cáo ghi nhận so với đơn thực trên web", 10],
    ["Chạy & đối soát", "Báo cáo funnel theo KPI", 14],
  ]);
});

test("Cross-border · Go/No-go v1: đúng 8 bước spec", () => {
  assert.deepEqual(shape(CROSS_BORDER_OPS_V1), [
    ["Chuẩn bị", "Xác nhận thị trường và nền tảng", 0],
    ["Chuẩn bị", "Chốt SKU và giá bán theo tiền tệ", 3],
    ["Chuẩn bị", "Ước tính landed cost", 5],
    ["Chuẩn bị", "Kiểm giấy tờ và gắn link bằng chứng", 7],
    ["Chuẩn bị", "Chốt kho / fulfillment", 7],
    ["Chuẩn bị", "Kiểm điều kiện phân phối của nền tảng", 7],
    ["Go/No-go", "Họp go/no-go với khách, ghi quyết định", 10],
    ["Go/No-go", "Mở bán nếu Go", 14],
  ]);
});

test("trang /commerce: 7 tab (3 hồ sơ OGS-80 + Media Ads, Livestream OGS-81 + KOL, Video OGS-82), tab lạ → E-commerce", () => {
  // OGS-126: Cross-border chuyển xuống cuối hàng tab.
  assert.deepEqual([...COMMERCE_PAGE_TAB_KEYS], ["ecommerce", "social", "ads", "live", "kol", "video", "crossborder"]);
  assert.deepEqual(
    COMMERCE_PAGE_TABS.map((x) => [x.key, x.labelKey]),
    [["ecommerce", "tab.ecommerce"], ["social", "tab.social"], ["ads", "tab.ads"], ["live", "tab.live"], ["kol", "tab.kol"], ["video", "tab.video"], ["crossborder", "tab.crossborder"]],
  );
  assert.equal(parseCommercePageTab("crossborder"), "crossborder");
  assert.equal(parseCommercePageTab(undefined), "ecommerce");
  assert.equal(parseCommercePageTab("ads"), "ads");
  assert.equal(parseCommercePageTab(["live"]), "live");
  assert.equal(parseCommercePageTab("x"), "ecommerce");
  assert.equal(isOpsTab("social"), true);
  assert.equal(isOpsTab("ads"), false);
  assert.equal(parseCommercePageTab("kol"), "kol");
  assert.equal(parseCommercePageTab("video"), "video");
  assert.equal(isBookingTab("kol"), true);
  assert.equal(isBookingTab("video"), true);
  assert.equal(isBookingTab("ads"), false);
  assert.equal(isOpsTab("kol"), false);
  assert.equal(KOL_TEMPLATE_NAME, "UGC Booking");
});
