import { test } from "node:test";
import assert from "node:assert/strict";
import {
  adsCampaignSchema,
  adsFacts,
  adsMetricSchema,
  campaignTouchesMonth,
  CAMPAIGN_LOG_FIELDS,
  diffFields,
  formatLogValue,
  formatRoas,
  formatSignedVnd,
  formatVnDateTime,
  monthOptions,
  parseCommerceInput,
  parseMonth,
  sumMetrics,
} from "./ads-model";

const d = (ymd: string) => new Date(`${ymd}T00:00:00Z`);
const NO_T = { cpa: null, roas: null };

test("AC1: ngân sách 10.000.000, spend tổng 12.000.000 → Vượt ngân sách, Chênh = −2.000.000", () => {
  const totals = sumMetrics([
    { spendVnd: 5_000_000, attributedRevenueVnd: 20_000_000, ordersSuccess: 10, ordersNetAfterReturn: 9 },
    { spendVnd: 7_000_000, attributedRevenueVnd: 16_000_000, ordersSuccess: 14, ordersNetAfterReturn: null },
  ]);
  const f = adsFacts(10_000_000, totals, NO_T);
  assert.equal(f.spent, 12_000_000);
  assert.equal(f.variance, -2_000_000);
  assert.equal(f.overBudget, true);
  assert.equal(formatSignedVnd(f.variance), "−2.000.000");
  assert.equal(f.cpa, 500_000);
  assert.equal(f.roas, 3);
  assert.equal(f.ordersNet, 9);
});

test("đúng ngân sách thì không vượt; ngân sách 0 mà có spend → vượt", () => {
  assert.equal(adsFacts(10_000_000, sumMetrics([{ spendVnd: 10_000_000, attributedRevenueVnd: 0, ordersSuccess: 0, ordersNetAfterReturn: null }]), NO_T).overBudget, false);
  assert.equal(adsFacts(0, sumMetrics([{ spendVnd: 1, attributedRevenueVnd: 0, ordersSuccess: 0, ordersNetAfterReturn: null }]), NO_T).overBudget, true);
  assert.equal(adsFacts(0, sumMetrics([]), NO_T).overBudget, false);
});

test("đơn = 0 → CPA —; spend = 0 → ROAS —", () => {
  const f = adsFacts(1_000, sumMetrics([{ spendVnd: 0, attributedRevenueVnd: 500, ordersSuccess: 0, ordersNetAfterReturn: null }]), NO_T);
  assert.equal(f.cpa, null);
  assert.equal(f.roas, null);
  assert.equal(formatRoas(f.roas), "—");
  assert.equal(f.ordersNet, null);
});

test("cờ vàng: CPA > ngưỡng, ROAS < ngưỡng; không có ngưỡng thì không cờ", () => {
  const totals = sumMetrics([{ spendVnd: 1_000_000, attributedRevenueVnd: 2_000_000, ordersSuccess: 4, ordersNetAfterReturn: null }]);
  const f = adsFacts(5_000_000, totals, { cpa: 200_000, roas: 3 });
  assert.equal(f.cpa, 250_000);
  assert.equal(f.cpaWarn, true);
  assert.equal(f.roasWarn, true);
  const ok = adsFacts(5_000_000, totals, { cpa: 250_000, roas: 2 });
  assert.equal(ok.cpaWarn, false);
  assert.equal(ok.roasWarn, false);
  assert.equal(adsFacts(5_000_000, totals, NO_T).cpaWarn, false);
});

const validCampaign = {
  customerId: "cus1",
  projectId: "prj1",
  picUserId: "u1",
  name: "  Tết 2027 ",
  objective: "Tăng đơn",
  approvedBudgetVnd: 10_000_000,
  startDate: "2026-12-01",
  endDate: "2026-12-31",
};

test("zod chiến dịch: hợp lệ, cắt khoảng trắng, ô tuỳ chọn rỗng → null", () => {
  const v = parseCommerceInput(adsCampaignSchema, { ...validCampaign, brief: "  ", roasThreshold: 2.5 });
  assert.equal(v.name, "Tết 2027");
  assert.equal(v.brief, null);
  assert.equal(v.cpaThresholdVnd, null);
  assert.equal(v.roasThreshold, 2.5);
  assert.equal(v.changeApproverId, null);
  assert.equal(v.archived, false);
});

test("zod chiến dịch: thiếu khách / ngân sách âm / số lẻ / ngày kết thúc trước ngày bắt đầu bị từ chối", () => {
  assert.throws(() => parseCommerceInput(adsCampaignSchema, { ...validCampaign, customerId: "" }), /Chưa chọn Khách/);
  assert.throws(() => parseCommerceInput(adsCampaignSchema, { ...validCampaign, approvedBudgetVnd: -1 }), /không được âm/);
  assert.throws(() => parseCommerceInput(adsCampaignSchema, { ...validCampaign, approvedBudgetVnd: 1.5 }), /số nguyên/);
  assert.throws(() => parseCommerceInput(adsCampaignSchema, { ...validCampaign, approvedBudgetVnd: null }), /phải là số/);
  assert.throws(() => parseCommerceInput(adsCampaignSchema, { ...validCampaign, endDate: "2026-11-30" }), /Ngày kết thúc/);
  assert.throws(() => parseCommerceInput(adsCampaignSchema, { ...validCampaign, roasThreshold: 1.234 }), /2 số lẻ/);
  assert.throws(() => parseCommerceInput(adsCampaignSchema, { ...validCampaign, name: " " }), /bắt buộc/);
  // endDate = startDate được
  assert.doesNotThrow(() => parseCommerceInput(adsCampaignSchema, { ...validCampaign, endDate: "2026-12-01" }));
});

test("zod số liệu: đơn sau hoàn > đơn thành công bị từ chối; để trống = null", () => {
  const ok = parseCommerceInput(adsMetricSchema, { date: "2026-12-05", spendVnd: 1, attributedRevenueVnd: 0, ordersSuccess: 3 });
  assert.equal(ok.ordersNetAfterReturn, null);
  assert.throws(() => parseCommerceInput(adsMetricSchema, { date: "2026-12-05", spendVnd: 1, attributedRevenueVnd: 0, ordersSuccess: 3, ordersNetAfterReturn: 4 }), /không được lớn hơn/);
  assert.throws(() => parseCommerceInput(adsMetricSchema, { date: "05/12/2026", spendVnd: 1, attributedRevenueVnd: 0, ordersSuccess: 0 }), /không hợp lệ/);
});

test("kỳ tháng: chiến dịch có khung chạy chạm tháng", () => {
  assert.deepEqual(parseMonth("2026-12"), { year: 2026, month: 12 });
  assert.equal(parseMonth("2026-13"), null);
  assert.equal(parseMonth("12-2026"), null);
  assert.equal(campaignTouchesMonth(d("2026-11-20"), d("2026-12-01"), 2026, 12), true);
  assert.equal(campaignTouchesMonth(d("2026-12-31"), d("2027-01-10"), 2026, 12), true);
  assert.equal(campaignTouchesMonth(d("2026-11-01"), d("2027-02-01"), 2026, 12), true);
  assert.equal(campaignTouchesMonth(d("2026-11-01"), d("2026-11-30"), 2026, 12), false);
  assert.equal(campaignTouchesMonth(d("2027-01-01"), d("2027-01-31"), 2026, 12), false);
});

test("ô chọn kỳ: quanh tháng hiện tại, mới nhất trước, luôn có tháng đang chọn", () => {
  const opts = monthOptions({ year: 2026, month: 12 }, "2025-01");
  assert.equal(opts[0].value, "2027-05");
  assert.ok(opts.some((o) => o.value === "2026-12" && o.label === "Tháng 12/2026"));
  assert.ok(opts.some((o) => o.value === "2025-01"));
});

test("AC2 (phần thuần): log chỉ ghi trường đổi, kèm cũ → mới; tạo mới ghi mọi trường có giá trị", () => {
  const before = { name: "A", approvedBudgetVnd: 10_000_000, brief: null, archived: false };
  const after = { name: "A", approvedBudgetVnd: 12_000_000, brief: "link", archived: false };
  assert.deepEqual(diffFields(before, after, ["name", "approvedBudgetVnd", "brief", "archived"]), [
    { field: "approvedBudgetVnd", oldValue: "10000000", newValue: "12000000" },
    { field: "brief", oldValue: null, newValue: "link" },
  ]);
  const created = diffFields(null, { name: "A", brief: null, approvedBudgetVnd: 0 }, ["name", "brief", "approvedBudgetVnd"]);
  assert.deepEqual(created.map((c) => c.field), ["name", "approvedBudgetVnd"]);
  assert.ok(CAMPAIGN_LOG_FIELDS.includes("approvedBudgetVnd"));
});

test("hiển thị giá trị log: tiền, ngày, có / không, giờ VN", () => {
  assert.equal(formatLogValue("approvedBudgetVnd", "12000000"), "12.000.000");
  assert.equal(formatLogValue("startDate", "2026-12-01"), "01/12/2026");
  assert.equal(formatLogValue("archived", "true"), "Có");
  assert.equal(formatLogValue("name", null), "—");
  assert.equal(formatVnDateTime("2026-12-10T02:05:00.000Z"), "10/12/2026 09:05");
});
