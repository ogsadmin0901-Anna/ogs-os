// node:test — chạy: npx tsx --test src/lib/ceo/ceo-tasks-delivery.test.ts
// OGS-342 — Tab 5 «Hiệu suất công việc» theo mockup: định nghĩa số (spec mục 6), HÀM LỌC CHUNG tab ↔ trang Công việc (số trên tab = số việc
// link mở ra), gom PIC / Khách / Dự án, biểu đồ / Điểm nghẽn, link cũ ?month=, khoá CSS `.ceo-dp`, nối dây trang /ceo và /calendar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CEO_LINK_KEYS,
  CEO_METRICS,
  CEO_NONE,
  bottleneckWidths,
  ceoClockOf,
  ceoLinkHref,
  ceoPeopleFacts,
  deliveryChartRows,
  dueInstant,
  hasCeoLinkParams,
  legacyTasksKy,
  matchesCeoLink,
  matchesCeoMetric,
  parseCeoLink,
  pct1Of,
  summarizeDelivery,
  withoutCeoLink,
  type CeoDeliveryFact,
  type CeoDeliveryRow,
  type CeoDim,
  type CeoLinkFilter,
  type CeoMetric,
} from "./ceo-tasks-model";

const read = (p: string) => readFileSync(p, "utf8");
const at = (iso: string) => new Date(iso);
/** Hạn chỉ có ngày (cột @db.Date đọc ra UTC-midnight) → hết 23:59:59 giờ VN. */
const day = (ymd: string) => dueInstant({ deadline: new Date(`${ymd}T00:00:00.000Z`) });

// Thứ Ba 22/12/2026 12:00 giờ VN.
const NOW = at("2026-12-22T05:00:00Z");
const CLOCK = ceoClockOf(NOW);
const DEC = { from: "2026-12-01", to: "2026-12-31" };

const f = (over: Partial<CeoDeliveryFact> & { id: string }): CeoDeliveryFact => ({
  status: "TODO",
  assigneeId: "u1",
  due: day("2026-12-15"),
  mark: null,
  customerId: null,
  projectId: null,
  ...over,
});

const FACTS: CeoDeliveryFact[] = [
  f({ id: "ontime", status: "DONE", due: day("2026-12-10"), mark: at("2026-12-10T10:00:00Z"), customerId: "c1", projectId: "p1" }),
  f({ id: "late", status: "DONE", due: day("2026-12-05"), mark: at("2026-12-06T02:00:00Z"), assigneeId: "u2", customerId: "c1" }),
  f({ id: "openPast", status: "IN_PROGRESS", due: day("2026-12-18"), projectId: "p1" }), // quá hạn, trong kỳ
  f({ id: "openNov", status: "TODO", due: day("2026-11-20"), assigneeId: "u2" }), // quá hạn, ngoài kỳ — vẫn vào Quá hạn còn mở
  f({ id: "reviewPast", status: "IN_REVIEW", due: day("2026-12-01"), mark: at("2026-11-30T00:00:00Z") }), // chờ duyệt, quá hạn
  f({ id: "blockedNoDue", status: "BLOCKED", due: null, assigneeId: null }), // không hạn: chỉ Blocked
  f({ id: "today", status: "TODO", due: day("2026-12-22") }), // hạn hôm nay (cả ngày) → 7 ngày, chưa quá hạn
  f({ id: "todayMorning", status: "TODO", due: at("2026-12-22T03:00:00Z") }), // 10:00 hôm nay (đã qua) → quá hạn, không vào 7 ngày
  f({ id: "day7", status: "IN_PROGRESS", due: day("2026-12-28"), customerId: "c2" }), // hôm nay + 6 → 7 ngày
  f({ id: "day8", status: "TODO", due: day("2026-12-29") }), // hôm nay + 7 → ngoài 7 ngày
  f({ id: "jan", status: "TODO", due: day("2027-01-02") }), // ngoài kỳ, trong 7 ngày? không (hôm nay + 11)
  f({ id: "doneNov", status: "DONE", due: day("2026-11-10"), mark: at("2026-11-09T00:00:00Z") }), // ngoài kỳ
];

const ids = (metric: CeoMetric) => FACTS.filter((x) => matchesCeoMetric(x, metric, DEC, CLOCK)).map((x) => x.id);

test("OGS-342 mục 6: định nghĩa từng số (kỳ, mốc xong, mọi hạn, lúc xem, 7 ngày không gồm quá hạn)", () => {
  assert.deepEqual(ids("due"), ["ontime", "late", "openPast", "reviewPast", "today", "todayMorning", "day7", "day8"]);
  assert.deepEqual(ids("done"), ["ontime", "late"]);
  assert.deepEqual(ids("ontime"), ["ontime"]);
  assert.deepEqual(ids("late"), ["late"]);
  assert.deepEqual(ids("overdue"), ["openPast", "openNov", "reviewPast", "todayMorning"]);
  assert.deepEqual(ids("blocked"), ["blockedNoDue"]);
  assert.deepEqual(ids("review"), ["reviewPast"]);
  assert.deepEqual(ids("next7"), ["today", "day7"]);
  // Việc không có hạn: không vào Đến hạn / Done / On-time, vẫn vào Blocked.
  const noDue = FACTS.find((x) => x.id === "blockedNoDue") as CeoDeliveryFact;
  for (const m of ["due", "done", "ontime", "late", "overdue", "next7"] as const) assert.equal(matchesCeoMetric(noDue, m, DEC, CLOCK), false, m);
  // Hạn có giờ 00:30 ngày 01/12 giờ VN (17:30 UTC hôm trước) thuộc tháng 12 theo giờ VN.
  assert.equal(matchesCeoMetric(f({ id: "x", due: at("2026-11-30T17:30:00Z") }), "due", DEC, CLOCK), true);
  // Kỳ rỗng (YTD năm chưa tới: from > to) → không việc nào đến hạn.
  assert.equal(matchesCeoMetric(f({ id: "y" }), "due", { from: "2027-01-01", to: "2026-12-31" }, CLOCK), false);
});

test("OGS-342 AC3: phần Người bỏ việc Huỷ và việc Agent; việc chưa giao vẫn tính (dòng «Chưa giao»)", () => {
  const rows = [f({ id: "a" }), f({ id: "c", status: "CANCELLED" }), f({ id: "bot", assigneeId: "agent1" }), f({ id: "none", assigneeId: null })];
  assert.deepEqual(ceoPeopleFacts(rows, new Set(["agent1"])).map((r) => r.id), ["a", "none"]);
});

const NAMES: Record<CeoDim, Map<string, string>> = {
  pic: new Map([
    ["u1", "An"],
    ["u2", "Bình"],
  ]),
  client: new Map([["c1", "Khách 1"]]),
  project: new Map([["p1", "Dự án 1"]]),
};

test("OGS-342 AC4: Đúng hạn = A / B ra % (1 chữ số); B = 0 → null («—»), không chia 0", () => {
  const s = summarizeDelivery(FACTS, DEC, CLOCK, NAMES);
  assert.equal(s.kpis.done, 2);
  assert.equal(s.kpis.ontime, 1);
  assert.equal(s.kpis.onTimePct, 50);
  assert.equal(s.kpis.donePct, 25);
  assert.equal(pct1Of(120, 141), 85.1);
  assert.equal(pct1Of(0, 0), null);
  const none = summarizeDelivery([f({ id: "o", due: day("2026-12-30") })], DEC, CLOCK, NAMES);
  assert.equal(none.kpis.onTimePct, null);
  assert.equal(none.kpis.donePct, 0);
});

test("OGS-342 AC8: kỳ không có việc → mọi số 0, không hàng nào, % null", () => {
  const s = summarizeDelivery([], DEC, CLOCK, NAMES);
  for (const m of CEO_METRICS) assert.equal(s.kpis[m], 0, m);
  assert.equal(s.kpis.onTimePct, null);
  assert.deepEqual(s.rows, { pic: [], client: [], project: [] });
  assert.deepEqual(deliveryChartRows([]), { rows: [], more: 0 });
});

test("OGS-342 AC5: đổi PIC → Khách → Dự án thì tổng mỗi màu (đúng hạn / trễ / quá hạn mở) không đổi; nhóm «none» cho việc chưa gắn", () => {
  const s = summarizeDelivery(FACTS, DEC, CLOCK, NAMES);
  const sum = (rows: CeoDeliveryRow[], k: "ontime" | "late" | "overdue" | "due" | "next7") => rows.reduce((n, r) => n + r[k], 0);
  for (const k of ["ontime", "late", "overdue", "due", "next7"] as const) {
    assert.equal(sum(s.rows.pic, k), s.kpis[k], `pic ${k}`);
    assert.equal(sum(s.rows.client, k), s.kpis[k], `client ${k}`);
    assert.equal(sum(s.rows.project, k), s.kpis[k], `project ${k}`);
  }
  // PIC: xếp Đến hạn giảm dần; việc chưa giao chỉ Blocked (không cột nào của bảng) → không có dòng.
  assert.deepEqual(s.rows.pic.map((r) => [r.key, r.name, r.due]), [["u1", "An", 7], ["u2", "Bình", 1]]);
  assert.ok(s.rows.client.some((r) => r.key === CEO_NONE && r.name === null));
  assert.deepEqual(s.rows.project.find((r) => r.key === "p1")?.name, "Dự án 1");
  // Blocked của việc chưa giao vẫn vào KPI.
  assert.equal(s.kpis.blocked, 1);
});

/** Đi đúng đường của người dùng: số trên tab → link → trang Công việc đọc lại tham số → lọc bằng hàm chung. */
function countByLink(filter: CeoLinkFilter): number {
  const u = new URL(ceoLinkHref(filter), "https://os.example");
  assert.equal(u.pathname, "/calendar");
  assert.equal(u.searchParams.get("view"), "tasks");
  assert.equal(u.searchParams.get("scope"), "company");
  const parsed = parseCeoLink((name) => u.searchParams.get(name));
  assert.ok(parsed, u.search);
  return FACTS.filter((x) => matchesCeoLink(x, parsed, CLOCK)).length;
}

const base = (metric: CeoMetric): CeoLinkFilter => ({ metric, range: DEC, pic: null, client: null, project: null });

test("OGS-342 AC1 / AC6: bấm thẻ KPI hoặc hàng Điểm nghẽn → trang Công việc ra đúng bằng số trên tab", () => {
  const s = summarizeDelivery(FACTS, DEC, CLOCK, NAMES);
  for (const m of CEO_METRICS) assert.equal(countByLink(base(m)), s.kpis[m], m);
  // Link không theo kỳ (Quá hạn / Blocked / Chờ duyệt / 7 ngày) không mang from / to.
  for (const m of ["overdue", "blocked", "review", "next7"] as const) {
    const u = new URL(ceoLinkHref(base(m)), "https://x");
    assert.equal(u.searchParams.has("from"), false, m);
  }
});

test("OGS-342 AC2 / AC5: bấm ô bảng PIC hoặc đoạn cột Delivery → chỉ việc của mục đó thuộc loại đó, đếm khớp ô", () => {
  const s = summarizeDelivery(FACTS, DEC, CLOCK, NAMES);
  for (const dim of ["pic", "client", "project"] as const) {
    for (const row of s.rows[dim]) {
      for (const m of ["due", "ontime", "late", "overdue", "next7"] as const) {
        assert.equal(countByLink({ ...base(m), [dim]: row.key }), row[m], `${dim} ${row.key} ${m}`);
      }
    }
  }
});

test("OGS-342: tham số link — đọc / ghi / Xoá lọc; tham số sai → trang thường (null)", () => {
  const sp = new URLSearchParams("view=tasks&scope=company&from=2026-12-01&to=2026-12-31&pic=u1&done=late&plan=week");
  assert.equal(hasCeoLinkParams((n) => sp.get(n)), true);
  assert.deepEqual(parseCeoLink((n) => sp.get(n)), { metric: "late", range: DEC, pic: "u1", client: null, project: null });
  const cleared = withoutCeoLink(sp);
  assert.equal(cleared.toString(), "view=tasks&scope=company&plan=week");
  for (const k of CEO_LINK_KEYS) assert.equal(cleared.has(k), false, k);
  const parse = (q: string) => {
    const p = new URLSearchParams(q);
    return parseCeoLink((n) => p.get(n));
  };
  assert.equal(parse("view=tasks&scope=company"), null);
  assert.deepEqual(parse("overdue=1&client=none"), { metric: "overdue", range: null, pic: null, client: "none", project: null });
  assert.deepEqual(parse("state=review"), { metric: "review", range: null, pic: null, client: null, project: null });
  assert.equal(parse("from=2026-12-01"), null, "Đến hạn thiếu to");
  assert.equal(parse("done=all&to=2026-12-31&from=x"), null, "ngày lạ");
  assert.equal(parse("overdue=1&next7=1"), null, "2 số cùng lúc");
  assert.equal(parse("state=wip"), null);
  assert.equal(parse("overdue=1&pic=a%20b"), null, "id lạ");
});

test("OGS-342: biểu đồ 10 mục lớn nhất + «và N mục khác»; thanh Điểm nghẽn theo số lớn nhất", () => {
  const rows: CeoDeliveryRow[] = Array.from({ length: 13 }, (_, i) => ({
    key: `k${i}`,
    name: `N${i}`,
    due: 0,
    done: 0,
    ontime: i,
    late: 0,
    overdue: 0,
    blocked: 0,
    review: 0,
    next7: 0,
    onTimePct: null,
  }));
  const chart = deliveryChartRows(rows);
  assert.equal(chart.rows.length, 10);
  assert.equal(chart.rows[0].key, "k12");
  assert.equal(chart.more, 2, "k0 tổng 0 không tính");
  assert.deepEqual(bottleneckWidths([4, 3, 12]), [33.3, 25, 100]);
  assert.deepEqual(bottleneckWidths([0, 0, 0]), [0, 0, 0]);
});

test("OGS-342 mục 9: link cũ ?month= / ?year= của tab → ?ky= cùng kỳ", () => {
  assert.equal(legacyTasksKy({ month: "2026-11" }), "2026-11");
  assert.equal(legacyTasksKy({ year: "2027" }), "2027");
  assert.equal(legacyTasksKy({ month: "2026-13", year: "2026" }), "2026");
  assert.equal(legacyTasksKy({}), null);
  const page = read("src/app/(dashboard)/ceo/page.tsx");
  assert.match(page, /tab === "tasks" && !params\[CEO_PERIOD_PARAM\] \? legacyTasksKy\(params\)/);
  assert.match(page, /redirect\(`\/ceo\?tab=tasks&\$\{CEO_PERIOD_PARAM\}=\$\{legacyTasks\}`\)/);
});

/** Selector của file CSS — tách cả luật đầu tiên trong @media (không bị gộp với dòng @media). */
function cssSelectors(css: string): string[] {
  const out: string[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{/g)) {
    const sel = m[1].trim();
    if (!sel || sel.startsWith("@") || /^(to|from|\d+%)$/.test(sel)) continue;
    out.push(...sel.split(",").map((s) => s.trim()));
  }
  return out;
}

test("OGS-342 AC9: CSS Tab 5 khoá trong `.ceo-dp` (kể cả luật đầu trong @media), không lọt sang tab khác", () => {
  const css = read("src/components/ceo/ceo-tasks-tab5.css");
  const selectors = cssSelectors(css);
  assert.ok(selectors.length > 60);
  for (const sel of selectors) assert.match(sel, /^\.ceo-dp\b/, sel);
  // Luật đầu tiên trong mỗi @media được kiểm.
  for (const sel of [".ceo-dp *", ".ceo-dp"]) assert.ok(selectors.includes(sel), sel);
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ""), /:root|^\s*\*\s*\{/m);
  // Bộ tách selector bắt được luật đầu trong @media (test giả).
  assert.deepEqual(cssSelectors("@media (max-width: 1px) { .x { a: b } .ceo-dp .y { a: b } }"), [".x", ".ceo-dp .y"]);
  // Giữ 2 mốc của mockup.
  assert.match(css, /@media \(max-width: 1100px\)/);
  assert.match(css, /@media \(max-width: 700px\)/);
  // Chỉ file Tab 5 nạp CSS Tab 5; Tab 5 không nạp CSS của Tab 1 / Tab 2; trang /ceo đặt khung `.ceo-dp` cho riêng Tab 5.
  // OGS-380: phần đầu riêng Tab 5 đã bỏ (dùng phần đầu chung ceo-tab-hero.tsx) — CSS Tab 5 nạp ở file tab; CSS .dp-hero / .dp-period bỏ.
  assert.match(read("src/components/ceo/ceo-tasks-tab.tsx"), /import "\.\/ceo-tasks-tab5\.css";/);
  assert.doesNotMatch(css, /\.dp-hero|\.dp-period/);
  for (const file of ["ceo-tasks-tab.tsx", "ceo-tasks-view.tsx", "ceo-tasks-chart.tsx"]) {
    assert.doesNotMatch(read(`src/components/ceo/${file}`), /ceo-mockup\.css|radar-tab2\.css|plan-tab1\.css|ceo-mock\b|ceo-plan\b/, file);
  }
  for (const file of ["radar/radar-header.tsx", "radar/plan-ui.tsx", "ceo-cash-view.tsx", "ceo-clients-view.tsx", "ceo-tab-hero.tsx"]) {
    assert.doesNotMatch(read(`src/components/ceo/${file}`), /ceo-tasks-tab5\.css|ceo-dp/, file);
  }
  assert.match(read("src/components/ceo/ceo-tasks-tab.tsx"), /<div className="ceo-dp" data-ceo-tasks>/);
  // Bảng cuộn ngang trong khung (màn 390px không tràn).
  assert.match(css, /\.ceo-dp \.dp-table-wrap \{\s*overflow: auto;/);
});

test("OGS-342: nối dây — tab và trang Công việc đọc cùng tập việc + cùng hàm lọc; thanh tab + phần đầu chung; chip Lọc từ CEO", () => {
  const server = read("src/lib/ceo/ceo-tasks-server.ts");
  assert.match(server, /summarizeDelivery\(load\.people, range, ceoClockOf\(now\), load\.names\)/);
  assert.match(server, /const load = await loadDeliveryFacts\(session, filter\.range \?\? NO_RANGE\);/);
  assert.match(server, /load\.people\.filter\(\(f\) => matchesCeoLink\(f, filter, clock\)\)/);
  // Tập việc: bỏ Deal / Epic / Huỷ, đã vào làm (baseWhere), việc Agent tách bằng ceoPeopleFacts.
  assert.match(server, /return \{ people: ceoPeopleFacts\(facts, agentIdSet\)/);
  const tab = read("src/components/ceo/ceo-tasks-tab.tsx");
  assert.match(tab, /<CeoHeader subtitle=\{t\("subtitle"\)\} active="tasks" locale=\{locale\} shell=\{shell\} \/>/);
  assert.match(tab, /<CeoTabHero tab="tasks" locale=\{locale\} title=\{t\("hero\.title"\)\} desc=\{t\("hero\.desc"\)\} period=\{shell\.period\} today=\{today\} \/>/);
  assert.match(read("src/app/(dashboard)/ceo/page.tsx"), /<CeoTasksTab session=\{session\} period=\{period\} today=\{today\} locale=\{locale\} shell=\{shell\} \/>/);
  const calendar = read("src/app/(dashboard)/calendar/page.tsx");
  assert.match(calendar, /parseCeoLink\(/);
  assert.match(calendar, /loadCeoLinkedWork\(session, ceoFilter\)/);
  assert.match(calendar, /ceoLink=\{ceoLink\}/);
  const linked = read("src/lib/tasks/ceo-link-work.ts");
  assert.match(linked, /loadCeoLinkIds\(session, filter, now\)/);
  const view = read("src/components/my-tasks/my-tasks-view.tsx");
  assert.match(view, /pinned: ceoOn/);
  assert.match(view, /<CeoLinkChip view=\{ceo\}/);
  assert.match(read("src/components/my-tasks/ceo-link-chip.tsx"), /t\("xoaLoc"\)/);
  // Không thêm ô lọc mới vào Công việc V3: chip là chỗ duy nhất nói về bộ lọc CEO.
  assert.doesNotMatch(read("src/components/my-tasks/my-work-filter.tsx"), /CeoLink|ceoLink|ceo-tasks-model/);
});
