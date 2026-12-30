import { test } from "node:test";
import assert from "node:assert/strict";
import { inRevenuePeriod, recognizedRevenueOf, revenueDateOf } from "./revenue-recognition";
import { recognitionDateOf } from "./revenue-tab-model";
import { revenueDateWhere, dbDay } from "./finance-scope";

// OGS-401 (D1): MỘT luật doanh thu theo ngày ghi nhận cho Tổng quan, tab P&L, tab Doanh thu & Hóa đơn, CEO.

const M = 1_000_000;

test("Ngày tính doanh thu = ngày ghi nhận; trống → ngày hóa đơn; trống cả 2 → không vào kỳ nào", () => {
  assert.equal(revenueDateOf({ revenueRecognitionDate: "2026-12-02", issueDate: "2026-11-28" }), "2026-12-02");
  assert.equal(revenueDateOf({ revenueRecognitionDate: null, issueDate: "2026-11-28" }), "2026-11-28");
  assert.equal(revenueDateOf({ revenueRecognitionDate: null, issueDate: null }), null);
  assert.equal(inRevenuePeriod({ revenueRecognitionDate: null, issueDate: null }, "2026-01-01", "2026-12-31"), false);
  // Tab Doanh thu & Hóa đơn (OGS-402) dùng cùng luật.
  assert.equal(recognitionDateOf({ revenueRecognitionDate: null, issueDate: "2026-11-28" }), revenueDateOf({ revenueRecognitionDate: null, issueDate: "2026-11-28" }));
});

test("Doanh thu ghi nhận = Σ trước VAT của hóa đơn loại Doanh thu có ngày D1 trong kỳ; Đặt cọc / Thu hộ không cộng", () => {
  const invoices = [
    { revenueRecognitionDate: "2026-12-02", issueDate: "2026-11-28", amountExVat: 100 * M, revenueType: "REVENUE" },
    { revenueRecognitionDate: "2027-01-05", issueDate: "2026-12-03", amountExVat: 70 * M, revenueType: "REVENUE" },
    { revenueRecognitionDate: null, issueDate: "2026-12-31", amountExVat: 30 * M, revenueType: "REVENUE" },
    { revenueRecognitionDate: null, issueDate: "2026-12-10", amountExVat: 50 * M, revenueType: "DEPOSIT" },
    { revenueRecognitionDate: null, issueDate: "2026-12-11", amountExVat: 20 * M, revenueType: "COLLECTION_3388" },
  ];
  assert.equal(recognizedRevenueOf(invoices, "2026-12-01", "2026-12-31"), 130 * M);
  assert.equal(recognizedRevenueOf(invoices, "2026-11-01", "2026-11-30"), 0);
  assert.equal(recognizedRevenueOf(invoices, "2027-01-01", "2027-01-31"), 70 * M);
});

test("Điều kiện DB revenueDateWhere: ngày ghi nhận trong khoảng HOẶC trống ngày ghi nhận + ngày hóa đơn trong khoảng (không gồm hóa đơn trống cả 2)", () => {
  const range = { gte: dbDay("2026-12-01"), lt: dbDay("2027-01-01") };
  assert.deepEqual(revenueDateWhere(range), { OR: [{ revenueRecognitionDate: range }, { revenueRecognitionDate: null, issueDate: range }] });
});
