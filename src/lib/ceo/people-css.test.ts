// node:test — chạy: npx tsx --test src/lib/ceo/people-css.test.ts
// OGS-343 AC5 — CSS Tab 6 «Nhân sự & Năng lực» (src/components/ceo/ceo-people-tab6.css):
//  - mọi selector (kể cả trong @media) bắt đầu bằng lớp khung `.ceo-people`, không còn :root / * trần, keyframes tên riêng;
//  - giá trị khớp NGUYÊN VĂN bản «CSS chung 1/2» + «CSS chung 2/2» Thiên An dán ở OGS-343 (chép dưới đây), theo đúng cách chuyển của spec;
//  - chỉ 1 bản CSS Tab 6, Tab 6 không dùng CSS Tab 1 / 2 / 5, tab khác không nạp CSS Tab 6; markup giữ tên lớp mockup.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const CSS_FILE = "src/components/ceo/ceo-people-tab6.css";
const FRAME = ".ceo-people";
/** Số giá trị mockup được kiểm: 260 của OGS-343 trừ 25 giá trị của .hero / .period (OGS-380 — phần đầu tab dùng component chung). */
const CHECKED_AFTER_HERO = 235;

// Nguyên văn 2 bình luận «CSS chung 1/2» (id jbisbtwqjz3yr34dyhztdvde) và «CSS chung 2/2» (id lfxo3ut8ipl97bq5chj2daas) — OGS-343, 28/12.
const MOCKUP_CSS = String.raw`
:root{--bg:#f2f5f0;--paper:#fff;--ink:#172b25;--muted:#667a70;--forest:#173d31;--green:#3b795e;--lime:#b6d78b;--line:#dce5dc;--gold:#c88c40;--red:#a84839;--shadow:0 4px 18px #203e3010}
button:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid #82b98c;outline-offset:2px}
.main{min-width:0}
.badge{font-size:12px;white-space:nowrap;border-radius:99px;padding:5px 9px;background:#e6eddf;color:#426247;font-weight:700}
.btn{border:1px solid var(--line);border-radius:9px;background:#fff;padding:8px 13px;font-weight:650;font-size:14px}
.btn:hover{border-color:var(--green);background:#f2f8ee}
.wrap{max-width:1560px;margin:auto;padding:28px 32px 42px}
.hero{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;margin-bottom:22px}
.eyebrow{color:var(--green);font-size:13px;font-weight:750;letter-spacing:1.2px;text-transform:uppercase}
.hero h1{font-size:clamp(26px,3vw,39px);letter-spacing:-1.4px;line-height:1.12;margin:7px 0}
.hero p{margin:6px 0;color:var(--muted);font-size:15px}
.period{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.period select{background:white;border:1px solid var(--line);border-radius:9px;padding:9px 11px;color:var(--ink);font-size:14px}
.banner{background:linear-gradient(120deg,#1d4638,#315f45 60%,#6b8c54);border-radius:18px;color:#f5ffec;position:relative;overflow:hidden;padding:22px 24px;display:grid;grid-template-columns:1fr auto;gap:14px;align-items:center;margin-bottom:18px;box-shadow:var(--shadow)}
.banner h2{font-size:24px;font-weight:650;letter-spacing:-.4px;margin:5px 0 8px}
.banner p{font-size:14px;max-width:730px;color:#dceaca;margin:0}
.banner .eyebrow{color:#cee8a7}
.signal{width:104px;height:104px;border:1px solid #cce8ae55;border-radius:50%;position:relative;display:grid;place-items:center;overflow:hidden}
.signal:before,.signal:after{content:"";border:1px solid #cce8ae44;border-radius:50%;position:absolute;inset:22%}
.signal:after{inset:40%}
.sweep{position:absolute;inset:0;background:conic-gradient(from 0deg,transparent 0 78%,#c5f3a244 100%);animation:sweep 6s linear infinite}
.signal strong{font-size:22px;z-index:2}
.signal i{position:absolute;width:6px;height:6px;border-radius:50%;background:#e0f5b8;box-shadow:0 0 10px #d4faaa;top:31%;left:66%}
.signal i:nth-child(2){top:69%;left:38%}
@keyframes sweep{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){*{animation:none!important}}
.kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:18px}
.kpi{background:var(--paper);border:1px solid var(--line);border-radius:14px;padding:16px;box-shadow:var(--shadow);min-width:0;text-align:left}
.kpi .label{font-size:13px;color:var(--muted);font-weight:650;display:flex;justify-content:space-between;gap:8px}
.kpi .value{font-size:clamp(23px,2.1vw,31px);font-weight:760;letter-spacing:-1px;font-variant-numeric:tabular-nums;margin:9px 0 3px;overflow-wrap:anywhere}
.kpi small{color:var(--muted);font-size:12px;display:block}
.kpi .progress{height:5px;margin-top:11px;background:#e7ede4;border-radius:50px;overflow:hidden}
.kpi .progress b{display:block;height:100%;background:var(--green);border-radius:50px}
.bad{color:var(--red)!important}
.warning{color:#a96d25!important}
.grid{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(280px,1fr);gap:14px;margin-bottom:14px}
.card{background:#fff;border:1px solid var(--line);border-radius:16px;padding:20px;box-shadow:var(--shadow);min-width:0}
.card h3{font-size:17px;letter-spacing:-.3px;margin:0 0 2px}
.sub{font-size:13px;color:var(--muted);margin:2px 0 17px}
.card-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:10px}
.chart{width:100%;height:auto;display:block;min-height:168px}
.legend{display:flex;gap:17px;flex-wrap:wrap;font-size:12px;color:var(--muted);margin-top:8px}
.legend span:before{content:"";display:inline-block;width:9px;height:9px;background:var(--c);border-radius:3px;margin-right:6px}
.barrow{margin:14px 0}
.barhead{display:flex;justify-content:space-between;gap:8px;font-size:14px;margin-bottom:6px}
.track{height:10px;background:#e7eee4;border-radius:6px;overflow:hidden}
.track i{display:block;height:100%;background:var(--color,var(--green));border-radius:6px}
.table-wrap{overflow:auto}
.table{border-collapse:collapse;width:100%;text-align:left;font-size:14px;white-space:nowrap}
.table th{color:#697c71;background:#f6f8f5;font-weight:650;font-size:12px;padding:11px 12px;text-transform:uppercase;letter-spacing:.3px}
.table td{padding:12px;border-bottom:1px solid #e8eee6;font-variant-numeric:tabular-nums}
.table td:first-child{font-weight:670}
.table tbody tr:hover{background:#f7faf5}
.table tr:last-child td{border:0}
.source{font-size:12px;color:var(--muted);margin:14px 2px 0}
.pill{display:inline-block;font-size:12px;white-space:nowrap;font-weight:650;padding:4px 8px;border-radius:6px;background:#e8f0e4;color:#456c49}
.pill.orange{background:#fff0d9;color:#94601b}
@media(max-width:1100px){.wrap{padding:22px}.kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.grid{grid-template-columns:1fr}}
@media(max-width:700px){.wrap{padding:15px 12px 25px}.hero{display:block}.hero h1{font-size:29px}.period{margin-top:14px}.banner{padding:17px;grid-template-columns:1fr}.banner h2{font-size:20px}.signal{display:none}.kpis{gap:9px;margin-bottom:12px}.kpi{padding:13px}.kpi .value{font-size:23px}.card{padding:15px}.card h3{font-size:16px}.grid{gap:12px}.table td{padding:10px}}
`;

type Rule = { at: string; selectors: string[]; decls: [string, string][] };

const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** Tách CSS thành luật (kể cả luật trong @media / @keyframes): at = chuỗi @… bao ngoài (đã bỏ khoảng trắng). */
function parseCss(css: string): Rule[] {
  const rules: Rule[] = [];
  const stack: string[] = [];
  let buf = "";
  for (const ch of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (ch === "{") {
      stack.push(buf.trim());
      buf = "";
    } else if (ch === "}") {
      const head = stack.pop() ?? "";
      if (buf.trim() && head) {
        const decls = buf
          .split(";")
          .map((d) => d.trim())
          .filter(Boolean)
          .map((d): [string, string] => [d.slice(0, d.indexOf(":")).trim().toLowerCase(), norm(d.slice(d.indexOf(":") + 1))]);
        rules.push({ at: stack.filter((s) => s.startsWith("@")).map(norm).join(" "), selectors: head.split(",").map((s) => s.trim()), decls });
      }
      buf = "";
    } else buf += ch;
  }
  return rules;
}

const VARS = /var\(--(bg|paper|ink|muted|forest|green|lime|line|gold|red|shadow)\b/g;

/** Cách chuyển của spec: :root / .wrap → khung, * → khung *, .grid → con trực tiếp (Tailwind `grid` trong khối OT), h1 hero → h2. */
function scopedSelector(sel: string): string {
  if (sel === ":root" || sel === ".wrap") return FRAME;
  if (sel === "*") return `${FRAME} *`;
  if (sel === ".grid") return `${FRAME} > .grid`;
  if (sel === ".hero h1") return `${FRAME} .hero h2`;
  return `${FRAME} ${sel}`;
}

function scopedDecl([prop, value]: [string, string]): [string, string] {
  const p = prop.startsWith("--") && /^--(bg|paper|ink|muted|forest|green|lime|line|gold|red|shadow)$/.test(prop) ? `--pc-${prop.slice(2)}` : prop;
  let v = value.replace(VARS, "var(--pc-$1");
  if (p === "animation") v = v.replace(/^sweep/, "pc-sweep");
  return [p, v];
}

/** Giá trị cuối cùng theo (at | selector) — luật sau đè luật trước như trình duyệt. */
function effective(rules: Rule[]): Map<string, Map<string, string>> {
  const out = new Map<string, Map<string, string>>();
  for (const r of rules) {
    if (r.at.startsWith("@keyframes")) continue;
    for (const sel of r.selectors) {
      const key = `${r.at}|${sel}`;
      const m = out.get(key) ?? new Map<string, string>();
      for (const [p, v] of r.decls) m.set(p, v);
      out.set(key, m);
    }
  }
  return out;
}

test("OGS-343 AC5: bộ tách CSS bắt được luật trong @media và @keyframes (test giả)", () => {
  const rules = parseCss("/* x */ .a{b:c} @media (max-width: 1px) { .x { a: b } .ceo-people .y, .z { a : b c } } @keyframes k{to{t:r}}");
  assert.deepEqual(
    rules.map((r) => [r.at, r.selectors]),
    [
      ["", [".a"]],
      ["@media(max-width:1px)", [".x"]],
      ["@media(max-width:1px)", [".ceo-people .y", ".z"]],
      ["@keyframesk", ["to"]],
    ],
  );
  assert.deepEqual(rules[2].decls, [["a", "bc"]]);
});

test("OGS-343 AC5: mọi selector CSS Tab 6 (kể cả trong @media) bắt đầu bằng khung `.ceo-people`; keyframes tên riêng", () => {
  const css = read(CSS_FILE);
  const rules = parseCss(css).filter((r) => !r.at.startsWith("@keyframes"));
  const selectors = rules.flatMap((r) => r.selectors);
  assert.ok(selectors.length > 70, String(selectors.length));
  for (const sel of selectors) assert.match(sel, /^\.ceo-people(\s|$)/, sel);
  // Luật trong @media được kiểm (cả reduced-motion).
  const inMedia = rules.filter((r) => r.at.startsWith("@media")).flatMap((r) => r.selectors);
  for (const sel of [".ceo-people *", ".ceo-people", ".ceo-people > .grid"]) assert.ok(inMedia.includes(sel), sel);
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(bare, /:root|^\s*\*\s*\{|^\s*\.wrap\b/m);
  assert.doesNotMatch(bare, /@keyframes\s+sweep\b/);
  assert.match(bare, /@keyframes pc-sweep \{\s*to \{\s*transform: rotate\(360deg\);/);
  // Biến của mockup đổi tên trong khung (không đè --muted / --shadow của OS) — không còn var(--muted) trần.
  assert.doesNotMatch(bare, /var\(--(bg|paper|ink|muted|forest|green|lime|line|gold|red|shadow)\b/);
  assert.match(bare, /@media \(max-width: 1100px\)/);
  assert.match(bare, /@media \(max-width: 700px\)/);
  assert.match(bare, /@media \(prefers-reduced-motion: reduce\)/);
});

test("OGS-343 AC5: giá trị CSS Tab 6 khớp nguyên văn «CSS chung 1/2 + 2/2», phần riêng Tab 6 không đè giá trị mockup", () => {
  const file = effective(parseCss(read(CSS_FILE)));
  const mock = parseCss(MOCKUP_CSS);
  assert.equal(mock.length, 74);
  // Mockup sau khi chuyển (selector khoá khung, biến --pc-, keyframes pc-sweep) — giá trị cuối cùng theo thứ tự đè của chính mockup.
  const expected = effective(mock.map((r) => ({ at: r.at, selectors: r.selectors.map(scopedSelector), decls: r.decls.map(scopedDecl) })));
  // OGS-380: phần đầu tab là component chung (ceo-tab-hero.tsx, ngoài khung) → bỏ luật .hero / .period của mockup khỏi file.
  const HERO_RULE = /\.(hero|period)\b/;
  for (const key of file.keys()) assert.doesNotMatch(key, HERO_RULE, key);
  // OGS-442: ô số .kpi .value giữ số 1 dòng — cỡ mockup chuyển sang --kpi-design (font-size = min(cỡ đo, --kpi-design)), bỏ
  // overflow-wrap: anywhere (bẻ giữa chữ số), thêm white-space: nowrap.
  const KPI_VALUE = /\|\.ceo-people \.kpi \.value$/;
  let checked = 0;
  for (const [key, props] of expected) {
    if (HERO_RULE.test(key)) continue;
    const got = file.get(key);
    assert.ok(got, `thiếu luật ${key}`);
    for (const [p, v] of props) {
      if (KPI_VALUE.test(key) && p === "font-size") {
        assert.equal(got.get("--kpi-design"), v, `${key} { --kpi-design }`);
        assert.ok(key.startsWith("@") || got.get("font-size") === norm("min(var(--kpi-fs, var(--kpi-design)), var(--kpi-design))"), key);
      } else if (KPI_VALUE.test(key) && p === "overflow-wrap") {
        assert.equal(got.get(p), undefined, `${key} { ${p} }`);
        assert.equal(got.get("white-space"), "nowrap", `${key} { white-space }`);
      } else assert.equal(got.get(p), v, `${key} { ${p} }`);
      checked++;
    }
  }
  assert.equal(checked, CHECKED_AFTER_HERO);
});

test("OGS-343 AC5: chỉ 1 bản CSS Tab 6; Tab 6 không dùng CSS Tab 1 / 2 / 5; markup giữ tên lớp mockup", () => {
  assert.equal(existsSync(join(process.cwd(), "src/components/ceo/people/people-tab6.css")), false);
  // OGS-380: phần đầu riêng Tab 6 (people-hero.tsx) đã bỏ — CSS Tab 6 nạp ở people-view.tsx.
  assert.equal(existsSync(join(process.cwd(), "src/components/ceo/people/people-hero.tsx")), false);
  assert.match(read("src/components/ceo/people/people-view.tsx"), /import "@\/components\/ceo\/ceo-people-tab6\.css";/);
  for (const file of ["people-view.tsx", "ceo-people-tab.tsx"]) {
    const src = read(`src/components/ceo/people/${file}`);
    assert.doesNotMatch(src, /ceo-mockup\.css|radar-tab2\.css|plan-tab1\.css|ceo-tasks-tab5\.css|["/]people-tab6\.css|ceo-mock\b|ceo-dp\b|"cp-|\bcp-[a-z]/, file);
  }
  for (const file of ["radar/radar-header.tsx", "radar/plan-ui.tsx", "ceo-cash-view.tsx", "ceo-clients-view.tsx", "ceo-tab-hero.tsx", "ceo-tasks-tab.tsx"]) {
    assert.doesNotMatch(read(`src/components/ceo/${file}`), /ceo-people-tab6\.css|ceo-people\b/, file);
  }
  const page = read("src/app/(dashboard)/ceo/page.tsx");
  assert.ok(page.includes('<div className="ceo-people" data-ceo-people>'));
  const view = read("src/components/ceo/people/people-view.tsx");
  for (const cls of ["banner", "eyebrow", "signal", "sweep", "kpis", "kpi", "label", "progress", "grid", "card", "sub", "barrow", "barhead", "track", "source", "card-head", "btn", "table-wrap", "table", "pill orange", "pill"]) {
    assert.ok(view.includes(`className="${cls}"`), cls);
  }
  // Các khối là con trực tiếp của khung (`.ceo-people > .grid`): PeopleScreen trả fragment, không bọc thẻ.
  assert.match(view, /export function PeopleScreen[\s\S]*?return \(\s*<>\s*<PeopleBanner/);
  assert.match(read("src/components/ceo/people/ceo-people-tab.tsx"), /<section className="card" data-people-ot-block>/);
});
