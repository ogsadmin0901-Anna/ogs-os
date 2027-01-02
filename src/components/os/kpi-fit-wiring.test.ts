// node:test — chạy: npx tsx --test src/components/os/kpi-fit-wiring.test.ts
// OGS-442 — thẻ KPI đầu tab (7 tab Tổng quan CEO, Khách hàng Studio, People Studio): số 1 dòng, không bẻ giữa chữ số, co chữ bằng bộ đo
// dùng chung (src/components/os/use-kpi-fit.ts + src/lib/kpi-fit-model.ts), giữ số cột. Tài chính (OGS-441) dùng cùng bộ đo.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

/** Khối khai báo của 1 luật CSS (luật đầu tiên khớp đúng selector, ngoài @media). */
function rule(css: string, selector: string): string {
  const i = css.indexOf(`\n${selector} {`);
  assert.ok(i >= 0, `thiếu luật ${selector}`);
  return css.slice(i, css.indexOf("}", i));
}

const VALUE_RULES: [string, string][] = [
  ["src/components/ceo/radar/plan-tab1.css", ".ceo-plan .cp-kpi .cp-value"],
  ["src/components/ceo/radar/ceo-mockup.css", ".ceo-mock .cp-kpi .cp-value"],
  ["src/components/ceo/ceo-tasks-tab5.css", ".ceo-dp .dp-kpi .dp-value"],
  ["src/components/ceo/ceo-people-tab6.css", ".ceo-people .kpi .value"],
  ["src/components/clients/clients-list.css", ".cslist .stat strong"],
  ["src/components/clients/client-360.css", ".c360 .stat strong"],
  ["src/components/clients/clients-work.css", ".cswork .stat strong"],
];

test("OGS-442: ô số KPI không bẻ giữa chữ số, cỡ chữ = min(cỡ đo, cỡ thiết kế)", () => {
  for (const [file, sel] of VALUE_RULES) {
    const body = rule(read(file), sel);
    assert.doesNotMatch(body, /overflow-wrap:\s*anywhere/, `${file} ${sel}`);
    assert.match(body, /white-space:\s*nowrap/, `${file} ${sel}`);
    assert.match(body, /font-size:\s*min\(var\(--kpi-fs, var\(--kpi-design\)\), var\(--kpi-design\)\)/, `${file} ${sel}`);
  }
  // Ô tiền Khách hàng Studio: cả luật riêng và luật điện thoại không còn cho bẻ giữa số.
  const list = read("src/components/clients/clients-list.css");
  for (const m of list.matchAll(/\.cslist \.money \.stat strong \{[^}]*\}/g)) assert.doesNotMatch(m[0], /overflow-wrap|font-size:/, m[0]);
});

test("OGS-442: luật nhãn thẻ chỉ trúng span con trực tiếp — không đè span trong ô số (Money/MoneyText) hay dòng phụ (KeepTogether)", () => {
  for (const [file, scope] of [
    ["src/components/clients/client-360.css", ".c360"],
    ["src/components/clients/clients-list.css", ".cslist"],
    ["src/components/clients/clients-work.css", ".cswork"],
  ]) {
    const css = read(file);
    assert.ok(!css.includes(`${scope} .stat span {`), `${file}: còn luật ${scope} .stat span (trúng span con của strong/small)`);
    assert.ok(css.includes(`${scope} .stat > span {`), `${file}: thiếu luật nhãn ${scope} .stat > span`);
  }
});

test("OGS-442: dòng phụ Tab 1 / Tab 2 chỉ xuống dòng ở khoảng cách chữ (cụm số + đơn vị bọc KeepTogether)", () => {
  for (const [file, sel] of [
    ["src/components/ceo/radar/plan-tab1.css", ".ceo-plan .cp-kpi small"],
    ["src/components/ceo/radar/ceo-mockup.css", ".ceo-mock .cp-kpi small"],
  ]) {
    assert.doesNotMatch(rule(read(file), sel), /overflow-wrap:\s*anywhere/, `${file} ${sel}`);
  }
  for (const file of ["src/components/ceo/radar/plan-ui.tsx", "src/components/ceo/radar/radar-view.tsx", "src/components/ceo/people/people-view.tsx"]) {
    assert.match(read(file), /<KeepTogether>\{sub\}<\/KeepTogether>/, file);
  }
});

test("OGS-442: mọi nhóm thẻ KPI đầu tab gắn bộ đo giữ số cột; ô số có data-kpi-fit", () => {
  const groups: [string, RegExp][] = [
    ["src/components/ceo/radar/plan-screen.tsx", /<KpiFitGroup as="section" className="cp-kpis"/],
    ["src/components/ceo/radar/radar-view.tsx", /<section ref=\{fit\.ref\} style=\{fit\.style\} className="cp-kpis"/],
    ["src/components/ceo/ceo-clients-view.tsx", /<KpiFitGroup className="grid grid-cols-1 gap-4 min-\[560px\]:grid-cols-2 min-\[1180px\]:grid-cols-4">/],
    ["src/components/ceo/ceo-cash-view.tsx", /<KpiFitGroup className="grid grid-cols-2 gap-3 min-\[1101px\]:grid-cols-4">/],
    ["src/components/ceo/ceo-ops-view.tsx", /<KpiFitGroup role="group"/],
    ["src/components/ceo/ceo-tasks-view.tsx", /<KpiFitGroup className="dp-kpis" data-ceo-tasks-kpis>/],
    ["src/components/ceo/ceo-ai-view.tsx", /<KpiFitGroup className="dp-kpis" data-ceo-ai-kpis>/],
    ["src/components/ceo/people/people-view.tsx", /<section ref=\{fit\.ref\} style=\{fit\.style\} className="kpis"/],
    ["src/components/clients/clients-list-tab.tsx", /<KpiFitGroup className="money grid">/],
    ["src/components/clients/clients-overview-tab.tsx", /<KpiFitGroup className="money grid">/],
    ["src/components/clients/clients-work-tab.tsx", /<KpiFitGroup className="stats"/],
    ["src/components/hr/people-work-tab.tsx", /<KpiFitGroup className="stats"/],
  ];
  // Thẻ vẽ ở file khác khung: Tab 1 → plan-ui.tsx (PlanKpi), Tab 4 → ceo-cash-ui.tsx (MockStat).
  const cardFile: Record<string, string> = {
    "src/components/ceo/radar/plan-screen.tsx": "src/components/ceo/radar/plan-ui.tsx",
    "src/components/ceo/ceo-cash-view.tsx": "src/components/ceo/ceo-cash-ui.tsx",
    "src/components/ceo/ceo-ops-view.tsx": "src/components/ceo/ceo-cash-ui.tsx",
  };
  for (const [file, re] of groups) {
    assert.match(read(file), re, file);
    assert.match(read(cardFile[file] ?? file), /data-kpi-fit=/, file);
  }
});

test("OGS-442: bộ đo OGS-441 chuyển ra chỗ dùng chung (sửa đè, không còn bản cũ trong finance/)", () => {
  assert.equal(existsSync(join(process.cwd(), "src/lib/finance/kpi-fit-model.ts")), false);
  assert.equal(existsSync(join(process.cwd(), "src/components/finance/use-kpi-fit.ts")), false);
  for (const file of ["src/components/finance/fin-v4-ui.tsx", "src/components/finance/pnl-tab.tsx", "src/components/finance/customer-finance-tab.tsx"]) {
    assert.match(read(file), /from "@\/lib\/kpi-fit-model"/, file);
  }
  // Tài chính giữ cách chia hàng của OGS-441 (không đổi số cột).
  assert.match(read("src/components/finance/fin-v4-ui.tsx"), /useKpiFit\(nums\.join/);
});
