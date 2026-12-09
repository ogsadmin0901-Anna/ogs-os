import { test } from "node:test";
import assert from "node:assert/strict";
import {
  currentVersion,
  earliestEffectiveFrom,
  effectiveFromError,
  formulaFor,
  isPeriod,
  kpiInputSchema,
  kpiSnapshotInputSchema,
  kpiUsageInputSchema,
  kpiVersionInputSchema,
  nextVersionNo,
  periodEnd,
  periodStart,
  planSnapshot,
  suggestedEffectiveFrom,
  versionForPeriod,
  ymd,
  type VersionFact,
} from "./kpi-model";

const day = (s: string) => new Date(`${s}T00:00:00Z`);
const v1: VersionFact = { id: "v1", versionNo: 1, effectiveFrom: day("2026-01-01") };

test("kỳ: YYYY-MM, ngày đầu / cuối kỳ (cả tháng 2 năm nhuận)", () => {
  assert.equal(isPeriod("2026-11"), true);
  assert.equal(isPeriod("2026-13"), false);
  assert.equal(isPeriod("2026-1"), false);
  assert.equal(ymd(periodStart("2026-11")), "2026-11-01");
  assert.equal(ymd(periodEnd("2026-11")), "2026-11-30");
  assert.equal(ymd(periodEnd("2028-02")), "2028-02-29");
  assert.equal(ymd(periodEnd("2026-12")), "2026-12-31");
});

test("số phiên bản: lớn nhất + 1; hiện hành = số lớn nhất", () => {
  assert.equal(nextVersionNo([]), 1);
  assert.equal(nextVersionNo([1, 3, 2]), 4);
  assert.equal(currentVersion([]), null);
  assert.equal(currentVersion([{ versionNo: 1 }, { versionNo: 2 }])?.versionNo, 2);
});

test("AC4: NMV v1 đã chốt kỳ cũ → tạo v2 → số kỳ cũ vẫn v1, kỳ chốt sau ghi v2", () => {
  // Kỳ cũ 2026-10, 2026-11 chốt với v1.
  const locked: string[] = [];
  const p10 = planSnapshot("2026-10", [v1], locked);
  assert.deepEqual(p10, { ok: true, versionId: "v1", versionNo: 1 });
  locked.push("2026-10");
  const p11 = planSnapshot("2026-11", [v1], locked);
  assert.equal(p11.ok && p11.versionNo, 1);
  locked.push("2026-11");
  const snapshots = [
    { period: "2026-10", value: 1_000, versionNo: 1 },
    { period: "2026-11", value: 1_200, versionNo: 1 },
  ];

  // Tạo v2 hôm nay (10/12/2026): ngày hiệu lực hợp lệ vì sau kỳ đã chốt.
  const today = day("2026-12-10");
  assert.equal(ymd(suggestedEffectiveFrom(today, [v1], locked)), "2026-12-10");
  assert.equal(effectiveFromError(today, [v1], locked), null);
  const v2: VersionFact = { id: "v2", versionNo: nextVersionNo([1]), effectiveFrom: today };
  assert.equal(v2.versionNo, 2);

  // Số kỳ cũ là bản lưu riêng — không có bước nào đổi lại; luật chọn bản cho kỳ cũ vẫn ra v1.
  assert.deepEqual(snapshots.map((s) => [s.period, s.value, s.versionNo]), [
    ["2026-10", 1_000, 1],
    ["2026-11", 1_200, 1],
  ]);
  assert.equal(versionForPeriod([v1, v2], "2026-11")?.versionNo, 1);
  // Kỳ chốt sau ghi v2. Kỳ đã chốt không chốt lại được.
  const p12 = planSnapshot("2026-12", [v1, v2], locked);
  assert.deepEqual(p12, { ok: true, versionId: "v2", versionNo: 2 });
  assert.equal(planSnapshot("2026-11", [v1, v2], locked).ok, false);
});

test("không hồi tố: bản mới không được có hiệu lực trong / trước kỳ đã chốt hoặc trước bản hiện có", () => {
  const locked = ["2026-10", "2026-11"];
  assert.equal(ymd(earliestEffectiveFrom([v1], locked)!), "2026-12-01");
  assert.match(effectiveFromError(day("2026-11-15"), [v1], locked) ?? "", /2026-12-01/);
  assert.equal(effectiveFromError(day("2026-12-01"), [v1], locked), null);
  // Chưa chốt kỳ nào: chỉ cần không trước bản hiện có.
  assert.match(effectiveFromError(day("2025-12-31"), [v1], []) ?? "", /2026-01-01/);
  assert.equal(earliestEffectiveFrom([], []), null);
  // Hôm nay sớm hơn ngày sớm nhất → gợi ý ngày sớm nhất.
  assert.equal(ymd(suggestedEffectiveFrom(day("2026-11-20"), [v1], locked)), "2026-12-01");
});

test("chọn bản theo kỳ: hiệu lực mới nhất ≤ ngày cuối kỳ; chưa bản nào hiệu lực → không chốt được", () => {
  const v2: VersionFact = { id: "v2", versionNo: 2, effectiveFrom: day("2026-12-15") };
  assert.equal(versionForPeriod([v1, v2], "2026-12")?.id, "v2");
  assert.equal(versionForPeriod([v1, v2], "2027-01")?.id, "v2");
  assert.equal(versionForPeriod([v2], "2026-11"), null);
  const r = planSnapshot("2026-11", [v2], []);
  assert.equal(r.ok, false);
  assert.equal(planSnapshot("2026/11", [v1], []).ok, false);
});

test("công thức nội bộ chỉ ra khi có quyền", () => {
  assert.equal(formulaFor("NMV = GMV − hoàn − hủy", true), "NMV = GMV − hoàn − hủy");
  assert.equal(formulaFor("NMV = GMV − hoàn − hủy", false), null);
});

test("kiểm dữ liệu nhập KPI / phiên bản / chốt số / nơi dùng", () => {
  const k = kpiInputSchema.parse({ code: " nmv ", name: "Net Merchandise Value", grain: "ORDER", timezone: "" });
  assert.equal(k.code, "NMV");
  assert.equal(k.timezone, "Asia/Ho_Chi_Minh");
  assert.equal(k.definition, null);
  assert.equal(kpiInputSchema.safeParse({ code: "N M V", name: "x", grain: "ORDER" }).success, false);
  assert.equal(kpiInputSchema.safeParse({ code: "NMV", name: "x", grain: "DAY" }).success, false);

  const v = kpiVersionInputSchema.parse({ definition: "Định nghĩa", formula: "", effectiveFrom: "2026-12-10" });
  assert.equal(ymd(v.effectiveFrom), "2026-12-10");
  assert.equal(v.formula, null);
  assert.equal(kpiVersionInputSchema.safeParse({ definition: "x", effectiveFrom: "2026-02-30" }).success, false);
  assert.equal(kpiVersionInputSchema.safeParse({ definition: " ", effectiveFrom: "2026-12-10" }).success, false);

  assert.equal(kpiSnapshotInputSchema.parse({ period: "2026-11", value: "1234,5" }).value, 1234.5);
  assert.equal(kpiSnapshotInputSchema.safeParse({ period: "2026-11", value: "" }).success, false);
  assert.equal(kpiSnapshotInputSchema.safeParse({ period: "2026-11", value: "abc" }).success, false);
  assert.equal(kpiSnapshotInputSchema.safeParse({ period: "11/2026", value: 1 }).success, false);

  assert.equal(kpiUsageInputSchema.safeParse({ name: "Tổng quan CEO", path: "/ceo" }).success, true);
  assert.equal(kpiUsageInputSchema.safeParse({ name: "Báo cáo", path: "javascript:alert(1)" }).success, false);
});
