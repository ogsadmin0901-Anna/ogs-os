// node:test — chạy: npx tsx --test src/lib/ceo/ceo-period-model.test.ts
// Bộ chọn kỳ chung của CEO Command Center (OGS-337): Năm / Quý / Tháng / YTD, năm 2026 / 2027, ?ky= + cookie, khoảng ngày.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CEO_PERIOD_MODES,
  CEO_PERIOD_PARAM,
  CEO_PERIOD_YEARS,
  ceoPeriodParam,
  ceoPeriodRange,
  changeCeoPeriod,
  defaultCeoPeriod,
  parseCeoPeriodValue,
  resolveCeoPeriod,
} from "./ceo-period-model";
import { ceoTabHref } from "./goal-business-model";

const TODAY = "2026-12-28";
const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

test("4 loại kỳ đúng spec (Năm, Quý, Tháng, YTD), năm 2026 / 2027; mặc định = Năm của hôm nay", () => {
  assert.deepEqual([...CEO_PERIOD_MODES], ["year", "quarter", "month", "ytd"]);
  assert.deepEqual([...CEO_PERIOD_YEARS], [2026, 2027]);
  assert.deepEqual(defaultCeoPeriod(TODAY), { mode: "year", year: 2026, quarter: 4, month: 12, asOf: TODAY });
  // Hôm nay ngoài 2026–2027 → kẹp.
  assert.equal(defaultCeoPeriod("2028-03-01").year, 2027);
  assert.equal(defaultCeoPeriod("2025-03-01").year, 2026);
});

test("?ky=: đọc / ghi 2 chiều; dạng lạ, năm ngoài 2026–2027 → null", () => {
  for (const v of ["2026", "2027", "2026-q1", "2027-q4", "2026-01", "2027-12", "2026-ytd", "2027-ytd"]) {
    const p = parseCeoPeriodValue(v, TODAY);
    assert.ok(p, v);
    assert.equal(ceoPeriodParam(p), v);
  }
  assert.deepEqual(parseCeoPeriodValue("2027-q3", TODAY), { mode: "quarter", year: 2027, quarter: 3, month: 7, asOf: TODAY });
  assert.deepEqual(parseCeoPeriodValue("2026-05", TODAY), { mode: "month", year: 2026, quarter: 2, month: 5, asOf: TODAY });
  for (const bad of ["", "abc", "2025", "2028-ytd", "2026-q5", "2026-13", "2026-00", "2026-1", undefined, null]) {
    assert.equal(parseCeoPeriodValue(bad, TODAY), null, String(bad));
  }
  assert.equal(parseCeoPeriodValue(["2027", "2026"], TODAY)?.year, 2027);
});

test("AC4: kỳ đang chọn = ?ky= hợp lệ → cookie hợp lệ → mặc định (đổi tab bằng link không mang ?ky= vẫn giữ kỳ qua cookie)", () => {
  assert.equal(ceoPeriodParam(resolveCeoPeriod("2027-q2", "2026-ytd", TODAY)), "2027-q2");
  assert.equal(ceoPeriodParam(resolveCeoPeriod(undefined, "2026-ytd", TODAY)), "2026-ytd");
  assert.equal(ceoPeriodParam(resolveCeoPeriod("xx", "2026-03", TODAY)), "2026-03");
  assert.equal(ceoPeriodParam(resolveCeoPeriod(undefined, "rác", TODAY)), "2026");
});

test("AC4: link 7 tab mang kỳ đang chọn (?ky=) để đổi tab giữ nguyên kỳ", () => {
  assert.equal(ceoTabHref("goals", "2026-ytd"), "/ceo?ky=2026-ytd");
  assert.equal(ceoTabHref("radar", "2027-q2"), "/ceo?tab=radar&ky=2027-q2");
  assert.equal(ceoTabHref("cash"), "/ceo?tab=cash");
  const ui = read("src/components/ceo/ceo-ui.tsx");
  assert.match(ui, /href: ceoTabHref\(key, shell\.period\)/);
  // Bộ chọn ghi ?ky= + cookie (giữ các tham số khác của tab).
  const bar = read("src/components/ceo/ceo-period-bar.tsx");
  assert.match(bar, /document\.cookie = `\$\{CEO_PERIOD_COOKIE\}=/);
  assert.match(bar, /sp\.set\(CEO_PERIOD_PARAM, ky\)/);
  assert.equal(CEO_PERIOD_PARAM, "ky");
  // Trang đọc ?ky= rồi cookie.
  const page = read("src/app/(dashboard)/ceo/page.tsx");
  assert.match(page, /resolveCeoPeriod\(params\[CEO_PERIOD_PARAM\], \(await cookies\(\)\)\.get\(CEO_PERIOD_COOKIE\)\?\.value, today\)/);
});

test("đổi kỳ trên bộ chọn: đổi loại giữ năm; đổi năm → quý / tháng gợi ý theo năm mới; đổi quý / tháng giữ khớp nhau", () => {
  const p = defaultCeoPeriod(TODAY);
  assert.equal(ceoPeriodParam(changeCeoPeriod(p, { mode: "quarter" })), "2026-q4");
  assert.equal(ceoPeriodParam(changeCeoPeriod(p, { mode: "month" })), "2026-12");
  assert.equal(ceoPeriodParam(changeCeoPeriod(p, { mode: "ytd" })), "2026-ytd");
  const m = changeCeoPeriod(p, { mode: "month" });
  assert.equal(ceoPeriodParam(changeCeoPeriod(m, { year: 2027 })), "2027-01");
  assert.equal(ceoPeriodParam(changeCeoPeriod(changeCeoPeriod(p, { mode: "quarter" }), { quarter: 2 })), "2026-q2");
  assert.equal(changeCeoPeriod(m, { month: 8 }).quarter, 3);
  assert.equal(changeCeoPeriod(p, { year: 2030 }).year, 2027);
});

test("khoảng ngày: năm / quý / tháng (gồm tháng 2) / YTD (01/01 → hôm nay; năm đã qua → hết 31/12; năm chưa tới → rỗng)", () => {
  const at = (v: string, today = TODAY) => ceoPeriodRange(parseCeoPeriodValue(v, today)!);
  assert.deepEqual(at("2027"), { from: "2027-01-01", to: "2027-12-31", months: Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, "0")}`), empty: false });
  assert.deepEqual(at("2026-q2"), { from: "2026-04-01", to: "2026-06-30", months: ["2026-04", "2026-05", "2026-06"], empty: false });
  assert.equal(at("2026-02").to, "2026-02-28");
  assert.deepEqual(at("2026-ytd", "2026-03-15"), { from: "2026-01-01", to: "2026-03-15", months: ["2026-01", "2026-02", "2026-03"], empty: false });
  assert.equal(at("2026-ytd", "2027-02-01").to, "2026-12-31");
  const future = at("2027-ytd");
  assert.equal(future.empty, true);
  assert.deepEqual(future.months, []);
  assert.ok(future.to < future.from, "khoảng rỗng — không ngày nào lọt vào");
});
