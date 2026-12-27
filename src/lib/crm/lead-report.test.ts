// node:test — chạy: node --import tsx --test src/lib/crm/lead-report.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { activeLeadFilterCount, assembleLeadReport, customLeadRange, leadRange, leadReportRange, parseLeadReportFilters, type LeadDealRow } from "@/lib/crm/lead-report";
import type { LeadPhase } from "@/lib/crm/lead-phase";

const stages = [
  { id: "todo", name: "To Do", phase: "LEAD" as const },
  { id: "fu", name: "Follow up", phase: "QUALIFIED" as const },
  { id: "dep", name: "Deposit", phase: "WON" as const },
  { id: "lost", name: "Closed Lost", phase: "LOST" as const },
];
const row = (leadDate: string, phase: LeadPhase, profit: number | null, extra: Partial<LeadDealRow> = {}): LeadDealRow => ({
  leadDate,
  phase,
  stageId: { LEAD: "todo", QUALIFIED: "fu", WON: "dep", LOST: "lost" }[phase],
  profit,
  sourceId: null,
  leadById: null,
  serviceId: "p",
  qualified: phase === "QUALIFIED" || phase === "WON",
  won: phase === "WON",
  ...extra,
});

test("kỳ: quý đang chạy cắt tới hôm nay, quý chưa tới = null", () => {
  assert.deepEqual(leadRange(2026, "q4", "2026-10-22"), { from: "2026-10-01", to: "2026-10-22" });
  assert.deepEqual(leadRange(2026, "q3", "2026-10-22"), { from: "2026-07-01", to: "2026-09-30" });
  assert.equal(leadRange(2027, "year", "2026-10-22"), null);
});

test("bộ lọc URL: quý chưa tới về cả năm, granularity mặc định tháng", () => {
  const f = parseLeadReportFilters({ ly: "2026", lp: "q4", lsrc: "a,b,a", lsvc: "p1" }, "2026-05-01");
  assert.equal(f.period, "year");
  assert.equal(f.granularity, "month");
  assert.deepEqual(f.sourceIds, ["a", "b"]);
  assert.deepEqual(f.serviceIds, ["p1"]);
  assert.equal(activeLeadFilterCount(f), 2);
});

test("AC6: 10 lead tháng 10 — Won 2, Qualified 1, Lead 6, Lost 1; Q-lead 40%, Win 20%", () => {
  const rows = [
    row("2026-10-02", "WON", 10), row("2026-10-03", "WON", 20),
    row("2026-10-04", "QUALIFIED", 5),
    row("2026-10-05", "LOST", 7, { qualified: true }),
    ...Array.from({ length: 6 }, (_, i) => row(`2026-10-${10 + i}`, "LEAD", null)),
  ];
  const r = assembleLeadReport({ rows, from: "2026-01-01", to: "2026-10-22", granularity: "month", stages, sources: new Map(), people: new Map() });
  const oct = r.buckets.find((b) => b.label === "10/2026")!;
  assert.deepEqual(oct.counts, { LEAD: 6, QUALIFIED: 1, WON: 2, LOST: 1 });
  assert.equal(r.summary.qLeadRate, 40);
  assert.equal(r.summary.winRate, 20);
  assert.equal(r.summary.winRateClosed, (2 / 3) * 100);
  assert.equal(r.summary.gpWon, 30);
  assert.equal(r.summary.grossProfit, 42);
  assert.equal(r.summary.missingGp, 6);
  assert.equal(r.buckets.length, 10);
});

test("tuần: bucket đầu cắt theo kỳ, nhãn tuần ISO", () => {
  const r = assembleLeadReport({ rows: [row("2026-10-01", "LEAD", 1)], from: "2026-10-01", to: "2026-10-22", granularity: "week", stages, sources: new Map(), people: new Map() });
  assert.equal(r.buckets[0].bucket, "2026-10-01");
  assert.equal(r.buckets[0].end, "2026-10-04");
  assert.equal(r.buckets[0].label, "T40");
  assert.equal(r.buckets[0].counts.LEAD, 1);
});

test("Top nguồn: top 5 theo GP (không gồm Lost) + Khác + Chưa gán, màu theo nguồn", () => {
  const sources = new Map(["a", "b", "c", "d", "e", "f"].map((id, i) => [id, { id, name: id.toUpperCase(), color: `#00000${i}` }]));
  const rows = [
    ...["a", "b", "c", "d", "e", "f"].map((s, i) => row("2026-10-02", "QUALIFIED", (i + 1) * 10, { sourceId: s })),
    row("2026-10-03", "LOST", 999, { sourceId: "a" }),
    row("2026-10-03", "LEAD", 3),
  ];
  const r = assembleLeadReport({ rows, from: "2026-10-01", to: "2026-10-22", granularity: "month", stages, sources, people: new Map() });
  assert.deepEqual(r.sources.series.map((s) => s.key), ["f", "e", "d", "c", "b", "__other", "__none"]);
  assert.equal(r.sources.series[0].color, "#000005");
  assert.equal(r.sources.points[0].values.__other, 10);
  assert.equal(r.sources.ranking[0].key, "f");
  assert.equal(r.sources.ranking.find((x) => x.key === "a")!.leads, 2);
});

test("cảnh báo thiếu stage Won / Lost", () => {
  const r = assembleLeadReport({ rows: [], from: "2026-10-01", to: "2026-10-22", granularity: "month", stages: [stages[0]], sources: new Map(), people: new Map() });
  assert.deepEqual(r.warnings, { noWonStage: true, noLostStage: true });
  assert.equal(r.summary.qLeadRate, null);
});

test("kỳ theo tháng: tháng đang chạy cắt tới hôm nay, tháng chưa tới = null", () => {
  assert.deepEqual(leadRange(2026, "m10", "2026-10-22"), { from: "2026-10-01", to: "2026-10-22" });
  assert.deepEqual(leadRange(2026, "m2", "2026-10-22"), { from: "2026-02-01", to: "2026-02-28" });
  assert.equal(leadRange(2026, "m11", "2026-10-22"), null);
  assert.equal(parseLeadReportFilters({ lp: "m7" }, "2026-10-22").period, "m7");
  assert.equal(parseLeadReportFilters({ lp: "m13" }, "2026-10-22").period, "year");
});

test("lead chưa chọn dịch vụ được đếm riêng", () => {
  const rows = [row("2026-10-02", "LEAD", 1), row("2026-10-03", "LEAD", 2, { serviceId: null })];
  const r = assembleLeadReport({ rows, from: "2026-10-01", to: "2026-10-22", granularity: "month", stages, sources: new Map(), people: new Map() });
  assert.equal(r.summary.missingService, 1);
});

test("OGS-100 — kỳ Tùy chọn: 2 ngày thật, từ ≤ đến, cắt tới hôm nay, tối đa ~2 năm; sai → cả năm", () => {
  const today = "2026-12-10";
  assert.deepEqual(customLeadRange("2026-11-01", "2026-11-15", today), { from: "2026-11-01", to: "2026-11-15" });
  assert.deepEqual(customLeadRange("2026-12-01", "2027-01-31", today), { from: "2026-12-01", to: "2026-12-10" });
  assert.equal(customLeadRange("2026-11-15", "2026-11-01", today), null);
  assert.equal(customLeadRange("2026-02-30", "2026-03-01", today), null);
  assert.equal(customLeadRange("2027-01-01", "2027-01-02", today), null);
  assert.equal(customLeadRange("2020-01-01", "2026-12-01", today), null);
  const f = parseLeadReportFilters({ lp: "custom", lfrom: "2026-11-01", lto: "2026-11-15" }, today);
  assert.equal(f.period, "custom");
  assert.deepEqual(leadReportRange(f, today), { from: "2026-11-01", to: "2026-11-15" });
  const bad = parseLeadReportFilters({ lp: "custom", lfrom: "x" }, today);
  assert.equal(bad.period, "year");
  assert.deepEqual(leadReportRange(bad, today), { from: "2026-01-01", to: "2026-12-10" });
  assert.equal(leadRange(2026, "custom", today), null);
});

test("OGS-286 — Báo cáo Lead không cho chọn trước 2026: link cũ năm 2025 → 2026; Tùy chọn bắt đầu trước 01/01/2026 → từ 01/01/2026", () => {
  const today = "2026-12-10";
  assert.equal(customLeadRange("2025-12-01", "2026-01-15", today), null, "ô Tùy chọn: từ ngày trước 2026 không áp dụng được");
  assert.deepEqual(customLeadRange("2026-01-01", "2026-01-15", today), { from: "2026-01-01", to: "2026-01-15" });
  assert.equal(parseLeadReportFilters({ ly: "2025" }, today).year, 2026);
  assert.equal(parseLeadReportFilters({ ly: "2025", lp: "q4" }, today).period, "q4", "kỳ giữ nguyên, chỉ năm kéo về 2026");
  const link = parseLeadReportFilters({ lp: "custom", lfrom: "2025-11-01", lto: "2026-02-01" }, today);
  assert.deepEqual([link.period, link.from, link.to], ["custom", "2026-01-01", "2026-02-01"]);
  const old = parseLeadReportFilters({ lp: "custom", lfrom: "2025-01-01", lto: "2025-02-01" }, today);
  assert.equal(old.period, "year", "khoảng nằm trọn trước 2026 → về cả năm nay");
});

test("OGS-100 — deal chưa có Ngày nhận lead (đã thay bằng ngày tạo) vẫn được đếm vào đúng tháng", () => {
  // Máy chủ (crm-lead-report.ts → toRow) điền leadDate = ngày tạo deal khi Ngày nhận lead trống; model đếm như mọi lead.
  const rows = [row("2026-11-03", "LEAD", null), row("2026-11-20", "QUALIFIED", 5)];
  const r = assembleLeadReport({ rows, from: "2026-01-01", to: "2026-12-10", granularity: "month", stages, sources: new Map(), people: new Map() });
  assert.equal(r.summary.leads, 2);
  assert.equal(r.buckets.find((b) => b.bucket === "2026-11-01")!.counts.LEAD, 1);
});

test("GP chưa chốt = Lead + Qualified, không gồm Won / Lost", () => {
  const rows = [row("2026-10-02", "WON", 10), row("2026-10-03", "QUALIFIED", 5), row("2026-10-04", "LEAD", 3), row("2026-10-05", "LOST", 7)];
  const r = assembleLeadReport({ rows, from: "2026-10-01", to: "2026-10-22", granularity: "month", stages, sources: new Map(), people: new Map() });
  assert.equal(r.summary.gpOpen, 8);
  assert.equal(r.summary.open, 2);
  assert.equal(r.summary.gpWon, 10);
  assert.equal(r.summary.grossProfit, 25);
});

test("xếp hạng nguồn: GP chưa chốt (Lead + Qualified) và GP đã chốt (Won) tách riêng, Lost không tính", () => {
  const sources = new Map([["a", { id: "a", name: "A", color: "#000" }]]);
  const rows = [
    row("2026-10-02", "WON", 10, { sourceId: "a" }),
    row("2026-10-03", "QUALIFIED", 5, { sourceId: "a" }),
    row("2026-10-04", "LEAD", 3, { sourceId: "a" }),
    row("2026-10-05", "LOST", 7, { sourceId: "a" }),
  ];
  const r = assembleLeadReport({ rows, from: "2026-10-01", to: "2026-10-22", granularity: "month", stages, sources, people: new Map() });
  const a = r.sources.ranking.find((x) => x.key === "a")!;
  assert.deepEqual({ leads: a.leads, gp: a.gp, gpOpen: a.gpOpen, gpWon: a.gpWon }, { leads: 4, gp: 18, gpOpen: 8, gpWon: 10 });
});
