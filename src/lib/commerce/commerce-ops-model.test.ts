import { test } from "node:test";
import assert from "node:assert/strict";
import {
  emptyDetails,
  isFiltered,
  opsFilterQuery,
  parseDecimalInput,
  parseMoneyInput,
  parseOpsFilter,
  parseOpsInput,
  readDetails,
} from "./commerce-ops-model";

// Hồ sơ vận hành Commerce (OGS-80 mục 6.1 + 9): zod theo loại, lỗi đúng ô, đọc Json cũ, bộ lọc URL, ô số.

const base = { name: "Shop A – Shopee", customerId: "cus1", projectId: "prj1", picUserId: "u1" };

test("E-commerce: hợp lệ; mặc định 2 cờ Chưa kiểm; sàn + shop bắt buộc", () => {
  const details = { ...emptyDetails("ECOMMERCE"), platform: "Shopee", shopName: "Shop A", saleCalendar: [{ name: "12.12", date: "2026-12-12" }] };
  const ok = parseOpsInput("ECOMMERCE", { ...base, details });
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.value.details.stockOk, "UNCHECKED");
    assert.equal(ok.value.details.voucherApproved, "UNCHECKED");
  }
  const bad = parseOpsInput("ECOMMERCE", { ...base, name: " ", details: { ...emptyDetails("ECOMMERCE"), saleCalendar: [{ name: "", date: "2026-13-40" }] } });
  assert.ok(!bad.ok);
  if (!bad.ok) {
    assert.equal(bad.fieldErrors.name, "err.required");
    assert.equal(bad.fieldErrors.platform, "err.required");
    assert.equal(bad.fieldErrors.shopName, "err.required");
    assert.equal(bad.fieldErrors["saleCalendar.0.name"], "err.required");
    assert.equal(bad.fieldErrors["saleCalendar.0.date"], "err.date");
  }
});

test("E-commerce: số âm / số đơn lẻ / chữ ở ô số / cờ lạ → lỗi đúng ô", () => {
  const d = { ...emptyDetails("ECOMMERCE"), platform: "Lazada", shopName: "S", targetNmv: -1, targetOrders: 1.5, stockOk: "MAYBE" };
  const r = parseOpsInput("ECOMMERCE", { ...base, details: d });
  assert.ok(!r.ok);
  if (!r.ok) {
    assert.equal(r.fieldErrors.targetNmv, "err.negative");
    assert.equal(r.fieldErrors.targetOrders, "err.int");
    assert.equal(r.fieldErrors.stockOk, "err.choice");
  }
  const s = parseOpsInput("ECOMMERCE", { ...base, details: { ...d, targetNmv: "abc", targetOrders: null, stockOk: "YES" } });
  assert.ok(!s.ok && s.fieldErrors.targetNmv === "err.number");
});

test("thiếu khách / dự án / PIC → lỗi đúng ô", () => {
  const r = parseOpsInput("SOCIAL_DTC", { name: "X", customerId: "", projectId: "", picUserId: "", details: emptyDetails("SOCIAL_DTC") });
  assert.ok(!r.ok);
  if (!r.ok) assert.deepEqual(Object.keys(r.fieldErrors).sort(), ["customerId", "picUserId", "projectId"]);
});

test("Social / DTC: URL sai, ngân sách âm", () => {
  const r = parseOpsInput("SOCIAL_DTC", { ...base, details: { ...emptyDetails("SOCIAL_DTC"), websiteUrl: "abc.com", budget: -5 } });
  assert.ok(!r.ok);
  if (!r.ok) {
    assert.equal(r.fieldErrors.websiteUrl, "err.url");
    assert.equal(r.fieldErrors.budget, "err.negative");
  }
  const js = parseOpsInput("SOCIAL_DTC", { ...base, details: { ...emptyDetails("SOCIAL_DTC"), websiteUrl: "javascript:alert(1)" } });
  assert.ok(!js.ok && js.fieldErrors.websiteUrl === "err.url");
  const ok = parseOpsInput("SOCIAL_DTC", { ...base, details: { ...emptyDetails("SOCIAL_DTC"), websiteUrl: "https://shop.vn", attributionWindow: "7 ngày click" } });
  assert.ok(ok.ok);
});

test("Cross-border: tỷ giá ≤ 0, % ngoài 0–100, tiền tệ sai, link bằng chứng sai", () => {
  const d = {
    ...emptyDetails("CROSS_BORDER"),
    market: "",
    currency: "usdd",
    fxRateToVnd: 0,
    platformFeePct: 120,
    evidenceLinks: [{ label: "Giấy phép", url: "ftp://x" }],
  };
  const r = parseOpsInput("CROSS_BORDER", { ...base, details: d });
  assert.ok(!r.ok);
  if (!r.ok) {
    assert.equal(r.fieldErrors.market, "err.required");
    assert.equal(r.fieldErrors.currency, "err.currency");
    assert.equal(r.fieldErrors.fxRateToVnd, "err.fxPositive");
    assert.equal(r.fieldErrors.platformFeePct, "err.pct");
    assert.equal(r.fieldErrors["evidenceLinks.0.url"], "err.url");
  }
  const ok = parseOpsInput("CROSS_BORDER", {
    ...base,
    details: { ...d, market: "Singapore", currency: "usd", fxRateToVnd: 25_000, platformFeePct: 10, evidenceLinks: [{ label: "GP", url: "https://x.sg/a" }] },
  });
  assert.ok(ok.ok);
  if (ok.ok) assert.equal(ok.value.details.currency, "USD");
});

test("trường lạ trong details bị từ chối (strict)", () => {
  const r = parseOpsInput("SOCIAL_DTC", { ...base, details: { ...emptyDetails("SOCIAL_DTC"), traffic: 1000 } });
  assert.ok(!r.ok);
});

test("readDetails: Json cũ thiếu trường → mặc định; trường lạ bỏ; hỏng → trống", () => {
  const d = readDetails("ECOMMERCE", { platform: "Shopee", shopName: "A", extra: 1 });
  assert.equal(d.platform, "Shopee");
  assert.equal(d.stockOk, "UNCHECKED");
  assert.deepEqual(d.saleCalendar, []);
  assert.deepEqual(readDetails("SOCIAL_DTC", "x"), emptyDetails("SOCIAL_DTC"));
  assert.deepEqual(readDetails("CROSS_BORDER", { market: "SG", fxRateToVnd: "abc" }), emptyDetails("CROSS_BORDER"));
});

test("bộ lọc URL", () => {
  const f = parseOpsFilter({ customer: "c1", project: ["p1", "p2"], pic: "bad id!", archived: "1" });
  assert.deepEqual(f, { customerId: "c1", projectId: "p1", picUserId: "", archived: true });
  assert.equal(isFiltered(f), true);
  assert.equal(isFiltered(parseOpsFilter({})), false);
  assert.equal(opsFilterQuery("social", f), "tab=social&customer=c1&project=p1&archived=1");
});

test("ô số: thập phân / tiền", () => {
  assert.equal(parseDecimalInput("10,5"), 10.5);
  assert.equal(parseDecimalInput(" 25000 "), 25000);
  assert.equal(parseDecimalInput(""), null);
  assert.equal(parseDecimalInput("1e5"), "1e5");
  assert.equal(parseMoneyInput("1.250.000"), 1_250_000);
  assert.equal(parseMoneyInput("-5"), -5);
  assert.equal(parseMoneyInput("abc"), "abc");
  assert.equal(parseMoneyInput("  "), null);
});
