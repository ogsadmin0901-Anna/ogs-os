// node:test — chạy: npx tsx --test src/lib/ceo/ceo-ai-model.test.ts
// OGS-344 — Tab 7 «Quản trị bằng AI»: trạng thái 3 mức, gộp lượt chạy theo bot, Success Rate, Cost, cảnh báo agent, khung Risk alerts (≤ 5,
// mức cao nhất), khoá CSS `.ceo-ai7`, nối dây (chỉ đọc, không nút duyệt / xoá / phát hành, giữ khối cảnh báo cũ + hộp Chờ CEO duyệt).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  RISK_ALERT_MAX,
  agentAlertsOf,
  agentControlHref,
  agentStatusOf,
  buildCeoAgentsView,
  successRateOf,
  topRiskAlerts,
  vnRangeInstants,
  type CeoAgentFacts,
} from "./ceo-ai-model";

const read = (p: string) => readFileSync(p, "utf8");
const NOW = new Date("2026-12-28T05:00:00Z");
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);
const bot = (id: string, extra: Partial<{ locked: boolean; stopped: boolean }> = {}) => ({ id, name: `Bot ${id}`, locked: false, stopped: false, ...extra });

test("trạng thái 3 mức: Dừng / khoá → Idle; lỗi hoặc quá 5 phút không báo → Error; đang làm → Active; còn lại → Idle", () => {
  const b = { locked: false, stopped: false };
  assert.equal(agentStatusOf(b, [{ state: "working", updatedAt: ago(1) }], NOW).status, "active");
  for (const state of ["idle", "paused", "waiting"]) assert.equal(agentStatusOf(b, [{ state, updatedAt: ago(1) }], NOW).status, "idle", state);
  assert.equal(agentStatusOf(b, [], NOW).status, "idle");
  assert.deepEqual(agentStatusOf(b, [{ state: "error", updatedAt: ago(1) }], NOW), { status: "error", reason: "error", errorLanes: 1 });
  assert.deepEqual(agentStatusOf(b, [{ state: "working", updatedAt: ago(6) }], NOW), { status: "error", reason: "offline", errorLanes: 1 });
  // Một bản chạy lỗi là đủ Error, kể cả khi bản khác đang làm.
  assert.equal(agentStatusOf(b, [{ state: "working", updatedAt: ago(1) }, { state: "error", updatedAt: ago(2) }], NOW).status, "error");
  // Đã bấm Dừng / bị khoá → Idle (dù bản chạy cũ mất kết nối).
  assert.equal(agentStatusOf({ locked: false, stopped: true }, [{ state: "error", updatedAt: ago(60) }], NOW).status, "idle");
  assert.equal(agentStatusOf({ locked: true, stopped: false }, [{ state: "working", updatedAt: ago(1) }], NOW).status, "idle");
});

test("AC3: Success Rate = thành công ÷ (thành công + lỗi); không có lượt chạy → null («Chưa có dữ liệu»)", () => {
  assert.equal(successRateOf(594, 36), 94.3);
  assert.equal(successRateOf(0, 3), 0);
  assert.equal(successRateOf(0, 0), null);
});

test("AC2: mỗi dòng = 1 tài khoản bot, gộp mọi bản chạy; Cost tổng costUsd, lượt thiếu chi phí đếm riêng; không có số giả", () => {
  const facts: CeoAgentFacts = {
    bots: [bot("dev"), bot("po"), bot("tester")],
    runs: [
      // Bot dev: 2 nhóm ok / lỗi (đã gộp dev-1, dev-2 ở máy chủ theo userId).
      { userId: "dev", ok: true, runs: 10, costRuns: 8, costUsd: 4.125 },
      { userId: "dev", ok: false, runs: 2, costRuns: 2, costUsd: 0.5 },
      // Bot po: mọi lượt đều thiếu chi phí → Cost «Chưa có dữ liệu», không 0.
      { userId: "po", ok: true, runs: 3, costRuns: 0, costUsd: 0 },
    ],
    lanes: [
      { userId: "dev", state: "working", updatedAt: ago(1) },
      { userId: "dev", state: "idle", updatedAt: ago(1) },
      { userId: "po", state: "error", updatedAt: ago(1) },
    ],
    waiting: new Map([["dev", 4]]),
  };
  const v = buildCeoAgentsView(facts, NOW);
  assert.equal(v.rows.length, 3);
  const [dev, po, tester] = v.rows;
  assert.deepEqual(
    { s: dev.success, f: dev.failed, r: dev.review, c: dev.costUsd, m: dev.missingCost, st: dev.status },
    { s: 10, f: 2, r: 4, c: 4.63, m: 2, st: "active" },
  );
  assert.equal(dev.href, agentControlHref("dev"));
  assert.deepEqual({ c: po.costUsd, m: po.missingCost, st: po.status, why: po.errorReason }, { c: null, m: 3, st: "error", why: "error" });
  // Kỳ không có lượt chạy → Cost null, không hiện 0 USD.
  assert.deepEqual({ s: tester.success, f: tester.failed, c: tester.costUsd, m: tester.missingCost, st: tester.status }, { s: 0, f: 0, c: null, m: 0, st: "idle" });
  assert.deepEqual(v.kpis, { total: 3, active: 1, idle: 1, error: 1, success: 13, failed: 2, successRate: 86.7, review: 4, costUsd: 4.63, missingCost: 5 });
  // Biểu đồ: 1 cặp cột / bot có lượt chạy trong kỳ.
  assert.deepEqual(v.chart, [
    { id: "dev", name: "Bot dev", success: 10, failed: 2 },
    { id: "po", name: "Bot po", success: 3, failed: 0 },
  ]);
});

test("AC1 / AC3: kỳ không có lượt chạy nào → Success Rate và Cost = null", () => {
  const v = buildCeoAgentsView({ bots: [bot("a")], runs: [], lanes: [], waiting: new Map() }, NOW);
  assert.equal(v.kpis.successRate, null);
  assert.equal(v.kpis.costUsd, null);
  assert.deepEqual(v.chart, []);
  const empty = buildCeoAgentsView({ bots: [], runs: [], lanes: [], waiting: new Map() }, NOW);
  assert.deepEqual(empty.kpis, { total: 0, active: 0, idle: 0, error: 0, success: 0, failed: 0, successRate: null, review: 0, costUsd: null, missingCost: 0 });
});

test("khoảng kỳ theo giờ VN (gồm 2 đầu); kỳ chưa tới → null", () => {
  const r = vnRangeInstants({ from: "2027-01-01", to: "2027-03-31" });
  assert.equal(r?.gte.toISOString(), "2026-12-31T17:00:00.000Z");
  assert.equal(r?.lt.toISOString(), "2027-03-31T17:00:00.000Z");
  assert.equal(vnRangeInstants({ from: "2027-01-01", to: "2026-12-31" }), null);
});

test("cảnh báo agent: Error → mức cao, có việc chờ duyệt → mức vừa, link Agent Control", () => {
  const v = buildCeoAgentsView(
    {
      bots: [bot("a"), bot("b")],
      runs: [],
      lanes: [{ userId: "a", state: "working", updatedAt: ago(30) }],
      waiting: new Map([
        ["a", 2],
        ["b", 1],
      ]),
    },
    NOW,
  );
  const alerts = agentAlertsOf(v.rows);
  assert.deepEqual(
    alerts.map((a) => [a.key, a.severity, a.href]),
    [
      ["AGENT_ERROR:a", "HIGH", agentControlHref("a")],
      ["AGENT_REVIEW:a", "MEDIUM", agentControlHref("a")],
      ["AGENT_REVIEW:b", "MEDIUM", agentControlHref("b")],
    ],
  );
  const err = alerts[0];
  assert.ok(err.kind === "agentError" && err.reason === "offline" && err.lanes === 1);
});

test("AC4: Risk alerts tối đa 5 dòng, mức cao nhất trước, giữ thứ tự gốc trong cùng mức", () => {
  const list = [
    { key: "o1", severity: "MEDIUM" as const },
    { key: "o2", severity: "HIGH" as const },
    { key: "o3", severity: "LOW" as const },
    { key: "o4", severity: "HIGH" as const },
    { key: "a1", severity: "HIGH" as const },
    { key: "a2", severity: "MEDIUM" as const },
    { key: "a3", severity: "MEDIUM" as const },
  ];
  assert.equal(RISK_ALERT_MAX, 5);
  assert.deepEqual(
    topRiskAlerts(list).map((a) => a.key),
    ["o2", "o4", "a1", "o1", "a2"],
  );
  assert.deepEqual(topRiskAlerts([]), []);
});

/** Selector của file CSS — tách cả luật đầu tiên trong @media. */
function cssSelectors(css: string): string[] {
  const out: string[] = [];
  for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{/g)) {
    const sel = m[1].trim();
    if (!sel || sel.startsWith("@") || /^(to|from|\d+%)$/.test(sel)) continue;
    out.push(...sel.split(",").map((s) => s.trim()));
  }
  return out;
}

test("CSS Tab 7 khoá trong `.ceo-ai7` (kể cả trong @media); có đủ phần riêng mockup; Tab 7 nạp CSS chung Tab 5", () => {
  const css = read("src/components/ceo/ceo-ai-tab7.css");
  const selectors = cssSelectors(css);
  assert.ok(selectors.length > 10);
  for (const sel of selectors) assert.match(sel, /^\.ceo-ai7\b/, sel);
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ""), /:root|^\s*\*\s*\{/m);
  // Giá trị mockup phần riêng Tab 7.
  assert.match(css, /\.ceo-ai7 \.dp-pill\.dp-red \{\s*background: #fce9e4;\s*color: #a84839;/);
  assert.match(css, /\.ceo-ai7 \.dp-risk \{\s*display: flex;\s*gap: 12px;\s*align-items: flex-start;\s*padding: 14px 0;\s*border-bottom: 1px solid var\(--dp-line\);/);
  assert.match(css, /\.ceo-ai7 \.dp-risk \.dp-dot\.dp-danger \{\s*background: var\(--dp-red\);/);
  // OGS-380: phần đầu riêng Tab 7 đã bỏ (dùng phần đầu chung) — CSS nạp ở file tab.
  const aiTab = read("src/components/ceo/ceo-ai-tab.tsx");
  assert.match(aiTab, /import "\.\/ceo-tasks-tab5\.css";/);
  assert.match(aiTab, /import "\.\/ceo-ai-tab7\.css";/);
  assert.match(aiTab, /<div className="ceo-dp ceo-ai7" data-ceo-ai>/);
  // Tab khác không nạp CSS Tab 7.
  for (const file of ["ceo-tasks-tab.tsx", "ceo-tasks-view.tsx", "ceo-tab-hero.tsx", "radar/radar-header.tsx", "radar/plan-ui.tsx", "ceo-cash-view.tsx", "ceo-clients-view.tsx"]) {
    assert.doesNotMatch(read(`src/components/ceo/${file}`), /ceo-ai-tab7\.css|ceo-ai7/, file);
  }
});

test("AC5 / nối dây: tab chỉ đọc — không nút duyệt / xoá / phát hành; giữ khối cảnh báo cũ (OGS-380: bỏ hộp Chờ CEO duyệt); máy chủ kiểm quyền, không ghi", () => {
  const view = read("src/components/ceo/ceo-ai-view.tsx");
  assert.doesNotMatch(view, /@\/actions\//);
  assert.doesNotMatch(view, /approve|delete|publish|release|onSubmit/i);
  assert.match(view, /<Link href=\{r\.href\} className="dp-btn"/);
  const tab = read("src/components/ceo/ceo-ai-tab.tsx");
  assert.match(tab, /<CeoHeader subtitle=\{t\("subtitle"\)\} active="ai" locale=\{locale\} shell=\{shell\} \/>/);
  assert.match(tab, /<CeoTabHero tab="ai" locale=\{locale\} title=\{t\("hero\.title"\)\} desc=\{t\("hero\.desc"\)\} period=\{shell\.period\} today=\{shell\.today\} \/>/);
  assert.match(tab, /<CeoAiAlertsView data=\{data\} \/>/);
  assert.doesNotMatch(tab, /CeoApprovalsBox/);
  assert.match(tab, /const ALERTS_ANCHOR_ID = "ceo-ai-alerts";/);
  const server = read("src/lib/ceo/ceo-ai-server.ts");
  const gate = server.indexOf("if (!(await canUseCeoAlerts(session))) throw new CeoAlertError(CEO_ALERT_MSG.denied, 403);");
  assert.ok(gate > 0 && gate < server.indexOf("db.user.findMany"));
  assert.doesNotMatch(server, /\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/);
  assert.doesNotMatch(server, /\bcached\(|createNotification|anthropic|openai/i);
  assert.match(server, /waitingByBot\(ids\)/);
  // Tab theo kỳ chung: OGS-380 bỏ cờ periodLinked — phần đầu chung luôn theo kỳ (CeoPeriodBar linked), trang truyền kỳ qua shell.
  assert.match(read("src/app/(dashboard)/ceo/page.tsx"), /<CeoAiTab session=\{session\} locale=\{locale\} shell=\{shell\} \/>/);
});
