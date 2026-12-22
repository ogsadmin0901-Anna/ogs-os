import { test } from "node:test";
import assert from "node:assert/strict";
import {
  amountHidden,
  attainmentFor,
  attainmentOf,
  coveringRange,
  formatBizDiff,
  formatBizValue,
  formatPct,
  formatTargetLabel,
  isOverdue,
  nextProjectLinks,
  outcomeOf,
  CEO_TABS,
  ceoTabHref,
  parseCeoTab,
  resolveBizWrite,
  round1,
  sortDecisions,
  sourceLabel,
  sumRevenue,
} from "./goal-business-model";
import { bizMessages, fillTemplate, toBizLocale } from "./goal-business-i18n";

const vi = bizMessages("vi");

test("AC1: doanh thu = tổng hóa đơn trước VAT có ngày trong kỳ đo (gồm 2 đầu), bỏ hóa đơn chưa có ngày", () => {
  const invoices = [
    { issueDate: "2025-12-31", amountExVat: 999, revenueType: "REVENUE" },
    { issueDate: "2026-01-01", amountExVat: 100_000_000, revenueType: "REVENUE" },
    { issueDate: "2026-06-15", amountExVat: 250_000_000, revenueType: "REVENUE" },
    { issueDate: "2026-12-31", amountExVat: 50_000_000, revenueType: "REVENUE" },
    { issueDate: "2027-01-01", amountExVat: 777, revenueType: "REVENUE" },
    { issueDate: null, amountExVat: 555, revenueType: "REVENUE" },
  ];
  const revenue = sumRevenue(invoices, "2026-01-01", "2026-12-31");
  assert.equal(revenue, 400_000_000);
  const outcome = outcomeOf("FINANCE_REVENUE", revenue);
  assert.deepEqual(outcome, { kind: "value", value: 400_000_000 });
  const a = attainmentFor(outcome, 1_000_000_000, "HIGHER_BETTER");
  assert.deepEqual(a, { diff: -600_000_000, pct: 40, achieved: false });
});

test("OGS-182 AC2: hóa đơn Đặt cọc 100 triệu + Thu hộ (TK 3388) 50 triệu không cộng vào KPI doanh thu", () => {
  const invoices = [
    { issueDate: "2027-03-01", amountExVat: 200_000_000, revenueType: "REVENUE" },
    { issueDate: "2027-03-02", amountExVat: 100_000_000, revenueType: "DEPOSIT" },
    { issueDate: "2027-03-03", amountExVat: 50_000_000, revenueType: "COLLECTION_3388" },
  ];
  const revenue = sumRevenue(invoices, "2027-01-01", "2027-12-31");
  assert.equal(revenue, 200_000_000);
  assert.deepEqual(attainmentFor(outcomeOf("FINANCE_REVENUE", revenue), 17_000_000_000, "HIGHER_BETTER"), {
    diff: 200_000_000 - 17_000_000_000,
    pct: 1.2,
    achieved: false,
  });
  // Chỉ có Đặt cọc / Thu hộ → doanh thu 0 (không phải "Chưa có").
  assert.equal(sumRevenue(invoices.slice(1), "2027-01-01", "2027-12-31"), 0);
});

test("kỳ đo không có hóa đơn → kết quả 0 (khác Chưa có)", () => {
  const revenue = sumRevenue([], "2026-01-01", "2026-12-31");
  assert.deepEqual(outcomeOf("FINANCE_REVENUE", revenue), { kind: "value", value: 0 });
  assert.deepEqual(outcomeOf("FINANCE_REVENUE", null), { kind: "missing", reason: "none" });
});

test("AC2: nguồn NONE / NMV → Chưa có, không % đạt, không Đạt", () => {
  for (const source of ["NONE", "NMV_DIRECT", "NMV_PMAX"] as const) {
    const o = outcomeOf(source, 123);
    assert.equal(o.kind, "missing");
    assert.equal(attainmentFor(o, 0, "HIGHER_BETTER"), null);
  }
  assert.deepEqual(outcomeOf("NMV_PMAX", null), { kind: "missing", reason: "nmv" });
  assert.equal(vi.missing.none, "Chưa có");
  assert.equal(vi.missing.nmv, "Chưa có");
});

test("AC3: tỷ lệ chi phí bán hàng → Chưa có công thức; mức hiện ≤ 35%", () => {
  const o = outcomeOf("SELLING_COST_RATIO", 10);
  assert.deepEqual(o, { kind: "missing", reason: "formula" });
  assert.equal(vi.missing.formula, "Chưa có công thức");
  assert.equal(formatTargetLabel("LOWER_BETTER", "PERCENT", 35, "vi"), "≤ 35%");
  assert.equal(formatTargetLabel("HIGHER_BETTER", "VND", 1_000_000_000, "vi"), "≥ 1.000.000.000 ₫");
  assert.equal(sourceLabel("SELLING_COST_RATIO", vi), "Tỷ lệ chi phí bán hàng · Chưa có công thức");
  assert.equal(sourceLabel("NMV_DIRECT", vi), "NMV kênh Direct · Chưa có số NMV thực tế");
});

test("% đạt càng cao càng tốt: kết quả / mức × 100, làm tròn 1 số; mức = 0 → —", () => {
  assert.deepEqual(attainmentOf(1_025, 1_000, "HIGHER_BETTER"), { diff: 25, pct: 102.5, achieved: true });
  assert.deepEqual(attainmentOf(1, 3, "HIGHER_BETTER"), { diff: -2, pct: 33.3, achieved: false });
  assert.deepEqual(attainmentOf(2, 3, "HIGHER_BETTER"), { diff: -1, pct: 66.7, achieved: false });
  assert.deepEqual(attainmentOf(5, 0, "HIGHER_BETTER"), { diff: 5, pct: null, achieved: true });
  assert.deepEqual(attainmentOf(100, 100, "HIGHER_BETTER"), { diff: 0, pct: 100, achieved: true });
});

test("% đạt càng thấp càng tốt: mức / kết quả × 100; kết quả = 0 → 100%; Đạt khi kết quả ≤ mức", () => {
  assert.deepEqual(attainmentOf(40, 35, "LOWER_BETTER"), { diff: 5, pct: 87.5, achieved: false });
  assert.deepEqual(attainmentOf(30, 35, "LOWER_BETTER"), { diff: -5, pct: 116.7, achieved: true });
  assert.deepEqual(attainmentOf(0, 35, "LOWER_BETTER"), { diff: -35, pct: 100, achieved: true });
  assert.deepEqual(attainmentOf(35, 35, "LOWER_BETTER"), { diff: 0, pct: 100, achieved: true });
});

test("thiếu mức cần đạt → không tính đạt", () => {
  assert.equal(attainmentFor({ kind: "value", value: 10 }, null, "HIGHER_BETTER"), null);
});

test("round1 làm tròn 1 chữ số lẻ", () => {
  assert.equal(round1(12.345), 12.3);
  assert.equal(round1(12.35), 12.4);
  assert.equal(round1(0), 0);
});

test("coveringRange bao mọi kỳ đo, bỏ kỳ thiếu", () => {
  assert.deepEqual(
    coveringRange([
      { periodStart: "2026-03-01", periodEnd: "2026-06-30" },
      { periodStart: "2026-01-01", periodEnd: "2026-02-28" },
      { periodStart: null, periodEnd: "2030-01-01" },
    ]),
    { from: "2026-01-01", to: "2026-06-30" },
  );
  assert.equal(coveringRange([]), null);
});

test("Việc cần quyết: sắp theo hạn, không hạn xếp cuối; quá hạn khi hạn trước hôm nay", () => {
  const rows = [
    { id: "c", dueDate: null, createdAt: new Date("2026-01-01") },
    { id: "b", dueDate: "2026-12-20", createdAt: new Date("2026-01-02") },
    { id: "a", dueDate: "2026-12-01", createdAt: new Date("2026-01-03") },
    { id: "a2", dueDate: "2026-12-01", createdAt: new Date("2026-01-01") },
  ];
  assert.deepEqual(sortDecisions(rows).map((r) => r.id), ["a2", "a", "b", "c"]);
  assert.equal(isOverdue("2026-12-09", "2026-12-10"), true);
  assert.equal(isOverdue("2026-12-10", "2026-12-10"), false);
  assert.equal(isOverdue(null, "2026-12-10"), false);
});

test("AC5: số VND ẩn khi không có finance.view; %, số lượng vẫn hiện", () => {
  assert.equal(amountHidden("VND", false), true);
  assert.equal(amountHidden("VND", true), false);
  assert.equal(amountHidden("PERCENT", false), false);
  assert.equal(amountHidden(null, false), false);
});

test("OGS-188: 6 tab đúng thứ tự mockup, mặc định goals, ?tab= lạ → goals; link cũ ?tab=goals / ?tab=ops vẫn chạy", () => {
  assert.deepEqual([...CEO_TABS], ["goals", "ops", "clients", "tasks", "ai", "attendance"]);
  for (const tab of CEO_TABS) assert.equal(parseCeoTab(tab), tab);
  assert.equal(parseCeoTab(undefined), "goals");
  assert.equal(parseCeoTab("xyz"), "goals");
  assert.equal(parseCeoTab(["ops", "goals"]), "ops");
  assert.equal(ceoTabHref("goals"), "/ceo");
  assert.equal(ceoTabHref("ops"), "/ceo?tab=ops");
  assert.equal(ceoTabHref("attendance"), "/ceo?tab=attendance");
});

test("OGS-188 AC8: link cũ của Điều hành (có kỳ / Team / Khách, không có tab) → ops; /ceo trống và ?tab= lạ → goals", () => {
  const p = (q: string) => Object.fromEntries(new URLSearchParams(q));
  const old = p("from=2026-12-01&to=2026-12-31&team=t1");
  assert.equal(parseCeoTab(old.tab, old), "ops");
  assert.equal(parseCeoTab(undefined, { customer: "c1" }), "ops");
  assert.equal(parseCeoTab(undefined, { from: ["2026-12-01"] }), "ops");
  assert.equal(parseCeoTab(undefined, {}), "goals");
  assert.equal(parseCeoTab(undefined, { from: "", team: "  " }), "goals");
  assert.equal(parseCeoTab(undefined, { card: "overdue" }), "goals");
  assert.equal(parseCeoTab("goals", old), "goals", "tab ghi rõ thì theo tab");
  assert.equal(parseCeoTab("xyz", old), "goals", "?tab= lạ vẫn là goals");
  assert.equal(parseCeoTab("", old), "ops");
});

test("OGS-188: 2 nguồn tỷ lệ mới hiện 'Chưa có công thức'", () => {
  for (const source of ["STAFF_COST_RATIO", "PROFIT_RATIO"] as const) {
    assert.deepEqual(outcomeOf(source, 10), { kind: "missing", reason: "formula" });
    assert.match(sourceLabel(source, vi), /· Chưa có công thức$/);
  }
});

const base = {
  isBusiness: true,
  unit: "VND" as const,
  direction: "HIGHER_BETTER" as const,
  targetValue: 1_000_000_000,
  periodStart: "2026-01-01",
  periodEnd: "2026-12-31",
  source: "FINANCE_REVENUE" as const,
  projectIds: ["p1", "p1", "p2"],
};

test("lưu mục tiêu kinh doanh: hợp lệ → chuẩn hoá, bỏ trùng dự án", () => {
  const r = resolveBizWrite(null, base, true);
  assert.ok(r.ok);
  assert.deepEqual(r.data, { ...base, projectIds: ["p1", "p2"] });
});

test("lưu mục tiêu kinh doanh: lỗi bắt buộc / thứ tự / nguồn", () => {
  const err = (input: object, canViewMoney = true, existing: Parameters<typeof resolveBizWrite>[0] = null) => {
    const r = resolveBizWrite(existing, { ...base, ...input }, canViewMoney);
    return r.ok ? null : r.error;
  };
  assert.equal(err({ unit: null }), "unitRequired");
  assert.equal(err({ periodStart: null }), "periodRequired");
  assert.equal(err({ periodStart: "2027-01-01" }), "periodOrder");
  assert.equal(err({ unit: "PERCENT" }), "sourceUnit");
  assert.equal(err({ targetValue: -1 }), "targetNegative");
  assert.equal(err({ targetValue: 1e16 }), "targetTooBig");
  assert.equal(err({ targetValue: null }), "targetRequired");
  assert.equal(err({ periodStart: "2026-13-01" }), "invalid");
  assert.equal(err({ extra: 1 }), "invalid");
  assert.equal(err({ targetValue: 0 }), null);
});

test("lưu mục tiêu kinh doanh: không có finance.view thì không đặt được mức VND, nhưng giữ được mức cũ", () => {
  assert.deepEqual(resolveBizWrite(null, base, false), { ok: false, error: "moneyForbidden" });
  const existing = { unit: "VND" as const, targetValue: 5 };
  const keep = resolveBizWrite(existing, { ...base, targetValue: undefined }, false);
  assert.ok(keep.ok && keep.data.targetValue === undefined);
  // Đổi đơn vị mà không nhập mức mới → phải nhập lại.
  const changed = resolveBizWrite(existing, { ...base, unit: "PERCENT", source: "SELLING_COST_RATIO", targetValue: undefined }, false);
  assert.deepEqual(changed, { ok: false, error: "targetRequired" });
  const pct = resolveBizWrite(existing, { ...base, unit: "PERCENT", source: "SELLING_COST_RATIO", direction: "LOWER_BETTER", targetValue: 35 }, false);
  assert.ok(pct.ok && pct.data.targetValue === 35);
});

test("OGS-188: Ước tính năm trước — để trống được, cùng luật quyền tiền với mức cần đạt, đổi đơn vị mà không gửi thì xoá", () => {
  const ok = (input: object, canViewMoney = true, existing: Parameters<typeof resolveBizWrite>[0] = null) => {
    const r = resolveBizWrite(existing, { ...base, ...input }, canViewMoney);
    assert.ok(r.ok, JSON.stringify(r));
    return r.data;
  };
  const err = (input: object, canViewMoney = true) => {
    const r = resolveBizWrite(null, { ...base, ...input }, canViewMoney);
    return r.ok ? null : r.error;
  };
  assert.equal(ok({ priorYearEstimate: 10_000_000_000 }).priorYearEstimate, 10_000_000_000);
  assert.equal(ok({ priorYearEstimate: null }).priorYearEstimate, null);
  assert.equal(ok({ priorYearEstimate: 0 }).priorYearEstimate, 0, "số 0 thật vẫn lưu 0");
  assert.equal("priorYearEstimate" in ok({}), false, "không gửi = giữ số đang lưu");
  assert.equal(err({ priorYearEstimate: -1 }), "estimateNegative");
  assert.equal(err({ priorYearEstimate: 1e16 }), "estimateTooBig");
  const existing = { unit: "VND" as const, targetValue: 5 };
  assert.deepEqual(resolveBizWrite(existing, { ...base, targetValue: undefined, priorYearEstimate: 1 }, false), { ok: false, error: "moneyForbidden" });
  assert.equal("priorYearEstimate" in ok({ targetValue: undefined }, false, existing), false);
  const pct = ok({ unit: "PERCENT", source: "PROFIT_RATIO", targetValue: 30 }, false, existing);
  assert.equal(pct.priorYearEstimate, null);
  assert.equal(ok({ unit: "PERCENT", source: "STAFF_COST_RATIO", targetValue: 25, priorYearEstimate: 27.5 }, false).priorYearEstimate, 27.5);
});

test("OGS-188 review: VND thiếu finance.view gửi null = giữ ước tính cũ; tiền làm tròn đến đồng", () => {
  const existing = { unit: "VND" as const, targetValue: 5 };
  const keep = resolveBizWrite(existing, { ...base, targetValue: undefined, priorYearEstimate: null }, false);
  assert.ok(keep.ok && !("priorYearEstimate" in keep.data), "không xoá được số tiền mình không thấy");
  // Có finance.view thì null vẫn là xoá.
  const clear = resolveBizWrite(existing, { ...base, targetValue: undefined, priorYearEstimate: null }, true);
  assert.ok(clear.ok && clear.data.priorYearEstimate === null);
  // Tiền: số nguyên VND; %: giữ 2 chữ số lẻ.
  const vnd = resolveBizWrite(null, { ...base, priorYearEstimate: 10_000_000_000.6 }, true);
  assert.ok(vnd.ok && vnd.data.priorYearEstimate === 10_000_000_001);
  const pct = resolveBizWrite(null, { ...base, unit: "PERCENT", source: "PROFIT_RATIO", targetValue: 30, priorYearEstimate: 26.456 }, false);
  assert.ok(pct.ok && pct.data.priorYearEstimate === 26.46);
});

test("tắt cờ → chỉ lưu cờ", () => {
  assert.deepEqual(resolveBizWrite(null, { ...base, isBusiness: false, unit: null }, false), { ok: true, data: { isBusiness: false } });
});

test("liên kết dự án: giữ liên kết tới dự án không xem được", () => {
  const r = nextProjectLinks(["a", "hidden", "b"], ["b", "c"], new Set(["a", "b", "c"]));
  assert.deepEqual(r, { add: ["c"], remove: ["a"] });
});

test("định dạng số VI / EN", () => {
  assert.equal(formatBizValue("VND", 1_500_000_000, "vi"), "1.500.000.000 ₫");
  assert.equal(formatBizValue("VND", 1_500_000_000, "en"), "1,500,000,000 ₫");
  assert.equal(formatBizValue("PERCENT", 35.5, "vi"), "35,5%");
  assert.equal(formatBizDiff("VND", -600_000_000, "vi"), "−600.000.000 ₫");
  assert.equal(formatBizDiff("NUMBER", 3, "en"), "+3");
  assert.equal(formatPct(102.5, "vi"), "102,5%");
  assert.equal(formatPct(102.5, "en"), "102.5%");
  assert.equal(formatPct(null, "en"), "—");
});

test("i18n: VI / EN đủ khoá như nhau, cookie lạ → vi", () => {
  const keys = (o: object, prefix = ""): string[] =>
    Object.entries(o).flatMap(([k, v]) => (typeof v === "object" && v ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
  assert.deepEqual(keys(bizMessages("en")).sort(), keys(bizMessages("vi")).sort());
  assert.equal(toBizLocale("en"), "en");
  assert.equal(toBizLocale("fr"), "vi");
  assert.equal(fillTemplate("Đã chọn {n}", { n: 3 }), "Đã chọn 3");
});
